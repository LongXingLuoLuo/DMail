use std::{io::{self, Write}, path::PathBuf};
use chrono::{Local, TimeZone};
use dmail_lib::{db::Database, imap::{fetch_recent_messages, normalize_message_id, RecentImapMail}, models::{MailTask, RecipientRecord}, scheduler::recipient_credentials};
use serde::Serialize;

const HELP: &str = "DMail IMAP 只读查看器\n用法：dmail-imap-viewer [选项]\n  -h, --help             显示帮助\n  --db <PATH>            数据库路径\n  -r, --recipient <值>   收件人 ID、邮箱或 all\n  -n, --limit <N>        最近邮件数量（1-100，默认 15）\n  --only-matched         仅显示 DMail 邮件\n  --list-recipients      列出收件人与凭据状态，不联网\n  --json                 输出 JSON\n  -i, --interactive      交互模式\n无参数时自动进入交互模式。";

#[derive(Default)]
struct Options { db: Option<PathBuf>, recipient: Option<String>, limit: Option<usize>, matched: bool, list: bool, json: bool, interactive: bool, help: bool }
impl Options {
    fn is_interactive(&self) -> bool { self.interactive || (!self.list && !self.json && self.recipient.is_none()) }
}
fn parse_args(args: impl IntoIterator<Item=String>) -> Result<Options, String> {
    let mut o = Options::default(); let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "-h" | "--help" => o.help = true,
            "--db" => o.db = Some(args.next().ok_or("--db 缺少路径")?.into()),
            "-r" | "--recipient" => o.recipient = Some(args.next().ok_or("--recipient 缺少值")?),
            "-n" | "--limit" => { let n = args.next().ok_or("--limit 缺少数量")?.parse::<usize>().map_err(|_| "数量必须是 1-100 的整数")?; if !(1..=100).contains(&n) { return Err("数量必须是 1-100 的整数".into()); } o.limit = Some(n); }
            "--only-matched" => o.matched = true, "--list-recipients" => o.list = true, "--json" => o.json = true,
            "-i" | "--interactive" => o.interactive = true,
            _ => return Err(format!("未知参数：{arg}")),
        }
    }
    Ok(o)
}
fn default_db() -> Result<PathBuf, String> {
    #[cfg(windows)]
    let base = std::env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(target_os="macos")]
    let base = std::env::var_os("HOME").map(|p| PathBuf::from(p).join("Library/Application Support"));
    #[cfg(not(any(windows, target_os="macos")))]
    let base = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|p| PathBuf::from(p).join(".local/share")));
    Ok(base.ok_or("无法确定应用数据目录，请使用 --db 指定数据库")?.join("com.dmail.app").join("dmail.sqlite3"))
}
fn match_task<'a>(mail: &RecentImapMail, tasks: &'a [MailTask]) -> Option<&'a MailTask> {
    let ids = [&mail.message_id, &mail.dmail_id, &mail.oq_msg_id];
    tasks.iter().find(|t| ids.iter().filter_map(|id| id.as_deref()).any(|id| !normalize_message_id(id).is_empty() && normalize_message_id(id).eq_ignore_ascii_case(normalize_message_id(&t.message_id))))
}
fn duration(ms: i64) -> String {
    let sign = if ms < 0 { "-" } else { "+" }; let n = ms.unsigned_abs();
    if n < 1000 { format!("{sign}{n}ms") } else { format!("{sign}{}.{:01}s", n / 1000, (n % 1000) / 100) }
}
fn local_time(ms: i64) -> String { Local.timestamp_millis_opt(ms).single().map(|d| d.format("%Y-%m-%d %H:%M:%S").to_string()).unwrap_or_else(|| ms.to_string()) }
fn width(c: char) -> usize {
    let n = c as u32;
    if matches!(n, 0x1100..=0x115f | 0x2329..=0x232a | 0x2e80..=0xa4cf | 0xac00..=0xd7a3 | 0xf900..=0xfaff | 0xfe10..=0xfe19 | 0xfe30..=0xfe6f | 0xff00..=0xff60 | 0xffe0..=0xffe6 | 0x1f300..=0x1faff | 0x20000..=0x3fffd) { 2 } else { 1 }
}
fn cell(s: &str, max: usize) -> String {
    let mut out = String::new(); let mut used = 0;
    for c in s.chars() { let c = if c.is_control() { ' ' } else { c }; let w = width(c); if used + w > max { break; } out.push(c); used += w; }
    out.push_str(&" ".repeat(max - used)); out
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct TaskMatch { id: String, message_id: String, smtp_delta_ms: Option<i64>, scheduled_delta_ms: Option<i64> }
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct MailResult { #[serde(flatten)] mail: RecentImapMail, received_at_local: String, task: Option<TaskMatch> }
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct RecipientResult { recipient_id: String, recipient_email: String, mails: Vec<MailResult> }
fn task_info(mail: &RecentImapMail, tasks: &[MailTask]) -> Option<TaskMatch> {
    match_task(mail, tasks).map(|t| TaskMatch { id: t.id.clone(), message_id: t.message_id.clone(), smtp_delta_ms: t.smtp_accepted_at.map(|v| mail.received_at_ms.saturating_sub(v)), scheduled_delta_ms: t.scheduled_at.map(|v| mail.received_at_ms.saturating_sub(v)) })
}
async fn query(r: &RecipientRecord, tasks: &[MailTask], limit: usize, only: bool) -> Result<RecipientResult, String> {
    if !r.imap_enabled { return Err("未启用 IMAP".into()); }
    let creds = recipient_credentials(r)?;
    let mails = fetch_recent_messages(&creds, limit).await?.into_iter().filter_map(|mail| {
        let task = task_info(&mail, tasks); if only && task.is_none() { return None; }
        Some(MailResult { received_at_local: local_time(mail.received_at_ms), mail, task })
    }).collect();
    Ok(RecipientResult { recipient_id: r.id.clone(), recipient_email: r.email.clone(), mails })
}
fn print_result(result: &RecipientResult, path: &std::path::Path) {
    println!("\n{} | 数据库：{} | {} 封 | DMail 命中 {} 封", result.recipient_email, path.display(), result.mails.len(), result.mails.iter().filter(|m| m.task.is_some()).count());
    println!("序号 | 收到时间            | 文件夹     | 发件人                   | 主题                     | DMail关联与耗时");
    for (i, m) in result.mails.iter().enumerate() {
        let info = m.task.as_ref().map(|t| {
            let mut parts = Vec::new(); if let Some(n) = t.smtp_delta_ms { parts.push(format!("SMTP {}", duration(n))); } if let Some(n) = t.scheduled_delta_ms { parts.push(format!("预约 {}", duration(n))); }
            if parts.is_empty() { "[DMail]".into() } else { format!("[DMail] {}", parts.join(" / ")) }
        }).unwrap_or_else(|| "-".into());
        println!("{:4} | {} | {} | {} | {} | {}", i+1, m.received_at_local, cell(&m.mail.folder, 10), cell(m.mail.from.as_deref().unwrap_or("-"), 24), cell(m.mail.subject.as_deref().unwrap_or("-"), 24), info);
    }
}
fn prompt(msg: &str) -> Result<String, String> {
    print!("{msg}"); io::stdout().flush().map_err(|e| e.to_string())?;
    let mut line = String::new(); if io::stdin().read_line(&mut line).map_err(|e| e.to_string())? == 0 { return Err("输入已结束".into()); }
    Ok(line.trim().to_owned())
}
fn status(r: &RecipientRecord) -> String {
    if !r.imap_enabled { "未启用 IMAP".into() } else { match recipient_credentials(r) { Ok(_) => "IMAP 已配置，凭据可用".into(), Err(e) => format!("IMAP 不可用：{e}") } }
}
fn choose(recipients: &[RecipientRecord]) -> Result<Vec<usize>, String> {
    let mut usable = Vec::new();
    for (i, r) in recipients.iter().enumerate() {
        let state = status(r); println!("{}: {} ({})", i+1, r.email, state);
        if r.imap_enabled && recipient_credentials(r).is_ok() { usable.push(i); }
    }
    if usable.is_empty() { return Err("没有已启用且凭据完整的 IMAP 收件人".into()); }
    if usable.len() == 1 { println!("自动选择 {}", recipients[usable[0]].email); return Ok(usable); }
    loop {
        let input = prompt("输入序号选择收件人，或输入 a 查询全部：")?;
        if input.eq_ignore_ascii_case("a") { return Ok(usable); }
        if let Ok(n) = input.parse::<usize>() { if n > 0 && usable.contains(&(n-1)) { return Ok(vec![n-1]); } }
        println!("无效选择，请重试。");
    }
}
async fn run(o: Options) -> Result<(), String> {
    if o.help { println!("{HELP}"); return Ok(()); }
    let interactive = o.is_interactive();
    if interactive && o.json { return Err("--json 不能与交互模式同时使用".into()); }
    if o.json && !o.list && o.recipient.is_none() { return Err("--json 需要配合 --recipient 或 --list-recipients 使用".into()); }
    let path = match o.db { Some(p) => p, None => default_db()? };
    let db = Database::open_read_only(&path)?;
    let recipients = db.list_recipients()?;
    if o.list {
        if o.json {
            let entries: Vec<_> = recipients.iter().map(|r| serde_json::json!({"id":r.id,"email":r.email,"imapEnabled":r.imap_enabled,"status":status(r)})).collect();
            println!("{}", serde_json::to_string_pretty(&entries).map_err(|e| e.to_string())?);
        } else { for r in &recipients { println!("{} | {} | {}", r.id, r.email, status(r)); } }
        return Ok(());
    }
    let mut selected = if let Some(ref value) = o.recipient {
        let v = value.to_lowercase();
        let exact: Vec<_> = recipients.iter().enumerate().filter(|(_, r)| r.id == *value || r.email.eq_ignore_ascii_case(value)).map(|(i, _)| i).collect();
        if !exact.is_empty() { exact } else { recipients.iter().enumerate().filter(|(_, r)| if v == "all" { r.imap_enabled } else { r.email.to_lowercase().contains(&v) }).map(|(i, _)| i).collect() }
    } else if interactive { choose(&recipients)? } else { return Err("请用 --recipient 指定收件人或使用 --interactive".into()); };
    if selected.is_empty() { return Err("没有匹配的收件人".into()); }
    let mut limit = o.limit.unwrap_or(15); let mut only = o.matched;
    loop {
        let tasks = db.list_tasks()?;
        let mut output = Vec::new();
        for &i in &selected {
            match query(&recipients[i], &tasks, limit, only).await {
                Ok(result) => { if !o.json { print_result(&result, &path); } output.push(result); }
                Err(e) if interactive => { eprintln!("{} 查询失败：{e}", recipients[i].email); let _ = prompt("按 Enter 返回："); }
                Err(e) => return Err(format!("{} 查询失败：{e}", recipients[i].email)),
            }
        }
        if o.json { println!("{}", serde_json::to_string_pretty(&output).map_err(|e| e.to_string())?); }
        if !interactive { break; }
        match prompt(&format!("\n[Enter] 刷新  [n] 改条数  [c] 切换收件人  [m] 仅看DMail({})  [q] 退出：", if only { "开" } else { "关" }))?.to_lowercase().as_str() {
            "q" => break,
            "m" => only = !only,
            "c" => match choose(&recipients) { Ok(v) => selected = v, Err(e) => eprintln!("{e}") },
            "n" => { let n = prompt("数量（1-100）：")?; match n.parse::<usize>() { Ok(n) if (1..=100).contains(&n) => limit = n, _ => println!("数量无效") } }
            _ => (),
        }
    }
    Ok(())
}
#[tokio::main]
async fn main() {
    #[cfg(windows)]
    unsafe { windows_sys::Win32::System::Console::SetConsoleOutputCP(65001); windows_sys::Win32::System::Console::SetConsoleCP(65001); }
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (interactive, result) = match parse_args(args.clone()) {
        Ok(o) => { let interactive = !o.help && o.is_interactive(); (interactive, run(o).await) },
        Err(e) => {
            let help = args.iter().any(|a| a == "-h" || a == "--help");
            let forced = args.iter().any(|a| a == "-i" || a == "--interactive");
            let oneshot = args.iter().any(|a| matches!(a.as_str(), "-r" | "--recipient" | "--list-recipients" | "--json"));
            (!help && (forced || !oneshot), Err(e))
        }
    };
    if let Err(e) = result { eprintln!("错误：{e}"); if interactive { let _ = prompt("按 Enter 退出："); } std::process::exit(1); }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn args_and_duration() {
        assert_eq!(parse_args(["-n".into(), "20".into()]).unwrap().limit, Some(20));
        assert!(parse_args(["-n".into(), "0".into()]).is_err());
        assert_eq!(duration(1200), "+1.2s"); assert_eq!(duration(-123), "-123ms");
    }
    #[test] fn interactive_detection() {
        assert!(parse_args(["--db".into(), "bad.sqlite3".into()]).unwrap().is_interactive());
        assert!(parse_args(["-n".into(), "30".into()]).unwrap().is_interactive());
        assert!(!parse_args(["--json".into()]).unwrap().is_interactive());
        assert!(!parse_args(["--recipient".into(), "x".into()]).unwrap().is_interactive());
        assert!(!parse_args(["--list-recipients".into()]).unwrap().is_interactive());
        assert!(parse_args(["--interactive".into(), "--json".into()]).unwrap().is_interactive());
    }
    #[test] fn cjk_cells() { assert_eq!(cell("中ab文", 4), "中ab"); assert_eq!(cell("中文", 3), "中 "); }
    #[test] fn matches_each_header_using_normalized_task_id() {
        let task: MailTask = serde_json::from_value(serde_json::json!({
            "id":"t", "mode":"scheduled", "status":"accepted", "senderEmail":"a@b", "recipientEmail":"c@d",
            "smtpHost":"smtp.example.org", "smtpPort":465, "smtpUsername":"sender@example.org",
            "subject":"s", "body":"b", "messageId":"<ID@Example.org>", "timezone":"UTC",
            "scheduledAt":100, "smtpAcceptedAt":200, "imapStatus":"not_configured", "clockJumpDetected":false,
            "smtpTranscript":[], "createdAt":1, "updatedAt":1
        })).unwrap();
        let mut mail = RecentImapMail { folder:"INBOX".into(), uid:None, sequence:1, received_at_ms:1500, message_id:None, dmail_id:None, oq_msg_id:None, from:None, subject:None, date_header:None };
        for field in 0..3 {
            mail.message_id = None; mail.dmail_id = None; mail.oq_msg_id = None;
            match field { 0 => mail.message_id = Some(" <id@example.org> ".into()), 1 => mail.dmail_id = Some("id@example.org".into()), _ => mail.oq_msg_id = Some("<ID@EXAMPLE.ORG>".into()) }
            let info = task_info(&mail, std::slice::from_ref(&task)).unwrap();
            assert_eq!(info.smtp_delta_ms, Some(1300)); assert_eq!(info.scheduled_delta_ms, Some(1400));
        }
        mail.oq_msg_id = Some("different".into()); assert!(match_task(&mail, &[task]).is_none());
    }
}
