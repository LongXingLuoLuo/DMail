use tauri::State;
use uuid::Uuid;
use crate::{credentials, imap::{self, ImapCredentials}, models::*, ntp, scheduler::{self, AppState}, smtp};

type Result<T> = std::result::Result<T, String>;
fn id() -> String { Uuid::new_v4().to_string() }
fn valid_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else { return false };
    !local.is_empty() && !domain.is_empty() && !domain.contains('@') && !email.chars().any(|c| c.is_whitespace() || c.is_control())
}
fn check_emails(sender: &str, recipient: &str) -> Result<()> {
    if !valid_email(sender) || !valid_email(recipient) { Err("邮箱地址格式无效".into()) } else { Ok(()) }
}
fn validate_relay(sender: &SenderRecord) -> Result<()> {
    if sender.delivery_mode != SenderDeliveryMode::SmtpRelay { return Ok(()); }
    if sender.smtp_host.as_deref().is_none_or(|s| s.trim().is_empty()) { return Err("请填写 SMTP 服务器".into()); }
    if !sender.smtp_port.is_some_and(|p| p > 0) { return Err("请填写有效的 SMTP 端口".into()); }
    if sender.smtp_username.as_deref().is_none_or(|s| s.trim().is_empty()) { return Err("请填写 SMTP 用户名".into()); }
    if !credentials::has_smtp_password(&sender.id)? { return Err("请填写 SMTP 密码或授权码".into()); }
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
    Ok(BootstrapState { engine_status: state.engine_status()?, ntp_status: NtpStatus { status: "error".into(), offset_ms: None, server: None, checked_at: 0, error_reason: Some("尚未检测 NTP 时间".into()) }, settings: state.db.get_settings()?, senders: state.db.list_senders()?, recipients: state.db.list_recipients()?, tasks: state.db.list_tasks()?, probe_history: state.db.list_probes()? })
}
#[tauri::command]
pub fn check_engine_status(state: State<'_, AppState>) -> Result<EngineStatus> { state.engine_status() }
#[tauri::command]
pub async fn check_ntp_offset() -> NtpStatus { ntp::check_ntp().await }
#[tauri::command]
pub fn update_settings(state: State<'_, AppState>, mut settings: AppSettings) -> Result<AppSettings> {
    settings.missed_grace_seconds = settings.missed_grace_seconds.clamp(1, 300);
    state.db.save_settings(&settings)?;
    state.wake_notify.notify_one();
    Ok(settings)
}
#[tauri::command]
pub fn upsert_sender(state: State<'_, AppState>, input: SenderInput) -> Result<SenderRecord> {
    if !valid_email(&input.email) { return Err("发件邮箱格式无效".into()); }
    let id = input.id.unwrap_or_else(id);
    let old = state.db.get_sender_by_id(&id)?;
    let host = input.smtp_host.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
    let username = input.smtp_username.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
    let password = input.smtp_password.filter(|p| !p.is_empty());
    if state.db.find_sender_by_email(&input.email)?.is_some_and(|s| s.id != id) {
        return Err("该发件邮箱已存在".into());
    }
    if let Some(old) = &old {
        if state.db.has_active_relay_tasks_for_sender(&old.id, &old.email)? &&
            (old.delivery_mode != input.delivery_mode || old.smtp_host != host || old.smtp_port != input.smtp_port ||
             old.smtp_security != input.smtp_security || old.smtp_username != username ||
             old.smtp_allow_invalid_tls != input.smtp_allow_invalid_tls || password.is_some()) {
            return Err("存在使用该发件人认证 SMTP 的待发送或发送中任务，修改 SMTP 服务器、账号、密码或投递模式前请先取消或等待任务完成".into());
        }
    }
    if input.delivery_mode == SenderDeliveryMode::SmtpRelay {
        if host.is_none() { return Err("请填写 SMTP 服务器".into()); }
        if !input.smtp_port.is_some_and(|p| p > 0) { return Err("请填写有效的 SMTP 端口".into()); }
        if username.is_none() { return Err("请填写 SMTP 用户名".into()); }
        if password.is_none() && !credentials::has_smtp_password(&id)? { return Err("请填写 SMTP 密码或授权码".into()); }
    }
    let new_password = if input.delivery_mode == SenderDeliveryMode::SmtpRelay { password } else { None };
    let old_password = if new_password.is_some() { credentials::get_smtp_password(&id)? } else { None };
    let has_smtp_password = if new_password.is_some() { true } else if input.delivery_mode == SenderDeliveryMode::SmtpRelay { credentials::has_smtp_password(&id)? } else { credentials::has_smtp_password(&id).unwrap_or(false) };
    if let Some(password) = &new_password { credentials::set_smtp_password(&id, password)?; }
    let now = scheduler::now_ms();
    let sender = SenderRecord { id, email: input.email, display_name: input.display_name, is_default: input.is_default, created_at: old.map_or(now, |s| s.created_at), updated_at: now, delivery_mode: input.delivery_mode, smtp_host: host, smtp_port: input.smtp_port, smtp_security: input.smtp_security, smtp_username: username, smtp_allow_invalid_tls: input.smtp_allow_invalid_tls, has_smtp_password };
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
    if state.db.get_sender_by_id(&id)?.is_none() { return Ok(()); }
    if let Some(sender) = state.db.delete_sender_if_no_active_relay(&id)? {
        if sender.has_smtp_password || sender.delivery_mode == SenderDeliveryMode::SmtpRelay {
            if let Err(error) = credentials::delete_smtp_password(&sender.id) {
                if let Err(restore) = state.db.upsert_sender(&sender) {
                    return Err(format!("{error}；恢复发件人失败: {restore}"));
                }
                return Err(error);
            }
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
    let recipient = RecipientRecord { id: id.clone(), email: input.email, label: input.label, direct_host: input.direct_host, direct_port: input.direct_port, allow_invalid_tls: input.allow_invalid_tls, imap_enabled: input.imap_enabled, imap_host: input.imap_host, imap_port: input.imap_port, imap_security: input.imap_security, imap_username: input.imap_username, has_imap_password: credentials::has_imap_password(&id)?, created_at: old.map_or(now, |r| r.created_at), updated_at: now };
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
    if input.host.trim().is_empty() { return Err("请填写 SMTP 服务器".into()); }
    if input.port == 0 { return Err("请填写有效的 SMTP 端口".into()); }
    if input.username.trim().is_empty() { return Err("请填写 SMTP 用户名".into()); }
    let password = match input.password.filter(|p| !p.is_empty()) {
        Some(password) => password,
        None => {
            let id = input.sender_id.as_deref().ok_or("发件人不存在，请直接输入密码测试")?;
            let sender = state.db.get_sender_by_id(id)?.ok_or("发件人不存在，请直接输入密码测试")?;
            if !sender.smtp_host.as_deref().is_some_and(|h| h.trim().eq_ignore_ascii_case(input.host.trim())) ||
                sender.smtp_port != Some(input.port) || sender.smtp_security != input.security ||
                !sender.smtp_username.as_deref().is_some_and(|u| u.trim() == input.username.trim()) ||
                sender.smtp_allow_invalid_tls != input.allow_invalid_tls {
                return Err("已修改 SMTP 主机、端口、加密方式或账号，请重新输入密码/授权码后再测试连接".into());
            }
            credentials::get_smtp_password(id)?.filter(|p| !p.is_empty()).ok_or("缺少 SMTP 密码或授权码")?
        },
    };
    Ok(smtp::test_sender_smtp(input.host.trim(), input.port, input.security, input.username.trim(), &password, input.allow_invalid_tls).await)
}
#[tauri::command]
pub async fn probe_smtp_connection(state: State<'_, AppState>, mut input: SmtpProbeInput) -> Result<SmtpProbeRecord> {
    if input.direct_host.is_none() && input.direct_port.is_none() {
        if let Some(r) = state.db.find_recipient_by_email(&input.target_email)? { input.direct_host = r.direct_host; input.direct_port = r.direct_port; input.allow_invalid_tls = Some(r.allow_invalid_tls); }
    }
    let probe = smtp::probe_smtp_connection(&input).await;
    state.db.insert_probe(&probe)?;
    state.events.probe_added(&probe);
    Ok(probe)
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
    let sender = state.db.find_sender_by_email(&input.sender_email)?;
    if let Some(sender) = &sender { validate_relay(sender)?; }
    let recipient = state.db.find_recipient_by_email(&input.recipient_email)?;
    let task = MailTask {
        id: id(), mode: input.mode, status: if at.is_some() { TaskStatus::Scheduled } else { TaskStatus::Sending },
        message_id: smtp::generate_message_id(&input.sender_email), sender_email: input.sender_email,
        sender_id: sender.as_ref().map(|s| s.id.clone()),
        delivery_mode: sender.as_ref().map_or(SenderDeliveryMode::DirectMx, |s| s.delivery_mode),
        smtp_host: sender.as_ref().and_then(|s| s.smtp_host.clone()),
        smtp_port: sender.as_ref().and_then(|s| s.smtp_port),
        smtp_security: sender.as_ref().map_or(SmtpSecurity::Ssl, |s| s.smtp_security),
        smtp_username: sender.as_ref().and_then(|s| s.smtp_username.clone()),
        smtp_allow_invalid_tls: sender.as_ref().is_some_and(|s| s.smtp_allow_invalid_tls),
        sender_display_name: sender.and_then(|s| s.display_name), recipient_email: input.recipient_email,
        recipient_label: recipient.as_ref().and_then(|r| r.label.clone()), direct_host: recipient.as_ref().and_then(|r| r.direct_host.clone()), direct_port: recipient.as_ref().and_then(|r| r.direct_port), allow_invalid_tls: recipient.as_ref().is_some_and(|r| r.allow_invalid_tls),
        subject: input.subject, body: input.body, timezone: input.timezone, scheduled_at: at, started_at: if at.is_none() { Some(now) } else { None }, smtp_accepted_at: None,
        imap_received_at: None, imap_folder: None, imap_status: ImapTrackStatus::NotConfigured, imap_reason: None,
        clock_jump_detected: false, clock_jump_note: None, failure_stage: None, failure_reason: None, smtp_transcript: vec![], created_at: now, updated_at: now,
    };
    state.db.insert_task(&task)?;
    state.events.task_updated(&task);
    state.wake_notify.notify_one();
    if at.is_none() { scheduler::spawn_delivery((*state).clone(), task.clone()); }
    Ok(task)
}
#[tauri::command]
pub fn update_mail_task(state: State<'_, AppState>, id: String, input: UpdateTaskInput) -> Result<MailTask> {
    check_emails(&input.sender_email, &input.recipient_email)?;
    if input.scheduled_at <= scheduler::now_ms() { return Err("预约时间必须晚于当前时间".into()); }
    if let Some(sender) = state.db.find_sender_by_email(&input.sender_email)? { validate_relay(&sender)?; }
    state.db.update_scheduled_task(&id, &input)?;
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
