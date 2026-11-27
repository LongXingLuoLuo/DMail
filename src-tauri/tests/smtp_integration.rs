use dmail_lib::{models::SmtpProbeInput, smtp::{DirectMailRequest, DeliveryOutcome, send_direct_mail, probe_smtp_connection}};
use tokio::{io::{AsyncBufReadExt, AsyncWriteExt, BufReader}, net::TcpListener};
use base64::{engine::general_purpose::STANDARD, Engine};
use dmail_lib::{models::SmtpSecurity, smtp::{RelayMailRequest, send_relay_mail, test_sender_smtp}};

async fn server(mode: &'static str) -> (u16, tokio::task::JoinHandle<Vec<String>>) {
    let listener=TcpListener::bind("127.0.0.1:0").await.unwrap(); let port=listener.local_addr().unwrap().port();
    let task=tokio::spawn(async move {
        let (socket,_)=listener.accept().await.unwrap(); let (r,mut w)=socket.into_split(); let mut r=BufReader::new(r); let mut lines=Vec::new(); w.write_all(b"220 localhost ready\r\n").await.unwrap(); let mut data=false;
        loop { let mut line=String::new(); if r.read_line(&mut line).await.unwrap()==0 { break; } lines.push(line.clone());
            if data { if line==".\r\n" { if mode=="uncertain" { break; } w.write_all(b"250 accepted\r\n").await.unwrap(); data=false; } continue; }
            if line.starts_with("EHLO ") { if mode=="reject_ehlo" { w.write_all(b"554 rejected\r\n").await.unwrap(); break; } w.write_all(b"250-localhost\r\n250 SIZE 100000\r\n").await.unwrap(); }
            else if line.starts_with("MAIL FROM:") { w.write_all(b"250 ok\r\n").await.unwrap(); }
            else if line.starts_with("RCPT TO:") { if mode=="reject_rcpt" { w.write_all(b"550 5.1.1 User unknown\r\n").await.unwrap(); break; } w.write_all(b"250 ok\r\n").await.unwrap(); }
            else if line=="DATA\r\n" { w.write_all(b"354 go\r\n").await.unwrap(); data=true; }
            else if line=="QUIT\r\n" { if mode=="quit_stall" { tokio::time::sleep(std::time::Duration::from_secs(2)).await; break; } w.write_all(b"221 bye\r\n").await.unwrap(); break; } else { panic!("unexpected command {line:?}"); }
        } lines
    }); (port,task)
}
fn request(port:u16)->DirectMailRequest { DirectMailRequest { sender_email:"sender@example.com".into(),sender_display_name:Some("发送者".into()),recipient_email:"user@example.net".into(),direct_host:Some("127.0.0.1".into()),direct_port:Some(port),allow_invalid_tls:false,subject:"测试".into(),body:"first\n.hello\nlast".into(),message_id:"<test@example.com>".into(),ehlo_domain:None } }
fn probe(port:u16)->SmtpProbeInput { SmtpProbeInput { target_email:"user@example.net".into(),direct_host:Some("127.0.0.1".into()),direct_port:Some(port),allow_invalid_tls:Some(false) } }
#[tokio::test] async fn accepted() { let (p,server)=server("accepted").await; let result=send_direct_mail(&request(p)).await; match result { DeliveryOutcome::Accepted{smtp_accepted_at,transcript}=>{ assert!(smtp_accepted_at>0); for stage in ["mx","tcp","greeting","ehlo","mail_from","rcpt_to","data","data_ack","quit"] { assert!(transcript.iter().any(|e| e.stage==stage && e.ok),"missing {stage}"); } }, x=>panic!("{x:?}") }; let raw=server.await.unwrap().concat(); assert!(raw.contains("Message-ID: <test@example.com>\r\n")); assert!(raw.contains("X-DMail-ID: test@example.com\r\n")); assert!(raw.contains("first\r\n..hello\r\nlast\r\n.\r\n")); let restored=raw.replace("\r\n..hello\r\n","\r\n.hello\r\n"); assert!(restored.contains("first\r\n.hello\r\nlast")); }
#[tokio::test] async fn reject_before_data() { let (p,server)=server("reject_rcpt").await; match send_direct_mail(&request(p)).await { DeliveryOutcome::Failed{failure_stage,..}=>assert_eq!(failure_stage,"rcpt_to"),x=>panic!("{x:?}") }; server.await.unwrap(); }
#[tokio::test] async fn lost_ack_is_uncertain() { let (p,server)=server("uncertain").await; match send_direct_mail(&request(p)).await { DeliveryOutcome::Uncertain{failure_stage,..}=>assert_eq!(failure_stage,"data_ack"),x=>panic!("{x:?}") }; server.await.unwrap(); }
#[tokio::test] async fn probe_only_handshake() { let (p,server)=server("probe").await; let result=probe_smtp_connection(&probe(p)).await; assert!(result.ok); assert_eq!(result.steps.iter().map(|s| (s.stage.as_str(),s.status.as_str())).collect::<Vec<_>>(),vec![("mx","ok"),("tcp","ok"),("smtp","ok")]); let commands=server.await.unwrap().concat(); assert!(!commands.contains("MAIL FROM")); assert!(!commands.contains("RCPT TO")); assert!(!commands.contains("DATA")); }
#[tokio::test] async fn probe_rejected() { let (p,server)=server("reject_ehlo").await; let result=probe_smtp_connection(&probe(p)).await; assert!(!result.ok); assert_eq!(result.failed_stage.as_deref(),Some("smtp")); assert_eq!(result.steps[2].status, "failed"); server.await.unwrap(); }
#[tokio::test] async fn stalled_quit_does_not_hold_delivery() {
    let (p, server) = server("quit_stall").await;
    let result = tokio::time::timeout(std::time::Duration::from_secs(1), send_direct_mail(&request(p))).await.expect("QUIT delayed delivery");
    assert!(matches!(result, DeliveryOutcome::Accepted { .. }));
    server.abort();
}

async fn relay_server(mode: &'static str) -> (u16, tokio::task::JoinHandle<Vec<String>>) {
    let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port=listener.local_addr().unwrap().port();
    let task=tokio::spawn(async move {
        let (socket,_)=listener.accept().await.unwrap();
        let (read,mut write)=socket.into_split();
        let mut read=BufReader::new(read); let mut lines=Vec::new(); let mut data=false; let mut login=0;
        write.write_all(b"220 localhost ready\r\n").await.unwrap();
        loop {
            let mut line=String::new();
            if read.read_line(&mut line).await.unwrap()==0 { break; }
            lines.push(line.clone());
            if data {
                if line==".\r\n" { write.write_all(b"250 accepted\r\n").await.unwrap(); data=false; }
            } else if login>0 {
                login+=1;
                if login==2 { write.write_all(b"334 UGFzc3dvcmQ6\r\n").await.unwrap(); }
                else { write.write_all(b"235 authenticated\r\n").await.unwrap(); login=0; }
            } else if line.starts_with("EHLO ") {
                let reply=match mode { "login"=>b"250-localhost\r\n250 AUTH=LOGIN\r\n".as_slice(), "no_tls"=>b"250-localhost\r\n250 AUTH PLAIN\r\n".as_slice(), _=>b"250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 100000\r\n".as_slice() };
                write.write_all(reply).await.unwrap();
            } else if line.starts_with("AUTH PLAIN ") {
                if mode=="fail" { write.write_all(b"535 5.7.8 Authentication failed\r\n").await.unwrap(); break; }
                if mode=="auth_echo" {
                    let plain=STANDARD.encode("\0smtp-user\0secret-password");
                    write.write_all(format!("535-secret-password {plain}\r\n535 {}\r\n",STANDARD.encode("secret-password")).as_bytes()).await.unwrap(); break;
                }
                write.write_all(if mode=="empty_reply" { b"235\r\n" } else { b"235 authenticated\r\n" }).await.unwrap();
            } else if line=="AUTH LOGIN\r\n" {
                login=1; write.write_all(b"334 VXNlcm5hbWU6\r\n").await.unwrap();
            } else if line.starts_with("MAIL FROM:") || line.starts_with("RCPT TO:") {
                if mode=="mail_echo" && line.starts_with("MAIL FROM:") {
                    write.write_all(format!("550 secret-password {} {}\r\n",STANDARD.encode("secret-password"),STANDARD.encode("\0smtp-user\0secret-password")).as_bytes()).await.unwrap(); break;
                }
                write.write_all(if mode=="empty_reply" { b"250\r\n" } else { b"250 ok\r\n" }).await.unwrap();
            } else if line=="DATA\r\n" {
                data=true; write.write_all(b"354 go\r\n").await.unwrap();
            } else if line=="QUIT\r\n" {
                write.write_all(b"221 bye\r\n").await.unwrap(); break;
            } else { panic!("unexpected command {line:?}"); }
        }
        lines
    });
    (port,task)
}

fn relay_request(port: u16, security: SmtpSecurity) -> RelayMailRequest {
    RelayMailRequest { sender_email:"sender@example.com".into(),sender_display_name:None,recipient_email:"user@example.net".into(),
        smtp_host:"127.0.0.1".into(),smtp_port:port,smtp_security:security,smtp_username:"smtp-user".into(),smtp_password:"secret-password".into(),
        allow_invalid_tls:false,subject:"subject".into(),body:"relay body".into(),message_id:"<relay@example.com>".into(),ehlo_domain:None }
}

#[tokio::test] async fn relay_auth_plain_accepted() {
    let (port,server)=relay_server("plain").await;
    let req=relay_request(port,SmtpSecurity::None);
    let encoded=STANDARD.encode(format!("\0{}\0{}",req.smtp_username,req.smtp_password));
    match send_relay_mail(&req).await {
        DeliveryOutcome::Accepted { transcript,.. }=>{
            let text=format!("{transcript:?}");
            assert!(!text.contains(&req.smtp_password)); assert!(!text.contains(&encoded));
            assert!(transcript.iter().any(|e| e.command.as_deref()==Some("AUTH PLAIN [redacted]")));
        }, other=>panic!("{other:?}")
    }
    let raw=server.await.unwrap().concat();
    assert!(raw.contains(&format!("AUTH PLAIN {encoded}\r\n")));
    assert!(raw.contains("relay body\r\n.\r\n"));
}

#[tokio::test] async fn relay_auth_login_accepted() {
    let (port,server)=relay_server("login").await;
    let req=relay_request(port,SmtpSecurity::None);
    let pass=STANDARD.encode(&req.smtp_password);
    match send_relay_mail(&req).await {
        DeliveryOutcome::Accepted { transcript,.. }=>{
            let text=format!("{transcript:?}");
            assert!(!text.contains(&req.smtp_password)); assert!(!text.contains(&pass));
            assert!(transcript.iter().any(|e| e.command.as_deref()==Some("AUTH LOGIN [redacted]")));
        }, other=>panic!("{other:?}")
    }
    let raw=server.await.unwrap().concat();
    assert!(raw.contains(&format!("AUTH LOGIN\r\n{}\r\n{pass}\r\n",STANDARD.encode(&req.smtp_username))));
}

#[tokio::test] async fn relay_auth_failed() {
    let (port,server)=relay_server("fail").await;
    match send_relay_mail(&relay_request(port,SmtpSecurity::None)).await {
        DeliveryOutcome::Failed { failure_stage,failure_reason,.. }=>{ assert_eq!(failure_stage,"auth"); assert!(failure_reason.contains("535 5.7.8 Authentication failed")); },
        other=>panic!("{other:?}")
    }
    server.await.unwrap();
}

#[tokio::test] async fn relay_starttls_required_but_unsupported() {
    let (port,server)=relay_server("no_tls").await;
    match send_relay_mail(&relay_request(port,SmtpSecurity::Starttls)).await {
        DeliveryOutcome::Failed { failure_stage,.. }=>assert_eq!(failure_stage,"starttls"),
        other=>panic!("{other:?}")
    }
    assert!(!server.await.unwrap().concat().contains("AUTH"));
}

#[tokio::test] async fn relay_test_connection_only_auth() {
    let (port,server)=relay_server("plain").await;
    let result=test_sender_smtp("127.0.0.1",port,SmtpSecurity::None,"smtp-user","secret-password",false).await;
    assert!(result.ok); assert_eq!(result.auth_mechanism.as_deref(),Some("PLAIN"));
    let lines=server.await.unwrap();
    assert_eq!(lines.len(),3); assert!(lines[0].starts_with("EHLO ")); assert!(lines[1].starts_with("AUTH PLAIN ")); assert_eq!(lines[2],"QUIT\r\n");
}

#[tokio::test] async fn relay_redacts_echoed_credentials() {
    for mode in ["auth_echo","mail_echo"] {
        let (port,server)=relay_server(mode).await;
        let req=relay_request(port,SmtpSecurity::None);
        match send_relay_mail(&req).await {
            DeliveryOutcome::Failed { failure_stage,failure_reason,transcript }=>{
                assert_eq!(failure_stage,if mode=="auth_echo" {"auth"} else {"mail_from"});
                let text=format!("{failure_reason} {transcript:?}");
                for secret in [&req.smtp_password, &STANDARD.encode(&req.smtp_password), &STANDARD.encode(format!("\0{}\0{}",req.smtp_username,req.smtp_password))] {
                    assert!(!text.contains(secret),"leaked credential");
                }
                if mode=="auth_echo" { assert!(failure_reason.contains("535")); assert!(!failure_reason.contains('\n')); }
            }, other=>panic!("{other:?}")
        }
        server.await.unwrap();
    }
}

#[tokio::test] async fn relay_accepts_empty_smtp_reply() {
    let (port,server)=relay_server("empty_reply").await;
    assert!(matches!(send_relay_mail(&relay_request(port,SmtpSecurity::None)).await,DeliveryOutcome::Accepted { .. }));
    server.await.unwrap();
}

#[tokio::test] async fn relay_rejects_password_newline_without_sending_commands() {
    let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port=listener.local_addr().unwrap().port();
    let mut req=relay_request(port,SmtpSecurity::None);
    req.smtp_password="password\r\nMAIL FROM:<injected@example.com>".into();
    match send_relay_mail(&req).await {
        DeliveryOutcome::Failed { failure_stage,.. }=>assert_eq!(failure_stage,"auth"),
        other=>panic!("{other:?}")
    }
    assert!(tokio::time::timeout(std::time::Duration::from_millis(100),listener.accept()).await.is_err());
}
