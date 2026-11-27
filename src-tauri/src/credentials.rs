#[cfg(windows)]
mod platform {
    use std::{ffi::c_void, ptr};
    use windows_sys::Win32::{Foundation::ERROR_NOT_FOUND, Security::Credentials::{
        CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
        CRED_TYPE_GENERIC,
    }};

    fn target(id: &str) -> Vec<u16> {
        format!("DMail:IMAP:{id}\0").encode_utf16().collect()
    }
    pub fn set_imap_password(id: &str, password: &str) -> Result<(), String> {
        let mut name = target(id);
        let bytes = password.as_bytes();
        let size = u32::try_from(bytes.len()).map_err(|e| e.to_string())?;
        let mut credential: CREDENTIALW = unsafe { std::mem::zeroed() };
        credential.Type = CRED_TYPE_GENERIC;
        credential.TargetName = name.as_mut_ptr();
        credential.CredentialBlobSize = size;
        credential.CredentialBlob = bytes.as_ptr() as *mut u8;
        credential.Persist = CRED_PERSIST_LOCAL_MACHINE;
        if unsafe { CredWriteW(&credential, 0) } == 0 {
            Err(std::io::Error::last_os_error().to_string())
        } else { Ok(()) }
    }
    pub fn get_imap_password(id: &str) -> Result<Option<String>, String> {
        let name = target(id);
        let mut credential = ptr::null_mut();
        if unsafe { CredReadW(name.as_ptr(), CRED_TYPE_GENERIC, 0, &mut credential) } == 0 {
            let error = std::io::Error::last_os_error();
            return if error.raw_os_error() == Some(ERROR_NOT_FOUND as i32) { Ok(None) } else { Err(error.to_string()) };
        }
        let result = unsafe {
            let c = &*credential;
            let bytes = if c.CredentialBlobSize == 0 { &[][..] } else {
                std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize)
            };
            String::from_utf8(bytes.to_vec()).map(Some).map_err(|e| e.to_string())
        };
        unsafe { CredFree(credential as *const c_void); }
        result
    }
    pub fn delete_imap_password(id: &str) -> Result<(), String> {
        let name = target(id);
        if unsafe { CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
            let error = std::io::Error::last_os_error();
            if error.raw_os_error() != Some(ERROR_NOT_FOUND as i32) { return Err(error.to_string()); }
        }
        Ok(())
    }
}
#[cfg(not(windows))]
mod platform {
    pub fn set_imap_password(_: &str, _: &str) -> Result<(), String> { Err("Windows 凭据管理器不可用".into()) }
    pub fn get_imap_password(_: &str) -> Result<Option<String>, String> { Err("Windows 凭据管理器不可用".into()) }
    pub fn delete_imap_password(_: &str) -> Result<(), String> { Err("Windows 凭据管理器不可用".into()) }
}
pub use platform::{delete_imap_password, get_imap_password, set_imap_password};
pub fn has_imap_password(id: &str) -> Result<bool, String> {
    get_imap_password(id).map(|value| value.is_some())
}
