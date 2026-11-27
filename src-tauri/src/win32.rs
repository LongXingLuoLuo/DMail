#[cfg(windows)]
pub fn lookup_mx_records(domain: &str) -> Result<Vec<(u16, String)>, String> {
    use windows_sys::Win32::Foundation::{DNS_ERROR_RCODE_NAME_ERROR, DNS_INFO_NO_RECORDS, ERROR_SUCCESS};
    use windows_sys::Win32::NetworkManagement::Dns::{
        DnsFree, DnsFreeRecordList, DnsQuery_W, DnsSectionAnswer, DNS_QUERY_STANDARD,
        DNS_QUERY_TREAT_AS_FQDN, DNS_RECORDA, DNS_RECORDW, DNS_TYPE_MX,
    };

    if domain.is_empty() || domain.contains('\0') {
        return Err("invalid recipient domain".into());
    }

    struct RecordList(*mut DNS_RECORDW);
    impl Drop for RecordList {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { DnsFree(self.0.cast(), DnsFreeRecordList); }
            }
        }
    }

    let name: Vec<u16> = domain.encode_utf16().chain(std::iter::once(0)).collect();
    let mut raw: *mut DNS_RECORDW = std::ptr::null_mut();
    let status = unsafe {
        DnsQuery_W(
            name.as_ptr(), DNS_TYPE_MX, DNS_QUERY_STANDARD | DNS_QUERY_TREAT_AS_FQDN,
            std::ptr::null_mut(), (&mut raw as *mut *mut DNS_RECORDW).cast::<*mut DNS_RECORDA>(),
            std::ptr::null_mut(),
        )
    };
    let records_guard = RecordList(raw);
    match status {
        ERROR_SUCCESS => {
            let mut records = Vec::new();
            let mut cur = records_guard.0 as *const DNS_RECORDW;
            while !cur.is_null() {
                unsafe {
                    if (*cur).wType == DNS_TYPE_MX && ((*cur).Flags.DW & 0x3) == DnsSectionAnswer as u32 {
                        let mx = (*cur).Data.MX;
                        if !mx.pNameExchange.is_null() {
                            let mut len = 0;
                            while *mx.pNameExchange.add(len) != 0 { len += 1; }
                            let exchange = String::from_utf16_lossy(std::slice::from_raw_parts(mx.pNameExchange, len));
                            records.push((mx.wPreference, exchange));
                        }
                    }
                    cur = (*cur).pNext;
                }
            }
            Ok(records)
        }
        x if x == DNS_INFO_NO_RECORDS as u32 => Ok(Vec::new()),
        x if x == DNS_ERROR_RCODE_NAME_ERROR => Err(format!("recipient domain does not exist (NXDOMAIN): {domain}")),
        code => Err(format!("DNS MX lookup failed (code {code}): {}", std::io::Error::from_raw_os_error(code as i32))),
    }
}

#[cfg(windows)]
pub fn set_wake_lock(active: bool) -> Result<(), String> {
    use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
    let flags = ES_CONTINUOUS | if active { ES_SYSTEM_REQUIRED } else { 0 };
    if unsafe { SetThreadExecutionState(flags) } == 0 {
        Err(std::io::Error::last_os_error().to_string())
    } else { Ok(()) }
}

#[cfg(not(windows))]
pub fn set_wake_lock(_active: bool) -> Result<(), String> {
    Err("Windows 电源管理不可用".into())
}

/// Keeps all execution-state changes on a single, persistent OS thread.
pub struct WakeLockManager {
    sender: std::sync::mpsc::Sender<(bool, std::sync::mpsc::Sender<Result<(), String>>)>,
    active: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

impl WakeLockManager {
    pub fn new() -> Self {
        use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc};
        let (sender, receiver) = mpsc::channel::<(bool, mpsc::Sender<Result<(), String>>)>();
        let active = Arc::new(AtomicBool::new(false));
        let thread_active = Arc::clone(&active);
        std::thread::spawn(move || {
            while let Ok((requested, reply)) = receiver.recv() {
                let result = if thread_active.load(Ordering::SeqCst) == requested { Ok(()) } else { set_wake_lock(requested) };
                if result.is_ok() {
                    thread_active.store(requested, Ordering::SeqCst);
                }
                let _ = reply.send(result);
            }
            if thread_active.load(Ordering::SeqCst) {
                let _ = set_wake_lock(false);
                thread_active.store(false, Ordering::SeqCst);
            }
        });
        Self { sender, active }
    }

    pub fn set(&self, active: bool) -> Result<(), String> {
        let (reply, response) = std::sync::mpsc::channel();
        self.sender.send((active, reply)).map_err(|e| e.to_string())?;
        response.recv().map_err(|e| e.to_string())?
    }

    pub fn is_active(&self) -> bool {
        self.active.load(std::sync::atomic::Ordering::SeqCst)
    }
}

impl Default for WakeLockManager {
    fn default() -> Self { Self::new() }
}

pub struct HighResTimerGuard {
    #[cfg(windows)]
    active: bool,
}
impl HighResTimerGuard {
    pub fn new() -> Result<Self, String> {
        #[cfg(windows)]
        {
            use windows_sys::Win32::Media::timeBeginPeriod;
            if unsafe { timeBeginPeriod(1) } != 0 { return Err("无法启用高精度计时器".into()); }
            Ok(Self { active: true })
        }
        #[cfg(not(windows))]
        { Err("Windows 高精度计时器不可用".into()) }
    }
}
impl Drop for HighResTimerGuard {
    fn drop(&mut self) {
        #[cfg(windows)]
        if self.active {
            unsafe { windows_sys::Win32::Media::timeEndPeriod(1); }
        }
    }
}
