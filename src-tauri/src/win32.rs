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
