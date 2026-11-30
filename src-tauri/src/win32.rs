#[cfg(windows)]
pub fn open_path_with_default_app(path: &std::path::Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    let path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    if path[..path.len()-1].contains(&0) { return Err("路径包含空字符".into()); }
    let operation: Vec<u16> = "open\0".encode_utf16().collect();
    let result = unsafe { ShellExecuteW(std::ptr::null_mut(), operation.as_ptr(), path.as_ptr(), std::ptr::null(), std::ptr::null(), 1) } as isize;
    if result > 32 { Ok(()) } else { Err(format!("无法打开文件（ShellExecuteW: {result}）")) }
}

#[cfg(not(windows))]
pub fn open_path_with_default_app(_: &std::path::Path) -> Result<(), String> {
    Err("当前平台不支持 Windows 默认程序打开".into())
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
pub const AUTOSTART_ARG: &str = "--autostart";

pub fn format_autostart_command(exe_path: &std::path::Path) -> String {
    format!("\"{}\" {AUTOSTART_ARG}", exe_path.display())
}

#[cfg(any(windows, test))]
fn valid_autostart_value(value_type: u32, bytes: &[u8]) -> bool {
    // REG_SZ is 1; keep the parser testable on non-Windows hosts too.
    if value_type != 1 || bytes.len() % 2 != 0 { return false; }
    let words: Vec<u16> = bytes.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect();
    let Ok(command) = String::from_utf16(&words) else { return false; };
    let command = command.trim_end_matches('\0').trim();
    !command.is_empty() && command.contains(AUTOSTART_ARG)
}

#[cfg(windows)]
pub fn set_auto_start(enabled: bool) -> Result<(), String> {
    use windows_sys::Win32::{Foundation::ERROR_FILE_NOT_FOUND, System::Registry::*};
    let path: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run\0".encode_utf16().collect();
    let name: Vec<u16> = "DMail\0".encode_utf16().collect();
    let mut key = std::ptr::null_mut();
    let rc = unsafe { RegCreateKeyExW(HKEY_CURRENT_USER, path.as_ptr(), 0, std::ptr::null(), 0, KEY_SET_VALUE, std::ptr::null(), &mut key, std::ptr::null_mut()) };
    if rc != 0 { return Err(std::io::Error::from_raw_os_error(rc as i32).to_string()); }
    let result = if enabled {
        match std::env::current_exe() {
            Ok(exe) => {
                let value: Vec<u16> = format_autostart_command(&exe).encode_utf16().chain(Some(0)).collect();
                unsafe { RegSetValueExW(key, name.as_ptr(), 0, REG_SZ, value.as_ptr().cast(), (value.len() * 2) as u32) }
            },
            Err(e) => { unsafe { RegCloseKey(key); } return Err(e.to_string()); }
        }
    } else { unsafe { RegDeleteValueW(key, name.as_ptr()) } };
    unsafe { RegCloseKey(key); }
    if result == 0 || (!enabled && result == ERROR_FILE_NOT_FOUND) { Ok(()) }
    else { Err(std::io::Error::from_raw_os_error(result as i32).to_string()) }
}

#[cfg(windows)]
pub fn is_auto_start_enabled() -> Result<bool, String> {
    use windows_sys::Win32::{Foundation::ERROR_FILE_NOT_FOUND, System::Registry::*};
    let path: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run\0".encode_utf16().collect();
    let name: Vec<u16> = "DMail\0".encode_utf16().collect();
    let mut key = std::ptr::null_mut();
    let rc = unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, path.as_ptr(), 0, KEY_QUERY_VALUE, &mut key) };
    if rc == ERROR_FILE_NOT_FOUND { return Ok(false); }
    if rc != 0 { return Err(std::io::Error::from_raw_os_error(rc as i32).to_string()); }
    let mut size = 0u32;
    let mut value_type = 0u32;
    let rc = unsafe { RegQueryValueExW(key, name.as_ptr(), std::ptr::null(), &mut value_type, std::ptr::null_mut(), &mut size) };
    if rc == ERROR_FILE_NOT_FOUND { unsafe { RegCloseKey(key); } return Ok(false); }
    if rc != 0 { unsafe { RegCloseKey(key); } return Err(std::io::Error::from_raw_os_error(rc as i32).to_string()); }
    if value_type != REG_SZ { unsafe { RegCloseKey(key); } return Ok(false); }
    let mut data = vec![0u8; size as usize];
    let rc = unsafe { RegQueryValueExW(key, name.as_ptr(), std::ptr::null(), &mut value_type, data.as_mut_ptr(), &mut size) };
    unsafe { RegCloseKey(key); }
    if rc == ERROR_FILE_NOT_FOUND { return Ok(false); }
    if rc != 0 { return Err(std::io::Error::from_raw_os_error(rc as i32).to_string()); }
    data.truncate(size as usize);
    Ok(valid_autostart_value(value_type, &data))
}

#[cfg(not(windows))]
pub fn set_auto_start(enabled: bool) -> Result<(), String> {
    if enabled { Err("当前平台不支持开机自启".into()) } else { Ok(()) }
}

#[cfg(not(windows))]
pub fn is_auto_start_enabled() -> Result<bool, String> { Ok(false) }

#[cfg(test)]
mod autostart_tests {
    #[test]
    fn quotes_executable_path() {
        assert_eq!(super::format_autostart_command(std::path::Path::new("C:\\Program Files\\DMail\\DMail.exe")), "\"C:\\Program Files\\DMail\\DMail.exe\" --autostart");
    }
    #[test]
    fn validates_registry_string_type_and_utf16() {
        let encode = |s: &str| s.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>();
        assert!(super::valid_autostart_value(1, &encode("  \"DMail.exe\" --autostart  \0")));
        assert!(!super::valid_autostart_value(3, &encode("DMail.exe --autostart\0")));
        assert!(!super::valid_autostart_value(1, &encode(" \0")));
        assert!(!super::valid_autostart_value(1, &encode("DMail.exe\0")));
        assert!(!super::valid_autostart_value(1, &[45]));
        assert!(!super::valid_autostart_value(1, &[0, 0xd8]));
    }
}
