use crate::models::NtpStatus;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::{net::UdpSocket, time::timeout};

const NTP_UNIX_EPOCH: i64 = 2_208_988_800;
const SERVERS: [&str; 3] = ["ntp.aliyun.com:123", "time.windows.com:123", "pool.ntp.org:123"];

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as i64
}
/// Parse an NTP timestamp into Unix milliseconds (NTP era zero).
pub fn parse_timestamp(bytes: &[u8]) -> Result<i64, String> {
    if bytes.len() < 8 { return Err("NTP 时间戳长度不足".into()); }
    let seconds = u32::from_be_bytes(bytes[0..4].try_into().unwrap()) as i64;
    let fraction = u32::from_be_bytes(bytes[4..8].try_into().unwrap()) as u64;
    Ok((seconds - NTP_UNIX_EPOCH) * 1000 + ((fraction * 1000) >> 32) as i64)
}
fn encode_timestamp(ms: i64) -> [u8; 8] {
    let seconds = ms.div_euclid(1000) + NTP_UNIX_EPOCH;
    let fraction = ((ms.rem_euclid(1000) as u64) << 32) / 1000;
    let mut out = [0; 8];
    out[..4].copy_from_slice(&(seconds as u32).to_be_bytes());
    out[4..].copy_from_slice(&(fraction as u32).to_be_bytes());
    out
}
async fn query(server: &str) -> Result<i64, String> {
    let addresses = tokio::net::lookup_host(server).await.map_err(|e| e.to_string())?;
    let mut last_error = "无法解析 NTP 地址".to_string();
    for address in addresses {
        let bind = if address.is_ipv4() { "0.0.0.0:0" } else { "[::]:0" };
        let result: Result<i64, String> = async {
            let socket = UdpSocket::bind(bind).await.map_err(|e| e.to_string())?;
            socket.connect(address).await.map_err(|e| e.to_string())?;
            let mut packet = [0u8; 48];
            packet[0] = 0x23;
            let t1 = now_ms();
            let sent = encode_timestamp(t1);
            packet[40..48].copy_from_slice(&sent);
            socket.send(&packet).await.map_err(|e| e.to_string())?;
            let mut response = [0u8; 512];
            let count = socket.recv(&mut response).await.map_err(|e| e.to_string())?;
            let t4 = now_ms();
            if count < 48 || response[0] & 7 != 4 || response[0] >> 6 == 3 ||
                response[1] == 0 || response[1] > 15 || response[24..32] != sent {
                return Err("无效的 NTP 服务器响应".into());
            }
            let t2 = parse_timestamp(&response[32..40])?;
            let t3 = parse_timestamp(&response[40..48])?;
            Ok(((t2 - t1) + (t3 - t4)) / 2)
        }.await;
        match result { Ok(offset) => return Ok(offset), Err(e) => last_error = e }
    }
    Err(last_error)
}
pub async fn check_ntp() -> NtpStatus {
    let mut errors = Vec::new();
    for server in SERVERS {
        match timeout(Duration::from_millis(2500), query(server)).await {
            Ok(Ok(offset)) => return NtpStatus {
                status: if offset.unsigned_abs() > 500 { "warning" } else { "ok" }.into(),
                offset_ms: Some(offset), server: Some(server.into()), checked_at: now_ms(), error_reason: None,
            },
            Ok(Err(e)) => errors.push(format!("{server}: {e}")),
            Err(_) => errors.push(format!("{server}: 超时")),
        }
    }
    NtpStatus { status: "error".into(), offset_ms: None, server: None, checked_at: now_ms(), error_reason: Some(errors.join("; ")) }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn timestamp_conversion() {
        assert_eq!(parse_timestamp(&encode_timestamp(1_700_000_000_000)).unwrap(), 1_700_000_000_000);
        assert_eq!(parse_timestamp(&[0; 7]).unwrap_err(), "NTP 时间戳长度不足");
        let mut bytes = [0u8; 8];
        bytes[..4].copy_from_slice(&(NTP_UNIX_EPOCH as u32).to_be_bytes());
        bytes[4..].copy_from_slice(&0x80000000u32.to_be_bytes());
        assert_eq!(parse_timestamp(&bytes).unwrap(), 500);
    }
}
