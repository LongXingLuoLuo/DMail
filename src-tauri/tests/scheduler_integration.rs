use std::sync::{Arc, Mutex, atomic::{AtomicI64, AtomicUsize, Ordering}};
use base64::{engine::general_purpose::STANDARD, Engine};
use dmail_lib::{db::Database, models::*, scheduler::{self, AppState, EventSink}};
use tokio::{io::{AsyncBufReadExt, AsyncWriteExt, BufReader}, net::TcpListener, time::{sleep, timeout, Duration}};

struct Sink;
const SMTP_USERNAME: &str = "sender@example.com";
const SMTP_PASSWORD: &str = "scheduler-test-password";

impl EventSink for Sink {
    fn task_updated(&self, _: &MailTask) {}
    fn engine_updated(&self, _: &EngineStatus) {}
    fn notify(&self, _: &str, _: &str) {}
}
async fn server() -> (u16, Arc<AtomicUsize>, Arc<AtomicI64>, Arc<Mutex<String>>, tokio::task::JoinHandle<()>) {
    server_with_options(Arc::new(AtomicI64::new(0)), false, Arc::new(AtomicI64::new(0)), Arc::new(AtomicUsize::new(0))).await
}
async fn server_with_options(mail_at: Arc<AtomicI64>, stall_first_auth: bool, stalled_at: Arc<AtomicI64>, closed: Arc<AtomicUsize>) -> (u16, Arc<AtomicUsize>, Arc<AtomicI64>, Arc<Mutex<String>>, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let count = Arc::new(AtomicUsize::new(0));
    let counter = count.clone();
    let accepted_at = Arc::new(AtomicI64::new(0));
    let accepted_time = accepted_at.clone();
    let message = Arc::new(Mutex::new(String::new()));
    let captured = message.clone();
    let handle = tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            accepted_time.store(scheduler::now_ms(), Ordering::SeqCst);
            let connection = counter.fetch_add(1, Ordering::SeqCst);
            let captured = captured.clone();
            let mail_at = mail_at.clone();
            let stalled_at = stalled_at.clone();
            let closed = closed.clone();
            tokio::spawn(async move {
                let (r, mut w) = socket.into_split();
                let mut r = BufReader::new(r);
                w.write_all(b"220 ready\r\n").await.unwrap();
                let mut data = false;
                let mut authenticated = false;
                loop {
                    let mut line = String::new();
                    if r.read_line(&mut line).await.unwrap() == 0 { break; }
                    if data {
                        if line == ".\r\n" { w.write_all(b"250 accepted\r\n").await.unwrap(); data = false; }
                        else { captured.lock().unwrap().push_str(&line); }
                    } else if line.starts_with("EHLO ") { w.write_all(b"250-localhost\r\n250 AUTH PLAIN\r\n").await.unwrap(); }
                    else if let Some(payload) = line.strip_prefix("AUTH PLAIN ") {
                        if stall_first_auth && connection == 0 {
                            stalled_at.store(scheduler::now_ms(), Ordering::SeqCst);
                            let mut rest=String::new();
                            if matches!(timeout(Duration::from_secs(4), r.read_line(&mut rest)).await, Ok(Ok(0))) {
                                closed.store(1, Ordering::SeqCst);
                            }
                            break;
                        }
                        authenticated = STANDARD.decode(payload.trim_end()).unwrap() == format!("\0{SMTP_USERNAME}\0{SMTP_PASSWORD}").as_bytes();
                        w.write_all(if authenticated { b"235 authenticated\r\n" } else { b"535 bad credentials\r\n" }).await.unwrap();
                    }
                    else if !authenticated { w.write_all(b"530 authentication required\r\n").await.unwrap(); }
                    else if line.starts_with("MAIL FROM:") {
                        mail_at.store(scheduler::now_ms(), Ordering::SeqCst);
                        w.write_all(b"250 ok\r\n").await.unwrap();
                    }
                    else if line.starts_with("RCPT TO:") { w.write_all(b"250 ok\r\n").await.unwrap(); }
                    else if line == "DATA\r\n" { w.write_all(b"354 go\r\n").await.unwrap(); data = true; }
                    else if line == "QUIT\r\n" { w.write_all(b"221 bye\r\n").await.unwrap(); break; }
                    else { panic!("unexpected SMTP command: {line:?}"); }
                }
            });
        }
    });
    (port, count, accepted_at, message, handle)
}
fn insert_task(db: &Database, at: i64, port: u16) {
    let mut settings = db.get_settings().unwrap();
    settings.smtp_preconnect_enabled = false;
    db.save_settings(&settings).unwrap();
    let now = scheduler::now_ms();
    let sender = SenderRecord {
        id: "sender".into(), email: SMTP_USERNAME.into(), display_name: None, is_default: true,
        smtp_host: "127.0.0.1".into(), smtp_port: port, smtp_security: SmtpSecurity::None,
        smtp_username: SMTP_USERNAME.into(), smtp_allow_invalid_tls: false, has_smtp_password: true,
        created_at: now, updated_at: now,
    };
    db.upsert_sender(&sender).unwrap();
    db.insert_task(&MailTask { id: "task".into(), mode: TaskMode::Scheduled, status: TaskStatus::Scheduled,
        sender_id: Some(sender.id), smtp_host: sender.smtp_host, smtp_port: sender.smtp_port, smtp_security: sender.smtp_security,
        smtp_username: sender.smtp_username, smtp_allow_invalid_tls: sender.smtp_allow_invalid_tls,
        sender_email: sender.email, sender_display_name: sender.display_name, recipient_email: "recipient@example.com".into(),
        recipient_label: None,
        subject: "test".into(), body: "test".into(), message_id: "<test@example.com>".into(), timezone: "UTC".into(),
        scheduled_at: Some(at), started_at: None, smtp_accepted_at: None, imap_received_at: None, imap_folder: None,
        imap_status: ImapTrackStatus::NotConfigured, imap_reason: None, clock_jump_detected: false, clock_jump_note: None,
        failure_stage: None, failure_reason: None, attachments: vec![], smtp_transcript: vec![], created_at: now, updated_at: now,
    }).unwrap();
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn scheduled_delivery_uses_smtp_preconnect_within_100ms() {
    let mail_at = Arc::new(AtomicI64::new(0));
    let (port, count, connected, _, server) = server_with_options(mail_at.clone(), false, Arc::new(AtomicI64::new(0)), Arc::new(AtomicUsize::new(0))).await;
    let db = Arc::new(Database::open_in_memory().unwrap());
    let at = scheduler::now_ms() + 1300;
    insert_task(&db, at, port);
    let mut settings = db.get_settings().unwrap();
    settings.smtp_preconnect_enabled = true;
    settings.smtp_preconnect_lead_seconds = 1;
    db.save_settings(&settings).unwrap();
    let runner = tokio::spawn(scheduler::run_scheduler(state(db.clone())));
    timeout(Duration::from_millis(1100), async {
        while count.load(Ordering::SeqCst) == 0 { sleep(Duration::from_millis(5)).await; }
    }).await.expect("预热未在触发前连接");
    assert!(connected.load(Ordering::SeqCst) < at);
    let task = wait_for(&db, TaskStatus::Accepted).await;
    assert_precision(&task, at);
    let mail_delay = mail_at.load(Ordering::SeqCst) - at;
    assert!((0..=100).contains(&mail_delay), "MAIL FROM 延迟 {mail_delay}ms");
    assert_eq!(count.load(Ordering::SeqCst), 1);
    assert!(task.smtp_transcript.iter().any(|e| e.stage == "preconnect" && e.ok));
    runner.abort(); server.abort();
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn slow_preconnect_is_aborted_at_due_time_without_delay() {
    let mail_at = Arc::new(AtomicI64::new(0));
    let stalled_at = Arc::new(AtomicI64::new(0));
    let closed = Arc::new(AtomicUsize::new(0));
    let (port, count, _, _, server) = server_with_options(mail_at.clone(), true, stalled_at.clone(), closed.clone()).await;
    let db = Arc::new(Database::open_in_memory().unwrap());
    let at = scheduler::now_ms() + 1300;
    insert_task(&db, at, port);
    let mut settings = db.get_settings().unwrap();
    settings.smtp_preconnect_enabled = true;
    settings.smtp_preconnect_lead_seconds = 1;
    db.save_settings(&settings).unwrap();
    let runner = tokio::spawn(scheduler::run_scheduler(state(db.clone())));
    timeout(Duration::from_millis(1100), async {
        while stalled_at.load(Ordering::SeqCst) == 0 { sleep(Duration::from_millis(5)).await; }
    }).await.expect("预热未在触发前进入 AUTH");
    assert!(stalled_at.load(Ordering::SeqCst) < at);
    let task = wait_for(&db, TaskStatus::Accepted).await;
    assert_precision(&task, at);
    let mail_delay = mail_at.load(Ordering::SeqCst) - at;
    assert!((0..=100).contains(&mail_delay), "MAIL FROM 延迟 {mail_delay}ms");
    assert_eq!(count.load(Ordering::SeqCst), 2);
    timeout(Duration::from_secs(1), async {
        while closed.load(Ordering::SeqCst) == 0 { sleep(Duration::from_millis(5)).await; }
    }).await.expect("未完成的预热连接未关闭");
    assert!(!task.smtp_transcript.iter().any(|e| e.stage == "preconnect" && e.ok));
    runner.abort(); server.abort();
}
fn state(db: Arc<Database>) -> AppState {
    AppState::with_smtp_password_loader(db, Arc::new(Sink), Arc::new(|id| {
        assert_eq!(id, "sender");
        Ok(Some(SMTP_PASSWORD.into()))
    }))
}
async fn wait_for(db: &Database, status: TaskStatus) -> MailTask {
    timeout(Duration::from_secs(5), async {
        loop {
            let task = db.get_task("task").unwrap().unwrap();
            if task.status == status { return task; }
            sleep(Duration::from_millis(5)).await;
        }
    }).await.expect("任务未进入预期终态")
}
fn assert_precision(task: &MailTask, at: i64) {
    let delay = task.started_at.unwrap() - at;
    assert!((0..=100).contains(&delay), "触发延迟 {delay}ms");
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn scheduled_delivery_is_never_early_and_within_100ms() {
    let (port, count, accepted, _, server) = server().await;
    let db = Arc::new(Database::open_in_memory().unwrap());
    let at = scheduler::now_ms() + 450;
    insert_task(&db, at, port);
    let runner = tokio::spawn(scheduler::run_scheduler(state(db.clone())));
    let task = wait_for(&db, TaskStatus::Accepted).await;
    assert_precision(&task, at);
    assert!((0..=100).contains(&(accepted.load(Ordering::SeqCst) - at)));
    assert_eq!(count.load(Ordering::SeqCst), 1);
    runner.abort(); server.abort();
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn future_task_survives_restart() {
    let (port, count, accepted, _, server) = server().await;
    let path = std::env::temp_dir().join(format!("dmail-test-{}.sqlite3", uuid::Uuid::new_v4()));
    let at = scheduler::now_ms() + 600;
    {
        let db = Arc::new(Database::open(&path).unwrap());
        insert_task(&db, at, port);
        let runner = tokio::spawn(scheduler::run_scheduler(state(db)));
        tokio::task::yield_now().await;
        runner.abort(); let _ = runner.await;
    }
    let db = Arc::new(Database::open(&path).unwrap());
    db.recover_on_startup(scheduler::now_ms(), 5).unwrap();
    let runner = tokio::spawn(scheduler::run_scheduler(state(db.clone())));
    let task = wait_for(&db, TaskStatus::Accepted).await;
    assert_precision(&task, at);
    assert!((0..=100).contains(&(accepted.load(Ordering::SeqCst) - at)));
    assert_eq!(count.load(Ordering::SeqCst), 1);
    runner.abort(); let _ = runner.await; drop(db); server.abort();
    let _ = std::fs::remove_file(path);
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn late_task_is_missed_without_smtp_connection() {
    let (port, count, _accepted, _, server) = server().await;
    let db = Arc::new(Database::open_in_memory().unwrap());
    insert_task(&db, scheduler::now_ms() - 10_000, port);
    let runner = tokio::spawn(scheduler::run_scheduler(state(db.clone())));
    let task = wait_for(&db, TaskStatus::Missed).await;
    assert_eq!(task.started_at, None);
    assert_eq!(count.load(Ordering::SeqCst), 0);
    runner.abort(); server.abort();
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn scheduled_attachment_roundtrip_and_shared_cleanup() {
    let (port, _, accepted, message, server) = server().await;
    let db = Arc::new(Database::open_in_memory().unwrap());
    let root = std::env::temp_dir().join(format!("dmail-attachment-test-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let source = root.join("attachment.txt");
    let bytes = b"attachment snapshot content \x00\xff";
    std::fs::write(&source, bytes).unwrap();
    let store = Arc::new(dmail_lib::attachments::AttachmentStore::new(root.join("store")));
    let at = scheduler::now_ms() + 500;
    insert_task(&db, at, port);
    let att = store.store_local_file(&source, false, 0, 78).unwrap();
    let input = UpdateTaskInput { sender_email: SMTP_USERNAME.into(), recipient_email: "recipient@example.com".into(), subject: "test".into(), body: "test".into(), timezone: "UTC".into(), scheduled_at: at, attachments: vec![], compress_images: None };
    db.update_scheduled_task("task", &input, vec![att.clone()]).unwrap();
    let mut copy = db.get_task("task").unwrap().unwrap();
    copy.id = "copy".into();
    copy.status = TaskStatus::Cancelled;
    db.insert_task(&copy).unwrap();
    let state = AppState::with_attachments_and_loader(db.clone(), store.clone(), Arc::new(Sink), Arc::new(|_| Ok(Some(SMTP_PASSWORD.into()))));
    let runner = tokio::spawn(scheduler::run_scheduler(state));
    let task = wait_for(&db, TaskStatus::Accepted).await;
    assert_precision(&task, at);
    assert!((0..=100).contains(&(accepted.load(Ordering::SeqCst) - at)));
    let msg = message.lock().unwrap().clone();
    assert!(msg.to_ascii_lowercase().contains("multipart/mixed"));
    let encoded = msg.split("Content-Transfer-Encoding: base64\r\n\r\n").nth(1).unwrap().split("\r\n--").next().unwrap().replace("\r\n", "");
    assert_eq!(STANDARD.decode(encoded).unwrap(), bytes);
    db.delete_terminal_task("task").unwrap();
    assert_eq!(store.cleanup_unreferenced(&db).unwrap(), 0);
    assert!(store.resolve_safe_path(&att.storage_key).is_ok());
    db.delete_terminal_task("copy").unwrap();
    assert_eq!(store.cleanup_unreferenced(&db).unwrap(), 1);
    assert!(store.resolve_safe_path(&att.storage_key).is_err());
    runner.abort(); server.abort();
    std::fs::remove_dir_all(root).unwrap();
}
