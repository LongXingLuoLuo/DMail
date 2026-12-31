use std::path::Path;
use serde::Deserialize;
use tauri::State;
use uuid::Uuid;
use crate::{attachments::{AttachmentPreviewPayload, AttachmentStore}, db::Database};
use crate::{credentials, imap::{self, ImapCredentials}, models::*, scheduler::{self, AppState}, smtp};

type Result<T> = std::result::Result<T, String>;
const COMPOSE_RECOVERY_ID: &str = "__compose_recovery__";
fn id() -> String { Uuid::new_v4().to_string() }
fn valid_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else { return false };
    !local.is_empty() && !domain.is_empty() && !domain.contains('@') && !email.chars().any(|c| c.is_whitespace() || c.is_control())
}
fn check_emails(sender: &str, recipient: &str) -> Result<()> {
    if !valid_email(sender) || !valid_email(recipient) { Err("邮箱地址格式无效".into()) } else { Ok(()) }
}
fn validate_smtp_config(host: &str, port: u16, username: &str) -> Result<()> {
    if host.trim().is_empty() { return Err("请填写 SMTP 服务器".into()); }
    if port == 0 { return Err("请填写有效的 SMTP 端口".into()); }
    if username.trim().is_empty() { return Err("请填写 SMTP 用户名".into()); }
    Ok(())
}
fn validate_relay(state: &AppState, sender: &SenderRecord) -> Result<()> {
    validate_smtp_config(&sender.smtp_host, sender.smtp_port, &sender.smtp_username)?;
    if !(state.smtp_password_loader)(&sender.id)?.is_some_and(|password| !password.is_empty()) {
        return Err("请填写 SMTP 密码或授权码".into());
    }
    Ok(())
}
fn task(state: &AppState, id: &str) -> Result<MailTask> { state.db.get_task(id)?.ok_or("任务不存在".into()) }
fn changed(state: &AppState, id: &str) -> Result<MailTask> {
    let task = task(state, id)?;
    state.events.task_updated(&task);
    state.wake_notify.notify_one();
    Ok(task)
}

#[tauri::command]
pub async fn get_bootstrap_state(state: State<'_, AppState>) -> Result<BootstrapState> {
    let mut settings = state.db.get_settings()?;
    settings.quick_time_presets.normalize();
    if let Ok(enabled) = crate::win32::is_auto_start_enabled() {
        if settings.auto_start_enabled != enabled {
            settings.auto_start_enabled = enabled;
            state.db.save_settings(&settings)?;
        }
    }
    Ok(BootstrapState {
        engine_status: state.engine_status()?, settings, senders: state.db.list_senders()?,
        recipients: state.db.list_recipients()?, tasks: state.db.list_tasks()?,
        drafts: state.db.list_drafts()?, recovered_draft_ids: state.recovered_draft_ids.as_ref().clone(),
    })
}
#[tauri::command]
pub fn check_engine_status(state: State<'_, AppState>) -> Result<EngineStatus> { state.engine_status() }
#[tauri::command]
pub fn update_settings(state: State<'_, AppState>, mut settings: AppSettings) -> Result<AppSettings> {
    if !matches!(settings.auto_purge_attachments_days, 30 | 90 | 180) { settings.auto_purge_attachments_days = 90; }
    settings.missed_grace_seconds = settings.missed_grace_seconds.clamp(1, 300);
    settings.image_quality = settings.image_quality.clamp(40, 95);
    settings.smtp_preconnect_lead_seconds = settings.smtp_preconnect_lead_seconds.clamp(1, 10);
    if settings.auto_start_enabled || settings.auto_start_enabled != state.db.get_settings()?.auto_start_enabled {
        crate::win32::set_auto_start(settings.auto_start_enabled)?;
    }
    if settings.image_max_dimension != 0 { settings.image_max_dimension = settings.image_max_dimension.clamp(320, 4096); }
    settings.quick_time_presets.normalize();
    state.db.save_settings(&settings)?;
    state.wake_notify.notify_one();
    Ok(settings)
}
#[tauri::command]
pub fn upsert_sender(state: State<'_, AppState>, input: SenderInput) -> Result<SenderRecord> {
    if !valid_email(&input.email) { return Err("发件邮箱格式无效".into()); }
    let id = input.id.unwrap_or_else(id);
    let old = state.db.get_sender_by_id(&id)?;
    let host = input.smtp_host.trim().to_owned();
    let username = input.smtp_username.trim().to_owned();
    validate_smtp_config(&host, input.smtp_port, &username)?;
    let new_password = input.smtp_password.filter(|p| !p.is_empty());
    if state.db.find_sender_by_email(&input.email)?.is_some_and(|s| s.id != id) {
        return Err("该发件邮箱已存在".into());
    }
    if let Some(old) = &old {
        if state.db.has_active_relay_tasks_for_sender(&old.id, &old.email)? &&
            (old.smtp_host != host || old.smtp_port != input.smtp_port ||
             old.smtp_security != input.smtp_security || old.smtp_username != username ||
             old.smtp_allow_invalid_tls != input.smtp_allow_invalid_tls || new_password.is_some()) {
            return Err("存在使用该发件人认证 SMTP 的待发送或发送中任务，修改 SMTP 配置前请先取消或等待任务完成".into());
        }
    }
    let old_password = credentials::get_smtp_password(&id)?;
    if new_password.is_none() && old_password.as_ref().is_none_or(|password| password.is_empty()) {
        return Err("请填写 SMTP 密码或授权码".into());
    }
    if let Some(password) = &new_password { credentials::set_smtp_password(&id, password)?; }
    let now = scheduler::now_ms();
    let sender = SenderRecord { id, email: input.email, display_name: input.display_name, is_default: input.is_default, created_at: old.map_or(now, |s| s.created_at), updated_at: now, smtp_host: host, smtp_port: input.smtp_port, smtp_security: input.smtp_security, smtp_username: username, smtp_allow_invalid_tls: input.smtp_allow_invalid_tls, has_smtp_password: true };
    if let Err(error) = state.db.upsert_sender(&sender) {
        if new_password.is_some() {
            let rollback = match old_password {
                Some(password) => credentials::set_smtp_password(&sender.id, &password),
                None => credentials::delete_smtp_password(&sender.id),
            };
            if let Err(rollback_error) = rollback { return Err(format!("{error}；回滚 SMTP 凭据失败: {rollback_error}")); }
        }
        return Err(error);
    }
    Ok(sender)
}
#[tauri::command]
pub fn delete_sender(state: State<'_, AppState>, id: String) -> Result<()> {
    if let Some(sender) = state.db.delete_sender_if_no_active_relay(&id)? {
        if let Err(error) = credentials::delete_smtp_password(&sender.id) {
            if let Err(restore) = state.db.upsert_sender(&sender) {
                return Err(format!("{error}；恢复发件人失败: {restore}"));
            }
            return Err(error);
        }
    }
    Ok(())
}
#[tauri::command]
pub fn set_default_sender(state: State<'_, AppState>, id: String) -> Result<Vec<SenderRecord>> { state.db.set_default_sender(&id)?; state.db.list_senders() }
#[tauri::command]
pub fn upsert_recipient(state: State<'_, AppState>, input: RecipientInput) -> Result<RecipientRecord> {
    if !valid_email(&input.email) { return Err("收件邮箱格式无效".into()); }
    let id = input.id.unwrap_or_else(id);
    let old = state.db.get_recipient_by_id(&id)?;
    if let Some(password) = input.imap_password.filter(|p| !p.is_empty()) { credentials::set_imap_password(&id, &password)?; }
    let now = scheduler::now_ms();
    let recipient = RecipientRecord { id: id.clone(), email: input.email, label: input.label, imap_enabled: input.imap_enabled, imap_host: input.imap_host, imap_port: input.imap_port, imap_security: input.imap_security, imap_username: input.imap_username, has_imap_password: credentials::has_imap_password(&id)?, created_at: old.map_or(now, |r| r.created_at), updated_at: now };
    state.db.upsert_recipient(&recipient)?;
    Ok(recipient)
}
#[tauri::command]
pub fn delete_recipient(state: State<'_, AppState>, id: String) -> Result<()> {
    credentials::delete_imap_password(&id)?;
    state.db.delete_recipient(&id)
}
#[tauri::command]
pub async fn test_imap_connection(input: ImapTestInput) -> Result<ImapTestResult> {
    let password = match input.password.filter(|p| !p.is_empty()) {
        Some(p) => p,
        None => credentials::get_imap_password(input.recipient_id.as_deref().ok_or("缺少 IMAP 密码")?)?.ok_or("缺少 IMAP 密码")?,
    };
    Ok(imap::test_imap_connection(&ImapCredentials { host: input.host, port: input.port, security: input.security, username: input.username, password }).await)
}
#[tauri::command]
pub async fn test_sender_smtp(state: State<'_, AppState>, input: SenderSmtpTestInput) -> Result<SenderSmtpTestResult> {
    validate_smtp_config(&input.host, input.port, &input.username)?;
    let password = match input.password.filter(|p| !p.is_empty()) {
        Some(password) => password,
        None => {
            let id = input.sender_id.as_deref().ok_or("发件人不存在，请直接输入密码测试")?;
            let sender = state.db.get_sender_by_id(id)?.ok_or("发件人不存在，请直接输入密码测试")?;
            if !sender.smtp_host.trim().eq_ignore_ascii_case(input.host.trim()) ||
                sender.smtp_port != input.port || sender.smtp_security != input.security ||
                sender.smtp_username.trim() != input.username.trim() ||
                sender.smtp_allow_invalid_tls != input.allow_invalid_tls {
                return Err("已修改 SMTP 主机、端口、加密方式或账号，请重新输入密码/授权码后再测试连接".into());
            }
            (state.smtp_password_loader)(id)?.filter(|p| !p.is_empty()).ok_or("缺少 SMTP 密码或授权码")?
        },
    };
    Ok(smtp::test_sender_smtp(input.host.trim(), input.port, input.security, input.username.trim(), &password, input.allow_invalid_tls).await)
}
#[tauri::command]
pub async fn get_attachment_thumbnail(
    state: State<'_, AppState>,
    source: AttachmentThumbnailSource,
    max_edge: Option<u32>,
) -> Result<Option<String>> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    let max_edge = max_edge.unwrap_or(96).clamp(32, 256);
    tokio::task::spawn_blocking(move || {
        let (attachments, attachment_id) = match source {
            AttachmentThumbnailSource::Task { task_id, attachment_id } => {
                (db.get_task(&task_id)?.map(|task| task.attachments), attachment_id)
            }
            AttachmentThumbnailSource::Draft { draft_id, attachment_id } => {
                (db.get_draft(&draft_id)?.map(|draft| draft.attachments), attachment_id)
            }
            AttachmentThumbnailSource::Staged { staged_token } => {
                return Ok(store.staged_thumbnail(&staged_token, max_edge));
            }
            AttachmentThumbnailSource::LocalPath { source_path } => {
                return Ok(crate::attachments::AttachmentStore::local_thumbnail(Path::new(&source_path), max_edge));
            }
        };
        let Some(attachment) = attachments.into_iter().flatten().find(|a| a.id == attachment_id) else {
            return Ok(None);
        };
        if !attachment.available() { return Ok(None); }
        Ok(store.stored_thumbnail(&attachment.storage_key, max_edge))
    }).await.map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AttachmentThumbnailSource {
    #[serde(rename_all = "camelCase")]
    Task { task_id: String, attachment_id: String },
    #[serde(rename_all = "camelCase")]
    Draft { draft_id: String, attachment_id: String },
    #[serde(rename_all = "camelCase")]
    Staged { staged_token: String },
    #[serde(rename_all = "camelCase")]
    LocalPath { source_path: String },
}

#[tauri::command]
pub async fn get_attachment_preview(
    state: State<'_, AppState>,
    source: AttachmentThumbnailSource,
) -> Result<Option<AttachmentPreviewPayload>> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    tokio::task::spawn_blocking(move || attachment_preview(&db, &store, source))
        .await.map_err(|e| e.to_string())?
}

fn attachment_preview(db: &Database, store: &AttachmentStore, source: AttachmentThumbnailSource) -> Result<Option<AttachmentPreviewPayload>> {
    let (attachments, attachment_id) = match source {
        AttachmentThumbnailSource::Task { task_id, attachment_id } => {
            (db.get_task(&task_id)?.map(|task| task.attachments), attachment_id)
        }
        AttachmentThumbnailSource::Draft { draft_id, attachment_id } => {
            (db.get_draft(&draft_id)?.map(|draft| draft.attachments), attachment_id)
        }
        AttachmentThumbnailSource::Staged { staged_token } => {
            return Ok(store.staged_preview(&staged_token));
        }
        AttachmentThumbnailSource::LocalPath { source_path } => {
            return Ok(store.local_preview(std::path::Path::new(&source_path)));
        }
    };
    Ok(attachments.into_iter().flatten()
        .find(|attachment| attachment.id == attachment_id)
        .filter(MailAttachment::available)
        .and_then(|attachment| store.stored_preview(&attachment.storage_key)))
}

#[tauri::command]
pub async fn inspect_attachment_paths(state: State<'_, AppState>, paths: Vec<String>, compress_images: Option<bool>) -> Result<Vec<AttachmentInspectItem>> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    tokio::task::spawn_blocking(move || {
        let settings = db.get_settings()?;
        store.inspect_and_stage_paths(&paths, compress_images.unwrap_or(settings.image_compress_enabled), settings.image_max_dimension, settings.image_quality)
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn discard_staged_attachments(state: State<'_, AppState>, tokens: Vec<String>) -> Result<()> {
    let store = state.attachments.clone();
    tokio::task::spawn_blocking(move || {
        let _guard = store.lock_prepare()?;
        store.discard_staged_tokens(&tokens);
        Ok(())
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn open_task_attachment(state: State<'_, AppState>, task_id: String, attachment_id: String) -> Result<()> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    tokio::task::spawn_blocking(move || {
        let task = db.get_task(&task_id)?.ok_or("任务不存在")?;
        let att = task.attachments.iter().find(|a| a.id == attachment_id).ok_or("附件不存在")?;
        if !att.available() { return Err("该附件的本地副本已清理".into()); }
        crate::win32::open_path_with_default_app(&store.prepare_preview_copy(&att.storage_key, &att.file_name, &task_id, &attachment_id)?)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_attachment_source(state: State<'_, AppState>, source: AttachmentThumbnailSource) -> Result<()> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    tokio::task::spawn_blocking(move || {
        let target = match source {
            AttachmentThumbnailSource::Task { task_id, attachment_id } => {
                let task = db.get_task(&task_id)?.ok_or("任务不存在")?;
                let att = task.attachments.iter().find(|a| a.id == attachment_id).ok_or("附件不存在")?;
                if !att.available() { return Err("该附件的本地副本已清理".into()); }
                store.prepare_preview_copy(&att.storage_key, &att.file_name, &task_id, &attachment_id)?
            }
            AttachmentThumbnailSource::Draft { draft_id, attachment_id } => {
                let draft = db.get_draft(&draft_id)?.ok_or("草稿不存在")?;
                let att = draft.attachments.iter().find(|a| a.id == attachment_id).ok_or("附件不存在")?;
                if !att.available() { return Err("该附件的本地副本已清理".into()); }
                store.prepare_preview_copy(&att.storage_key, &att.file_name, &draft_id, &attachment_id)?
            }
            AttachmentThumbnailSource::Staged { staged_token } => {
                store.prepare_staged_preview_copy(&staged_token)?
            }
            AttachmentThumbnailSource::LocalPath { source_path } => {
                AttachmentStore::validate_local_open_path(&source_path)?
            }
        };
        crate::win32::open_path_with_default_app(&target)
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn save_draft(state: State<'_, AppState>, input: SaveDraftInput) -> Result<MailDraft> {
    save_compose_draft(&state, input, false).await
}

#[tauri::command]
pub async fn save_recovery_draft(state: State<'_, AppState>, input: SaveDraftInput) -> Result<()> {
    save_compose_draft(&state, input, true).await.map(|_| ())
}

async fn save_compose_draft(state: &AppState, mut input: SaveDraftInput, is_recovery: bool) -> Result<MailDraft> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    let inputs = std::mem::take(&mut input.attachments);
    tokio::task::spawn_blocking(move || {
        store.persist_attachments(&db, &inputs, input.compress_images, None, !is_recovery, |attachments| {
            let previous_id = if is_recovery {
                Some(COMPOSE_RECOVERY_ID)
            } else {
                input.id.as_deref().filter(|id| *id != COMPOSE_RECOVERY_ID)
            };
            let previous = previous_id.map(|id| db.get_draft(id)).transpose()?.flatten();
            let sender_email = input.sender_email.trim();
            let sender_id = if sender_email.is_empty() {
                None
            } else {
                db.find_sender_by_email(sender_email)?.map(|sender| sender.id)
            };
            let now = scheduler::now_ms();
            let draft_id = if is_recovery {
                COMPOSE_RECOVERY_ID.to_owned()
            } else {
                previous.as_ref().map(|draft| draft.id.clone()).unwrap_or_else(id)
            };
            let draft = MailDraft {
                id: draft_id,
                sender_id,
                sender_email: input.sender_email,
                recipient_email: input.recipient_email,
                subject: input.subject,
                body: input.body,
                mode: input.mode,
                scheduled_at: input.scheduled_at,
                timezone: input.timezone,
                attachments,
                compress_images: input.compress_images,
                source_kind: if is_recovery { DraftSourceKind::Recovery } else { DraftSourceKind::Manual },
                created_at: previous.map_or(now, |draft| draft.created_at),
                updated_at: now,
            };
            if is_recovery {
                db.upsert_draft(&draft, true)?;
            } else {
                db.save_manual_draft(&draft)?;
            }
            Ok(draft)
        })
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn discard_recovery_draft(state: State<'_, AppState>) -> Result<()> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    tokio::task::spawn_blocking(move || {
        {
            let _guard = store.lock_mutation()?;
            db.delete_recovery_drafts()?;
        }
        let _ = store.cleanup_unreferenced(&db);
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_draft(state: State<'_, AppState>, draft_id: String) -> Result<bool> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    tokio::task::spawn_blocking(move || {
        let deleted = {
            let _guard = store.lock_mutation()?;
            db.delete_draft(&draft_id)?
        };
        let _ = store.cleanup_unreferenced(&db);
        Ok(deleted)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_draft_attachment(state: State<'_, AppState>, draft_id: String, attachment_id: String) -> Result<()> {
    let db = state.db.clone();
    let store = state.attachments.clone();
    tokio::task::spawn_blocking(move || {
        let draft = db.get_draft(&draft_id)?.ok_or("草稿不存在")?;
        let attachment = draft.attachments.iter().find(|a| a.id == attachment_id).ok_or("附件不存在")?;
        let preview = store.prepare_preview_copy(&attachment.storage_key, &attachment.file_name, &draft_id, &attachment_id)?;
        crate::win32::open_path_with_default_app(&preview)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn create_mail_task(state: State<'_, AppState>, input: CreateTaskInput) -> Result<MailTask> {
    check_emails(&input.sender_email, &input.recipient_email)?;
    let now = scheduler::now_ms();
    let at = if input.mode == TaskMode::Scheduled {
        let at = input.scheduled_at.ok_or("缺少预约时间")?;
        if at <= now { return Err("预约时间必须晚于当前时间".into()); }
        Some(at)
    } else { None };
    let sender = state.db.find_sender_by_email(&input.sender_email)?.ok_or("找不到对应的认证 SMTP 发件人")?;
    validate_relay(&state, &sender)?;
    let recipient = state.db.find_recipient_by_email(&input.recipient_email)?;
    let db = state.db.clone();
    let store = state.attachments.clone();
    let task = tokio::task::spawn_blocking(move || {
      store.persist_attachments(&db, &input.attachments, input.compress_images, None, true, |attachments| {
        if at.is_some_and(|at| at <= scheduler::now_ms()) { return Err("预约时间必须晚于当前时间".into()); }
        let task = MailTask {
        id: id(), mode: input.mode, status: if at.is_some() { TaskStatus::Scheduled } else { TaskStatus::Sending },
        message_id: smtp::generate_message_id(&input.sender_email), sender_email: input.sender_email,
        sender_id: Some(sender.id), smtp_host: sender.smtp_host, smtp_port: sender.smtp_port,
        smtp_security: sender.smtp_security, smtp_username: sender.smtp_username, smtp_allow_invalid_tls: sender.smtp_allow_invalid_tls,
        sender_display_name: sender.display_name, recipient_email: input.recipient_email,
        recipient_label: recipient.and_then(|r| r.label),
        subject: input.subject, body: input.body, timezone: input.timezone, scheduled_at: at, started_at: if at.is_none() { Some(now) } else { None }, smtp_accepted_at: None,
        imap_received_at: None, imap_folder: None, imap_status: ImapTrackStatus::NotConfigured, imap_reason: None,
        clock_jump_detected: false, clock_jump_note: None, failure_stage: None, failure_reason: None, smtp_transcript: vec![], created_at: now, updated_at: now, attachments,
        };
        db.insert_task_from_compose(&task, input.source_draft_id.as_deref())?;
        Ok(task)
      })
    }).await.map_err(|e| e.to_string())??;
    state.events.task_updated(&task);
    state.wake_notify.notify_one();
    if at.is_none() { scheduler::spawn_delivery((*state).clone(), task.clone()); }
    Ok(task)
}
#[tauri::command]
pub async fn update_mail_task(state: State<'_, AppState>, id: String, input: UpdateTaskInput) -> Result<MailTask> {
    check_emails(&input.sender_email, &input.recipient_email)?;
    if input.scheduled_at <= scheduler::now_ms() { return Err("预约时间必须晚于当前时间".into()); }
    let sender = state.db.find_sender_by_email(&input.sender_email)?.ok_or("找不到对应的认证 SMTP 发件人")?;
    validate_relay(&state, &sender)?;
    let db = state.db.clone();
    let store = state.attachments.clone();
    let task_id = id.clone();
    tokio::task::spawn_blocking(move || {
        let task = db.get_task(&task_id)?.ok_or("任务不存在")?;
        if task.status != TaskStatus::Scheduled { return Err("只能编辑预约中的任务".into()); }
        store.persist_attachments(&db, &input.attachments, input.compress_images, Some(&task_id), true, |attachments| {
            if input.scheduled_at <= scheduler::now_ms() { return Err("预约时间必须晚于当前时间".into()); }
            db.update_scheduled_task(&task_id, &input, attachments)
        })
    }).await.map_err(|e| e.to_string())??;
    changed(&state, &id)
}
#[tauri::command]
pub fn cancel_mail_task(state: State<'_, AppState>, id: String) -> Result<MailTask> {
    state.db.cancel_scheduled_task(&id)?;
    changed(&state, &id)
}
#[tauri::command]
pub fn delete_mail_task(state: State<'_, AppState>, id: String) -> Result<()> {
    state.db.delete_terminal_task(&id)?;
    let _ = state.attachments.cleanup_unreferenced(&state.db);
    let _ = state.refresh_engine();
    Ok(())
}
#[tauri::command]
pub async fn recheck_task_imap(state: State<'_, AppState>, id: String) -> Result<MailTask> {
    let original = task(&state, &id)?;
    let recipient = state.db.find_recipient_by_email(&original.recipient_email)?.filter(|r| r.imap_enabled).ok_or("未启用 IMAP 实到时间追踪")?;
    let creds = scheduler::recipient_credentials(&recipient)?;
    let outcome = imap::lookup_message_once(&creds, &original.message_id).await;
    scheduler::save_imap_outcome(&state, &id, outcome)?;
    task(&state, &id)
}
#[tauri::command]
pub fn prepare_for_update_install(state: State<'_, AppState>, allow: bool) -> Result<()> {
    state.update_installing.store(allow, std::sync::atomic::Ordering::SeqCst);
    let result = state.refresh_engine().map(|_| ());
    if !allow {
        state.wake_notify.notify_one();
    }
    result
}
#[tauri::command]
pub fn confirm_force_exit(app: tauri::AppHandle, state: State<'_, AppState>) {
    state.force_exit_allowed.store(true, std::sync::atomic::Ordering::SeqCst);
    let _ = state.wake_lock.set(false);
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attachments_preview_supports_local_path_images_and_rejects_missing() {
        let db = Database::open_in_memory().unwrap();
        let root = std::env::temp_dir().join(format!("dmail-preview-{}", Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("local.png");
        image::DynamicImage::new_rgb8(2, 2).save(&path).unwrap();
        let store = AttachmentStore::new(root.clone());

        let ok_result = attachment_preview(&db, &store, AttachmentThumbnailSource::LocalPath {
            source_path: path.to_str().unwrap().to_owned(),
        });
        assert!(ok_result.unwrap().is_some());

        let missing_result = attachment_preview(&db, &store, AttachmentThumbnailSource::LocalPath {
            source_path: root.join("missing.png").to_str().unwrap().to_owned(),
        });
        std::fs::remove_dir_all(root).unwrap();
        assert!(missing_result.unwrap().is_none());
    }
}

#[tauri::command]
pub fn get_local_storage_summary(state: State<'_, AppState>, older_than_days: Option<u32>) -> Result<LocalStorageSummary> {
    let _guard = state.attachments.lock_mutation()?;
    state.attachments.storage_summary(&state.db, older_than_days, scheduler::now_ms())
}

fn clean_history(state: &AppState, days: Option<u32>, delete: bool) -> Result<StorageCleanupResult> {
    let store = &state.attachments;
    let guard = store.lock_mutation()?;
    let now = scheduler::now_ms();
    let (affected_tasks, purged_attachments) = if delete {
        state.db.delete_terminal_tasks_older_than(days, now)?
    } else {
        state.db.purge_terminal_task_attachments(days, now)?
    };
    let cleanup = store.cleanup_unreferenced_with_bytes(&state.db);
    drop(guard);
    if delete { let _ = state.refresh_engine(); }
    let (removed_files, freed_bytes, skipped_files) = cleanup?;
    Ok(StorageCleanupResult { affected_tasks, purged_attachments, removed_files, freed_bytes, skipped_files })
}

#[tauri::command]
pub fn purge_history_attachments(state: State<'_, AppState>, older_than_days: Option<u32>) -> Result<StorageCleanupResult> {
    clean_history(&state, older_than_days, false)
}

#[tauri::command]
pub fn delete_history_tasks(state: State<'_, AppState>, older_than_days: Option<u32>) -> Result<StorageCleanupResult> {
    clean_history(&state, older_than_days, true)
}

#[tauri::command]
pub async fn get_diagnostic_log_text(app: tauri::AppHandle) -> Result<String> {
    let version = app.package_info().version.to_string();
    tokio::task::spawn_blocking(move || crate::logging::export_sanitized_diagnostic_log(&version, 300))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_log_directory(app: tauri::AppHandle) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    let dir = crate::logging::log_directory()?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    app.opener().open_path(dir.to_string_lossy().as_ref(), None::<&str>).map_err(|e| e.to_string())
}
