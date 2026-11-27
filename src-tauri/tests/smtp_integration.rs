use dmail_lib::{models::SmtpProbeInput, smtp::{DirectMailRequest, DeliveryOutcome, send_direct_mail, probe_smtp_connection}};
use tokio::{io::{AsyncBufReadExt, AsyncWriteExt, BufReader}, net::TcpListener};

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
#[tokio::test] async fn accepted() { let (p,server)=server("accepted").await; let result=send_direct_mail(&request(p)).await; match result { DeliveryOutcome::Accepted{smtp_accepted_at,transcript}=>{ assert!(smtp_accepted_at>0); for stage in ["mx","tcp","greeting","ehlo","mail_from","rcpt_to","data","data_ack","quit"] { assert!(transcript.iter().any(|e| e.stage==stage && e.ok),"missing {stage}"); } }, x=>panic!("{x:?}") }; let raw=server.await.unwrap().concat(); assert!(raw.contains("Message-ID: <test@example.com>\r\n")); assert!(raw.contains("first\r\n..hello\r\nlast\r\n.\r\n")); let restored=raw.replace("\r\n..hello\r\n","\r\n.hello\r\n"); assert!(restored.contains("first\r\n.hello\r\nlast")); }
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
