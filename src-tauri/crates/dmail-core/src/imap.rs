use crate::models::{ImapSecurity, ImapTestResult, RecipientRecord};
use chrono::DateTime;
use std::{sync::Arc, time::{Duration, Instant}};
use tokio::{io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader}, net::TcpStream, time::{timeout, sleep_until, Instant as TokioInstant}};
use tokio_rustls::{rustls::{ClientConfig, RootCertStore, pki_types::ServerName}, TlsConnector};

#[derive(Clone, Debug)]
pub struct ImapCredentials { pub host: String, pub port: u16, pub security: ImapSecurity, pub username: String, pub password: String }

pub fn recipient_credentials(recipient: &RecipientRecord) -> Result<ImapCredentials, String> {
    let password = crate::credentials::get_imap_password(&recipient.id)?.filter(|s| !s.is_empty()).ok_or("缺少 IMAP 密码")?;
    Ok(ImapCredentials { host: recipient.imap_host.clone().filter(|s| !s.trim().is_empty()).ok_or("缺少 IMAP 主机")?, port: recipient.imap_port.ok_or("缺少 IMAP 端口")?, security: recipient.imap_security, username: recipient.imap_username.clone().filter(|s| !s.trim().is_empty()).ok_or("缺少 IMAP 用户名")?, password })
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ImapLookupOutcome { Found { received_at_ms: i64, folder: String }, NotFound { reason: String }, Error { reason: String } }

const STEP: Duration = Duration::from_secs(15);
const NOT_FOUND: &str = "暂未查到匹配邮件（60 秒自动轮询已结束，可手动重查）";
type Io = Box<dyn AsyncIo + Send + Unpin>;
trait AsyncIo: AsyncRead + AsyncWrite {}
impl<T: AsyncRead + AsyncWrite> AsyncIo for T {}

pub fn parse_imap_internaldate(raw: &str) -> Result<i64, String> {
    let raw = raw.trim().trim_matches('"').trim();
    DateTime::parse_from_str(raw, "%e-%b-%Y %H:%M:%S %z").map(|d| d.timestamp() * 1000).map_err(|e| format!("无效 INTERNALDATE: {e}"))
}
fn quoted(s: &str) -> Result<String, String> {
    if s.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0) { return Err("IMAP 参数包含非法控制字符".into()); }
    Ok(format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"")))
}
fn can_quote(s: &str) -> bool {
    s.bytes().all(|b| (0x01..=0x7f).contains(&b) && b != b'\r' && b != b'\n')
}
fn login_rejection(response: &str) -> String {
    let status = response.split_whitespace().nth(1).unwrap_or("");
    if status.eq_ignore_ascii_case("BAD") { "IMAP 登录命令被服务器拒绝（协议语法不兼容）".into() }
    else { "IMAP 认证失败：账号或密码/授权码被服务器拒绝".into() }
}
fn supports_id(lines: &[String]) -> bool {
    lines.iter().any(|line| {
        let mut tokens = line.split_whitespace();
        tokens.next() == Some("*") && tokens.next().map(|s| s.eq_ignore_ascii_case("CAPABILITY")).unwrap_or(false)
            && tokens.any(|s| s.eq_ignore_ascii_case("ID"))
    })
}
struct Session<S> { io: BufReader<S>, tag: u32 }
enum FetchItem { Line(String), Literal(String) }
impl<S: AsyncRead + AsyncWrite + Unpin> Session<S> {
    fn new(io: S, tag: u32) -> Self { Self { io: BufReader::new(io), tag } }
    async fn line(&mut self) -> Result<String, String> {
        let mut line = String::new();
        let n = timeout(STEP, self.io.read_line(&mut line)).await.map_err(|_| "IMAP 读取超时".to_string())?.map_err(|e| e.to_string())?;
        if n == 0 { return Err("IMAP 连接意外关闭".into()); }
        Ok(line)
    }
    async fn write(&mut self, data: &str) -> Result<(), String> {
        timeout(STEP, self.io.get_mut().write_all(data.as_bytes())).await.map_err(|_| "IMAP 写入超时".to_string())?.map_err(|e| e.to_string())
    }
    async fn greeting(&mut self) -> Result<(), String> {
        let l = self.line().await?;
        if !l.to_ascii_uppercase().starts_with("* OK") { return Err(format!("IMAP greeting 失败: {}", l.trim())); } Ok(())
    }
    fn next_tag(&mut self) -> String { let t = format!("A{:03}", self.tag); self.tag += 1; t }
    async fn response(&mut self, tag: &str) -> Result<Vec<String>, String> {
        let mut lines = Vec::new();
        loop { let l = self.line().await?; let mut parts = l.split_whitespace();
            if parts.next().map(|x| x.eq_ignore_ascii_case(tag)).unwrap_or(false) {
                if parts.next().map(|x| x.eq_ignore_ascii_case("OK")).unwrap_or(false) { return Ok(lines); }
                return Err(format!("IMAP 命令失败: {}", l.trim()));
            }
            lines.push(l);
        }
    }
    async fn command(&mut self, cmd: &str) -> Result<Vec<String>, String> {
        let tag = self.next_tag(); self.write(&format!("{tag} {cmd}\r\n")).await?; self.response(&tag).await
    }
    async fn fetch_command(&mut self, cmd: &str) -> Result<Vec<FetchItem>, String> {
        let tag = self.next_tag(); self.write(&format!("{tag} {cmd}\r\n")).await?;
        let mut lines = Vec::new();
        loop {
            let line = self.line().await?;
            let mut parts = line.split_whitespace();
            if parts.next().is_some_and(|p| p.eq_ignore_ascii_case(&tag)) {
                if parts.next().is_some_and(|p| p.eq_ignore_ascii_case("OK")) { return Ok(lines); }
                return Err(format!("IMAP 命令失败: {}", line.trim()));
            }
            let len = line.trim_end().rsplit_once('{').and_then(|(_, n)| n.strip_suffix('}')).and_then(|n| n.parse::<usize>().ok());
            lines.push(FetchItem::Line(line));
            if let Some(len) = len {
                if len > 16 * 1024 * 1024 { return Err("IMAP 邮件头过大".into()); }
                let mut bytes = vec![0; len];
                timeout(STEP, self.io.read_exact(&mut bytes)).await.map_err(|_| "IMAP 读取超时".to_string())?.map_err(|e| e.to_string())?;
                lines.push(FetchItem::Literal(String::from_utf8_lossy(&bytes).into_owned()));
            }
        }
    }
    async fn identify(&mut self) -> Result<(), String> {
        let lines = match self.command("CAPABILITY").await {
            Ok(lines) => lines,
            Err(e) if e.starts_with("IMAP 命令失败: ") => return Ok(()),
            Err(e) => return Err(e),
        };
        if supports_id(&lines) {
            match self.command(&format!("ID (\"name\" \"DMail\" \"version\" \"{}\" \"vendor\" \"DMail\" \"contact\" \"support@dmail.app\")", env!("CARGO_PKG_VERSION"))).await {
                Ok(_) => (),
                Err(e) if e.starts_with("IMAP 命令失败: ") => (),
                Err(e) => return Err(e),
            }
        }
        Ok(())
    }
    async fn login(&mut self, user: &str, pass: &str) -> Result<(), String> {
        if user.bytes().chain(pass.bytes()).any(|b| b == 0 || b == b'\r' || b == b'\n') {
            return Err("IMAP 参数包含非法控制字符".into());
        }
        if can_quote(user) && can_quote(pass) {
            return self.command(&format!("LOGIN {} {}", quoted(user)?, quoted(pass)?)).await
                .map(|_| ()).map_err(|e| match e.strip_prefix("IMAP 命令失败: ") {
                    Some(response) => login_rejection(response),
                    None => e,
                });
        }
        // Synchronizing literals allow UTF-8 credentials.
        let tag = self.next_tag();
        self.write(&format!("{tag} LOGIN {{{}}}\r\n", user.len())).await?;
        let continuation = self.line().await?;
        if !continuation.starts_with('+') { return Err(login_rejection(&continuation)); }
        self.write(&format!("{user} {{{}}}\r\n", pass.len())).await?;
        let continuation = self.line().await?;
        if !continuation.starts_with('+') { return Err(login_rejection(&continuation)); }
        self.write(&format!("{pass}\r\n")).await?;
        self.response(&tag).await.map(|_| ()).map_err(|e| match e.strip_prefix("IMAP 命令失败: ") {
            Some(response) => login_rejection(response),
            None => e,
        })
    }
    async fn logout(&mut self) { let _ = self.command("LOGOUT").await; }
}
async fn connect(creds: &ImapCredentials) -> Result<Session<Io>, String> {
    let tcp = timeout(Duration::from_secs(10), TcpStream::connect((creds.host.as_str(), creds.port))).await.map_err(|_| "IMAP 连接超时".to_string())?.map_err(|e| e.to_string())?;
    let mut tag = 1;
    let tcp = if creds.security == ImapSecurity::Starttls {
        let mut s = Session::new(tcp, tag); s.greeting().await?; s.command("STARTTLS").await?; tag = s.tag;
        // No TLS bytes can legitimately arrive before the client sends ClientHello.
        if !s.io.buffer().is_empty() { return Err("STARTTLS 响应包含意外数据".into()); }
        s.io.into_inner()
    } else { tcp };
    let roots = RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let config = ClientConfig::builder().with_root_certificates(roots).with_no_client_auth();
    let name = ServerName::try_from(creds.host.clone()).map_err(|e| format!("无效 TLS 主机名: {e}"))?;
    let tls = timeout(Duration::from_secs(10), TlsConnector::from(Arc::new(config)).connect(name, tcp)).await.map_err(|_| "TLS 握手超时".to_string())?.map_err(|e| format!("TLS 握手失败: {e}"))?;
    let mut s = Session::new(Box::new(tls) as Io, tag);
    if creds.security == ImapSecurity::Ssl { s.greeting().await?; }
    Ok(s)
}
// LIST mailbox names are either quoted strings (with escapes) or atoms.
fn list_mailboxes(lines: &[String]) -> Vec<(String, bool)> {
    let mut result = Vec::new();
    for line in lines {
        let trimmed = line.trim();
        if !trimmed.to_ascii_uppercase().starts_with("* LIST ") { continue; }
        let Some(open) = trimmed.find('(') else { continue }; let Some(close_rel) = trimmed[open..].find(')') else { continue }; let close = open + close_rel;
        let junk = trimmed[open+1..close].split_whitespace().any(|x| x.eq_ignore_ascii_case("\\Junk"));
        let mut rest = trimmed[close+1..].trim_start();
        fn token<'a>(s: &'a str) -> Option<(String, &'a str)> {
            if let Some(mut r) = s.strip_prefix('"') { let mut out = String::new(); let mut escaped = false; while let Some(c) = r.chars().next() { r = &r[c.len_utf8()..]; if escaped { out.push(c); escaped = false; } else if c == '\\' { escaped = true; } else if c == '"' { return Some((out, r)); } else { out.push(c); } } None }
            else { let end = s.find(char::is_whitespace).unwrap_or(s.len()); if end == 0 { None } else { Some((s[..end].to_string(), &s[end..])) } }
        }
        let Some((_, r)) = token(rest) else { continue }; rest = r.trim_start();
        if let Some((name, _)) = token(rest) { result.push((name, junk)); }
    }
    result
}
pub fn normalize_message_id(id: &str) -> &str { id.trim().trim_matches(|c| c == '<' || c == '>').trim() }
fn normalize_id(id: &str) -> &str { normalize_message_id(id) }

fn target_folders(boxes: &[(String, bool)]) -> Vec<String> {
    let mut folders = vec!["INBOX".to_string()];
    for special in [true, false] { for (name, junk) in boxes {
        let known = ["junk", "spam", "junk e-mail", "bulk mail", "[gmail]/spam", "垃圾邮件", "&V4NXPpCuTvY-"].iter().any(|x| name.eq_ignore_ascii_case(x));
        if ((*junk && special) || (!*junk && !special && known)) && !folders.iter().any(|f| f.eq_ignore_ascii_case(name)) { folders.push(name.clone()); }
    }}
    folders
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentImapMail {
    pub folder: String, pub uid: Option<u32>, pub sequence: u32, pub received_at_ms: i64,
    pub message_id: Option<String>, pub dmail_id: Option<String>, pub oq_msg_id: Option<String>,
    pub from: Option<String>, pub subject: Option<String>, pub date_header: Option<String>,
}

pub fn decode_mime_header(raw: &str) -> String {
    use base64::Engine;
    fn word(s: &str) -> Option<(String, usize)> {
        let rest = s.strip_prefix("=?")?;
        let (charset, rest) = rest.split_once('?')?;
        let (encoding, rest) = rest.split_once('?')?;
        let end = rest.find("?=")?;
        if !charset.eq_ignore_ascii_case("utf-8") { return None; }
        let data = &rest[..end];
        let bytes = if encoding.eq_ignore_ascii_case("b") {
            base64::engine::general_purpose::STANDARD.decode(data).ok()?
        } else if encoding.eq_ignore_ascii_case("q") {
            let b = data.as_bytes(); let mut out = Vec::new(); let mut i = 0;
            while i < b.len() {
                if b[i] == b'_' { out.push(b' '); i += 1; }
                else if b[i] == b'=' {
                    if i + 2 >= b.len() { return None; }
                    let hex = |c: u8| (c as char).to_digit(16).map(|n| n as u8);
                    out.push(hex(b[i+1])? * 16 + hex(b[i+2])?); i += 3;
                } else { out.push(b[i]); i += 1; }
            }
            out
        } else { return None };
        Some((String::from_utf8(bytes).ok()?, s.len() - rest.len() + end + 2))
    }
    let mut result = String::new(); let mut rest = raw; let mut previous = false;
    while !rest.is_empty() {
        if let Some((decoded, n)) = word(rest) {
            result.push_str(&decoded); rest = &rest[n..]; previous = true; continue;
        }
        if previous {
            let len = rest.len() - rest.trim_start_matches(|c: char| c.is_ascii_whitespace()).len();
            if len > 0 && word(&rest[len..]).is_some() { rest = &rest[len..]; continue; }
        }
        let c = rest.chars().next().unwrap(); result.push(c); rest = &rest[c.len_utf8()..]; previous = false;
    }
    result
}

fn parse_viewer_fetch(lines: &[FetchItem], folder: &str) -> Vec<RecentImapMail> {
    let mut result = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let FetchItem::Line(line) = &lines[i] else { i += 1; continue };
        let mut p = line.split_whitespace();
        let seq = if p.next() == Some("*") { p.next().and_then(|v| v.parse::<u32>().ok()) } else { None };
        if seq.is_none() || !p.next().is_some_and(|v| v.eq_ignore_ascii_case("FETCH")) { i += 1; continue; }
        let mut metadata = line.clone();
        i += 1;
        let mut headers = Vec::<(String, String)>::new();
        if let Some(FetchItem::Literal(text)) = lines.get(i) {
            for line in text.lines() {
                if line.starts_with(' ') || line.starts_with('\t') {
                    if let Some((_, value)) = headers.last_mut() { value.push(' '); value.push_str(line.trim()); }
                } else if let Some((name, value)) = line.split_once(':') {
                    headers.push((name.to_owned(), value.trim().to_owned()));
                }
            }
            i += 1;
        }
        while let Some(FetchItem::Line(line)) = lines.get(i) {
            if line.starts_with("* ") { break; }
            metadata.push_str(line); i += 1;
        }
        let upper = metadata.to_ascii_uppercase();
        let uid = upper.match_indices("UID ").find(|(pos, _)| *pos == 0 || upper.as_bytes()[pos - 1].is_ascii_whitespace() || upper.as_bytes()[pos - 1] == b'(')
            .and_then(|(pos, _)| upper[pos+4..].split(|c: char| !c.is_ascii_digit()).next()).and_then(|s| s.parse().ok());
        let date = upper.find("INTERNALDATE").and_then(|pos| metadata[pos+12..].trim_start().strip_prefix('"')).and_then(|s| s.split_once('"')).and_then(|(s, _)| parse_imap_internaldate(s).ok());
        let Some(received_at_ms) = date else { continue };
        let header = |name: &str| headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.clone());
        result.push(RecentImapMail { folder: folder.into(), uid, sequence: seq.unwrap(), received_at_ms,
            message_id: header("Message-ID"), dmail_id: header("X-DMail-ID"), oq_msg_id: header("X-OQ-MSGID"),
            from: header("From").map(|s| decode_mime_header(&s)), subject: header("Subject").map(|s| decode_mime_header(&s)), date_header: header("Date") });
    }
    result
}

async fn fetch_recent<S: AsyncRead + AsyncWrite + Unpin>(mut s: Session<S>, username: &str, password: &str, limit: usize) -> Result<Vec<RecentImapMail>, String> {
    let result = async {
        s.login(username, password).await?; s.identify().await?;
        let folders = target_folders(&list_mailboxes(&s.command("LIST \"\" \"*\"").await?));
        let mut messages = Vec::new();
        for folder in folders {
            let lines = match s.command(&format!("EXAMINE {}", quoted(&folder)?)).await {
                Ok(lines) => lines,
                Err(e) if !folder.eq_ignore_ascii_case("INBOX") && e.starts_with("IMAP 命令失败:") => continue,
                Err(e) => return Err(e),
            };
            let exists = lines.iter().find_map(|line| { let mut p = line.split_whitespace(); if p.next()? != "*" { return None; } let n = p.next()?.parse::<u32>().ok()?; if p.next()?.eq_ignore_ascii_case("EXISTS") { Some(n) } else { None } }).unwrap_or(0);
            if exists == 0 { continue; }
            let count = u32::try_from(limit).unwrap_or(u32::MAX);
            let start = exists.saturating_sub(count.saturating_sub(1)).max(1);
            let lines = s.fetch_command(&format!("FETCH {start}:{exists} (UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (MESSAGE-ID X-DMAIL-ID X-OQ-MSGID FROM SUBJECT DATE)])")).await?;
            messages.extend(parse_viewer_fetch(&lines, &folder));
        }
        messages.sort_by(|a, b| b.received_at_ms.cmp(&a.received_at_ms).then_with(|| b.sequence.cmp(&a.sequence)));
        messages.truncate(limit); Ok(messages)
    }.await;
    s.logout().await; result
}

pub async fn fetch_recent_messages_on_stream<S: AsyncRead + AsyncWrite + Unpin>(stream: S, username: &str, password: &str, limit: usize) -> Result<Vec<RecentImapMail>, String> {
    if limit == 0 { return Ok(Vec::new()); }
    let mut s = Session::new(stream, 1); s.greeting().await?; fetch_recent(s, username, password, limit).await
}
pub async fn fetch_recent_messages(creds: &ImapCredentials, limit: usize) -> Result<Vec<RecentImapMail>, String> {
    if limit == 0 { return Ok(Vec::new()); }
    fetch_recent(connect(creds).await?, &creds.username, &creds.password, limit).await
}

#[derive(Default)]
struct RecentMessage { sequence: u32, date: Option<i64>, headers: Vec<(String, String)> }
impl RecentMessage {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value.as_str())
    }
}
fn recent_messages(lines: &[String]) -> Vec<RecentMessage> {
    let mut messages: Vec<RecentMessage> = Vec::new();
    let mut in_headers = false;
    for line in lines {
        let mut parts = line.split_whitespace();
        let sequence = if parts.next() == Some("*") { parts.next().and_then(|n| n.parse::<u32>().ok()) } else { None };
        let is_fetch = sequence.is_some() && parts.next().map(|s| s.eq_ignore_ascii_case("FETCH")).unwrap_or(false)
            && parts.next().map(|s| s.starts_with('(')).unwrap_or(false);
        if is_fetch {
            messages.push(RecentMessage { sequence: sequence.unwrap(), ..Default::default() });
            in_headers = line.trim_end().ends_with('}');
        }
        let Some(message) = messages.last_mut() else { continue };
        let upper = line.to_ascii_uppercase();
        if (is_fetch || !in_headers) && upper.contains("INTERNALDATE") {
            let pos = upper.find("INTERNALDATE").unwrap();
            if let Some(rest) = line[pos+12..].trim_start().strip_prefix('"') {
                if let Some(end) = rest.find('"') { message.date = parse_imap_internaldate(&rest[..end]).ok(); }
            }
        }
        if is_fetch { continue; }
        if !in_headers { continue; }
        if line.trim().is_empty() { in_headers = false; continue; }
        if line.trim() == ")" { in_headers = false; continue; }
        if line.starts_with(' ') || line.starts_with('\t') {
            if let Some((_, value)) = message.headers.last_mut() { value.push(' '); value.push_str(line.trim()); }
        } else if let Some((name, value)) = line.split_once(':') {
            message.headers.push((name.to_string(), value.trim().to_string()));
        }
    }
    messages.sort_by_key(|message| message.sequence);
    messages
}

async fn lookup<S: AsyncRead + AsyncWrite + Unpin>(mut s: Session<S>, username: &str, password: &str, message_id: &str) -> ImapLookupOutcome {
    let result: Result<Option<(i64, String)>, String> = async {
        s.login(username, password).await?;
        s.identify().await?;
        let boxes = list_mailboxes(&s.command("LIST \"\" \"*\"").await?);
        let folders = target_folders(&boxes);
        let id = normalize_id(message_id);
        if id.is_empty() { return Err("Message-ID 为空".into()); }
        let expected = id.to_string();
        let id = quoted(&format!("<{id}>"))?;
        for folder in folders {
            let examine = s.command(&format!("EXAMINE {}", quoted(&folder)?)).await?;
            let exists = examine.iter().find_map(|line| { let mut p = line.split_whitespace(); if p.next() != Some("*") { return None; } let n = p.next()?.parse::<u32>().ok()?; if p.next()?.eq_ignore_ascii_case("EXISTS") { Some(n) } else { None } });
            let lines = match s.command(&format!("UID SEARCH HEADER Message-ID {id}")).await {
                Ok(lines) => lines, Err(e) if e.starts_with("IMAP 命令失败:") => Vec::new(), Err(e) => return Err(e),
            };
            let mut uids: Vec<u32> = lines.iter().filter_map(|l| l.trim().strip_prefix("* SEARCH")).flat_map(|s| s.split_whitespace()).filter_map(|x| x.parse::<u32>().ok()).collect();
            uids.sort_unstable_by(|a,b| b.cmp(a));
            for uid in uids {
                let lines = s.command(&format!("UID FETCH {uid} (INTERNALDATE BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)])")).await?;
                for start in 0..lines.len() {
                    if !lines[start].to_ascii_uppercase().contains(" FETCH (") { continue; }
                    let end = (start + 1..lines.len()).find(|&i| lines[i].to_ascii_uppercase().contains(" FETCH (")).unwrap_or(lines.len());
                    let group = &lines[start..end];
                    // FETCH metadata may appear after the header literal.
                    let metadata = group.iter().filter(|line| !line.trim_start().to_ascii_lowercase().starts_with("message-id:")).cloned().collect::<String>();
                    let upper = metadata.to_ascii_uppercase();
                    let Some(uid_pos) = upper.find("UID ") else { continue };
                    let response_uid = upper[uid_pos+4..].split(|c: char| !c.is_ascii_digit()).next().and_then(|s| s.parse::<u32>().ok());
                    if response_uid != Some(uid) { continue; }
                    let header = group.iter().filter_map(|line| line.split_once(':')).find(|(name, _)| name.eq_ignore_ascii_case("Message-ID")).map(|(_, value)| value.trim().trim_start_matches('<').trim_end_matches('>'));
                    if !header.map(|value| normalize_id(value).eq_ignore_ascii_case(&expected)).unwrap_or(false) { continue; }
                    if let Some(pos) = upper.find("INTERNALDATE") {
                        let rest = metadata[pos+12..].trim_start();
                        if let Some(rest) = rest.strip_prefix('"') {
                            if let Some(end) = rest.find('"') { return Ok(Some((parse_imap_internaldate(&rest[..end])?, folder))); }
                        }
                    }
                    return Err("IMAP FETCH 未返回 INTERNALDATE".into());
                }
            }
            if let Some(n) = exists.filter(|n| *n > 0) {
                let start = n.saturating_sub(24).max(1);
                let lines = match s.command(&format!("FETCH {start}:{n} (UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (MESSAGE-ID X-DMAIL-ID X-OQ-MSGID)])")).await {
                    Ok(lines) => lines, Err(e) if e.starts_with("IMAP 命令失败:") => continue, Err(e) => return Err(e),
                };
                let messages = recent_messages(&lines);
                for message in messages.iter().rev() {
                    if ["Message-ID", "X-DMail-ID", "X-OQ-MSGID"].iter().any(|name| message.header(name).map(|v| normalize_id(v).eq_ignore_ascii_case(&expected)).unwrap_or(false)) {
                        if let Some(date) = message.date { return Ok(Some((date, folder))); }
                    }
                }
            }
        }
        Ok(None)
    }.await;
    s.logout().await;
    match result { Ok(Some((received_at_ms, folder))) => ImapLookupOutcome::Found { received_at_ms, folder }, Ok(None) => ImapLookupOutcome::NotFound { reason: "未找到匹配邮件".into() }, Err(reason) => ImapLookupOutcome::Error { reason } }
}
pub async fn lookup_message_on_stream<S: AsyncRead + AsyncWrite + Unpin>(stream: S, username: &str, password: &str, message_id: &str) -> ImapLookupOutcome {
    let mut s = Session::new(stream, 1); if let Err(reason) = s.greeting().await { return ImapLookupOutcome::Error { reason }; } lookup(s, username, password, message_id).await
}
pub async fn lookup_message_once(creds: &ImapCredentials, message_id: &str) -> ImapLookupOutcome {
    match connect(creds).await { Ok(s) => lookup(s, &creds.username, &creds.password, message_id).await, Err(reason) => ImapLookupOutcome::Error { reason } }
}
pub async fn test_imap_connection(creds: &ImapCredentials) -> ImapTestResult {
    let start = Instant::now(); let mut mailboxes = Vec::new();
    let result: Result<(), String> = async { let mut s = connect(creds).await?;
        let r = async { s.login(&creds.username, &creds.password).await?; s.identify().await?; mailboxes = list_mailboxes(&s.command("LIST \"\" \"*\"").await?).into_iter().map(|(name, _)| name).take(20).collect(); s.command("EXAMINE \"INBOX\"").await?; Ok(()) }.await;
        s.logout().await; r
    }.await;
    ImapTestResult { ok: result.is_ok(), message: result.err().unwrap_or_else(|| "IMAP 连接成功".into()), duration_ms: start.elapsed().as_millis().min(i64::MAX as u128) as i64, mailboxes }
}
pub async fn poll_message_with_schedule(creds: ImapCredentials, message_id: String, mut on_attempt: impl FnMut(u32) + Send) -> ImapLookupOutcome {
    let start = TokioInstant::now(); let deadline = start + Duration::from_secs(60);
    for (index, seconds) in [0, 3, 6, 9, 12, 15, 20, 25, 30, 35, 40, 45, 50, 55].into_iter().enumerate() {
        sleep_until(start + Duration::from_secs(seconds)).await;
        if TokioInstant::now() >= deadline { break; }
        on_attempt(index as u32 + 1);
        match timeout(deadline.saturating_duration_since(TokioInstant::now()), lookup_message_once(&creds, &message_id)).await {
            Ok(ImapLookupOutcome::NotFound { .. }) => (), Ok(outcome) => return outcome, Err(_) => break,
        }
    }
    sleep_until(deadline).await;
    ImapLookupOutcome::NotFound { reason: NOT_FOUND.into() }
}
