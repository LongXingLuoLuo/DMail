use crate::models::*;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{de::DeserializeOwned, Serialize};
use std::{path::{Path, PathBuf}, sync::{Mutex, MutexGuard}};
use uuid::Uuid;

type Result<T> = std::result::Result<T, String>;
const EDIT_ERROR: &str = "原预约已开始执行或状态已变更，无法修改";
const CANCEL_ERROR: &str = "原预约已开始执行或状态已变更，无法取消";
fn json<T: Serialize>(v: &T) -> Result<String> { serde_json::to_string(v).map_err(|e| e.to_string()) }
fn parse<T: DeserializeOwned>(v: String) -> Result<T> { serde_json::from_str(&v).map_err(|e| e.to_string()) }
fn parse_saved_relay<T: DeserializeOwned>(data: String) -> Result<T> {
    if let Ok(record) = serde_json::from_str(&data) { return Ok(record); }
    // Older rows may lack SMTP settings. Keep them readable without enabling delivery.
    let mut value: serde_json::Value = parse(data)?;
    if let Some(fields) = value.as_object_mut() {
        for (key, default) in [("smtpHost", "".into()), ("smtpPort", 0.into()), ("smtpUsername", "".into())] {
            let field = fields.entry(key).or_insert(serde_json::Value::Null);
            if field.is_null() { *field = default; }
        }
    }
    serde_json::from_value(value).map_err(|e| e.to_string())
}
fn now() -> i64 { chrono::Utc::now().timestamp_millis() }
fn sql<T>(v: rusqlite::Result<T>) -> Result<T> { v.map_err(|e| e.to_string()) }

pub struct Database { path: Option<PathBuf>, connection: Mutex<Connection> }
impl Database {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> { Self::init(sql(Connection::open(path.as_ref()))?, Some(path.as_ref().to_owned())) }
    pub fn open_read_only(path: impl AsRef<Path>) -> Result<Self> {
        let path = path.as_ref();
        if !path.exists() { return Err(format!("数据库文件不存在：{}", path.display())); }
        let connection = sql(Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX))?;
        sql(connection.execute_batch("PRAGMA query_only=ON; PRAGMA busy_timeout=3000;"))?;
        Ok(Self { path: Some(path.to_owned()), connection: Mutex::new(connection) })
    }
    pub fn open_in_memory() -> Result<Self> { Self::init(sql(Connection::open_in_memory())?, None) }
    fn init(connection: Connection, path: Option<PathBuf>) -> Result<Self> {
        sql(connection.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
             CREATE TABLE IF NOT EXISTS senders (id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE, data TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS recipients (id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE UNIQUE, data TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS mail_tasks (id TEXT PRIMARY KEY, status TEXT NOT NULL, scheduled_at INTEGER, smtp_accepted_at INTEGER, failure_stage TEXT, failure_reason TEXT, smtp_transcript_json TEXT NOT NULL, imap_status TEXT NOT NULL, imap_reason TEXT, data TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS mail_drafts (id TEXT PRIMARY KEY, is_recovery INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS app_settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
             DROP TABLE IF EXISTS smtp_probe_history;"
        ))?;
        Ok(Self { path, connection: Mutex::new(connection) })
    }
    pub fn database_disk_bytes(&self) -> u64 {
        let Some(path) = &self.path else { return 0; };
        ["", "-wal", "-shm"].iter().map(|suffix| {
            let mut file = path.as_os_str().to_owned();
            file.push(suffix);
            std::fs::metadata(file).map_or(0, |meta| meta.len())
        }).sum()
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
    fn list<T>(&self, query: &str, decode: fn(String) -> Result<T>) -> Result<Vec<T>> {
        let c = self.conn()?;
        let mut stmt = sql(c.prepare(query))?;
        let rows = sql(stmt.query_map([], |row| row.get::<_, String>(0)))?;
        rows.map(|v| decode(sql(v)?)).collect()
    }
    pub fn list_senders(&self) -> Result<Vec<SenderRecord>> { self.list("SELECT data FROM senders ORDER BY rowid", parse_saved_relay) }
    pub fn list_recipients(&self) -> Result<Vec<RecipientRecord>> { self.list("SELECT data FROM recipients ORDER BY rowid", parse) }
    pub fn list_tasks(&self) -> Result<Vec<MailTask>> { self.list("SELECT data FROM mail_tasks ORDER BY rowid DESC", parse_saved_relay) }
    pub fn list_drafts(&self) -> Result<Vec<MailDraft>> {
        self.list("SELECT data FROM mail_drafts WHERE is_recovery=0 ORDER BY updated_at DESC, rowid DESC", parse)
    }
    pub fn list_all_drafts_including_recovery(&self) -> Result<Vec<MailDraft>> {
        self.list("SELECT data FROM mail_drafts ORDER BY updated_at DESC, rowid DESC", parse)
    }
    fn get<T>(&self, query: &str, key: &str, decode: fn(String) -> Result<T>) -> Result<Option<T>> {
        let c = self.conn()?;
        let data: Option<String> = sql(c.query_row(query, [key], |r| r.get(0)).optional())?;
        data.map(decode).transpose()
    }
    pub fn find_sender_by_email(&self, email: &str) -> Result<Option<SenderRecord>> { self.get("SELECT data FROM senders WHERE email=?1 COLLATE NOCASE", email, parse_saved_relay) }
    pub fn get_sender_by_id(&self, id: &str) -> Result<Option<SenderRecord>> { self.get("SELECT data FROM senders WHERE id=?1", id, parse_saved_relay) }
    pub fn has_active_relay_tasks_for_sender(&self, sender_id: &str, sender_email: &str) -> Result<bool> {
        let connection = self.conn()?;
        has_active_tasks_for_sender(&connection, sender_id, sender_email)
    }
    pub fn find_recipient_by_email(&self, email: &str) -> Result<Option<RecipientRecord>> { self.get("SELECT data FROM recipients WHERE email=?1 COLLATE NOCASE", email, parse) }
    pub fn get_recipient_by_id(&self, id: &str) -> Result<Option<RecipientRecord>> { self.get("SELECT data FROM recipients WHERE id=?1", id, parse) }
    pub fn get_task(&self, id: &str) -> Result<Option<MailTask>> { self.get("SELECT data FROM mail_tasks WHERE id=?1", id, parse_saved_relay) }
    pub fn get_draft(&self, id: &str) -> Result<Option<MailDraft>> {
        self.get("SELECT data FROM mail_drafts WHERE id=?1", id, parse)
    }
    pub fn upsert_draft(&self, draft: &MailDraft, is_recovery: bool) -> Result<()> {
        let c = self.conn()?;
        write_draft(&c, draft, is_recovery)
    }
    pub fn save_manual_draft(&self, draft: &MailDraft) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        write_draft(&tx, draft, false)?;
        remove_recovery_drafts(&tx)?;
        sql(tx.commit())
    }
    pub fn delete_draft(&self, id: &str) -> Result<bool> {
        Ok(sql(self.conn()?.execute("DELETE FROM mail_drafts WHERE id=?1", [id]))? > 0)
    }
    pub fn delete_recovery_drafts(&self) -> Result<usize> {
        let c = self.conn()?;
        remove_recovery_drafts(&c)
    }
    pub fn promote_recovery_drafts_on_startup(&self, now_ms: i64) -> Result<Vec<String>> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let drafts = {
            let mut stmt = sql(tx.prepare("SELECT data FROM mail_drafts WHERE is_recovery=1 ORDER BY updated_at, rowid"))?;
            let rows = sql(stmt.query_map([], |row| row.get::<_, String>(0)))?;
            rows.map(|row| parse::<MailDraft>(sql(row)?)).collect::<Result<Vec<_>>>()?
        };
        let mut ids = Vec::with_capacity(drafts.len());
        for mut draft in drafts {
            draft.id = Uuid::new_v4().to_string();
            draft.updated_at = now_ms;
            draft.source_kind = DraftSourceKind::Recovery;
            sql(tx.execute(
                "INSERT INTO mail_drafts(id,is_recovery,updated_at,data) VALUES(?1,0,?2,?3)",
                params![draft.id, draft.updated_at, json(&draft)?],
            ))?;
            ids.push(draft.id);
        }
        remove_recovery_drafts(&tx)?;
        sql(tx.commit())?;
        Ok(ids)
    }
    pub fn purge_terminal_task_attachments(&self, days: Option<u32>, now: i64) -> Result<(usize, usize)> {
        self.clean_history(days, now, false)
    }

    pub fn delete_terminal_tasks_older_than(&self, days: Option<u32>, now: i64) -> Result<(usize, usize)> {
        self.clean_history(days, now, true)
    }

    fn clean_history(&self, days: Option<u32>, now: i64, delete: bool) -> Result<(usize, usize)> {
        let mut conn = self.conn()?;
        let tx = sql(conn.transaction())?;
        let mut affected = 0;
        let mut count = 0;
        {
            let mut stmt = sql(tx.prepare("SELECT data FROM mail_tasks WHERE status IN ('accepted','missed','uncertain','failed','cancelled')"))?;
            let rows = sql(stmt.query_map([], |row| row.get::<_, String>(0)))?;
            let mut tasks = Vec::new();
            for row in rows {
                let task: MailTask = parse_saved_relay(sql(row)?)?;
                if task.matches_history(days, now) { tasks.push(task); }
            }
            for mut task in tasks {
                let before = count;
                for att in task.attachments.iter_mut().filter(|a| a.available()) {
                    att.storage_key = String::new();
                    att.purged = true;
                    att.purged_at = Some(now);
                    count += 1;
                }
                if delete {
                    affected += sql(tx.execute("DELETE FROM mail_tasks WHERE id=?1", [&task.id]))?;
                } else if count > before {
                    affected += sql(tx.execute("UPDATE mail_tasks SET data=?1 WHERE id=?2", params![json(&task)?, task.id]))?;
                }
            }
        }
        sql(tx.commit())?;
        if delete && affected > 0 { let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);"); }
        Ok((affected, count))
    }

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
        let mut sender: SenderRecord = parse_saved_relay(data.ok_or("发件人不存在")?)?;
        clear_default(&tx)?;
        sender.is_default = true;
        sql(tx.execute("UPDATE senders SET data=?1 WHERE id=?2", params![json(&sender)?, id]))?;
        sql(tx.commit())
    }
    pub fn delete_sender(&self, id: &str) -> Result<()> { self.delete_sender_if_no_active_relay(id).map(|_| ()) }
    pub fn delete_sender_if_no_active_relay(&self, id: &str) -> Result<Option<SenderRecord>> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let data: Option<String> = sql(tx.query_row("SELECT data FROM senders WHERE id=?1", [id], |r| r.get(0)).optional())?;
        let Some(data) = data else { return Ok(None); };
        let sender: SenderRecord = parse_saved_relay(data)?;
        if has_active_tasks_for_sender(&tx, id, &sender.email)? {
            return Err("存在使用该发件人认证 SMTP 的待发送或发送中任务，请先取消或修改预约后再删除".into());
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
        self.insert_task_transaction(task, |_| Ok(()))
    }
    pub fn insert_task_from_compose(&self, task: &MailTask, source_draft_id: Option<&str>) -> Result<()> {
        self.insert_task_transaction(task, |tx| {
            if let Some(id) = source_draft_id.filter(|id| !id.is_empty()) {
                sql(tx.execute("DELETE FROM mail_drafts WHERE id=?1", [id]))?;
            }
            remove_recovery_drafts(tx)?;
            Ok(())
        })
    }
    fn insert_task_transaction(&self, task: &MailTask, after_insert: impl FnOnce(&Transaction<'_>) -> Result<()>) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        if let Some(id) = &task.sender_id {
            let exists: bool = sql(tx.query_row("SELECT EXISTS(SELECT 1 FROM senders WHERE id=?1)", [id], |r| r.get(0)))?;
            if !exists { return Err("发件人不存在，无法创建 SMTP 任务".into()); }
        }
        sql(tx.execute("INSERT INTO mail_tasks(id,status,scheduled_at,smtp_accepted_at,failure_stage,failure_reason,smtp_transcript_json,imap_status,imap_reason,data) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)", params![task.id, status(task.status)?, task.scheduled_at, task.smtp_accepted_at, task.failure_stage, task.failure_reason, json(&task.smtp_transcript)?, imap(task.imap_status)?, task.imap_reason, json(task)?]))?;
        after_insert(&tx)?;
        sql(tx.commit())
    }
    pub fn update_scheduled_task(&self, id: &str, input: &UpdateTaskInput, attachments: Vec<MailAttachment>) -> Result<()> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let data: Option<String> = sql(tx.query_row("SELECT data FROM mail_tasks WHERE id=?1 AND status='scheduled'", [id], |r| r.get(0)).optional())?;
        let mut task: MailTask = parse_saved_relay(data.ok_or(EDIT_ERROR)?)?;
        // A saved task without a relay snapshot can be repaired without changing its sender address.
        if !task.sender_email.eq_ignore_ascii_case(&input.sender_email)
            || task.smtp_host.trim().is_empty() || task.smtp_port == 0 || task.smtp_username.trim().is_empty() {
            let value: Option<String> = sql(tx.query_row("SELECT data FROM senders WHERE email=?1 COLLATE NOCASE", [&input.sender_email], |r| r.get(0)).optional())?;
            let sender: SenderRecord = parse_saved_relay(value.ok_or("找不到对应的认证 SMTP 发件人")?)?;
            task.sender_id = Some(sender.id);
            task.sender_display_name = sender.display_name;
            task.smtp_host = sender.smtp_host;
            task.smtp_port = sender.smtp_port;
            task.smtp_security = sender.smtp_security;
            task.smtp_username = sender.smtp_username;
            task.smtp_allow_invalid_tls = sender.smtp_allow_invalid_tls;
        }
        if task.recipient_email != input.recipient_email {
            let value: Option<String> = sql(tx.query_row("SELECT data FROM recipients WHERE email=?1 COLLATE NOCASE", [&input.recipient_email], |r| r.get(0)).optional())?;
            let recipient = value.map(parse::<RecipientRecord>).transpose()?;
            task.recipient_label = recipient.and_then(|r| r.label);
        }
        task.sender_email = input.sender_email.clone();
        task.recipient_email = input.recipient_email.clone();
        task.subject = input.subject.clone();
        task.body = input.body.clone();
        task.timezone = input.timezone.clone();
        task.attachments = attachments;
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
        let mut task: MailTask = parse_saved_relay(data)?;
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
        let mut tasks: Vec<MailTask> = rows.map(|v| parse_saved_relay(sql(v)?)).collect::<Result<_>>()?;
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
        let mut task: MailTask = parse_saved_relay(data)?;
        update(&mut task);
        task.updated_at = now();
        let changed = sql(tx.execute("UPDATE mail_tasks SET status=?1,scheduled_at=?2,smtp_accepted_at=?3,failure_stage=?4,failure_reason=?5,smtp_transcript_json=?6,imap_status=?7,imap_reason=?8,data=?9 WHERE id=?10 AND (?11 IS NULL OR status=?11) AND (?12 IS NULL OR scheduled_at=?12)", params![status(task.status)?, task.scheduled_at, task.smtp_accepted_at, task.failure_stage, task.failure_reason, json(&task.smtp_transcript)?, imap(task.imap_status)?, task.imap_reason, json(&task)?, id, expected, expected_at]))? != 0;
        sql(tx.commit())?;
        Ok(changed)
    }
    pub fn recover_on_startup(&self, now_ms: i64, missed_grace_seconds: i64) -> Result<(Vec<MailTask>, Vec<MailTask>)> {
        let mut c = self.conn()?;
        let tx = sql(c.transaction())?;
        let mut stmt = sql(tx.prepare("SELECT status, data FROM mail_tasks"))?;
        let rows = sql(stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))))?;
        let tasks = sql(rows.collect::<rusqlite::Result<Vec<_>>>())?;
        drop(stmt);
        let cutoff = now_ms.saturating_sub(missed_grace_seconds.max(0).saturating_mul(1000));
        let mut pending = Vec::new();
        let mut recovered = Vec::new();
        for (saved_status, data) in tasks {
            let legacy_direct_mx = if saved_status == "scheduled" {
                let raw = serde_json::from_str::<serde_json::Value>(&data).map_err(|e| e.to_string())?;
                raw.get("deliveryMode").and_then(|v| v.as_str()) == Some("directMx")
            } else {
                false
            };
            let mut task: MailTask = parse_saved_relay(data)?;
            let mut changed = false;
            if legacy_direct_mx {
                task.status = TaskStatus::Failed;
                task.failure_stage = Some("config".into());
                task.failure_reason = Some("本机直投模式已移除，请改用认证 SMTP 重新发送".into());
                changed = true;
            } else if task.status == TaskStatus::Sending {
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
                sql(tx.execute("UPDATE mail_tasks SET status=?1,failure_stage=?2,failure_reason=?3,imap_status=?4,imap_reason=?5,data=?6 WHERE id=?7", params![status(task.status)?, task.failure_stage, task.failure_reason, imap(task.imap_status)?, task.imap_reason, json(&task)?, task.id]))?;
                recovered.push(task.clone());
            }
            if task.status == TaskStatus::Scheduled { pending.push(task); }
        }
        sql(tx.commit())?;
        Ok((pending, recovered))
    }
}
fn write_draft(c: &Connection, draft: &MailDraft, is_recovery: bool) -> Result<()> {
    sql(c.execute(
        "INSERT INTO mail_drafts(id,is_recovery,updated_at,data) VALUES(?1,?2,?3,?4)
         ON CONFLICT(id) DO UPDATE SET is_recovery=excluded.is_recovery,updated_at=excluded.updated_at,data=excluded.data",
        params![draft.id, is_recovery, draft.updated_at, json(draft)?],
    ))?;
    Ok(())
}

fn remove_recovery_drafts(c: &Connection) -> Result<usize> {
    sql(c.execute("DELETE FROM mail_drafts WHERE is_recovery=1", []))
}

fn has_active_tasks_for_sender(connection: &Connection, sender_id: &str, sender_email: &str) -> Result<bool> {
    let mut stmt = sql(connection.prepare("SELECT data FROM mail_tasks WHERE status IN ('scheduled', 'sending')"))?;
    let rows = sql(stmt.query_map([], |r| r.get::<_, String>(0)))?;
    for row in rows {
        let task: MailTask = parse_saved_relay(sql(row)?)?;
        if task.sender_id.as_deref() == Some(sender_id)
            || (task.sender_id.is_none() && task.sender_email.eq_ignore_ascii_case(sender_email)) {
            return Ok(true);
        }
    }
    Ok(false)
}
fn status(value: TaskStatus) -> Result<String> { parse(json(&value)?) }
fn imap(value: ImapTrackStatus) -> Result<String> { parse(json(&value)?) }
fn clear_default(tx: &Transaction<'_>) -> Result<()> {
    let mut stmt = sql(tx.prepare("SELECT id,data FROM senders"))?;
    let rows = sql(stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))))?;
    let entries = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(|e| e.to_string())?;
    drop(stmt);
    for (id, data) in entries {
        let mut sender: SenderRecord = parse_saved_relay(data)?;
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
        let recipient = RecipientRecord { id: "r".into(), email: "r@example.org".into(), label: None, imap_enabled: false, imap_host: None, imap_port: None, imap_security: ImapSecurity::Ssl, imap_username: None, has_imap_password: false, created_at: 1, updated_at: 1 };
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
            smtp_host: "smtp.example.com".into(), smtp_port: 465, smtp_security: SmtpSecurity::Ssl,
            smtp_username: email.into(), smtp_allow_invalid_tls: false, has_smtp_password: true }
    }
    fn task(id: &str, status: TaskStatus, at: Option<i64>) -> MailTask {
        MailTask {
            id: id.into(), mode: TaskMode::Scheduled, status, sender_email: "sender@example.com".into(),
            sender_id: None, smtp_host: "smtp.example.com".into(), smtp_port: 465, smtp_security: SmtpSecurity::Ssl,
            smtp_username: "sender@example.com".into(), smtp_allow_invalid_tls: false,
            sender_display_name: Some("Original".into()), recipient_email: "recipient@example.com".into(),
            recipient_label: None, subject: "subject".into(), body: "body".into(), message_id: "<id@example.com>".into(),
            timezone: "UTC".into(), scheduled_at: at, started_at: None, smtp_accepted_at: None,
            imap_received_at: None, imap_folder: None, imap_status: ImapTrackStatus::NotConfigured,
            imap_reason: None, clock_jump_detected: false, clock_jump_note: None, failure_stage: None,
            failure_reason: None, attachments: vec![], smtp_transcript: vec![], created_at: 1, updated_at: 1,
        }
    }
    fn draft(id: &str, updated_at: i64) -> MailDraft {
        MailDraft {
            id: id.into(), sender_id: None, sender_email: String::new(), recipient_email: String::new(),
            subject: "unfinished".into(), body: String::new(), mode: TaskMode::Scheduled,
            scheduled_at: None, timezone: String::new(), attachments: vec![], compress_images: None,
            source_kind: DraftSourceKind::Manual, created_at: 1, updated_at,
        }
    }
    #[test]
    fn drafts_are_updated_sorted_and_deleted() {
        let db = Database::open_in_memory().unwrap();
        let mut first = draft("first", 10);
        let second = draft("second", 10);
        let recovery = draft("recovery", 20);
        db.upsert_draft(&first, false).unwrap();
        db.upsert_draft(&second, false).unwrap();
        db.upsert_draft(&recovery, true).unwrap();
        assert_eq!(db.list_drafts().unwrap(), vec![second.clone(), first.clone()]);
        assert_eq!(db.list_all_drafts_including_recovery().unwrap(), vec![recovery, second.clone(), first.clone()]);
        first.subject = "updated".into();
        first.updated_at = 30;
        db.upsert_draft(&first, false).unwrap();
        assert_eq!(db.get_draft("first").unwrap(), Some(first.clone()));
        assert_eq!(db.list_drafts().unwrap(), vec![first, second.clone()]);
        assert!(db.delete_draft("first").unwrap());
        assert!(!db.delete_draft("first").unwrap());
        assert_eq!(db.delete_recovery_drafts().unwrap(), 1);
        assert_eq!(db.list_all_drafts_including_recovery().unwrap(), vec![second]);
    }
    #[test]
    fn startup_promotes_recovery_once_and_preserves_its_contents() {
        let db = Database::open_in_memory().unwrap();
        let manual = draft("manual", 15);
        let mut snapshot = draft("__compose_recovery__", 20);
        snapshot.compress_images = Some(false);
        snapshot.attachments.push(MailAttachment {
            id: "attachment".into(), file_name: "note.txt".into(), original_file_name: "note.txt".into(),
            mime_type: "text/plain".into(), size_bytes: 4, original_size_bytes: 4, compressed: false,
            purged: false, purged_at: None, storage_key: "snapshot.txt".into(),
        });
        db.upsert_draft(&manual, false).unwrap();
        db.upsert_draft(&snapshot, true).unwrap();

        let ids = db.promote_recovery_drafts_on_startup(30).unwrap();
        assert_eq!(ids.len(), 1);
        assert!(Uuid::parse_str(&ids[0]).is_ok());
        assert_eq!(db.get_draft(&snapshot.id).unwrap(), None);
        snapshot.id = ids[0].clone();
        snapshot.source_kind = DraftSourceKind::Recovery;
        snapshot.updated_at = 30;
        assert_eq!(db.list_drafts().unwrap(), vec![snapshot, manual]);
        assert!(db.promote_recovery_drafts_on_startup(40).unwrap().is_empty());
    }
    #[test]
    fn failed_task_insert_preserves_compose_drafts() {
        let db = Database::open_in_memory().unwrap();
        let manual = draft("manual", 10);
        let recovery = draft("recovery", 20);
        db.upsert_draft(&manual, false).unwrap();
        db.upsert_draft(&recovery, true).unwrap();
        let mut task = task("task", TaskStatus::Scheduled, Some(100));
        task.sender_id = Some("missing".into());
        assert!(db.insert_task_from_compose(&task, Some("manual")).is_err());
        assert_eq!(db.list_all_drafts_including_recovery().unwrap(), vec![recovery, manual]);
        task.sender_id = None;
        db.insert_task_from_compose(&task, Some("manual")).unwrap();
        assert_eq!(db.get_task("task").unwrap(), Some(task));
        assert!(db.list_all_drafts_including_recovery().unwrap().is_empty());
    }

    #[test]
    fn legacy_task_and_attachment_update_round_trip() {
        let original = task("legacy", TaskStatus::Scheduled, Some(100));
        let json = serde_json::to_value(&original).unwrap();
        assert!(json.get("attachments").is_none());
        let restored: MailTask = serde_json::from_value(json).unwrap();
        assert!(restored.attachments.is_empty());
        let db = Database::open_in_memory().unwrap();
        db.insert_task(&restored).unwrap();
        let attachment = MailAttachment { id: "a".into(), file_name: "a.txt".into(), original_file_name: "a.txt".into(), mime_type: "text/plain".into(), size_bytes: 3, original_size_bytes: 3, compressed: false, purged: false, purged_at: None, storage_key: "abc.txt".into() };
        let input = UpdateTaskInput { sender_email: original.sender_email, recipient_email: original.recipient_email, subject: "s".into(), body: "b".into(), timezone: "UTC".into(), scheduled_at: 200, attachments: vec![], compress_images: None };
        db.update_scheduled_task("legacy", &input, vec![attachment.clone()]).unwrap();
        assert_eq!(db.get_task("legacy").unwrap().unwrap().attachments, vec![attachment]);
    }
    #[test]
fn history_limits() {
        let db = Database::open_in_memory().unwrap();
        let mut saved = draft("draft", 1);
        saved.attachments.push(MailAttachment { id:"a".into(), file_name:"a".into(), original_file_name:"a".into(), mime_type:"text/plain".into(), size_bytes:1, original_size_bytes:1, compressed:false, storage_key:"k".into(), purged:false, purged_at:None });
        db.upsert_draft(&saved, false).unwrap();
        for (id,status) in [("old",TaskStatus::Failed),("recent",TaskStatus::Accepted),("scheduled",TaskStatus::Scheduled),("sending",TaskStatus::Sending)] {
            let mut item = task(id,status,None);
            item.attachments = saved.attachments.clone();
            if id == "recent" { item.updated_at = 2; }
            db.insert_task(&item).unwrap();
        }
        for expected in [(1,1),(0,0)] { assert_eq!(db.purge_terminal_task_attachments(Some(1),86400002).unwrap(),expected); }
        assert_eq!(db.get_task("old").unwrap().unwrap().updated_at,1);
        for expected in [(1,0),(0,0)] { assert_eq!(db.delete_terminal_tasks_older_than(Some(1),86400002).unwrap(),expected); }
        assert_eq!(db.delete_terminal_tasks_older_than(None,86400002).unwrap(),(1,1));
        assert_eq!(db.list_tasks().unwrap().len(),2);
        assert!(db.list_tasks().unwrap().iter().all(|t| t.attachments[0].available()));
        assert!(db.get_draft("draft").unwrap().unwrap().attachments[0].available());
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
        let mut sender = SenderRecord { display_name: Some("Original".into()), is_default: true, ..sender("s", "sender@example.com") };
        db.upsert_sender(&sender).unwrap();
        let recipient = RecipientRecord { id: "r".into(), email: "recipient@example.com".into(), label: None, imap_enabled: false, imap_host: None, imap_port: None, imap_security: ImapSecurity::Ssl, imap_username: None, has_imap_password: false, created_at: 1, updated_at: 1 };
        db.upsert_recipient(&recipient).unwrap();
        let snapshot = task("t", TaskStatus::Scheduled, Some(100));
        db.insert_task(&snapshot).unwrap();
        sender.display_name = Some("Changed".into());
        db.upsert_sender(&sender).unwrap();
        db.delete_recipient("r").unwrap();
        assert_eq!(db.get_task("t").unwrap().unwrap(), snapshot);
        assert_eq!(db.find_sender_by_email("SENDER@example.com").unwrap(), Some(sender));
        assert!(db.find_recipient_by_email("recipient@example.com").unwrap().is_none());
        db.cancel_scheduled_task("t").unwrap();
        db.delete_sender("s").unwrap();
        assert!(db.list_senders().unwrap().is_empty());
    }
    #[test]
    fn edit_refreshes_only_changed_addresses() {
        let db = Database::open_in_memory().unwrap();
        db.insert_task(&task("t", TaskStatus::Scheduled, Some(100))).unwrap();
        let replacement = SenderRecord {
            display_name: Some("New".into()), smtp_host: "new.smtp.example.com".into(),
            smtp_port: 587, smtp_security: SmtpSecurity::Starttls, smtp_allow_invalid_tls: true,
            ..sender("s", "new@example.com")
        };
        db.upsert_sender(&replacement).unwrap();
        db.upsert_recipient(&RecipientRecord { id: "r".into(), email: "new-recipient@example.com".into(), label: Some("New recipient".into()), imap_enabled: false, imap_host: None, imap_port: None, imap_security: ImapSecurity::Ssl, imap_username: None, has_imap_password: false, created_at: 1, updated_at: 1 }).unwrap();
        let mut input = UpdateTaskInput { sender_email: "sender@example.com".into(), recipient_email: "recipient@example.com".into(), subject: "x".into(), body: "x".into(), timezone: "UTC".into(), scheduled_at: 200, attachments: vec![], compress_images: None };
        db.update_scheduled_task("t", &input, vec![]).unwrap();
        let same = db.get_task("t").unwrap().unwrap();
        assert_eq!(same.sender_display_name.as_deref(), Some("Original"));
        assert_eq!(same.smtp_host, "smtp.example.com");
        input.sender_email = "new@example.com".into(); input.recipient_email = "new-recipient@example.com".into();
        db.update_scheduled_task("t", &input, vec![]).unwrap();
        let changed = db.get_task("t").unwrap().unwrap();
        assert_eq!(changed.sender_display_name.as_deref(), Some("New"));
        assert_eq!(changed.recipient_label.as_deref(), Some("New recipient"));
        assert_eq!(changed.sender_id.as_deref(), Some(replacement.id.as_str()));
        assert_eq!(changed.smtp_host, replacement.smtp_host);
        assert_eq!(changed.smtp_port, replacement.smtp_port);
        assert_eq!(changed.smtp_security, replacement.smtp_security);
        assert_eq!(changed.smtp_username, replacement.smtp_username);
        assert!(changed.smtp_allow_invalid_tls);
        input.sender_email = "missing@example.com".into(); input.recipient_email = "missing@example.com".into();
        assert_eq!(db.update_scheduled_task("t", &input, vec![]).unwrap_err(), "找不到对应的认证 SMTP 发件人");
        assert_eq!(db.get_task("t").unwrap(), Some(changed));
        input.sender_email = replacement.email;
        db.update_scheduled_task("t", &input, vec![]).unwrap();
        let cleared = db.get_task("t").unwrap().unwrap();
        assert!(cleared.recipient_label.is_none());
        assert_eq!(cleared.smtp_host, replacement.smtp_host);
    }
    #[test]
    fn clock_jump_survives_edit_and_claim() {
        let db = Database::open_in_memory().unwrap();
        db.insert_task(&task("a", TaskStatus::Scheduled, Some(100))).unwrap();
        db.insert_task(&task("b", TaskStatus::Scheduled, Some(200))).unwrap();
        assert_eq!(db.mark_scheduled_clock_jump("jump").unwrap().len(), 2);
        let edit = UpdateTaskInput { sender_email: "sender@example.com".into(), recipient_email: "b".into(), subject: "c".into(), body: "d".into(), timezone: "UTC".into(), scheduled_at: 300, attachments: vec![], compress_images: None };
        db.update_scheduled_task("a", &edit, vec![]).unwrap();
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
    fn legacy_rows_keep_history_without_usable_smtp_settings() {
        let db = Database::open_in_memory().unwrap();
        let sender = serde_json::json!({
            "id": "s", "email": "sender@example.com", "isDefault": false,
            "createdAt": 1, "updatedAt": 1
        });
        let task = task("legacy", TaskStatus::Accepted, Some(100));
        db.insert_task(&task).unwrap();
        let mut data = serde_json::to_value(task).unwrap();
        data.as_object_mut().unwrap().remove("smtpHost");
        data["smtpPort"] = serde_json::Value::Null;
        data.as_object_mut().unwrap().remove("smtpUsername");
        assert!(serde_json::from_value::<SenderRecord>(sender.clone()).is_err());
        assert!(serde_json::from_value::<MailTask>(data.clone()).is_err());
        {
            let connection = db.conn().unwrap();
            connection.execute("INSERT INTO senders VALUES ('s', 'sender@example.com', ?1)", [sender.to_string()]).unwrap();
            connection.execute("UPDATE mail_tasks SET data=?1 WHERE id='legacy'", [data.to_string()]).unwrap();
        }
        let sender = db.list_senders().unwrap().pop().unwrap();
        assert!(sender.smtp_host.is_empty() && sender.smtp_username.is_empty() && sender.smtp_port == 0);
        let history = db.list_tasks().unwrap().pop().unwrap();
        assert_eq!(history.status, TaskStatus::Accepted);
        assert!(history.smtp_host.is_empty() && history.smtp_username.is_empty() && history.smtp_port == 0);
    }
    #[test]
    fn delete_sender_atomically_checks_active_relay_tasks() {
        let db = Database::open_in_memory().unwrap();
        let record = sender("s", "sender@example.com");
        db.upsert_sender(&record).unwrap();
        let mut entry = task("t", TaskStatus::Scheduled, Some(100));
        entry.sender_id = Some("s".into());
        assert!(db.insert_task(&MailTask { sender_id: Some("missing".into()), ..entry.clone() }).is_err());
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
        entry.smtp_host = "old.example".into();
        db.insert_task(&entry).unwrap();
        let edit = UpdateTaskInput { sender_email: "SENDER@example.com".into(), recipient_email: entry.recipient_email.clone(), subject: "x".into(), body: "x".into(), timezone: "UTC".into(), scheduled_at: 200, attachments: vec![], compress_images: None };
        db.update_scheduled_task("t", &edit, vec![]).unwrap();
        let updated = db.get_task("t").unwrap().unwrap();
        assert_eq!(updated.smtp_host, "old.example");
        assert_eq!(updated.sender_id.as_deref(), Some("s"));
    }
    #[test]
    fn active_relay_sender_tasks_match_id_or_legacy_email() {
        for status in [TaskStatus::Scheduled, TaskStatus::Sending, TaskStatus::Accepted, TaskStatus::Cancelled] {
            for sender_id in [Some("s"), None, Some("other")] {
                let db = Database::open_in_memory().unwrap();
                if let Some(id) = sender_id { db.upsert_sender(&sender(id, "sender@example.com")).unwrap(); }
                let mut entry = task("t", status, Some(100));
                entry.sender_id = sender_id.map(str::to_owned);
                db.insert_task(&entry).unwrap();
                let expected = matches!(status, TaskStatus::Scheduled | TaskStatus::Sending) && sender_id != Some("other");
                assert_eq!(db.has_active_relay_tasks_for_sender("s", "SENDER@example.com").unwrap(), expected);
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
        let edit = UpdateTaskInput { sender_email: "a".into(), recipient_email: "b".into(), subject: "c".into(), body: "d".into(), timezone: "UTC".into(), scheduled_at: 200, attachments: vec![], compress_images: None };
        assert_eq!(db.update_scheduled_task("t", &edit, vec![]).unwrap_err(), EDIT_ERROR);
        assert_eq!(db.cancel_scheduled_task("t").unwrap_err(), CANCEL_ERROR);
    }
    #[test]
    fn changed_schedule_cannot_be_claimed_or_missed_using_stale_time() {
        let db = Database::open_in_memory().unwrap();
        db.insert_task(&task("t", TaskStatus::Scheduled, Some(100))).unwrap();
        let edit = UpdateTaskInput { sender_email: "sender@example.com".into(), recipient_email: "b".into(), subject: "c".into(), body: "d".into(), timezone: "UTC".into(), scheduled_at: 200, attachments: vec![], compress_images: None };
        db.update_scheduled_task("t", &edit, vec![]).unwrap();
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
    fn recovery_fails_legacy_direct_mx_even_with_a_relay_snapshot() {
        let db = Database::open_in_memory().unwrap();
        let sender = sender("s", "sender@example.com");
        db.upsert_sender(&sender).unwrap();
        let legacy = task("legacy", TaskStatus::Scheduled, Some(11_000));
        db.insert_task(&legacy).unwrap();
        let mut data = serde_json::to_value(&legacy).unwrap();
        data["deliveryMode"] = "directMx".into();
        {
            let connection = db.conn().unwrap();
            connection.execute("UPDATE mail_tasks SET data=?1 WHERE id='legacy'", [data.to_string()]).unwrap();
        }
        assert!(db.has_active_relay_tasks_for_sender(&sender.id, &sender.email).unwrap());

        let (pending, recovered) = db.recover_on_startup(10_000, 5).unwrap();
        assert!(pending.is_empty());
        assert_eq!(recovered.len(), 1);
        let task = db.get_task("legacy").unwrap().unwrap();
        assert_eq!(task, recovered[0]);
        assert_eq!(task.status, TaskStatus::Failed);
        assert_eq!(task.failure_stage.as_deref(), Some("config"));
        let reason = "本机直投模式已移除，请改用认证 SMTP 重新发送";
        assert_eq!(task.failure_reason.as_deref(), Some(reason));
        assert!(!db.has_active_relay_tasks_for_sender(&sender.id, &sender.email).unwrap());
        let columns: (String, String, String) = db.conn().unwrap().query_row(
            "SELECT status, failure_stage, failure_reason FROM mail_tasks WHERE id='legacy'",
            [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        ).unwrap();
        assert_eq!(columns, ("failed".into(), "config".into(), reason.into()));
    }
}
