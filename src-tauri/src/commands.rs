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
    let old = input.id.as_ref().and_then(|id| state.db.list_senders().ok()?.into_iter().find(|s| &s.id == id));
    let now = scheduler::now_ms();
    let sender = SenderRecord { id: input.id.unwrap_or_else(id), email: input.email, display_name: input.display_name, is_default: input.is_default, created_at: old.map_or(now, |s| s.created_at), updated_at: now };
    state.db.upsert_sender(&sender)?;
    Ok(sender)
}
#[tauri::command]
pub fn delete_sender(state: State<'_, AppState>, id: String) -> Result<()> { state.db.delete_sender(&id) }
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
    let recipient = state.db.find_recipient_by_email(&input.recipient_email)?;
    let task = MailTask {
        id: id(), mode: input.mode, status: if at.is_some() { TaskStatus::Scheduled } else { TaskStatus::Sending },
        message_id: smtp::generate_message_id(&input.sender_email), sender_email: input.sender_email,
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
    state.db.update_scheduled_task(&id, &input)?;
    changed(&state, &id)
}
#[tauri::command]
pub fn cancel_mail_task(state: State<'_, AppState>, id: String) -> Result<MailTask> {
    state.db.cancel_scheduled_task(&id)?;
    changed(&state, &id)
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
pub fn confirm_force_exit(app: tauri::AppHandle, state: State<'_, AppState>) {
    state.force_exit_allowed.store(true, std::sync::atomic::Ordering::SeqCst);
    let _ = state.wake_lock.set(false);
    app.exit(0);
}
