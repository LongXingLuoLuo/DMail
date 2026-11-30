use tokio::{io::{AsyncBufReadExt, AsyncWriteExt, BufReader}, net::TcpListener};
use base64::{engine::general_purpose::STANDARD, Engine};
use dmail_lib::{models::SmtpSecurity, smtp::{DeliveryOutcome, RelayMailRequest, send_relay_mail, test_sender_smtp, preconnect_relay, send_relay_mail_with_preconnected}};

async fn preconnect(req: &RelayMailRequest) -> dmail_lib::smtp::PreconnectedSmtp {
    preconnect_relay(&req.smtp_host,req.smtp_port,req.smtp_security,&req.smtp_username,&req.smtp_password,req.allow_invalid_tls,&req.route_fingerprint().ehlo_domain).await.unwrap()
}

#[tokio::test]
async fn preconnected_session_reuses_handshake_without_second_auth() {
    let (port,server)=relay_server("plain").await;
    let req=relay_request(port,SmtpSecurity::None);
    let pre=preconnect(&req).await;
    let outcome=send_relay_mail_with_preconnected(&req,Some(pre)).await;
    match outcome {
        DeliveryOutcome::Accepted { transcript,.. } => {
            assert!(transcript.iter().any(|e| e.stage=="preconnect" && e.ok));
            assert_eq!(transcript.iter().filter(|e| e.stage=="tcp").count(),1);
        },
        other=>panic!("{other:?}"),
    }
    let lines=server.await.unwrap();
    assert_eq!(lines.iter().filter(|line| line.starts_with("AUTH PLAIN ")).count(),1);
}

async fn preconnect_test_server(reject: bool) -> (u16, tokio::task::JoinHandle<(usize,usize,usize)>) {
    let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port=listener.local_addr().unwrap().port();
    let handle=tokio::spawn(async move {
        let mut connections=0;
        let mut auths=0;
        let mut deliveries=0;
        loop {
            let Ok(Ok((socket,_)))=tokio::time::timeout(std::time::Duration::from_millis(500),listener.accept()).await else { break };
            connections+=1;
            let (read,mut write)=socket.into_split();
            let mut read=BufReader::new(read);
            write.write_all(b"220 ready\r\n").await.unwrap();
            let mut data=false;
            loop {
                let mut line=String::new();
                if read.read_line(&mut line).await.unwrap_or(0)==0 { break; }
                if data {
                    if line==".\r\n" { deliveries+=1; data=false; write.write_all(b"250 accepted\r\n").await.unwrap(); }
                } else if line.starts_with("EHLO ") { write.write_all(b"250-localhost\r\n250 AUTH PLAIN\r\n").await.unwrap(); }
                else if line.starts_with("AUTH PLAIN ") {
                    auths+=1;
                    write.write_all(b"235 authenticated\r\n").await.unwrap();
                    if !reject && connections==1 { break; }
                } else if line.starts_with("MAIL FROM:") {
                    if reject { write.write_all(b"550 rejected\r\n").await.unwrap(); break; }
                    write.write_all(b"250 ok\r\n").await.unwrap();
                } else if line.starts_with("RCPT TO:") { write.write_all(b"250 ok\r\n").await.unwrap(); }
                else if line=="DATA\r\n" { data=true; write.write_all(b"354 go\r\n").await.unwrap(); }
                else if line=="QUIT\r\n" { write.write_all(b"221 bye\r\n").await.unwrap(); break; }
                else { panic!("unexpected command {line:?}"); }
            }
        }
        (connections,auths,deliveries)
    });
    (port,handle)
}

#[tokio::test]
async fn preconnected_stale_drop_falls_back_cleanly() {
    let (port,server)=preconnect_test_server(false).await;
    let req=relay_request(port,SmtpSecurity::None);
    let pre=preconnect(&req).await;
    match send_relay_mail_with_preconnected(&req,Some(pre)).await {
        DeliveryOutcome::Accepted { transcript,.. }=>{
            assert!(transcript.iter().any(|e| e.stage=="preconnect" && !e.ok && e.response=="预热连接已断开，开始回退重新建连"));
        }, other=>panic!("{other:?}")
    }
    assert_eq!(server.await.unwrap(),(2,2,1));
}

#[tokio::test]
async fn preconnected_fallback_closes_old_socket_before_reconnecting() {
    let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port=listener.local_addr().unwrap().port();
    let server=tokio::spawn(async move {
        let (socket,_)=listener.accept().await.unwrap();
        let (read,mut write)=socket.into_split();
        let mut read=BufReader::new(read);
        write.write_all(b"220 ready\r\n").await.unwrap();
        let mut line=String::new();
        read.read_line(&mut line).await.unwrap();
        assert!(line.starts_with("EHLO "));
        write.write_all(b"250-localhost\r\n250 AUTH PLAIN\r\n").await.unwrap();
        line.clear(); read.read_line(&mut line).await.unwrap();
        assert!(line.starts_with("AUTH PLAIN "));
        write.write_all(b"235 authenticated\r\n").await.unwrap();
        write.shutdown().await.unwrap();
        line.clear(); read.read_line(&mut line).await.unwrap();
        assert!(line.starts_with("MAIL FROM:"));
        line.clear();
        let n=tokio::time::timeout(std::time::Duration::from_secs(2),read.read_line(&mut line)).await.expect("旧连接未释放").unwrap();
        assert_eq!(n,0);
        let (socket,_)=listener.accept().await.unwrap();
        let (read,mut write)=socket.into_split();
        let mut read=BufReader::new(read);
        write.write_all(b"220 ready\r\n").await.unwrap();
        let mut data=false;
        loop {
            line.clear();
            if read.read_line(&mut line).await.unwrap()==0 { break; }
            if data {
                if line==".\r\n" { data=false; write.write_all(b"250 accepted\r\n").await.unwrap(); }
            } else if line.starts_with("EHLO ") { write.write_all(b"250-localhost\r\n250 AUTH PLAIN\r\n").await.unwrap(); }
            else if line.starts_with("AUTH PLAIN ") { write.write_all(b"235 authenticated\r\n").await.unwrap(); }
            else if line.starts_with("MAIL FROM:") || line.starts_with("RCPT TO:") { write.write_all(b"250 ok\r\n").await.unwrap(); }
            else if line=="DATA\r\n" { data=true; write.write_all(b"354 go\r\n").await.unwrap(); }
            else if line=="QUIT\r\n" { write.write_all(b"221 bye\r\n").await.unwrap(); break; }
            else { panic!("unexpected command {line:?}"); }
        }
    });
    let req=relay_request(port,SmtpSecurity::None);
    let pre=preconnect(&req).await;
    let result=tokio::time::timeout(std::time::Duration::from_secs(4),send_relay_mail_with_preconnected(&req,Some(pre))).await.unwrap();
    assert!(matches!(result,DeliveryOutcome::Accepted { .. }));
    server.await.unwrap();
}

#[tokio::test]
async fn preconnected_mail_from_business_reject_does_not_retry() {
    let (port,server)=preconnect_test_server(true).await;
    let req=relay_request(port,SmtpSecurity::None);
    let pre=preconnect(&req).await;
    match send_relay_mail_with_preconnected(&req,Some(pre)).await {
        DeliveryOutcome::Failed { failure_stage, failure_reason, transcript }=>{
            assert_eq!(failure_stage,"mail_from");
            assert!(failure_reason.contains("550"));
            assert!(!transcript.iter().any(|e| e.stage=="preconnect" && !e.ok));
        }, other=>panic!("{other:?}")
    }
    assert_eq!(server.await.unwrap(),(1,1,0));
}

#[tokio::test]
async fn accepted() {
    let (port, server) = relay_server("plain").await;
    let mut request = relay_request(port, SmtpSecurity::None);
    request.sender_display_name = Some("发送者".into());
    request.subject = "测试".into();
    request.body = "first\n.hello\nlast".into();
    request.message_id = "<test@example.com>".into();
    match send_relay_mail(&request).await {
        DeliveryOutcome::Accepted { smtp_accepted_at, transcript } => {
            assert!(smtp_accepted_at > 0);
            for stage in ["tcp", "greeting", "ehlo", "auth", "mail_from", "rcpt_to", "data", "data_ack", "quit"] {
                assert!(transcript.iter().any(|entry| entry.stage == stage && entry.ok), "missing {stage}");
            }
        }
        other => panic!("{other:?}"),
    }
    let raw = server.await.unwrap().concat();
    assert!(raw.contains("Message-ID: <test@example.com>\r\n"));
    assert!(raw.contains("X-DMail-ID: test@example.com\r\n"));
    assert!(raw.contains("first\r\n..hello\r\nlast\r\n.\r\n"));
    let restored = raw.replace("\r\n..hello\r\n", "\r\n.hello\r\n");
    assert!(restored.contains("first\r\n.hello\r\nlast"));
}

#[tokio::test]
async fn reject_before_data() {
    let (port, server) = relay_server("reject_rcpt").await;
    match send_relay_mail(&relay_request(port, SmtpSecurity::None)).await {
        DeliveryOutcome::Failed { failure_stage, .. } => assert_eq!(failure_stage, "rcpt_to"),
        other => panic!("{other:?}"),
    }
    assert!(!server.await.unwrap().iter().any(|line| line == "DATA\r\n"));
}

#[tokio::test]
async fn lost_ack_is_uncertain() {
    let (port, server) = relay_server("uncertain").await;
    match send_relay_mail(&relay_request(port, SmtpSecurity::None)).await {
        DeliveryOutcome::Uncertain { failure_stage, .. } => assert_eq!(failure_stage, "data_ack"),
        other => panic!("{other:?}"),
    }
    assert_eq!(server.await.unwrap().last().map(String::as_str), Some(".\r\n"));
}

#[tokio::test] async fn stalled_quit_does_not_hold_delivery() {
    let (port, server) = relay_server("quit_stall").await;
    let request = relay_request(port, SmtpSecurity::None);
    let result = tokio::time::timeout(std::time::Duration::from_secs(1), send_relay_mail(&request)).await.expect("QUIT delayed delivery");
    assert!(matches!(result, DeliveryOutcome::Accepted { .. }));
    server.abort();
}

async fn relay_server(mode: &'static str) -> (u16, tokio::task::JoinHandle<Vec<String>>) {
    relay_server_with_limit(mode, None).await
}
async fn relay_server_with_limit(mode: &'static str, limit: Option<u64>) -> (u16, tokio::task::JoinHandle<Vec<String>>) {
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
                if line==".\r\n" {
                    if mode == "uncertain" { break; }
                    write.write_all(b"250 accepted\r\n").await.unwrap();
                    data=false;
                }
            } else if login>0 {
                login+=1;
                if login==2 { write.write_all(b"334 UGFzc3dvcmQ6\r\n").await.unwrap(); }
                else { write.write_all(b"235 authenticated\r\n").await.unwrap(); login=0; }
            } else if line.starts_with("EHLO ") {
                let reply=match mode { "login"=>b"250-localhost\r\n250 AUTH=LOGIN\r\n".as_slice(), "no_tls"=>b"250-localhost\r\n250 AUTH PLAIN\r\n".as_slice(), "large"=>b"250-localhost\r\n250-AUTH PLAIN\r\n250 SIZE 1000000\r\n".as_slice(), "small"=>b"250-localhost\r\n250-AUTH PLAIN\r\n250 size 10\r\n".as_slice(), _=>b"250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 100000\r\n".as_slice() };
                if let Some(limit) = limit { write.write_all(format!("250-localhost\r\n250-AUTH PLAIN\r\n250 SIZE {limit}\r\n").as_bytes()).await.unwrap(); }
                else { write.write_all(reply).await.unwrap(); }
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
                if mode == "reject_rcpt" && line.starts_with("RCPT TO:") {
                    write.write_all(b"550 5.1.1 User unknown\r\n").await.unwrap();
                    break;
                }
                if mode=="mail_echo" && line.starts_with("MAIL FROM:") {
                    write.write_all(format!("550 secret-password {} {}\r\n",STANDARD.encode("secret-password"),STANDARD.encode("\0smtp-user\0secret-password")).as_bytes()).await.unwrap(); break;
                }
                write.write_all(if mode=="empty_reply" { b"250\r\n" } else { b"250 ok\r\n" }).await.unwrap();
            } else if line=="DATA\r\n" {
                data=true; write.write_all(b"354 go\r\n").await.unwrap();
            } else if line=="QUIT\r\n" {
                if mode == "quit_stall" {
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                    break;
                }
                write.write_all(b"221 bye\r\n").await.unwrap(); break;
            } else { panic!("unexpected command {line:?}"); }
        }
        lines
    });
    (port,task)
}
#[tokio::test]
async fn long_filename_and_exact_size_near_limit() {
    use dmail_lib::smtp::RelayAttachment;
    let path=std::env::temp_dir().join(format!("dmail-size-{}",uuid::Uuid::new_v4()));
    let bytes=vec![42u8; 137];
    std::fs::write(&path,&bytes).unwrap();
    let mut size=0u64;
    for attempt in 0..2 {
        let (port, server)=relay_server_with_limit("plain", if attempt==0 { Some(0) } else { Some(size) }).await;
        let mut req=relay_request(port,SmtpSecurity::None);
        req.body="first\n.dot".into();
        req.attachments.push(RelayAttachment { file_name:format!("{}.txt","汉".repeat(120)), mime_type:"text/plain".into(), path:path.clone(), size_bytes:bytes.len() as u64 });
        assert!(matches!(send_relay_mail(&req).await, DeliveryOutcome::Accepted { .. }));
        let lines=server.await.unwrap();
        let mail=lines.iter().find(|l| l.starts_with("MAIL FROM:")).unwrap();
        let advertised: u64=mail.trim().split(" SIZE=").nth(1).unwrap().parse().unwrap();
        let start=lines.iter().position(|l| l=="DATA\r\n").unwrap()+1;
        let end=lines.iter().position(|l| l==".\r\n").unwrap();
        let wire=lines[start..end].concat();
        let original=wire.replace("\r\n..", "\r\n.");
        assert_eq!(advertised, original.len() as u64);
        assert!(wire.lines().all(|line| line.len()<=998));
        assert!(!wire.contains("name=\"=?UTF-8?B?"));
        let parts: Vec<_>=wire.lines().filter(|l| l.trim_start().starts_with("filename*")).collect();
        assert!(parts.len()>2);
        let mut encoded=String::new();
        for (i,line) in parts.iter().enumerate() {
            let prefix=format!("filename*{i}*=");
            let value=line.trim().strip_suffix(';').unwrap_or(line.trim()).strip_prefix(&prefix).unwrap();
            encoded.push_str(if i==0 { value.strip_prefix("UTF-8''").unwrap() } else { value });
        }
        assert_eq!(encoded.matches("%E6%B1%89").count(),120);
        size=advertised;
    }
    std::fs::remove_file(path).unwrap();
}

#[tokio::test]
async fn multipart_attachments_stream_and_roundtrip() {
    use dmail_lib::smtp::RelayAttachment;
    let root=std::env::temp_dir().join(format!("dmail-smtp-{}",uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let contents=[(0..80000).map(|i| (i%251) as u8).collect::<Vec<_>>(),b"second attachment".to_vec()];
    let (port,server)=relay_server("large").await;
    let mut req=relay_request(port,SmtpSecurity::None);
    for (i,content) in contents.iter().enumerate() {
        let path=root.join(format!("{i}.bin")); std::fs::write(&path,content).unwrap();
        req.attachments.push(RelayAttachment { file_name:if i==0 {"中文文件.bin".into()} else {"second.bin".into()}, mime_type:"application/octet-stream".into(), path, size_bytes:content.len() as u64 });
    }
    assert!(matches!(send_relay_mail(&req).await,DeliveryOutcome::Accepted { .. }));
    let raw=server.await.unwrap().concat();
    assert!(raw.contains("multipart/mixed; boundary="));
    assert!(raw.contains("filename*0*=UTF-8''%E4%B8%AD%E6%96%87"));
    let mut parts=raw.split("Content-Transfer-Encoding: base64\r\n\r\n").skip(1);
    for content in &contents {
        let part=parts.next().unwrap();
        let payload=part.split("\r\n--").next().unwrap();
        assert!(payload.split("\r\n").all(|line| line.len()<=76));
        let encoded=payload.replace("\r\n","");
        assert_eq!(&STANDARD.decode(encoded).unwrap(),content);
    }
    std::fs::remove_dir_all(root).unwrap();
}

#[tokio::test]
async fn size_limit_rejects_before_mail_from() {
    let (port,server)=relay_server("small").await;
    assert!(matches!(send_relay_mail(&relay_request(port,SmtpSecurity::None)).await,DeliveryOutcome::Failed { failure_stage, .. } if failure_stage=="size"));
    assert!(!server.await.unwrap().iter().any(|line| line.starts_with("MAIL FROM")));
}

fn relay_request(port: u16, security: SmtpSecurity) -> RelayMailRequest {
    RelayMailRequest { sender_email:"sender@example.com".into(),sender_display_name:None,recipient_email:"user@example.net".into(),
        smtp_host:"127.0.0.1".into(),smtp_port:port,smtp_security:security,smtp_username:"smtp-user".into(),smtp_password:"secret-password".into(),
        allow_invalid_tls:false,subject:"subject".into(),body:"relay body".into(),message_id:"<relay@example.com>".into(),ehlo_domain:None,attachments:vec![] }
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
