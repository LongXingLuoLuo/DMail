use std::{path::PathBuf, sync::Arc, time::{Duration, Instant}};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Utc;
use rustls::{client::danger::{ServerCertVerified, ServerCertVerifier, HandshakeSignatureValid}, pki_types::{CertificateDer, ServerName, UnixTime}, DigitallySignedStruct, SignatureScheme};
use tokio::{io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt}, net::TcpStream, time::timeout};
use uuid::Uuid;
use crate::models::{SenderSmtpTestResult, SmtpSecurity, SmtpTranscriptEntry};
#[derive(Debug, Clone)]
pub struct RelayAttachment { pub file_name: String, pub mime_type: String, pub path: PathBuf, pub size_bytes: u64 }
pub struct RelayMailRequest {
    pub sender_email: String, pub sender_display_name: Option<String>, pub recipient_email: String,
    pub smtp_host: String, pub smtp_port: u16, pub smtp_security: SmtpSecurity,
    pub smtp_username: String, pub smtp_password: String, pub allow_invalid_tls: bool,
    pub subject: String, pub body: String, pub message_id: String, pub ehlo_domain: Option<String>,
    pub attachments: Vec<RelayAttachment>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SmtpRouteFingerprint {
    pub smtp_host: String, pub smtp_port: u16, pub smtp_security: SmtpSecurity,
    pub smtp_username: String, pub allow_invalid_tls: bool, pub ehlo_domain: String,
}
pub struct PreconnectedSmtp {
    stream: Stream, caps: String, transcript: Vec<SmtpTranscriptEntry>, connected_at: Instant,
    fingerprint: SmtpRouteFingerprint, password: String,
}
impl RelayMailRequest {
    pub fn route_fingerprint(&self) -> SmtpRouteFingerprint {
        SmtpRouteFingerprint {
            smtp_host: self.smtp_host.clone(), smtp_port: self.smtp_port, smtp_security: self.smtp_security,
            smtp_username: self.smtp_username.clone(), allow_invalid_tls: self.allow_invalid_tls,
            ehlo_domain: self.ehlo_domain.as_deref().filter(|s| !s.is_empty()).or_else(|| domain(&self.sender_email)).unwrap_or("dmail.local").into(),
        }
    }
}
#[derive(Debug)]
pub enum DeliveryOutcome {
    Accepted { smtp_accepted_at: i64, transcript: Vec<SmtpTranscriptEntry> },
    Failed { failure_stage: String, failure_reason: String, transcript: Vec<SmtpTranscriptEntry> },
    Uncertain { failure_stage: String, failure_reason: String, transcript: Vec<SmtpTranscriptEntry> },
}
fn domain(email: &str) -> Option<&str> { email.rsplit_once('@').map(|(_, d)| d).filter(|d| !d.is_empty()) }
fn safe(s: &str) -> String { s.replace(['\r', '\n'], "") }
pub fn generate_message_id(sender_email: &str) -> String { format!("<dmail-{}@{}>", Uuid::new_v4(), domain(sender_email).unwrap_or("dmail.local")) }
pub fn build_rfc5322_message(req: &RelayMailRequest) -> String {
    let encoded = |s: &str| format!("=?UTF-8?B?{}?=", STANDARD.encode(safe(s).as_bytes()));
    let from = match &req.sender_display_name { Some(n) if !n.is_empty() => format!("{} <{}>", encoded(n), safe(&req.sender_email)), _ => safe(&req.sender_email) };
    let body = req.body.replace("\r\n", "\n").replace('\r', "\n").split('\n').map(|l| if l.starts_with('.') { format!(".{l}") } else { l.to_string() }).collect::<Vec<_>>().join("\r\n");
    let message_id = safe(&req.message_id);
    let normalized_id = message_id.trim().trim_matches(|c| c == '<' || c == '>').trim();
    format!("From: {from}\r\nTo: {}\r\nSubject: {}\r\nDate: {}\r\nMessage-ID: {}\r\nX-DMail-ID: {normalized_id}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n{body}", safe(&req.recipient_email), encoded(&req.subject), Utc::now().to_rfc2822(), message_id)
}
type Stream = Box<dyn Io + Send + Unpin>;
trait Io: AsyncRead + AsyncWrite {} impl<T: AsyncRead + AsyncWrite> Io for T {}
const STEP: Duration = Duration::from_secs(15);
fn entry(t: &mut Vec<SmtpTranscriptEntry>, stage: &str, cmd: Option<&str>, response: String, start: Instant, ok: bool) { t.push(SmtpTranscriptEntry { stage: stage.into(), command: cmd.map(str::to_owned), response, duration_ms: start.elapsed().as_millis() as i64, ok }); }
enum ResponseError { Transport(String), Protocol(String) }
impl ResponseError { fn into_string(self) -> String { match self { Self::Transport(e) | Self::Protocol(e) => e } } }
async fn response_typed(s: &mut Stream, limit: Duration) -> Result<(u16,String),ResponseError> {
    timeout(limit, async {
        let mut all = String::new(); let mut code = None;
        loop {
            let mut line = Vec::new(); loop { let mut b=[0]; let n=s.read(&mut b).await.map_err(|e| ResponseError::Transport(e.to_string()))?; if n==0 { return Err(ResponseError::Transport("connection closed before complete SMTP response".into())); } line.push(b[0]); if line.len()>8192 { return Err(ResponseError::Protocol("SMTP response line too long".into())); } if b[0]==b'\n' { break; } }
            if line.len()<5 || !line.ends_with(b"\r\n") || !line[..3].iter().all(u8::is_ascii_digit) || !(matches!(line[3], b' ' | b'-') || (line.len()==5 && &line[3..]==b"\r\n")) { return Err(ResponseError::Protocol("malformed SMTP response".into())); }
            let c = std::str::from_utf8(&line[..3]).unwrap().parse::<u16>().unwrap(); if code.is_some_and(|v| v != c) { return Err(ResponseError::Protocol("inconsistent SMTP response code".into())); } code=Some(c);
            let last=line[3]!=b'-'; all.push_str(&String::from_utf8_lossy(&line)); if all.len()>65536 { return Err(ResponseError::Protocol("SMTP response too long".into())); } if last { return Ok((c,all)); }
        }
    }).await.map_err(|_| ResponseError::Transport("SMTP response timed out".into()))?
}
async fn response(s: &mut Stream, limit: Duration) -> Result<(u16,String),String> {
    response_typed(s,limit).await.map_err(ResponseError::into_string)
}
async fn mail_from(s: &mut Stream, t: &mut Vec<SmtpTranscriptEntry>, cmd: &str) -> Result<(),ResponseError> {
    let now=Instant::now();
    let result = async {
        timeout(STEP, async { s.write_all(format!("{cmd}\r\n").as_bytes()).await?; s.flush().await }).await
            .map_err(|_| ResponseError::Transport("write timed out".into()))?
            .map_err(|e| ResponseError::Transport(e.to_string()))?;
        let (code,text)=response_typed(s,STEP).await?;
        if (200..300).contains(&code) { Ok(text) } else { Err(ResponseError::Protocol(format!("SMTP rejected command: {}",text.trim_end()))) }
    }.await;
    let detail=match &result { Ok(text)=>text.clone(), Err(ResponseError::Transport(e) | ResponseError::Protocol(e))=>e.clone() };
    entry(t,"mail_from",Some(cmd),detail,now,result.is_ok());
    result.map(|_| ())
}
async fn command(s: &mut Stream, t: &mut Vec<SmtpTranscriptEntry>, stage: &str, cmd: &str, expected: impl Fn(u16)->bool) -> Result<String,String> {
    let now=Instant::now(); let result = async { timeout(STEP, async { s.write_all(format!("{cmd}\r\n").as_bytes()).await?; s.flush().await }).await.map_err(|_| "write timed out".to_string())?.map_err(|e| e.to_string())?; let (code,text)=response(s,STEP).await?; if expected(code) { Ok(text) } else { Err(format!("SMTP rejected command: {}",text.trim_end())) } }.await;
    entry(t,stage,Some(cmd),result.as_ref().cloned().unwrap_or_else(|e| e.clone()),now,result.is_ok()); result
}
#[derive(Debug)] struct NoVerify;
impl ServerCertVerifier for NoVerify {
    fn verify_server_cert(&self, _: &CertificateDer<'_>, _: &[CertificateDer<'_>], _: &ServerName<'_>, _: &[u8], _: UnixTime) -> Result<ServerCertVerified,rustls::Error> { Ok(ServerCertVerified::assertion()) }
    fn verify_tls12_signature(&self, m:&[u8], c:&CertificateDer<'_>, d:&DigitallySignedStruct) -> Result<HandshakeSignatureValid,rustls::Error> { rustls::crypto::verify_tls12_signature(m,c,d,&rustls::crypto::ring::default_provider().signature_verification_algorithms) }
    fn verify_tls13_signature(&self, m:&[u8], c:&CertificateDer<'_>, d:&DigitallySignedStruct) -> Result<HandshakeSignatureValid,rustls::Error> { rustls::crypto::verify_tls13_signature(m,c,d,&rustls::crypto::ring::default_provider().signature_verification_algorithms) }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> { rustls::crypto::ring::default_provider().signature_verification_algorithms.supported_schemes() }
}
async fn upgrade_tls(s: Stream, host: &str, allow_invalid_tls: bool) -> Result<Stream, String> {
    let mut roots=rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let mut config=rustls::ClientConfig::builder().with_root_certificates(roots).with_no_client_auth();
    if allow_invalid_tls { config.dangerous().set_certificate_verifier(Arc::new(NoVerify)); }
    let name=ServerName::try_from(host.to_owned()).map_err(|e| e.to_string())?;
    let tls=timeout(STEP,tokio_rustls::TlsConnector::from(Arc::new(config)).connect(name,s)).await
        .map_err(|_| "TLS handshake timed out".to_string())?.map_err(|e| e.to_string())?;
    Ok(Box::new(tls))
}

fn has_capability(caps: &str, name: &str) -> bool {
    caps.lines().filter_map(|line| line.get(4..)).any(|line|
        line.split_whitespace().next().is_some_and(|word| word.eq_ignore_ascii_case(name)))
}

fn auth_mechanisms(caps: &str) -> Vec<String> {
    let mut mechanisms=Vec::new();
    for line in caps.lines().filter_map(|line| line.get(4..)) {
        let mut words=line.split_whitespace();
        if let Some(first)=words.next() {
            if first.eq_ignore_ascii_case("AUTH") {
                mechanisms.extend(words.map(|s| s.to_ascii_uppercase()));
            } else if first.get(..5).is_some_and(|s| s.eq_ignore_ascii_case("AUTH=")) {
                if first.len()>5 { mechanisms.push(first[5..].to_ascii_uppercase()); }
                mechanisms.extend(words.map(|s| s.to_ascii_uppercase()));
            }
        }
    }
    mechanisms
}

async fn auth_command(s: &mut Stream, t: &mut Vec<SmtpTranscriptEntry>, wire: &str, label: &str, expected: u16, secrets: &[&str]) -> Result<(),String> {
    let now=Instant::now();
    let result=async {
        timeout(STEP, async { s.write_all(wire.as_bytes()).await?; s.write_all(b"\r\n").await?; s.flush().await }).await
            .map_err(|_| "write timed out".to_string())?.map_err(|e| e.to_string())?;
        let (code,text)=response(s,STEP).await?;
        if code==expected { Ok(text) } else { Err(format!("SMTP rejected command: {}",text.trim_end())) }
    }.await;
    let redact=|text: &str| {
        let mut text=text.to_string();
        for secret in secrets { if !secret.is_empty() { text=text.replace(secret,"[redacted]"); } }
        text
    };
    let detail=match &result { Ok(text)=>redact(text.lines().next().unwrap_or("")), Err(err)=>redact(err.lines().next().unwrap_or("")) };
    entry(t,"auth",Some(label),detail,now,result.is_ok());
    result.map(|_| ()).map_err(|e| redact(e.lines().next().unwrap_or("")))
}

async fn connect_and_authenticate(host: &str, port: u16, security: SmtpSecurity, username: &str, password: &str, allow_invalid_tls: bool, ehlo: &str, t: &mut Vec<SmtpTranscriptEntry>) -> Result<(Stream,String,String),(String,String)> {
    if username.contains(['\r','\n']) || password.contains(['\r','\n']) {
        let err="SMTP 用户名或密码不得包含换行符".to_string();
        entry(t,"auth",None,err.clone(),Instant::now(),false);
        return Err(("auth".into(),err));
    }
    let now=Instant::now();
    let socket=match timeout(Duration::from_secs(10),TcpStream::connect((host,port))).await {
        Ok(Ok(socket)) => { entry(t,"tcp",None,format!("connected to {host}:{port}"),now,true); socket },
        other => { let err=match other { Err(_)=>"connection timed out".into(), Ok(Err(e))=>e.to_string(), _=>unreachable!() }; entry(t,"tcp",None,err.clone(),now,false); return Err(("tcp".into(),err)); }
    };
    let mut s: Stream=Box::new(socket);
    if security==SmtpSecurity::Ssl {
        let now=Instant::now(); let result=upgrade_tls(s,host,allow_invalid_tls).await;
        entry(t,"tls",None,result.as_ref().map(|_| "TLS handshake succeeded".to_string()).unwrap_or_else(|e| e.clone()),now,result.is_ok());
        s=result.map_err(|e| ("tls".into(),e))?;
    }
    let now=Instant::now();
    match response(&mut s,STEP).await {
        Ok((220,text))=>entry(t,"greeting",None,text,now,true),
        Ok((_,text))=>{ entry(t,"greeting",None,text.clone(),now,false); return Err(("greeting".into(),text)); },
        Err(e)=>{ entry(t,"greeting",None,e.clone(),now,false); return Err(("greeting".into(),e)); }
    }
    let ehlo_cmd=format!("EHLO {}",safe(ehlo));
    let mut caps=command(&mut s,t,"ehlo",&ehlo_cmd,|c| c==250).await.map_err(|e| ("ehlo".into(),e))?;
    if security==SmtpSecurity::Starttls {
        if !has_capability(&caps,"STARTTLS") {
            let err="服务器不支持 STARTTLS 加密，已中止认证以防凭据明文传输".to_string();
            entry(t,"starttls",None,err.clone(),Instant::now(),false);
            return Err(("starttls".into(),err));
        }
        command(&mut s,t,"starttls","STARTTLS",|c| c==220).await.map_err(|e| ("starttls".into(),e))?;
        let now=Instant::now(); let result=upgrade_tls(s,host,allow_invalid_tls).await;
        entry(t,"tls",None,result.as_ref().map(|_| "TLS handshake succeeded".to_string()).unwrap_or_else(|e| e.clone()),now,result.is_ok());
        s=result.map_err(|e| ("tls".into(),e))?;
        caps=command(&mut s,t,"ehlo",&ehlo_cmd,|c| c==250).await.map_err(|e| ("ehlo".into(),e))?;
    }
    let mechanisms=auth_mechanisms(&caps);
    let plain=STANDARD.encode(format!("\0{username}\0{password}"));
    let user64=STANDARD.encode(username); let pass64=STANDARD.encode(password);
    let secrets=[plain.as_str(),pass64.as_str(),user64.as_str(),password,username];
    let plain_allowed=!username.contains('\0') && !password.contains('\0');
    let mech=if plain_allowed && mechanisms.iter().any(|m| m=="PLAIN") {
        let wire=format!("AUTH PLAIN {plain}");
        if wire.len()+2>998 {
            auth_command(&mut s,t,"AUTH PLAIN","AUTH PLAIN [redacted]",334,&secrets).await.map_err(|e| ("auth".into(),e))?;
            auth_command(&mut s,t,&plain,"AUTH PLAIN [redacted]",235,&secrets).await.map_err(|e| ("auth".into(),e))?;
        } else {
            auth_command(&mut s,t,&wire,"AUTH PLAIN [redacted]",235,&secrets).await.map_err(|e| ("auth".into(),e))?;
        }
        "PLAIN"
    } else if mechanisms.is_empty() || mechanisms.iter().any(|m| m=="LOGIN") {
        for (wire,code) in [("AUTH LOGIN",334),(user64.as_str(),334),(pass64.as_str(),235)] {
            auth_command(&mut s,t,wire,"AUTH LOGIN [redacted]",code,&secrets).await.map_err(|e| ("auth".into(),e))?;
        }
        "LOGIN"
    } else {
        let err="服务器未提供受支持的 AUTH 机制".to_string();
        entry(t,"auth",None,err.clone(),Instant::now(),false);
        return Err(("auth".into(),err));
    };
    Ok((s,mech.into(),caps))
}

fn redact_relay(text: &str, username: &str, password: &str) -> String {
    let pass64=STANDARD.encode(password);
    let plain=STANDARD.encode(format!("\0{username}\0{password}"));
    let mut text=text.to_string();
    for secret in [plain.as_str(),pass64.as_str(),password] {
        if !secret.is_empty() { text=text.replace(secret,"[redacted]"); }
    }
    text
}

fn redact_outcome(outcome: &mut DeliveryOutcome, username: &str, password: &str) {
    let transcript=match outcome {
        DeliveryOutcome::Accepted { transcript,.. }=>transcript,
        DeliveryOutcome::Failed { failure_reason,transcript,.. } | DeliveryOutcome::Uncertain { failure_reason,transcript,.. }=>{
            *failure_reason=redact_relay(failure_reason,username,password); transcript
        }
    };
    for entry in transcript { entry.response=redact_relay(&entry.response,username,password); }
}

pub async fn test_sender_smtp(host: &str, port: u16, security: SmtpSecurity, username: &str, password: &str, allow_invalid_tls: bool) -> SenderSmtpTestResult {
    let now=Instant::now(); let mut t=Vec::new();
    let result=connect_and_authenticate(host,port,security,username,password,allow_invalid_tls,domain(username).unwrap_or("dmail.local"),&mut t).await;
    match result {
        Ok((mut s,mech,_))=>{ let _=timeout(Duration::from_millis(500),command(&mut s,&mut t,"quit","QUIT",|c| c==221)).await;
            SenderSmtpTestResult { ok:true,message:format!("SMTP 认证成功（AUTH {mech}）"),duration_ms:now.elapsed().as_millis() as i64,auth_mechanism:Some(mech) } },
        Err((stage,err))=>SenderSmtpTestResult { ok:false,message:redact_relay(&format!("{stage}: {err}"),username,password),duration_ms:now.elapsed().as_millis() as i64,auth_mechanism:None }
    }
}

pub async fn preconnect_relay(host: &str, port: u16, security: SmtpSecurity, username: &str, password: &str, allow_invalid_tls: bool, ehlo_domain: &str) -> Result<PreconnectedSmtp, (String, String)> {
    let start=Instant::now();
    let mut transcript=Vec::new();
    let (stream,_,caps)=connect_and_authenticate(host,port,security,username,password,allow_invalid_tls,ehlo_domain,&mut transcript).await
        .map_err(|(stage,err)| (stage,redact_relay(&err,username,password)))?;
    entry(&mut transcript,"preconnect",None,"提前建连预热就绪".into(),start,true);
    for item in &mut transcript { item.response=redact_relay(&item.response,username,password); }
    Ok(PreconnectedSmtp { stream, caps, transcript, connected_at:Instant::now(), password:password.into(),
        fingerprint:SmtpRouteFingerprint { smtp_host:host.into(), smtp_port:port, smtp_security:security, smtp_username:username.into(), allow_invalid_tls, ehlo_domain:ehlo_domain.into() } })
}
pub async fn send_relay_mail(req: &RelayMailRequest) -> DeliveryOutcome {
    send_relay_mail_with_preconnected(req,None).await
}
pub async fn send_relay_mail_with_preconnected(req: &RelayMailRequest, preconnected: Option<PreconnectedSmtp>) -> DeliveryOutcome {
    let mut outcome=send_relay_mail_inner(req,preconnected).await;
    redact_outcome(&mut outcome,&req.smtp_username,&req.smtp_password);
    outcome
}
async fn send_relay_mail_inner(req: &RelayMailRequest, preconnected: Option<PreconnectedSmtp>) -> DeliveryOutcome {
    let mut t=Vec::new();
    let ehlo=req.ehlo_domain.as_deref().filter(|s| !s.is_empty()).or_else(|| domain(&req.sender_email)).unwrap_or("dmail.local");
    let preconnected=preconnected.filter(|p| p.fingerprint==req.route_fingerprint() && p.password==req.smtp_password && p.connected_at.elapsed()<=Duration::from_secs(15));
    let reused=preconnected.is_some();
    let (mut s,caps)=if let Some(pre)=preconnected { t=pre.transcript; (pre.stream,pre.caps) } else { match connect_and_authenticate(&req.smtp_host,req.smtp_port,req.smtp_security,&req.smtp_username,&req.smtp_password,req.allow_invalid_tls,ehlo,&mut t).await {
        Ok((s,_,caps))=>(s,caps), Err((stage,e))=>{
            return DeliveryOutcome::Failed { failure_stage:stage,failure_reason:e,transcript:t };
        }
    }};
    let mut files=Vec::new();
    for attachment in &req.attachments {
        let file=match tokio::fs::File::open(&attachment.path).await {
            Ok(file)=>file, Err(e)=>return DeliveryOutcome::Failed { failure_stage:"attachment".into(), failure_reason:format!("无法打开附件: {e}"), transcript:t },
        };
        match file.metadata().await {
            Ok(meta) if meta.is_file() && meta.len()==attachment.size_bytes => (),
            Ok(_) => return DeliveryOutcome::Failed { failure_stage:"attachment".into(), failure_reason:"附件快照大小不一致".into(), transcript:t },
            Err(e)=>return DeliveryOutcome::Failed { failure_stage:"attachment".into(), failure_reason:format!("无法读取附件信息: {e}"), transcript:t },
        }
        files.push(file);
    }
    let message=build_rfc5322_message(req);
    let boundary=format!("----=_DMail_{}",Uuid::new_v4());
    let (prefix,headers,closing)=if req.attachments.is_empty() { (message.clone(),Vec::new(),String::new()) } else {
        let (headers,body)=message.split_once("\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n").expect("generated message format");
        (format!("{headers}\r\nContent-Type: multipart/mixed; boundary=\"{boundary}\"\r\n\r\n--{boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n{body}\r\n"),
         req.attachments.iter().map(|a| attachment_header(&boundary,a)).collect::<Vec<_>>(), format!("\r\n--{boundary}--"))
    };
    // The wire prefix already contains SMTP dot-stuffing, which is excluded from SIZE.
    let dots=req.body.replace("\r\n","\n").replace('\r',"\n").split('\n').filter(|l| l.starts_with('.')).count() as u64;
    let exact_size=(prefix.len() as u64).saturating_sub(dots)
        .saturating_add(closing.len() as u64)
        .saturating_add(headers.iter().map(|h| h.len() as u64).sum::<u64>())
        .saturating_add(req.attachments.iter().map(|a| encoded_base64_len(a.size_bytes)).sum::<u64>())
        .saturating_add(2);
    let size_cap=size_capability(&caps);
    if let Some(limit)=size_cap.filter(|limit| *limit>0 && exact_size>*limit) {
        return DeliveryOutcome::Failed { failure_stage:"size".into(), failure_reason:format!("邮件大小 {exact_size} 字节超过服务器限制 {limit} 字节"), transcript:t };
    }
    let mut size=size_cap.map(|_| exact_size);
    let mail_command=|size: Option<u64>| format!("MAIL FROM:<{}>{}",safe(&req.sender_email),size.map(|n| format!(" SIZE={n}")).unwrap_or_default());
    if let Err(error)=mail_from(&mut s,&mut t,&mail_command(size)).await {
        match error {
            ResponseError::Transport(_) if reused => {
                drop(s);
                entry(&mut t,"preconnect",None,"预热连接已断开，开始回退重新建连".into(),Instant::now(),false);
                let (new_stream,_,new_caps)=match connect_and_authenticate(&req.smtp_host,req.smtp_port,req.smtp_security,&req.smtp_username,&req.smtp_password,req.allow_invalid_tls,ehlo,&mut t).await {
                    Ok(v)=>v, Err((stage,e))=>return DeliveryOutcome::Failed { failure_stage:stage, failure_reason:e, transcript:t }
                };
                s=new_stream;
                let cap=size_capability(&new_caps);
                if let Some(limit)=cap.filter(|limit| *limit>0 && exact_size>*limit) {
                    return DeliveryOutcome::Failed { failure_stage:"size".into(), failure_reason:format!("邮件大小 {exact_size} 字节超过服务器限制 {limit} 字节"), transcript:t };
                }
                size=cap.map(|_| exact_size);
                if let Err(e)=mail_from(&mut s,&mut t,&mail_command(size)).await {
                    return DeliveryOutcome::Failed { failure_stage:"mail_from".into(), failure_reason:e.into_string(), transcript:t };
                }
            },
            e=>return DeliveryOutcome::Failed { failure_stage:"mail_from".into(), failure_reason:e.into_string(), transcript:t },
        }
    }
    deliver_after_handshake(s,req,&prefix,&headers,&closing,files,t).await
}
fn size_capability(caps: &str) -> Option<u64> {
    caps.lines().filter_map(|line| line.get(4..)).find_map(|line| {
        let mut words=line.split_whitespace();
        if words.next().is_some_and(|w| w.eq_ignore_ascii_case("SIZE")) { Some(words.next().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0)) } else { None }
    })
}
fn encoded_base64_len(raw: u64) -> u64 {
    let full=raw / 57; let rem=raw % 57;
    full.saturating_mul(78).saturating_add(if rem==0 { 0 } else { rem.div_ceil(3)*4+2 })
}
async fn fill_buffer<R: AsyncRead + Unpin>(reader: &mut R, buf: &mut [u8]) -> Result<usize, String> {
    let mut n = 0;
    while n < buf.len() {
        let read = reader.read(&mut buf[n..]).await.map_err(|e| e.to_string())?;
        if read == 0 { break; }
        n += read;
    }
    Ok(n)
}
fn attachment_header(boundary: &str, a: &RelayAttachment) -> String {
    let name=safe(&a.file_name);
    let fallback:String=name.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c,'.'|'_'|'-') { c } else { '_' }).take(64).collect();
    let fallback=if fallback.is_empty() { "attachment" } else { &fallback };
    let tokens: Vec<String>=name.as_bytes().iter().map(|b| if b.is_ascii_alphanumeric() || matches!(*b,b'!'|b'#'|b'$'|b'&'|b'+'|b'-'|b'.'|b'^'|b'_'|b'`'|b'|'|b'~') { (*b as char).to_string() } else { format!("%{b:02X}") }).collect();
    let mut chunks=vec![String::new()];
    for token in tokens { if chunks.last().unwrap().len()+token.len()>60 { chunks.push(String::new()); } chunks.last_mut().unwrap().push_str(&token); }
    let mut disposition=format!("Content-Disposition: attachment;\r\n filename=\"{fallback}\"");
    for (i,chunk) in chunks.iter().enumerate() { disposition.push_str(&format!(";\r\n filename*{i}*={}{chunk}",if i==0 { "UTF-8''" } else { "" })); }
    let mime=safe(&a.mime_type);
    let mime=if mime.len()<=200 && mime.split_once('/').is_some_and(|(a,b)| !a.is_empty() && !b.is_empty() && a.bytes().chain(b.bytes()).all(|c| c.is_ascii_alphanumeric() || b"!#$&^_.+-".contains(&c))) { mime.as_str() } else { "application/octet-stream" };
    format!("--{boundary}\r\nContent-Type: {mime}\r\n{disposition}\r\nContent-Transfer-Encoding: base64\r\n\r\n")
}
async fn deliver_after_handshake(mut s: Stream, req: &RelayMailRequest, prefix: &str, headers: &[String], closing: &str, files: Vec<tokio::fs::File>, mut t: Vec<SmtpTranscriptEntry>) -> DeliveryOutcome {
    macro_rules! fail { ($stage:expr,$err:expr) => { return DeliveryOutcome::Failed { failure_stage:$stage.into(), failure_reason:$err, transcript:t } } }
    for (stage,cmd,want) in [("rcpt_to",format!("RCPT TO:<{}>",safe(&req.recipient_email)),250), ("data","DATA".into(),354)] { if let Err(e)=command(&mut s,&mut t,stage,&cmd,|c| if want==250 { (200..300).contains(&c) } else { c==want }).await { fail!(stage,e); } }
    let now=Instant::now();
    let write_message = async {
        write_chunk(&mut s,prefix.as_bytes()).await?;
        for ((a,mut file),header) in req.attachments.iter().zip(files).zip(headers) {
            write_chunk(&mut s,header.as_bytes()).await?;
            let mut total=0u64;
            let mut buf=vec![0u8;57*512];
            loop {
                let n=fill_buffer(&mut file, &mut buf).await?;
                if n==0 { break; }
                total=total.saturating_add(n as u64);
                if total>a.size_bytes { return Err("附件快照大小发生变化".into()); }
                let base64=STANDARD.encode(&buf[..n]);
                let mut lines=Vec::with_capacity(base64.len()+base64.len()/76*2+2);
                for line in base64.as_bytes().chunks(76) { lines.extend_from_slice(line); lines.extend_from_slice(b"\r\n"); }
                write_chunk(&mut s,&lines).await?;
            }
            if total!=a.size_bytes { return Err("附件快照大小发生变化".into()); }
        }
        write_chunk(&mut s,closing.as_bytes()).await
    }.await;
    match write_message {
        Ok(()) => (),
        Err(e) => { entry(&mut t,"data",None,e.clone(),now,false); fail!("data",e); },
    }
    let write=timeout(STEP,async { s.write_all(b"\r\n.\r\n").await?; s.flush().await }).await;
    match write { Ok(Ok(())) => entry(&mut t,"data",None,"message and terminator sent".into(),now,true),
        other => { let e=match other { Ok(Err(e))=>e.to_string(), Err(_)=>"terminator write timed out".into(), _=>unreachable!() }; entry(&mut t,"data",None,e.clone(),now,false); return DeliveryOutcome::Uncertain { failure_stage:"data".into(), failure_reason:format!("terminator write started; acceptance unknown: {e}"), transcript:t }; } }
    let now=Instant::now(); match response(&mut s,Duration::from_secs(if req.attachments.is_empty() {30} else {60})).await {
        Ok((250,r)) => { let accepted=Utc::now().timestamp_millis(); entry(&mut t,"data_ack",None,r,now,true); let _=timeout(Duration::from_millis(500),command(&mut s,&mut t,"quit","QUIT",|c| c==221)).await; DeliveryOutcome::Accepted { smtp_accepted_at:accepted, transcript:t } },
        Ok((c,r)) if (400..600).contains(&c) => { entry(&mut t,"data_ack",None,r.clone(),now,false); fail!("data_ack",r) },
        Ok((_,r)) => { entry(&mut t,"data_ack",None,r.clone(),now,false); DeliveryOutcome::Uncertain { failure_stage:"data_ack".into(), failure_reason:format!("unexpected final SMTP reply: {r}"), transcript:t } },
        Err(e) => { entry(&mut t,"data_ack",None,e.clone(),now,false); DeliveryOutcome::Uncertain { failure_stage:"data_ack".into(), failure_reason:format!("message terminator sent but final acknowledgment not received; acceptance unknown, do not retry automatically: {e}"), transcript:t } }
    }
}
async fn write_chunk(s: &mut Stream, bytes: &[u8]) -> Result<(),String> {
    timeout(Duration::from_secs(30),s.write_all(bytes)).await.map_err(|_| "message write timed out".to_string())?.map_err(|e|e.to_string())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn short_reads_preserve_base64_alignment() {
        let (mut writer, mut reader) = tokio::io::duplex(1);
        let bytes: Vec<u8> = (0..173).map(|n| n as u8).collect();
        let data = bytes.clone();
        let task = tokio::spawn(async move { for b in data { writer.write_all(&[b]).await.unwrap(); } });
        let mut encoded = String::new();
        let mut buf = [0; 57];
        loop {
            let n = fill_buffer(&mut reader, &mut buf).await.unwrap();
            if n == 0 { break; }
            encoded.push_str(&STANDARD.encode(&buf[..n]));
            encoded.push_str("\r\n");
        }
        task.await.unwrap();
        assert_eq!(encoded.len() as u64, encoded_base64_len(bytes.len() as u64));
        assert_eq!(STANDARD.decode(encoded.replace("\r\n", "")).unwrap(), bytes);
    }
}
