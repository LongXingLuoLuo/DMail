use std::{sync::{Arc, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};
use tokio::sync::Notify;
use crate::{attachments::AttachmentStore, credentials, db::Database, imap::{self, ImapCredentials, ImapLookupOutcome}, models::*, smtp::{self, DeliveryOutcome, RelayAttachment, RelayMailRequest}, win32::{HighResTimerGuard, WakeLockManager}};

pub trait EventSink: Send + Sync + 'static {
    fn task_updated(&self, task: &MailTask);
    fn engine_updated(&self, status: &EngineStatus);
    fn notify(&self, title: &str, body: &str);
}

type SmtpPasswordLoader = dyn Fn(&str) -> Result<Option<String>, String> + Send + Sync;

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Database>,
    pub attachments: Arc<AttachmentStore>,
    pub wake_lock: Arc<WakeLockManager>,
    pub wake_notify: Arc<Notify>,
    pub force_exit_allowed: Arc<AtomicBool>,
    pub update_installing: Arc<AtomicBool>,
    pub events: Arc<dyn EventSink>,
    pub(crate) smtp_password_loader: Arc<SmtpPasswordLoader>,
}

pub fn now_ms() -> i64 { chrono::Utc::now().timestamp_millis() }

impl AppState {
    pub fn new(db: Arc<Database>, events: Arc<dyn EventSink>) -> Self {
        Self::with_smtp_password_loader(db, events, Arc::new(credentials::get_smtp_password))
    }
    pub fn with_smtp_password_loader(db: Arc<Database>, events: Arc<dyn EventSink>, smtp_password_loader: Arc<SmtpPasswordLoader>) -> Self {
        Self::with_attachments_and_loader(db, Arc::new(AttachmentStore::new(std::env::temp_dir().join(format!("dmail-attachments-{}", uuid::Uuid::new_v4())))), events, smtp_password_loader)
    }
    pub fn with_attachments(db: Arc<Database>, attachments: Arc<AttachmentStore>, events: Arc<dyn EventSink>) -> Self {
        Self::with_attachments_and_loader(db, attachments, events, Arc::new(credentials::get_smtp_password))
    }
    pub fn with_attachments_and_loader(db: Arc<Database>, attachments: Arc<AttachmentStore>, events: Arc<dyn EventSink>, smtp_password_loader: Arc<SmtpPasswordLoader>) -> Self {
        Self { db, attachments, events, smtp_password_loader, wake_lock: Arc::new(WakeLockManager::new()), wake_notify: Arc::new(Notify::new()), force_exit_allowed: Arc::new(AtomicBool::new(false)), update_installing: Arc::new(AtomicBool::new(false)) }
    }
    pub fn engine_status(&self) -> Result<EngineStatus, String> {
        let tasks = self.db.list_tasks()?;
        Ok(EngineStatus { ready: true, mode: "smtp_relay".into(), wake_lock_active: self.wake_lock.is_active(), scheduled_count: tasks.iter().filter(|t| t.status == TaskStatus::Scheduled).count() as i64, sending_count: tasks.iter().filter(|t| t.status == TaskStatus::Sending).count() as i64, last_checked_at: now_ms(), error_reason: None })
    }
    pub fn refresh_engine(&self) -> Result<EngineStatus, String> {
        let mut status = self.engine_status()?;
        let settings = self.db.get_settings()?;
        let should_hold_wake_lock = !self.update_installing.load(Ordering::SeqCst)
            && settings.wake_lock_enabled && (status.scheduled_count + status.sending_count > 0);
        self.wake_lock.set(should_hold_wake_lock)?;
        status.wake_lock_active = self.wake_lock.is_active();
        self.events.engine_updated(&status);
        Ok(status)
    }
    pub fn emit_task(&self, id: &str) {
        if let Ok(Some(task)) = self.db.get_task(id) { self.events.task_updated(&task); }
    }
    pub fn notify(&self, title: &str, body: &str) {
        if self.db.get_settings().is_ok_and(|s| s.desktop_notifications) { self.events.notify(title, body); }
    }
}

pub fn recipient_credentials(recipient: &RecipientRecord) -> Result<ImapCredentials, String> {
    let password = credentials::get_imap_password(&recipient.id)?.filter(|s| !s.is_empty()).ok_or("缺少 IMAP 密码")?;
    Ok(ImapCredentials { host: recipient.imap_host.clone().filter(|s| !s.trim().is_empty()).ok_or("缺少 IMAP 主机")?, port: recipient.imap_port.ok_or("缺少 IMAP 端口")?, security: recipient.imap_security, username: recipient.imap_username.clone().filter(|s| !s.trim().is_empty()).ok_or("缺少 IMAP 用户名")?, password })
}

pub fn save_imap_outcome(state: &AppState, id: &str, outcome: ImapLookupOutcome) -> Result<(), String> {
    let (status, received, folder, reason) = match outcome {
        ImapLookupOutcome::Found { received_at_ms, folder } => (ImapTrackStatus::Found, Some(received_at_ms), Some(folder), None),
        ImapLookupOutcome::NotFound { reason } => (ImapTrackStatus::NotFound, None, None, Some(reason)),
        ImapLookupOutcome::Error { reason } => (ImapTrackStatus::Error, None, None, Some(reason)),
    };
    state.db.update_task_imap_result(id, status, received, folder, reason)?;
    state.emit_task(id);
    Ok(())
}

pub fn spawn_delivery(state: AppState, task: MailTask) {
    spawn_delivery_with_preconnect(state, task, None);
}

fn spawn_delivery_with_preconnect(state: AppState, task: MailTask, preconnect: Option<tokio::task::JoinHandle<Option<smtp::PreconnectedSmtp>>>) {
    tokio::spawn(async move {
        let relay_task = task.clone();
        let db = state.db.clone();
        let load_password = state.smtp_password_loader.clone();
        let attachments_store = state.attachments.clone();
        let relay = tokio::task::spawn_blocking(move || -> Result<RelayMailRequest, (String, String)> {
            let attachments = relay_task.attachments.iter().map(|att| Ok(RelayAttachment {
                file_name: att.file_name.clone(), mime_type: att.mime_type.clone(), size_bytes: att.size_bytes,
                path: attachments_store.resolve_safe_path(&att.storage_key).map_err(|e| ("attachment".to_string(), e))?,
            })).collect::<Result<Vec<_>, (String, String)>>()?;
            let prepare = || -> Result<RelayMailRequest, String> {
            if relay_task.smtp_host.trim().is_empty() { return Err("缺少 SMTP 服务器".into()); }
            if relay_task.smtp_port == 0 { return Err("缺少有效的 SMTP 端口".into()); }
            if relay_task.smtp_username.trim().is_empty() { return Err("缺少 SMTP 用户名".into()); }
            let sender_id = match relay_task.sender_id {
                Some(id) => id,
                None => db.find_sender_by_email(&relay_task.sender_email)?.map(|s| s.id).ok_or("找不到对应的认证 SMTP 发件人")?,
            };
            let password = load_password(&sender_id)?.filter(|s| !s.is_empty()).ok_or("缺少 SMTP 密码或授权码")?;
            Ok(RelayMailRequest {
                sender_email: relay_task.sender_email, sender_display_name: relay_task.sender_display_name,
                recipient_email: relay_task.recipient_email, smtp_host: relay_task.smtp_host, smtp_port: relay_task.smtp_port,
                smtp_security: relay_task.smtp_security, smtp_username: relay_task.smtp_username, smtp_password: password,
                allow_invalid_tls: relay_task.smtp_allow_invalid_tls, subject: relay_task.subject,
                body: relay_task.body, message_id: relay_task.message_id, ehlo_domain: None, attachments,
            })
            };
            prepare().map_err(|e| ("auth".into(), e))
        }).await.unwrap_or_else(|e| Err(("auth".into(), format!("准备 SMTP 凭据失败: {e}"))));
        let preconnected = if let Some(handle) = preconnect {
            if handle.is_finished() { handle.await.ok().flatten() }
            else { handle.abort(); None }
        } else { None };
        let started_at = now_ms();
        let update_state = state.clone();
        let update_id = task.id.clone();
        let update = tokio::task::spawn_blocking(move || {
            if let Err(e) = update_state.db.record_started_at(&update_id, started_at) { eprintln!("记录发送时间失败: {e}"); }
            update_state.emit_task(&update_id);
            let _ = update_state.refresh_engine();
        });
        let outcome = match relay {
            Ok(req) => smtp::send_relay_mail_with_preconnected(&req, preconnected).await,
            Err((stage, err)) => DeliveryOutcome::Failed { failure_stage: stage, failure_reason: err, transcript: vec![] },
        };
        if let Err(e) = update.await { eprintln!("发送状态更新失败: {e}"); }
        let (status, accepted, stage, reason, transcript) = match outcome {
            DeliveryOutcome::Accepted { smtp_accepted_at, transcript } => (TaskStatus::Accepted, Some(smtp_accepted_at), None, None, transcript),
            DeliveryOutcome::Failed { failure_stage, failure_reason, transcript } => (TaskStatus::Failed, None, Some(failure_stage), Some(failure_reason), transcript),
            DeliveryOutcome::Uncertain { failure_stage, failure_reason, transcript } => (TaskStatus::Uncertain, None, Some(failure_stage), Some(failure_reason), transcript),
        };
        let mut poll = None;
        let (imap_status, imap_reason) = if status == TaskStatus::Accepted {
            match state.db.find_recipient_by_email(&task.recipient_email) {
                Ok(Some(recipient)) if recipient.imap_enabled => match recipient_credentials(&recipient) {
                    Ok(creds) => { poll = Some(creds); (ImapTrackStatus::Polling, None) },
                    Err(e) => (ImapTrackStatus::Error, Some(e)),
                },
                Ok(_) => (ImapTrackStatus::NotConfigured, Some("未启用 IMAP 实到时间追踪".into())),
                Err(e) => (ImapTrackStatus::Error, Some(e)),
            }
        } else { (ImapTrackStatus::NotConfigured, None) };
        if let Err(e) = state.db.finish_task_delivery(&task.id, status, accepted, stage, reason, transcript, imap_status, imap_reason) { eprintln!("保存投递结果失败: {e}"); return; }
        state.emit_task(&task.id);
        let _ = state.refresh_engine();
        state.wake_notify.notify_one();
        state.notify("DMail", match status { TaskStatus::Accepted => "邮件已投递", TaskStatus::Uncertain => "邮件投递结果待确认", _ => "邮件投递失败" });
        if let Some(creds) = poll {
            let outcome = imap::poll_message_with_schedule(creds, task.message_id, |_| {}).await;
            if let Err(e) = save_imap_outcome(&state, &task.id, outcome) { eprintln!("保存 IMAP 结果失败: {e}"); }
        }
    });
}

struct PreconnectSlot {
    task_id: String,
    scheduled_at: i64,
    updated_at: i64,
    handle: Option<tokio::task::JoinHandle<Option<smtp::PreconnectedSmtp>>>,
}
impl Drop for PreconnectSlot {
    fn drop(&mut self) { if let Some(handle) = &self.handle { handle.abort(); } }
}

pub async fn run_scheduler(state: AppState) {
    let mut clock_ref = (now_ms(), Instant::now());
    let mut high_res: Option<HighResTimerGuard> = None;
    let mut preconnect_slot: Option<PreconnectSlot> = None;
    loop {
        let wall_now = now_ms();
        if (wall_now.saturating_sub(clock_ref.0) - clock_ref.1.elapsed().as_millis().min(i64::MAX as u128) as i64).unsigned_abs() > 500 {
            match state.db.mark_scheduled_clock_jump("检测到系统时钟跳变") {
                Ok(tasks) => for task in tasks { state.events.task_updated(&task); },
                Err(e) => { eprintln!("持久化时钟跳变失败: {e}"); tokio::time::sleep(Duration::from_secs(1)).await; continue; }
            }
        }
        clock_ref = (wall_now, Instant::now());
        let notified = state.wake_notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        let tasks = match state.db.list_tasks() {
            Ok(tasks) => tasks,
            Err(e) => { eprintln!("调度器查询失败: {e}"); tokio::time::sleep(Duration::from_secs(1)).await; continue; }
        };
        if let Err(e) = state.refresh_engine() { eprintln!("更新引擎状态失败: {e}"); }
        let Some(task) = tasks.into_iter().filter(|t| t.status == TaskStatus::Scheduled && t.scheduled_at.is_some()).min_by_key(|t| t.scheduled_at) else {
            preconnect_slot = None;
            high_res = None;
            notified.await;
            continue;
        };
        let at = task.scheduled_at.unwrap();
        if preconnect_slot.as_ref().is_some_and(|slot| slot.task_id != task.id || slot.scheduled_at != at || slot.updated_at != task.updated_at) {
            preconnect_slot = None;
        }
        let remaining = at.saturating_sub(now_ms());
        if remaining <= 0 {
            high_res = None;
            let settings = match state.db.get_settings() { Ok(s) => s, Err(e) => { eprintln!("读取设置失败: {e}"); tokio::time::sleep(Duration::from_secs(1)).await; continue; } };
            if !settings.smtp_preconnect_enabled { preconnect_slot = None; }
            let now = now_ms();
            if now < at { continue; }
            if now.saturating_sub(at) > settings.missed_grace_seconds.saturating_mul(1000) {
                preconnect_slot = None;
                match state.db.mark_task_missed(&task.id, at, "超过触发宽限窗口", false, None) {
                    Ok(true) => { state.emit_task(&task.id); state.notify("DMail", "预约邮件已错过"); },
                    Err(e) => eprintln!("标记错过失败: {e}"), _ => (),
                }
            } else {
                match state.db.claim_task_snapshot(&task.id, at, now) {
                    Ok(Some(claimed)) => {
                        // Claim rewrites these fields, so compare the remaining snapshot fields.
                        let mut original = claimed.clone();
                        original.status = task.status;
                        original.started_at = task.started_at;
                        original.updated_at = task.updated_at;
                        let handle = if original == task { preconnect_slot.take().and_then(|mut slot| slot.handle.take()) } else { preconnect_slot = None; None };
                        spawn_delivery_with_preconnect(state.clone(), claimed, handle);
                    },
                    Err(e) => { preconnect_slot = None; eprintln!("抢占任务失败: {e}"); },
                    _ => { preconnect_slot = None; },
                }
            }
            continue;
        }
        let settings = match state.db.get_settings() { Ok(s) => s, Err(e) => { eprintln!("读取设置失败: {e}"); preconnect_slot = None; tokio::time::sleep(Duration::from_secs(1)).await; continue; } };
        let lead_ms = i64::from(settings.smtp_preconnect_lead_seconds.clamp(1, 10)) * 1000;
        if settings.smtp_preconnect_enabled {
            if remaining <= lead_ms && remaining > 150 && preconnect_slot.is_none() {
                let db=state.db.clone();
                let loader=state.smtp_password_loader.clone();
                let relay_task=task.clone();
                let handle=tokio::spawn(async move {
                    let prep_task=relay_task.clone();
                    let password=tokio::task::spawn_blocking(move || {
                        let sender_id=match prep_task.sender_id {
                            Some(id)=>id,
                            None=>db.find_sender_by_email(&prep_task.sender_email).ok().flatten()?.id,
                        };
                        loader(&sender_id).ok().flatten().filter(|p| !p.is_empty())
                    }).await.ok().flatten()?;
                    let ehlo=relay_task.sender_email.rsplit_once('@').map(|(_,d)| d).filter(|d| !d.is_empty()).unwrap_or("dmail.local");
                    smtp::preconnect_relay(&relay_task.smtp_host,relay_task.smtp_port,relay_task.smtp_security,&relay_task.smtp_username,&password,relay_task.smtp_allow_invalid_tls,ehlo).await.ok()
                });
                preconnect_slot=Some(PreconnectSlot { task_id:task.id.clone(), scheduled_at:at, updated_at:task.updated_at, handle:Some(handle) });
            }
        } else { preconnect_slot = None; }
        if remaining <= 2000 {
            if high_res.is_none() { high_res = HighResTimerGuard::new().ok(); }
        } else {
            high_res = None;
        }
        let wake_lead = if settings.smtp_preconnect_enabled { lead_ms.max(2000) } else { 2000 };
        let delay = if remaining > wake_lead { (remaining - wake_lead).min(10_000) }
            else if remaining > 2000 { (remaining - 2000).min(50) }
            else if remaining > 20 { (remaining / 2).min(50) } else { 1 };
        tokio::select! { _ = tokio::time::sleep(Duration::from_millis(delay as u64)) => (), _ = &mut notified => () }
        if state.force_exit_allowed.load(Ordering::SeqCst) { break; }
    }
}
