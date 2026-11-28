use crate::models::*;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{de::DeserializeOwned, Serialize};
use std::{path::Path, sync::{Mutex, MutexGuard}};

type Result<T> = std::result::Result<T, String>;
const EDIT_ERROR: &str = "原预约已开始执行或状态已变更，无法修改";
const CANCEL_ERROR: &str = "原预约已开始执行或状态已变更，无法取消";
fn json<T: Serialize>(v: &T) -> Result<String> { serde_json::to_string(v).map_err(|e| e.to_string()) }
fn parse<T: DeserializeOwned>(v: String) -> Result<T> { serde_json::from_str(&v).map_err(|e| e.to_string()) }
fn now() -> i64 { chrono::Utc::now().timestamp_millis() }
fn sql<T>(v: rusqlite::Result<T>) -> Result<T> { v.map_err(|e| e.to_string()) }

pub struct Database { connection: Mutex<Connection> }
impl Database {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> { Self::init(sql(Connection::open(path))?) }
    pub fn open_read_only(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref();
        if !path.exists() { return Err(format!("数据库文件不存在：{}", path.display())); }
        let connection = sql(Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX))?;
        sql(connection.execute_batch("PRAGMA query_only=ON; PRAGMA busy_timeout=3000;"))?;
        Ok(Self { connection: Mutex::new(connection) })
    }
    pub fn open_in_memory() -> Result<Self> { Self::init(sql(Connection::open_in_memory())?) }
    fn init(connection: Connection) -> Result<Self> {
        sql(connection.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
             CREATE TABLE IF NOT EXISTS senders (id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE, data TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS recipients (id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE, data TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS mail_tasks (id TEXT PRIMARY KEY, status TEXT NOT NULL, scheduled_at INTEGER, smtp_accepted_at INTEGER, failure_stage TEXT, failure_reason TEXT, smtp_transcript_json TEXT NOT NULL, imap_status TEXT NOT NULL, imap_reason TEXT, data TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS app_settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS smtp_probe_history (id TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, data TEXT NOT NULL);"
        ))?;
        Ok(Self { connection: Mutex::new(connection) })
    }
    fn conn(&self) -> Result<MutexGuard<'_, Connection>> { self.connection.lock().map_err(|e| e.to_string()) }
    pub fn get_settings(&self) -> Result<AppSettings> {
        let c = self.conn()?;
        let value: Option<String> = sql(c.query_row("SELECT data FROM app_settings WHERE id=1", [], |r| r.get(0)).optional())?;
        value.map(parse).transpose().map(|v| v.unwrap_or_default())
    }
    pub fn save_settings(&self, settings: &AppSettings) -> Result<()> {
        sql(self.conn()?.execute("INSERT INTO app_settings(id,data) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET data=excluded.data", [json(settings)?]))?;
        Ok(())
    }
    fn list<T: DeserializeOwned>(&self, query: &str) -> Result<Vec<T>> {
        let c = self.conn()?;
        let mut stmt = sql(c.prepare(query))?;
        let rows = sql(stmt.query_map([], |row| row.get::<_, String>(0)))?;
        rows.map(|v| parse(sql(v)?)).collect()
    }
    pub fn list_senders(&self) -> Result<Vec<SenderRecord>> { self.list("SELECT data FROM senders ORDER BY rowid") }
    pub fn list_recipients(&self) -> Result<Vec<RecipientRecord>> { self.list("SELECT data FROM recipients ORDER BY rowid") }
    pub fn list_tasks(&self) -> Result<Vec<MailTask>> { self.list("SELECT data FROM mail_tasks ORDER BY rowid DESC") }
    pub fn list_probes(&self) -> Result<Vec<SmtpProbeRecord>> { self.list("SELECT data FROM smtp_probe_history ORDER BY checked_at DESC, rowid DESC") }
    fn get<T: DeserializeOwned>(&self, query: &str, key: &str) -> Result<Option<T>> {
        let c = self.conn()?;
        let data: Option<String> = sql(c.query_row(query, [key], |r| r.get(0)).optional())?;
        data.map(parse).transpose()
    }
    pub fn find_sender_by_email(&self, email: &str) -> Result<Option<SenderRecord>> { self.get("SELECT data FROM senders WHERE email=?1 COLLATE NOCASE", email) }
    pub fn get_sender_by_id(&self, id: &str) -> Result<Option<SenderRecord>> { self.get("SELECT data FROM senders WHERE id=?1", id) }
    pub fn has_active_relay_tasks_for_sender(&self, sender_id: &str, sender_email: &str) -> Result<bool> {
        let tasks: Vec<MailTask> = self.list("SELECT data FROM mail_tasks WHERE status IN ('scheduled', 'sending')")?;
        Ok(tasks.iter().any(|task| task.delivery_mode == SenderDeliveryMode::SmtpRelay &&
            (task.sender_id.as_deref() == Some(sender_id) || (task.sender_id.is_none() && task.sender_email.eq_ignore_ascii_case(sender_email)))))
    }
    pub fn find_recipient_by_email(&self, email: &str) -> Result<Option<RecipientRecord>> { self.get("SELECT data FROM recipients WHERE email=?1 COLLATE NOCASE", email) }
    pub fn get_recipient_by_id(&self, id: &str) -> Result<Option<RecipientRecord>> { self.get("SELECT data FROM recipients WHERE id=?1", id) }
    pub fn get_task(&self, id: &str) -> Result<Option<MailTask>> { self.get("SELECT data FROM mail_tasks WHERE id=?1", id) }
    pub fn delete_terminal_task(&self, id: &str) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let deleted = sql(tx.execute("DELETE FROM mail_tasks WHERE id=?1 AND status IN ('accepted','missed','uncertain','failed','cancelled')", [id]))?;
        if deleted == 0 {
            let status: Option<String> = sql(tx.query_row("SELECT status FROM mail_tasks WHERE id=?1", [id], |r| r.get(0)).optional())?;
            return Err(if status.is_some() {
                "待发送或发送中的任务无法直接删除，请先取消预约"
            } else {
                "该邮件记录不存在或已被删除"
            }.into());
        }
        sql(tx.commit())
    }
    pub fn upsert_sender(&self, sender: &SenderRecord) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        if sender.is_default { clear_default(&tx)?; }
        sql(tx.execute("INSERT INTO senders(id,email,data) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET email=excluded.email,data=excluded.data", params![sender.id, sender.email, json(sender)?]))?;
        sql(tx.commit())
    }
    pub fn set_default_sender(&self, id: &str) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let data: Option<String> = sql(tx.query_row("SELECT data FROM senders WHERE id=?1", [id], |r| r.get(0)).optional())?;
        let mut sender: SenderRecord = parse(data.ok_or("发件人不存在")?)?;
        clear_default(&tx)?;
        sender.is_default = true;
        sql(tx.execute("UPDATE senders SET data=?1 WHERE id=?2", params![json(&sender)?, id]))?;
        sql(tx.commit())
    }
    pub fn delete_sender(&self, id: &str) -> Result<()> { sql(self.conn()?.execute("DELETE FROM senders WHERE id=?1", [id]))?; Ok(()) }
    pub fn delete_sender_if_no_active_relay(&self, id: &str) -> Result<Option<SenderRecord>> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let data: Option<String> = sql(tx.query_row("SELECT data FROM senders WHERE id=?1", [id], |r| r.get(0)).optional())?;
        let Some(data) = data else { return Ok(None); };
        let sender: SenderRecord = parse(data)?;
        {
            let mut stmt = sql(tx.prepare("SELECT data FROM mail_tasks WHERE status IN ('scheduled', 'sending')"))?;
            let rows = sql(stmt.query_map([], |r| r.get::<_, String>(0)))?;
            for row in rows {
                let task: MailTask = parse(sql(row)?)?;
                if task.delivery_mode == SenderDeliveryMode::SmtpRelay &&
                    (task.sender_id.as_deref() == Some(id) || (task.sender_id.is_none() && task.sender_email.eq_ignore_ascii_case(&sender.email))) {
                    return Err("存在使用该发件人认证 SMTP 的待发送或发送中任务，请先取消或修改预约后再删除".into());
                }
            }
        }
        sql(tx.execute("DELETE FROM senders WHERE id=?1", [id]))?;
        sql(tx.commit())?;
        Ok(Some(sender))
    }
    pub fn upsert_recipient(&self, recipient: &RecipientRecord) -> Result<()> {
        sql(self.conn()?.execute("INSERT INTO recipients(id,email,data) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET email=excluded.email,data=excluded.data", params![recipient.id, recipient.email, json(recipient)?]))?;
        Ok(())
    }
    pub fn delete_recipient(&self, id: &str) -> Result<()> { sql(self.conn()?.execute("DELETE FROM recipients WHERE id=?1", [id]))?; Ok(()) }
    pub fn insert_task(&self, task: &MailTask) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        if task.delivery_mode == SenderDeliveryMode::SmtpRelay {
            if let Some(id) = &task.sender_id {
                let exists: bool = sql(tx.query_row("SELECT EXISTS(SELECT 1 FROM senders WHERE id=?1)", [id], |r| r.get(0)))?;
                if !exists { return Err("发件人不存在，无法创建 SMTP 任务".into()); }
            }
        }
        sql(tx.execute("INSERT INTO mail_tasks(id,status,scheduled_at,smtp_accepted_at,failure_stage,failure_reason,smtp_transcript_json,imap_status,imap_reason,data) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)", params![task.id, status(task.status)?, task.scheduled_at, task.smtp_accepted_at, task.failure_stage, task.failure_reason, json(&task.smtp_transcript)?, imap(task.imap_status)?, task.imap_reason, json(task)?]))?;
        sql(tx.commit())
    }
    pub fn update_scheduled_task(&self, id: &str, input: &UpdateTaskInput) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let data: Option<String> = sql(tx.query_row("SELECT data FROM mail_tasks WHERE id=?1 AND status='scheduled'", [id], |r| r.get(0)).optional())?;
        let mut task: MailTask = parse(data.ok_or(EDIT_ERROR)?)?;
        if !task.sender_email.eq_ignore_ascii_case(&input.sender_email) {
        let value: Option<String> = sql(tx.query_row("SELECT data FROM senders WHERE email=?1 COLLATE NOCASE", [&input.sender_email], |r| r.get(0)).optional())?;
        if let Some(sender) = value.map(parse::<SenderRecord>).transpose()? {
            task.sender_id = Some(sender.id);
            task.sender_display_name = sender.display_name;
            task.delivery_mode = sender.delivery_mode;
            task.smtp_host = sender.smtp_host;
            task.smtp_port = sender.smtp_port;
            task.smtp_security = sender.smtp_security;
            task.smtp_username = sender.smtp_username;
            task.smtp_allow_invalid_tls = sender.smtp_allow_invalid_tls;
        } else {
            task.sender_id = None;
            task.sender_display_name = None;
            task.delivery_mode = SenderDeliveryMode::DirectMx;
            task.smtp_host = None;
            task.smtp_port = None;
            task.smtp_security = SmtpSecurity::Ssl;
            task.smtp_username = None;
            task.smtp_allow_invalid_tls = false;
        }
        }
        if task.recipient_email != input.recipient_email {
            let value: Option<String> = sql(tx.query_row("SELECT data FROM recipients WHERE email=?1 COLLATE NOCASE", [&input.recipient_email], |r| r.get(0)).optional())?;
            let recipient = value.map(parse::<RecipientRecord>).transpose()?;
            task.recipient_label = recipient.as_ref().and_then(|r| r.label.clone());
            task.direct_host = recipient.as_ref().and_then(|r| r.direct_host.clone());
            task.direct_port = recipient.as_ref().and_then(|r| r.direct_port);
            task.allow_invalid_tls = recipient.as_ref().is_some_and(|r| r.allow_invalid_tls);
        }
        task.sender_email = input.sender_email.clone();
        task.recipient_email = input.recipient_email.clone();
        task.subject = input.subject.clone();
        task.body = input.body.clone();
        task.timezone = input.timezone.clone();
        task.scheduled_at = Some(input.scheduled_at);
        task.updated_at = now();
        let changed = sql(tx.execute("UPDATE mail_tasks SET scheduled_at=?1,data=?2 WHERE id=?3 AND status='scheduled'", params![task.scheduled_at, json(&task)?, id]))?;
        if changed == 0 { return Err(EDIT_ERROR.into()); }
        sql(tx.commit())
    }
    pub fn cancel_scheduled_task(&self, id: &str) -> Result<()> {
        if self.mutate_task(id, Some("scheduled"), |t| t.status = TaskStatus::Cancelled)? { Ok(()) } else { Err(CANCEL_ERROR.into()) }
    }
    pub fn claim_task_for_sending(&self, id: &str, expected_scheduled_at: i64, started_at: i64, clock_jump_detected: bool, clock_jump_note: Option<String>) -> Result<bool> {
        self.mutate_task_at(id, Some("scheduled"), Some(expected_scheduled_at), |t| {
            t.status = TaskStatus::Sending; t.started_at = Some(started_at);
            if clock_jump_detected { t.clock_jump_detected = true; t.clock_jump_note = clock_jump_note; }
        })
    }
    pub fn claim_task_snapshot(&self, id: &str, expected_scheduled_at: i64, started_at: i64) -> Result<Option<MailTask>> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let data: Option<String> = sql(tx.query_row("SELECT data FROM mail_tasks WHERE id=?1 AND status='scheduled' AND scheduled_at=?2", params![id, expected_scheduled_at], |r| r.get(0)).optional())?;
        let Some(data) = data else { return Ok(None); };
        let mut task: MailTask = parse(data)?;
        task.status = TaskStatus::Sending;
        task.started_at = Some(started_at);
        task.updated_at = now();
        sql(tx.execute("UPDATE mail_tasks SET status='sending',data=?1 WHERE id=?2 AND status='scheduled' AND scheduled_at=?3", params![json(&task)?, id, expected_scheduled_at]))?;
        sql(tx.commit())?;
        Ok(Some(task))
    }
    pub fn mark_task_missed(&self, id: &str, expected_scheduled_at: i64, reason: &str, clock_jump_detected: bool, clock_jump_note: Option<String>) -> Result<bool> {
        self.mutate_task_at(id, Some("scheduled"), Some(expected_scheduled_at), |t| {
            t.status = TaskStatus::Missed; t.failure_reason = Some(reason.into());
            if clock_jump_detected { t.clock_jump_detected = true; t.clock_jump_note = clock_jump_note; }
        })
    }
    pub fn record_started_at(&self, id: &str, started_at: i64) -> Result<()> {
        if self.mutate_task(id, Some("sending"), |t| t.started_at = Some(started_at))? { Ok(()) } else { Err("任务不存在或不处于发送状态".into()) }
    }
    pub fn mark_scheduled_clock_jump(&self, note: &str) -> Result<Vec<MailTask>> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let mut stmt = sql(tx.prepare("SELECT data FROM mail_tasks WHERE status='scheduled'"))?;
        let rows = sql(stmt.query_map([], |r| r.get::<_, String>(0)))?;
        let mut tasks: Vec<MailTask> = rows.map(|v| parse(sql(v)?)).collect::<Result<_>>()?;
        drop(stmt);
        for task in &mut tasks {
            task.clock_jump_detected = true;
            task.clock_jump_note = Some(note.to_string());
            task.updated_at = now();
            sql(tx.execute("UPDATE mail_tasks SET data=?1 WHERE id=?2 AND status='scheduled'", params![json(task)?, task.id]))?;
        }
        sql(tx.commit())?;
        Ok(tasks)
    }
    pub fn finish_task_delivery(&self, id: &str, status: TaskStatus, smtp_accepted_at: Option<i64>, failure_stage: Option<String>, failure_reason: Option<String>, transcript: Vec<SmtpTranscriptEntry>, imap_status: ImapTrackStatus, imap_reason: Option<String>) -> Result<()> {
        if !matches!(status, TaskStatus::Accepted | TaskStatus::Failed | TaskStatus::Uncertain) { return Err("无效的投递终态".into()); }
        let changed = self.mutate_task(id, Some("sending"), |t| {
            t.status = status; t.smtp_accepted_at = smtp_accepted_at; t.failure_stage = failure_stage;
            t.failure_reason = failure_reason; t.smtp_transcript = transcript; t.imap_status = imap_status; t.imap_reason = imap_reason;
        })?;
        if changed { Ok(()) } else { Err("任务不存在或不处于发送状态".into()) }
    }
    pub fn update_task_imap_result(&self, id: &str, imap_status: ImapTrackStatus, received_at: Option<i64>, folder: Option<String>, reason: Option<String>) -> Result<()> {
        if self.mutate_task(id, None, |t| { t.imap_status = imap_status; t.imap_received_at = received_at; t.imap_folder = folder; t.imap_reason = reason; })? { Ok(()) } else { Err("任务不存在".into()) }
    }
    fn mutate_task(&self, id: &str, expected: Option<&str>, update: impl FnOnce(&mut MailTask)) -> Result<bool> {
        self.mutate_task_at(id, expected, None, update)
    }
    fn mutate_task_at(&self, id: &str, expected: Option<&str>, expected_at: Option<i64>, update: impl FnOnce(&mut MailTask)) -> Result<bool> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let data: Option<String> = sql(tx.query_row("SELECT data FROM mail_tasks WHERE id=?1 AND (?2 IS NULL OR status=?2) AND (?3 IS NULL OR scheduled_at=?3)", params![id, expected, expected_at], |r| r.get(0)).optional())?;
        let Some(data) = data else { return Ok(false); };
        let mut task: MailTask = parse(data)?;
        update(&mut task);
        task.updated_at = now();
        let changed = sql(tx.execute("UPDATE mail_tasks SET status=?1,scheduled_at=?2,smtp_accepted_at=?3,failure_stage=?4,failure_reason=?5,smtp_transcript_json=?6,imap_status=?7,imap_reason=?8,data=?9 WHERE id=?10 AND (?11 IS NULL OR status=?11) AND (?12 IS NULL OR scheduled_at=?12)", params![status(task.status)?, task.scheduled_at, task.smtp_accepted_at, task.failure_stage, task.failure_reason, json(&task.smtp_transcript)?, imap(task.imap_status)?, task.imap_reason, json(&task)?, id, expected, expected_at]))? != 0;
        sql(tx.commit())?;
        Ok(changed)
    }
    pub fn recover_on_startup(&self, now_ms: i64, missed_grace_seconds: i64) -> Result<(Vec<MailTask>, Vec<MailTask>)> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let mut stmt = sql(tx.prepare("SELECT data FROM mail_tasks"))?;
        let rows = sql(stmt.query_map([], |r| r.get::<_, String>(0)))?;
        let tasks: Vec<MailTask> = rows.map(|v| parse(sql(v)?)).collect::<Result<_>>()?;
        drop(stmt);
        let cutoff = now_ms.saturating_sub(missed_grace_seconds.max(0).saturating_mul(1000));
        let mut pending = Vec::new();
        let mut recovered = Vec::new();
        for mut task in tasks {
            let mut changed = false;
            if task.status == TaskStatus::Sending {
                task.status = TaskStatus::Uncertain;
                task.failure_reason = Some("应用在提交过程中异常退出，无法确认收件服务器是否已接受，不自动重发".into());
                changed = true;
            } else if task.status == TaskStatus::Scheduled && task.scheduled_at.is_some_and(|at| at < cutoff) {
                task.status = TaskStatus::Missed;
                task.failure_reason = Some("重启恢复时已超过触发宽限窗口，默认不自动补发".into());
                changed = true;
            }
            if task.imap_status == ImapTrackStatus::Polling {
                task.imap_status = ImapTrackStatus::NotFound;
                task.imap_reason = Some("应用重启中断了自动轮询，可手动重查".into());
                changed = true;
            }
            if changed {
                task.updated_at = now_ms;
                sql(tx.execute("UPDATE mail_tasks SET status=?1,failure_reason=?2,imap_status=?3,imap_reason=?4,data=?5 WHERE id=?6", params![status(task.status)?, task.failure_reason, imap(task.imap_status)?, task.imap_reason, json(&task)?, task.id]))?;
                recovered.push(task.clone());
            }
            if task.status == TaskStatus::Scheduled { pending.push(task); }
        }
        sql(tx.commit())?;
        Ok((pending, recovered))
    }
    pub fn insert_probe(&self, probe: &SmtpProbeRecord) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        sql(tx.execute("INSERT INTO smtp_probe_history(id,checked_at,data) VALUES(?1,?2,?3)", params![probe.id, probe.checked_at, json(probe)?]))?;
        sql(tx.execute("DELETE FROM smtp_probe_history WHERE id NOT IN (SELECT id FROM smtp_probe_history ORDER BY checked_at DESC, rowid DESC LIMIT 20)", []))?;
        sql(tx.commit())
    }
}
fn status(value: TaskStatus) -> Result<String> { parse(json(&value)?) }
fn imap(value: ImapTrackStatus) -> Result<String> { parse(json(&value)?) }
fn clear_default(tx: &Transaction<'_>) -> Result<()> {
    let mut stmt = sql(tx.prepare("SELECT id,data FROM senders"))?;
    let rows = sql(stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))))?;
    let entries = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
    drop(stmt);
    for (id, data) in entries {
        let mut sender: SenderRecord = parse(data)?;
        if sender.is_default {
            sender.is_default = false;
            sql(tx.execute("UPDATE senders SET data=?1 WHERE id=?2", params![json(&sender)?, id]))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn read_only_database_never_creates_or_writes() {
        let path = std::env::temp_dir().join(format!("dmail-readonly-{}.sqlite3", uuid::Uuid::new_v4()));
        assert!(Database::open_read_only(&path).is_err());
        assert!(!path.exists());
        let recipient = RecipientRecord { id: "r".into(), email: "r@example.org".into(), label: None, direct_host: None, direct_port: None, allow_invalid_tls: false, imap_enabled: false, imap_host: None, imap_port: None, imap_security: ImapSecurity::Ssl, imap_username: None, has_imap_password: false, created_at: 1, updated_at: 1 };
        {
            let db = Database::open(&path).unwrap();
            db.upsert_recipient(&recipient).unwrap();
            db.insert_task(&task("t", TaskStatus::Scheduled, Some(100))).unwrap();
        }
        {
            let db = Database::open_read_only(&path).unwrap();
            assert_eq!(db.list_recipients().unwrap(), vec![recipient.clone()]);
            assert_eq!(db.list_tasks().unwrap().len(), 1);
            assert!(db.upsert_recipient(&recipient).is_err());
        }
        std::fs::remove_file(&path).unwrap();
        for suffix in ["-wal", "-shm"] {
            let mut sidecar = path.as_os_str().to_os_string(); sidecar.push(suffix);
            let _ = std::fs::remove_file(sidecar);
        }
    }
    fn sender(id: &str, email: &str) -> SenderRecord {
        SenderRecord { id: id.into(), email: email.into(), display_name: None, is_default: false, created_at: 1, updated_at: 1,
            delivery_mode: SenderDeliveryMode::DirectMx, smtp_host: None, smtp_port: None, smtp_security: SmtpSecurity::Ssl,
            smtp_username: None, smtp_allow_invalid_tls: false, has_smtp_password: false }
    }
    fn task(id: &str, status: TaskStatus, at: Option<i64>) -> MailTask {
        MailTask {
            id: id.into(), mode: TaskMode::Scheduled, status, sender_email: "sender@example.com".into(),
            sender_id: None, delivery_mode: SenderDeliveryMode::DirectMx, smtp_host: None, smtp_port: None, smtp_security: SmtpSecurity::Ssl, smtp_username: None, smtp_allow_invalid_tls: false,
            sender_display_name: Some("Original".into()), recipient_email: "recipient@example.com".into(),
            recipient_label: None, direct_host: Some("mx.example.com".into()), direct_port: Some(25),
            allow_invalid_tls: false, subject: "subject".into(), body: "body".into(), message_id: "<id@example.com>".into(),
            timezone: "UTC".into(), scheduled_at: at, started_at: None, smtp_accepted_at: None,
            imap_received_at: None, imap_folder: None, imap_status: ImapTrackStatus::NotConfigured,
            imap_reason: None, clock_jump_detected: false, clock_jump_note: None, failure_stage: None,
            failure_reason: None, smtp_transcript: vec![], created_at: 1, updated_at: 1,
        }
    }
    #[test]
    fn delete_terminal_tasks_only() {
        let db = Database::open_in_memory().unwrap();
        for (id, status) in [
            ("accepted", TaskStatus::Accepted),
            ("failed", TaskStatus::Failed),
            ("missed", TaskStatus::Missed),
            ("uncertain", TaskStatus::Uncertain),
            ("cancelled", TaskStatus::Cancelled),
        ] {
            db.insert_task(&task(id, status, Some(100))).unwrap();
            db.delete_terminal_task(id).unwrap();
            assert!(db.get_task(id).unwrap().is_none());
        }
        for (id, status) in [("scheduled", TaskStatus::Scheduled), ("sending", TaskStatus::Sending)] {
            let original = task(id, status, Some(100));
            db.insert_task(&original).unwrap();
            assert_eq!(db.delete_terminal_task(id).unwrap_err(), "待发送或发送中的任务无法直接删除，请先取消预约");
            assert_eq!(db.get_task(id).unwrap(), Some(original));
        }
        assert_eq!(db.delete_terminal_task("missing").unwrap_err(), "该邮件记录不存在或已被删除");
    }
    #[test]
    fn crud_and_snapshots() {
        let db = Database::open_in_memory().unwrap();
        assert_eq!(db.get_settings().unwrap(), AppSettings::default());
        let settings = AppSettings { close_to_tray: false, ..AppSettings::default() };
        db.save_settings(&settings).unwrap();
        assert_eq!(db.get_settings().unwrap(), settings);
        let mut sender = SenderRecord { id: "s".into(), email: "sender@example.com".into(), display_name: Some("Original".into()), is_default: true, created_at: 1, updated_at: 1, delivery_mode: SenderDeliveryMode::DirectMx, smtp_host: None, smtp_port: None, smtp_security: SmtpSecurity::Ssl, smtp_username: None, smtp_allow_invalid_tls: false, has_smtp_password: false };
        db.upsert_sender(&sender).unwrap();
        let recipient = RecipientRecord { id: "r".into(), email: "recipient@example.com".into(), label: None, direct_host: Some("mx.example.com".into()), direct_port: Some(25), allow_invalid_tls: false, imap_enabled: false, imap_host: None, imap_port: None, imap_security: ImapSecurity::Ssl, imap_username: None, has_imap_password: false, created_at: 1, updated_at: 1 };
        db.upsert_recipient(&recipient).unwrap();
        let snapshot = task("t", TaskStatus::Scheduled, Some(100));
        db.insert_task(&snapshot).unwrap();
        sender.display_name = Some("Changed".into());
        db.upsert_sender(&sender).unwrap();
        db.delete_recipient("r").unwrap();
        assert_eq!(db.get_task("t").unwrap().unwrap(), snapshot);
        assert_eq!(db.find_sender_by_email("SENDER@example.com").unwrap(), Some(sender));
        assert!(db.find_recipient_by_email("recipient@example.com").unwrap().is_none());
        db.delete_sender("s").unwrap();
        assert!(db.list_senders().unwrap().is_empty());
    }
    #[test]
    fn edit_refreshes_only_changed_addresses() {
        let db = Database::open_in_memory().unwrap();
        db.insert_task(&task("t", TaskStatus::Scheduled, Some(100))).unwrap();
        db.upsert_sender(&SenderRecord { id: "s".into(), email: "new@example.com".into(), display_name: Some("New".into()), is_default: false, created_at: 1, updated_at: 1, delivery_mode: SenderDeliveryMode::DirectMx, smtp_host: None, smtp_port: None, smtp_security: SmtpSecurity::Ssl, smtp_username: None, smtp_allow_invalid_tls: false, has_smtp_password: false }).unwrap();
        db.upsert_recipient(&RecipientRecord { id: "r".into(), email: "new-recipient@example.com".into(), label: Some("New recipient".into()), direct_host: Some("new.mx".into()), direct_port: Some(2525), allow_invalid_tls: true, imap_enabled: false, imap_host: None, imap_port: None, imap_security: ImapSecurity::Ssl, imap_username: None, has_imap_password: false, created_at: 1, updated_at: 1 }).unwrap();
        let mut input = UpdateTaskInput { sender_email: "sender@example.com".into(), recipient_email: "recipient@example.com".into(), subject: "x".into(), body: "x".into(), timezone: "UTC".into(), scheduled_at: 200 };
        db.update_scheduled_task("t", &input).unwrap();
        let same = db.get_task("t").unwrap().unwrap();
        assert_eq!(same.sender_display_name.as_deref(), Some("Original"));
        assert_eq!(same.direct_host.as_deref(), Some("mx.example.com"));
        input.sender_email = "new@example.com".into(); input.recipient_email = "new-recipient@example.com".into();
        db.update_scheduled_task("t", &input).unwrap();
        let changed = db.get_task("t").unwrap().unwrap();
        assert_eq!(changed.sender_display_name.as_deref(), Some("New"));
        assert_eq!(changed.recipient_label.as_deref(), Some("New recipient"));
        assert_eq!(changed.direct_host.as_deref(), Some("new.mx"));
        assert_eq!(changed.direct_port, Some(2525)); assert!(changed.allow_invalid_tls);
        input.sender_email = "missing@example.com".into(); input.recipient_email = "missing@example.com".into();
        db.update_scheduled_task("t", &input).unwrap();
        let cleared = db.get_task("t").unwrap().unwrap();
        assert!(cleared.sender_display_name.is_none() && cleared.recipient_label.is_none() && cleared.direct_host.is_none() && cleared.direct_port.is_none() && !cleared.allow_invalid_tls);
    }
    #[test]
    fn clock_jump_survives_edit_and_claim() {
        let db = Database::open_in_memory().unwrap();
        db.insert_task(&task("a", TaskStatus::Scheduled, Some(100))).unwrap();
        db.insert_task(&task("b", TaskStatus::Scheduled, Some(200))).unwrap();
        assert_eq!(db.mark_scheduled_clock_jump("jump").unwrap().len(), 2);
        let edit = UpdateTaskInput { sender_email: "a".into(), recipient_email: "b".into(), subject: "c".into(), body: "d".into(), timezone: "UTC".into(), scheduled_at: 300 };
        db.update_scheduled_task("a", &edit).unwrap();
        let claimed = db.claim_task_snapshot("a", 300, 300).unwrap().unwrap();
        assert!(claimed.clock_jump_detected);
        assert_eq!(claimed.clock_jump_note.as_deref(), Some("jump"));
        assert!(db.get_task("b").unwrap().unwrap().clock_jump_detected);
    }
    #[test]
    fn optional_fields_are_omitted_and_round_trip() {
        let task = task("t", TaskStatus::Scheduled, Some(100));
        let value = serde_json::to_value(&task).unwrap();
        assert!(value.get("startedAt").is_none());
        assert!(value.get("failureReason").is_none());
        assert_eq!(serde_json::from_value::<MailTask>(value).unwrap(), task);
    }
    #[test]
    fn legacy_sender_and_task_default_relay_fields() {
        let sender: SenderRecord = serde_json::from_value(serde_json::json!({
            "id": "s", "email": "sender@example.com", "isDefault": false,
            "createdAt": 1, "updatedAt": 1
        })).unwrap();
        assert_eq!(sender.delivery_mode, SenderDeliveryMode::DirectMx);
        assert_eq!(sender.smtp_security, SmtpSecurity::Ssl);
        assert!(!sender.has_smtp_password);
        let mut value = serde_json::to_value(task("legacy", TaskStatus::Scheduled, Some(100))).unwrap();
        let object = value.as_object_mut().unwrap();
        for field in ["senderId", "deliveryMode", "smtpHost", "smtpPort", "smtpSecurity", "smtpUsername", "smtpAllowInvalidTls"] {
            object.remove(field);
        }
        let legacy: MailTask = serde_json::from_value(value).unwrap();
        assert_eq!(legacy.delivery_mode, SenderDeliveryMode::DirectMx);
        assert_eq!(legacy.smtp_security, SmtpSecurity::Ssl);
    }
    #[test]
    fn delete_sender_atomically_checks_active_relay_tasks() {
        let db = Database::open_in_memory().unwrap();
        let record = sender("s", "sender@example.com");
        db.upsert_sender(&record).unwrap();
        let mut entry = task("t", TaskStatus::Scheduled, Some(100));
        entry.delivery_mode = SenderDeliveryMode::SmtpRelay;
        entry.sender_id = Some("s".into());
        db.insert_task(&entry).unwrap();
        assert!(db.delete_sender_if_no_active_relay("s").is_err());
        assert_eq!(db.get_sender_by_id("s").unwrap(), Some(record.clone()));
        db.cancel_scheduled_task("t").unwrap();
        assert_eq!(db.delete_sender_if_no_active_relay("s").unwrap(), Some(record));
        assert_eq!(db.delete_sender_if_no_active_relay("s").unwrap(), None);
    }
    #[test]
    fn edit_preserves_sender_snapshot_when_email_unchanged() {
        let db = Database::open_in_memory().unwrap();
        db.upsert_sender(&sender("s", "sender@example.com")).unwrap();
        let mut entry = task("t", TaskStatus::Scheduled, Some(100));
        entry.sender_id = Some("s".into());
        entry.delivery_mode = SenderDeliveryMode::SmtpRelay;
        entry.smtp_host = Some("old.example".into());
        db.insert_task(&entry).unwrap();
        let edit = UpdateTaskInput { sender_email: "SENDER@example.com".into(), recipient_email: entry.recipient_email.clone(), subject: "x".into(), body: "x".into(), timezone: "UTC".into(), scheduled_at: 200 };
        db.update_scheduled_task("t", &edit).unwrap();
        let updated = db.get_task("t").unwrap().unwrap();
        assert_eq!(updated.delivery_mode, SenderDeliveryMode::SmtpRelay);
        assert_eq!(updated.smtp_host.as_deref(), Some("old.example"));
        assert_eq!(updated.sender_id.as_deref(), Some("s"));
    }
    #[test]
    fn active_relay_sender_tasks_match_id_or_legacy_email() {
        for status in [TaskStatus::Scheduled, TaskStatus::Sending, TaskStatus::Accepted, TaskStatus::Cancelled] {
            for mode in [SenderDeliveryMode::SmtpRelay, SenderDeliveryMode::DirectMx] {
                for sender_id in [Some("s"), None, Some("other")] {
                    let db = Database::open_in_memory().unwrap();
                    if let Some(id) = sender_id { db.upsert_sender(&sender(id, "sender@example.com")).unwrap(); }
                    let mut entry = task("t", status, Some(100));
                    entry.delivery_mode = mode;
                    entry.sender_id = sender_id.map(str::to_owned);
                    db.insert_task(&entry).unwrap();
                    let expected = matches!(status, TaskStatus::Scheduled | TaskStatus::Sending)
                        && mode == SenderDeliveryMode::SmtpRelay && sender_id != Some("other");
                    assert_eq!(db.has_active_relay_tasks_for_sender("s", "SENDER@example.com").unwrap(), expected);
                }
            }
        }
    }
    #[test]
    fn concurrent_claim_is_unique_and_edit_rejected() {
        let db = Arc::new(Database::open_in_memory().unwrap());
        db.insert_task(&task("t", TaskStatus::Scheduled, Some(100))).unwrap();
        let handles: Vec<_> = (0..8).map(|_| {
            let db = db.clone();
            std::thread::spawn(move || db.claim_task_for_sending("t", 100, 100, false, None).unwrap())
        }).collect();
        assert_eq!(handles.into_iter().map(|h| h.join().unwrap()).filter(|won| *won).count(), 1);
        let edit = UpdateTaskInput { sender_email: "a".into(), recipient_email: "b".into(), subject: "c".into(), body: "d".into(), timezone: "UTC".into(), scheduled_at: 200 };
        assert_eq!(db.update_scheduled_task("t", &edit).unwrap_err(), EDIT_ERROR);
        assert_eq!(db.cancel_scheduled_task("t").unwrap_err(), CANCEL_ERROR);
    }
    #[test]
    fn changed_schedule_cannot_be_claimed_or_missed_using_stale_time() {
        let db = Database::open_in_memory().unwrap();
        db.insert_task(&task("t", TaskStatus::Scheduled, Some(100))).unwrap();
        let edit = UpdateTaskInput { sender_email: "a".into(), recipient_email: "b".into(), subject: "c".into(), body: "d".into(), timezone: "UTC".into(), scheduled_at: 200 };
        db.update_scheduled_task("t", &edit).unwrap();
        assert!(!db.claim_task_for_sending("t", 100, 100, false, None).unwrap());
        assert!(!db.mark_task_missed("t", 100, "late", false, None).unwrap());
        assert_eq!(db.get_task("t").unwrap().unwrap().scheduled_at, Some(200));
    }
    #[test]
    fn recovery_handles_all_three_states() {
        let db = Database::open_in_memory().unwrap();
        let sending = task("sending", TaskStatus::Sending, Some(100));
        let missed = task("missed", TaskStatus::Scheduled, Some(4999));
        let mut polling = task("polling", TaskStatus::Accepted, None);
        polling.imap_status = ImapTrackStatus::Polling;
        let pending = task("pending", TaskStatus::Scheduled, Some(5000));
        for t in [&sending, &missed, &polling, &pending] { db.insert_task(t).unwrap(); }
        let (pending, recovered) = db.recover_on_startup(10_000, 5).unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].id, "pending");
        assert_eq!(recovered.len(), 3);
        assert_eq!(db.get_task("sending").unwrap().unwrap().status, TaskStatus::Uncertain);
        assert_eq!(db.get_task("missed").unwrap().unwrap().status, TaskStatus::Missed);
        assert_eq!(db.get_task("polling").unwrap().unwrap().imap_status, ImapTrackStatus::NotFound);
    }
    #[test]
    fn probes_trim_to_latest_twenty() {
        let db = Database::open_in_memory().unwrap();
        for i in 0..25 {
            db.insert_probe(&SmtpProbeRecord { id: i.to_string(), target_email: "x@y".into(), direct_host: None, direct_port: None, ok: true, failed_stage: None, summary: String::new(), total_ms: 0, steps: vec![], checked_at: i }).unwrap();
        }
        let probes = db.list_probes().unwrap();
        assert_eq!(probes.len(), 20);
        assert_eq!(probes.first().unwrap().checked_at, 24);
        assert_eq!(probes.last().unwrap().checked_at, 5);
    }
}
