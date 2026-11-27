use std::{sync::Arc, time::{Duration, Instant}};
use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Utc;
#[cfg(not(windows))]
use hickory_resolver::{TokioAsyncResolver, error::ResolveErrorKind};
use rustls::{client::danger::{ServerCertVerified, ServerCertVerifier, HandshakeSignatureValid}, pki_types::{CertificateDer, ServerName, UnixTime}, DigitallySignedStruct, SignatureScheme};
use tokio::{io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt}, net::TcpStream, time::timeout};
use uuid::Uuid;
use crate::models::{SmtpProbeInput, SmtpProbeRecord, SmtpProbeStep, SmtpTranscriptEntry};

pub struct DirectMailRequest {
    pub sender_email: String, pub sender_display_name: Option<String>, pub recipient_email: String,
    pub direct_host: Option<String>, pub direct_port: Option<u16>, pub allow_invalid_tls: bool,
    pub subject: String, pub body: String, pub message_id: String, pub ehlo_domain: Option<String>,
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
pub fn build_rfc5322_message(req: &DirectMailRequest) -> String {
    let encoded = |s: &str| format!("=?UTF-8?B?{}?=", STANDARD.encode(safe(s).as_bytes()));
    let from = match &req.sender_display_name { Some(n) if !n.is_empty() => format!("{} <{}>", encoded(n), safe(&req.sender_email)), _ => safe(&req.sender_email) };
    let body = req.body.replace("\r\n", "\n").replace('\r', "\n").split('\n').map(|l| if l.starts_with('.') { format!(".{l}") } else { l.to_string() }).collect::<Vec<_>>().join("\r\n");
    format!("From: {from}\r\nTo: {}\r\nSubject: {}\r\nDate: {}\r\nMessage-ID: {}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n{body}", safe(&req.recipient_email), encoded(&req.subject), Utc::now().to_rfc2822(), safe(&req.message_id))
}
type Stream = Box<dyn Io + Send + Unpin>;
trait Io: AsyncRead + AsyncWrite {} impl<T: AsyncRead + AsyncWrite> Io for T {}
const STEP: Duration = Duration::from_secs(15);
fn entry(t: &mut Vec<SmtpTranscriptEntry>, stage: &str, cmd: Option<&str>, response: String, start: Instant, ok: bool) { t.push(SmtpTranscriptEntry { stage: stage.into(), command: cmd.map(str::to_owned), response, duration_ms: start.elapsed().as_millis() as i64, ok }); }
fn normalize_mx_targets(domain: &str, mut records: Vec<(u16, String)>) -> Result<Vec<(String, u16)>, String> {
    records.sort_by_key(|r| r.0);
    if records.iter().any(|(_, exchange)| exchange == "." || exchange.is_empty()) {
        return Err("recipient domain does not accept email (null MX)".into());
    }
    if records.is_empty() {
        return Ok(vec![(domain.to_string(), 25)]);
    }
    Ok(records.into_iter().map(|(_, exchange)| (exchange.trim_end_matches('.').to_string(), 25)).collect())
}

async fn lookup_mx(domain: &str) -> Result<Vec<(String, u16)>, String> {
    #[cfg(windows)]
    {
        let domain_owned = domain.to_owned();
        match timeout(STEP, tokio::task::spawn_blocking(move || crate::win32::lookup_mx_records(&domain_owned))).await {
            Err(_) => Err("MX lookup timed out".into()),
            Ok(Err(e)) => Err(format!("MX lookup task failed: {e}")),
            Ok(Ok(Err(e))) => Err(e),
            Ok(Ok(Ok(records))) => normalize_mx_targets(domain, records),
        }
    }
    #[cfg(not(windows))]
    {
        let resolver = TokioAsyncResolver::tokio_from_system_conf().map_err(|e| e.to_string())?;
        match timeout(STEP, resolver.mx_lookup(domain)).await {
            Err(_) => Err("MX lookup timed out".into()),
            Ok(Err(e)) => match e.kind() {
                ResolveErrorKind::NoRecordsFound { .. } => normalize_mx_targets(domain, Vec::new()),
                _ => Err(e.to_string()),
            },
            Ok(Ok(mx)) => normalize_mx_targets(domain, mx.iter().map(|m| (m.preference(), m.exchange().to_utf8())).collect()),
        }
    }
}
async fn targets(email: &str, host: &Option<String>, port: Option<u16>, t: &mut Vec<SmtpTranscriptEntry>) -> Result<Vec<(String,u16)>, String> {
    let now = Instant::now();
    let result = if let Some(h) = host.as_ref().filter(|h| !h.trim().is_empty()) { Ok(vec![(h.clone(), port.unwrap_or(25))]) } else {
        match domain(email) { None => Err("invalid recipient domain".into()), Some(d) => lookup_mx(d).await }
    };
    entry(t,"mx",None,match &result { Ok(v) => format!("{}: {}", if host.as_ref().is_some_and(|h| !h.trim().is_empty()) { "custom target" } else { "MX targets" }, v.iter().map(|(h,p)| format!("{h}:{p}")).collect::<Vec<_>>().join(", ")), Err(e) => e.clone() }, now, result.is_ok()); result
}

#[cfg(test)]
mod tests {
    use super::normalize_mx_targets;

    #[test]
    fn mx_targets_are_ordered_and_trailing_dots_removed() {
        let records = vec![(20, "backup.example.".into()), (10, "primary.example.".into())];
        assert_eq!(normalize_mx_targets("example", records).unwrap(), vec![("primary.example".into(), 25), ("backup.example".into(), 25)]);
    }

    #[test]
    fn null_mx_is_rejected() {
        for exchange in [".", ""] {
            assert_eq!(normalize_mx_targets("example", vec![(0, exchange.into())]).unwrap_err(), "recipient domain does not accept email (null MX)");
        }
    }

    #[test]
    fn empty_mx_falls_back_to_domain() {
        assert_eq!(normalize_mx_targets("example", vec![]).unwrap(), vec![("example".into(), 25)]);
    }
}
async fn response(s: &mut Stream, limit: Duration) -> Result<(u16,String),String> {
    timeout(limit, async {
        let mut all = String::new(); let mut code = None;
        loop {
            let mut line = Vec::new(); loop { let mut b=[0]; let n=s.read(&mut b).await.map_err(|e| e.to_string())?; if n==0 { return Err("connection closed before complete SMTP response".into()); } line.push(b[0]); if line.len()>8192 { return Err("SMTP response line too long".into()); } if b[0]==b'\n' { break; } }
            if line.len()<5 || !line.ends_with(b"\r\n") || !line[..3].iter().all(u8::is_ascii_digit) || !matches!(line[3], b' ' | b'-') { return Err("malformed SMTP response".into()); }
            let c = std::str::from_utf8(&line[..3]).unwrap().parse::<u16>().unwrap(); if code.is_some_and(|v| v != c) { return Err("inconsistent SMTP response code".into()); } code=Some(c);
            let last=line[3]==b' '; all.push_str(&String::from_utf8_lossy(&line)); if all.len()>65536 { return Err("SMTP response too long".into()); } if last { return Ok((c,all)); }
        }
    }).await.map_err(|_| "SMTP response timed out".to_string())?
}
async fn command(s: &mut Stream, t: &mut Vec<SmtpTranscriptEntry>, stage: &str, cmd: &str, expected: impl Fn(u16)->bool) -> Result<String,String> {
    let now=Instant::now(); let result = async { timeout(STEP, async { s.write_all(format!("{cmd}\r\n").as_bytes()).await?; s.flush().await }).await.map_err(|_| "write timed out".to_string())?.map_err(|e| e.to_string())?; let (code,text)=response(s,STEP).await?; if expected(code) { Ok(text) } else { Err(format!("SMTP rejected command: {}",text.trim_end())) } }.await;
    entry(t,stage,Some(cmd),result.as_ref().cloned().unwrap_or_else(|e| e.clone()),now,result.is_ok()); result
}
async fn connect(hosts: &[(String,u16)], t: &mut Vec<SmtpTranscriptEntry>) -> Result<(Stream,String), (String,String)> {
    let mut last=("tcp".to_string(),"no targets".to_string());
    for (host,port) in hosts { let now=Instant::now(); match timeout(Duration::from_secs(10),TcpStream::connect((host.as_str(),*port))).await {
        Ok(Ok(sock)) => { entry(t,"tcp",None,format!("connected to {host}:{port}"),now,true); let mut s:Stream=Box::new(sock); let start=Instant::now(); match response(&mut s,STEP).await { Ok((220,r)) => { entry(t,"greeting",None,r,start,true); return Ok((s,host.clone())); }, Ok((_,r)) => { entry(t,"greeting",None,r.clone(),start,false); last=("greeting".into(),r); }, Err(e) => { entry(t,"greeting",None,e.clone(),start,false); last=("greeting".into(),e); } } },
        other => { let e=match other { Err(_) => "connection timed out".into(), Ok(Err(e)) => e.to_string(), _ => unreachable!() }; entry(t,"tcp",None,format!("{host}:{port}: {e}"),now,false); last=("tcp".into(),e); }
    }} Err(last)
}
#[derive(Debug)] struct NoVerify;
impl ServerCertVerifier for NoVerify {
    fn verify_server_cert(&self, _: &CertificateDer<'_>, _: &[CertificateDer<'_>], _: &ServerName<'_>, _: &[u8], _: UnixTime) -> Result<ServerCertVerified,rustls::Error> { Ok(ServerCertVerified::assertion()) }
    fn verify_tls12_signature(&self, m:&[u8], c:&CertificateDer<'_>, d:&DigitallySignedStruct) -> Result<HandshakeSignatureValid,rustls::Error> { rustls::crypto::verify_tls12_signature(m,c,d,&rustls::crypto::ring::default_provider().signature_verification_algorithms) }
    fn verify_tls13_signature(&self, m:&[u8], c:&CertificateDer<'_>, d:&DigitallySignedStruct) -> Result<HandshakeSignatureValid,rustls::Error> { rustls::crypto::verify_tls13_signature(m,c,d,&rustls::crypto::ring::default_provider().signature_verification_algorithms) }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> { rustls::crypto::ring::default_provider().signature_verification_algorithms.supported_schemes() }
}
async fn handshake(mut s: Stream, host: &str, ehlo: &str, insecure: bool, t: &mut Vec<SmtpTranscriptEntry>) -> Result<Stream,(String,String)> {
    let cmd=format!("EHLO {}",safe(ehlo)); let caps=command(&mut s,t,"ehlo",&cmd,|c| c==250).await.map_err(|e| ("ehlo".into(),e))?;
    if caps.lines().any(|line| line.get(4..).is_some_and(|v| v.split_whitespace().next().is_some_and(|x| x.eq_ignore_ascii_case("STARTTLS")))) {
        command(&mut s,t,"starttls","STARTTLS",|c| c==220).await.map_err(|e| ("starttls".into(),e))?;
        let now=Instant::now(); let result = async { let mut roots=rustls::RootCertStore::empty(); roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned()); let mut config=rustls::ClientConfig::builder().with_root_certificates(roots).with_no_client_auth(); if insecure { config.dangerous().set_certificate_verifier(Arc::new(NoVerify)); } let name=ServerName::try_from(host.to_owned()).map_err(|e| e.to_string())?; let tls=timeout(STEP,tokio_rustls::TlsConnector::from(Arc::new(config)).connect(name,s)).await.map_err(|_| "TLS handshake timed out".to_string())?.map_err(|e| e.to_string())?; Ok::<Stream,String>(Box::new(tls)) }.await;
        entry(t,"starttls",None,if result.is_ok() { "TLS handshake succeeded".into() } else { result.as_ref().err().unwrap().clone() },now,result.is_ok()); s=result.map_err(|e| ("starttls".into(),e))?;
        command(&mut s,t,"ehlo",&cmd,|c| c==250).await.map_err(|e| ("ehlo".into(),e))?;
    } Ok(s)
}
pub async fn send_direct_mail(req: &DirectMailRequest) -> DeliveryOutcome {
    let mut t=Vec::new(); macro_rules! fail { ($stage:expr,$err:expr) => { return DeliveryOutcome::Failed { failure_stage:$stage.into(), failure_reason:$err, transcript:t } } }
    let hosts=match targets(&req.recipient_email,&req.direct_host,req.direct_port,&mut t).await { Ok(v)=>v,Err(e)=>fail!("mx",e) };
    let (s,host)=match connect(&hosts,&mut t).await { Ok(v)=>v,Err((stage,e))=>fail!(stage,e) };
    let mut s=match handshake(s,&host,req.ehlo_domain.as_deref().filter(|s| !s.is_empty()).or_else(|| domain(&req.sender_email)).unwrap_or("dmail.local"),req.direct_host.as_ref().is_some_and(|h| !h.trim().is_empty()) && req.allow_invalid_tls,&mut t).await { Ok(s)=>s,Err((stage,e))=>fail!(stage,e) };
    for (stage,cmd,want) in [("mail_from",format!("MAIL FROM:<{}>",safe(&req.sender_email)),250), ("rcpt_to",format!("RCPT TO:<{}>",safe(&req.recipient_email)),250), ("data","DATA".into(),354)] { if let Err(e)=command(&mut s,&mut t,stage,&cmd,|c| if want==250 { (200..300).contains(&c) } else { c==want }).await { fail!(stage,e); } }
    let now=Instant::now(); let message=build_rfc5322_message(req);
    match timeout(STEP,s.write_all(message.as_bytes())).await {
        Ok(Ok(())) => (),
        Ok(Err(e)) => { let e=e.to_string(); entry(&mut t,"data",None,e.clone(),now,false); fail!("data",e); },
        Err(_) => { let e="message write timed out".to_string(); entry(&mut t,"data",None,e.clone(),now,false); fail!("data",e); },
    }
    let write=timeout(STEP,async { s.write_all(b"\r\n.\r\n").await?; s.flush().await }).await;
    match write { Ok(Ok(())) => entry(&mut t,"data",None,"message and terminator sent".into(),now,true),
        other => { let e=match other { Ok(Err(e))=>e.to_string(), Err(_)=>"terminator write timed out".into(), _=>unreachable!() }; entry(&mut t,"data",None,e.clone(),now,false); return DeliveryOutcome::Uncertain { failure_stage:"data".into(), failure_reason:format!("terminator write started; acceptance unknown: {e}"), transcript:t }; } }
    let now=Instant::now(); match response(&mut s,Duration::from_secs(30)).await {
        Ok((250,r)) => { let accepted=Utc::now().timestamp_millis(); entry(&mut t,"data_ack",None,r,now,true); let _=timeout(Duration::from_millis(500),command(&mut s,&mut t,"quit","QUIT",|c| c==221)).await; DeliveryOutcome::Accepted { smtp_accepted_at:accepted, transcript:t } },
        Ok((c,r)) if (400..600).contains(&c) => { entry(&mut t,"data_ack",None,r.clone(),now,false); fail!("data_ack",r) },
        Ok((_,r)) => { entry(&mut t,"data_ack",None,r.clone(),now,false); DeliveryOutcome::Uncertain { failure_stage:"data_ack".into(), failure_reason:format!("unexpected final SMTP reply: {r}"), transcript:t } },
        Err(e) => { entry(&mut t,"data_ack",None,e.clone(),now,false); DeliveryOutcome::Uncertain { failure_stage:"data_ack".into(), failure_reason:format!("message terminator sent but final acknowledgment not received; acceptance unknown, do not retry automatically: {e}"), transcript:t } }
    }
}
pub async fn probe_smtp_connection(input: &SmtpProbeInput) -> SmtpProbeRecord {
    let start=Instant::now(); let mut t=Vec::new(); let mut steps=Vec::new(); let mut failed=None;
    let mx=targets(&input.target_email,&input.direct_host,input.direct_port,&mut t).await;
    steps.push(SmtpProbeStep { stage:"mx".into(), status:if mx.is_ok(){"ok"}else{"failed"}.into(), detail:t.last().unwrap().response.clone(), duration_ms:Some(start.elapsed().as_millis() as i64) });
    if let Ok(hosts)=mx { let now=Instant::now(); let conn=connect(&hosts,&mut t).await; steps.push(SmtpProbeStep { stage:"tcp".into(), status:if conn.is_ok(){"ok"}else{"failed"}.into(), detail:match &conn { Ok((_,h))=>format!("connected to {h}"),Err((_,e))=>e.clone() }, duration_ms:Some(now.elapsed().as_millis() as i64) });
        if let Ok((s,host))=conn { let now=Instant::now(); let result=handshake(s,&host,"dmail.local",input.direct_host.as_ref().is_some_and(|h| !h.trim().is_empty()) && input.allow_invalid_tls.unwrap_or(false),&mut t).await; let detail=match result { Ok(mut s)=>{ let _=command(&mut s,&mut t,"quit","QUIT",|c| c==221).await; "SMTP handshake succeeded".into() }, Err((_,e))=>{ failed=Some("smtp".to_string()); e } }; steps.push(SmtpProbeStep { stage:"smtp".into(),status:if failed.is_none(){"ok"}else{"failed"}.into(),detail,duration_ms:Some(now.elapsed().as_millis() as i64) }); } else { failed=Some("tcp".into()); }
    } else { failed=Some("mx".into()); }
    while steps.len()<3 { let stage=if steps.len()==1 {"tcp"} else {"smtp"}; steps.push(SmtpProbeStep { stage:stage.into(), status:"skipped".into(), detail:"previous stage failed".into(),duration_ms:None }); }
    SmtpProbeRecord { id:Uuid::new_v4().to_string(), target_email:input.target_email.clone(),direct_host:input.direct_host.clone(),direct_port:input.direct_port,ok:failed.is_none(),summary:if failed.is_none(){"SMTP probe succeeded"}else{"SMTP probe failed"}.into(),failed_stage:failed,total_ms:start.elapsed().as_millis() as i64,steps,checked_at:Utc::now().timestamp_millis() }
}
