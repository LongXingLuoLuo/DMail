use dmail_lib::imap::{lookup_message_on_stream, parse_imap_internaldate, ImapLookupOutcome};
use tokio::{io::{AsyncBufReadExt, AsyncWriteExt, BufReader}, net::{TcpListener, TcpStream}};

#[test]
fn internaldate_offsets_and_precision() {
    let a = parse_imap_internaldate(" 5-Nov-2026 09:05:03 +0800").unwrap();
    let b = parse_imap_internaldate(" 5-Nov-2026 01:05:03 +0000").unwrap();
    let c = parse_imap_internaldate(" 4-Nov-2026 20:05:03 -0500").unwrap();
    assert_eq!(a, b); assert_eq!(b, c); assert_eq!(a % 1000, 0);
    assert!(parse_imap_internaldate("invalid").is_err());
}

async fn run_mock(scenario: u8) -> (ImapLookupOutcome, Vec<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let (socket, _) = listener.accept().await.unwrap(); let mut io = BufReader::new(socket); let mut commands = Vec::new();
        io.get_mut().write_all(b"* OK mock ready\r\n").await.unwrap();
        let mut folder = String::new();
        loop {
            let mut line = String::new(); if io.read_line(&mut line).await.unwrap() == 0 { break; }
            let trimmed = line.trim_end().to_string(); commands.push(trimmed.clone());
            let mut parts = trimmed.splitn(2, ' '); let tag = parts.next().unwrap(); let cmd = parts.next().unwrap_or("");
            let response = if cmd.starts_with("LOGIN ") {
                if scenario == 3 { format!("{tag} NO Authentication failed pass\r\n") } else {
                    io.get_mut().write_all(b"+ username\r\n").await.unwrap();
                    let mut user = String::new(); io.read_line(&mut user).await.unwrap(); commands.push(user.trim_end().to_string());
                    io.get_mut().write_all(b"+ password\r\n").await.unwrap();
                    let mut pass = String::new(); io.read_line(&mut pass).await.unwrap(); commands.push(pass.trim_end().to_string());
                    format!("{tag} OK LOGIN completed\r\n")
                }
            } else if cmd.starts_with("LIST ") { format!("* LIST (\\Junk) \"/\" \"Spam\"\r\n{tag} OK LIST completed\r\n") }
            else if cmd.starts_with("EXAMINE ") { folder = cmd.to_string(); format!("{tag} OK EXAMINE completed\r\n") }
            else if cmd.starts_with("UID SEARCH ") { let hit = ((scenario == 1 || scenario == 5) && folder.contains("INBOX")) || (scenario == 2 && folder.contains("Spam")); format!("* SEARCH{}\r\n{tag} OK SEARCH completed\r\n", if hit { " 2 42" } else { "" }) }
            else if cmd.starts_with("UID FETCH ") {
                let uid = if cmd.starts_with("UID FETCH 42 ") { 42 } else { 2 };
                let id = if scenario == 5 && uid == 42 { "<other-id@example.org>" } else { "<id@example.org>" };
                format!("* 1 FETCH (UID {uid} INTERNALDATE \"26-Nov-2026 15:00:01 +0800\" BODY[HEADER.FIELDS (MESSAGE-ID)] {{{}}}\r\nMessage-ID: {id}\r\n\r\n)\r\n{tag} OK FETCH completed\r\n", 16 + id.len())
            }
            else if cmd == "LOGOUT" { io.get_mut().write_all(format!("* BYE logout\r\n{tag} OK LOGOUT completed\r\n").as_bytes()).await.unwrap(); break; }
            else { panic!("unexpected command {trimmed}") };
            io.get_mut().write_all(response.as_bytes()).await.unwrap();
        }
        commands
    });
    let stream = TcpStream::connect(addr).await.unwrap();
    let result = lookup_message_on_stream(stream, "user", "pass", "id@example.org").await;
    (result, server.await.unwrap())
}
#[tokio::test]
async fn inbox_hit_is_read_only() {
    let (result, commands) = run_mock(1).await;
    assert_eq!(result, ImapLookupOutcome::Found { received_at_ms: parse_imap_internaldate("26-Nov-2026 15:00:01 +0800").unwrap(), folder: "INBOX".into() });
    assert!(commands.iter().any(|s| s.contains("EXAMINE \"INBOX\""))); assert!(!commands.iter().any(|s| s.contains(" SELECT ")));
    assert!(commands.iter().any(|s| s.contains("UID SEARCH HEADER Message-ID \"<id@example.org>\"")));
}
#[tokio::test]
async fn junk_fallback() { let (result, commands) = run_mock(2).await; assert!(matches!(result, ImapLookupOutcome::Found { folder, .. } if folder == "Spam")); assert!(commands.iter().any(|s| s.contains("EXAMINE \"Spam\""))); }
#[tokio::test]
async fn auth_failure() { let (result, _) = run_mock(3).await; assert!(matches!(result, ImapLookupOutcome::Error { reason } if reason.contains("认证失败") && !reason.contains("pass") && !reason.contains("Authentication failed"))); }
#[tokio::test]
async fn not_found() { let (result, _) = run_mock(4).await; assert!(matches!(result, ImapLookupOutcome::NotFound { .. })); }
#[tokio::test]
async fn substring_match_is_filtered() {
    let (result, commands) = run_mock(5).await;
    assert!(matches!(result, ImapLookupOutcome::Found { .. }));
    assert!(commands.iter().any(|s| s.contains("UID FETCH 42 ")));
    assert!(commands.iter().any(|s| s.contains("UID FETCH 2 ")));
}
