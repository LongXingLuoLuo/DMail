use chrono::Local;
use regex::Regex;
use std::{
    fs::{self, OpenOptions},
    io::{self, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::OnceLock,
};
use tracing_subscriber::EnvFilter;

static DIR: OnceLock<PathBuf> = OnceLock::new();
const LIMIT: u64 = 2 * 1024 * 1024;
fn date() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}
pub fn log_directory() -> Result<PathBuf, String> {
    DIR.get().cloned().ok_or_else(|| "日志尚未初始化".into())
}

pub fn redact_log_text(input: &str) -> String {
    static RULES: OnceLock<Vec<(Regex, &str)>> = OnceLock::new();
    let rules=RULES.get_or_init(||[
 (r#"(?i)(["']?\b(?:[\w-]*(?:password|passwd|authorization|token|secret|api[_-]?key))["']?[ \t]*[:=][ \t]*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|(?:bearer\s+|basic\s+)?[^,;\s}]+)"#,"${1}<redacted>"),
 (r#"(?i)(^|[\s("'=:\[])(?:[a-z]:[\\/]|\\\\[^\\/\s]+\\|/(?:users|home)/)[^"'\r\n,;)]+"#,"${1}<path>"),
 (r#"[^\s<>"'@,;:/=]+@[\w.-]+\.\w+"#,"<email>")
 ].into_iter().map(|(p,r)|(Regex::new(p).unwrap(),r)).collect());
    rules.iter().fold(input.to_owned(), |s, (re, r)| {
        re.replace_all(&s, *r).into_owned()
    })
}

fn files(dir: &Path) -> io::Result<Vec<PathBuf>> {
    static NAME: OnceLock<Regex> = OnceLock::new();
    let re = NAME.get_or_init(|| {
        Regex::new(r"^dmail-[0-9]{4}-[0-9]{2}-[0-9]{2}(?:\.panic\.log|\.log(?:\.1)?)$").unwrap()
    });
    let mut paths = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_type()?.is_file() && re.is_match(&entry.file_name().to_string_lossy()) {
            paths.push(entry.path());
        }
    }
    paths.sort();
    Ok(paths)
}
fn clean(dir: &Path) {
    let cutoff = (Local::now() - chrono::Duration::days(7))
        .format("%Y-%m-%d")
        .to_string();
    if let Ok(paths) = files(dir) {
        for p in paths {
            if p.file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| name.get(6..16))
                .is_some_and(|day| day < cutoff.as_str())
            {
                let _ = fs::remove_file(p);
            }
        }
    }
}
struct Writer {
    dir: PathBuf,
    day: String,
}
impl Write for Writer {
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
    fn write(&mut self, b: &[u8]) -> io::Result<usize> {
        let today = date();
        if today != self.day {
            clean(&self.dir);
            self.day = today;
        }
        let path = self.dir.join(format!("dmail-{}.log", self.day));
        let mut safe = redact_log_text(&String::from_utf8_lossy(b));
        if safe.len() > LIMIT as usize {
            let mut end = LIMIT as usize;
            while !safe.is_char_boundary(end) {
                end -= 1;
            }
            safe.truncate(end);
        }
        let size = fs::metadata(&path).map_or(0, |m| m.len());
        if size > 0 && size + safe.len() as u64 > LIMIT {
            clean(&self.dir);
            fs::rename(&path, path.with_extension("log.1"))?;
        }
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)?
            .write_all(safe.as_bytes())?;
        Ok(b.len())
    }
}
pub struct LoggingGuard(Option<tracing_appender::non_blocking::WorkerGuard>);
impl Drop for LoggingGuard {
    fn drop(&mut self) {
        tracing::info!("DMail 已退出");
        drop(self.0.take());
    }
}

fn write_panic(path: &Path, msg: &str) -> io::Result<()> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut file = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(path)?;
    if file.metadata()?.len().saturating_add(msg.len() as u64) > LIMIT {
        file.set_len(0)?;
    }
    let mut end = msg.len().min(LIMIT as usize);
    while !msg.is_char_boundary(end) {
        end -= 1;
    }
    file.seek(SeekFrom::End(0))?;
    file.write_all(&msg.as_bytes()[..end])
}

pub fn init(log_dir: &Path) -> LoggingGuard {
    let _ = DIR.set(log_dir.to_owned());
    if fs::create_dir_all(log_dir).is_err() {
        return LoggingGuard(None);
    }
    clean(log_dir);
    let dir = log_dir.to_owned();
    std::panic::set_hook(Box::new(move |info| {
        let msg = redact_log_text(&format!(
            "{} {info}\n{}\n",
            Local::now(),
            std::backtrace::Backtrace::force_capture()
        ));
        if write_panic(&dir.join(format!("dmail-{}.panic.log", date())), &msg).is_err() {
            let _ = io::stderr().write_all(msg.as_bytes());
        }
    }));
    let (writer, guard) = tracing_appender::non_blocking(Writer {
        dir: log_dir.into(),
        day: date(),
    });
    let filter = EnvFilter::try_from_env("DMAIL_LOG")
        .unwrap_or_else(|_| EnvFilter::new("off,dmail_lib=info,dmail_core=info,dmail=info"));
    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_ansi(false)
        .with_writer(writer)
        .try_init();
    tracing::info!(
        "DMail 日志已初始化，版本={}，系统={}，架构={}，进程={}",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        std::process::id()
    );
    LoggingGuard(Some(guard))
}
pub fn export_sanitized_diagnostic_log(
    app_version: &str,
    max_lines: usize,
) -> Result<String, String> {
    export(&log_directory()?, app_version, max_lines).map_err(|e| e.to_string())
}
fn export(dir: &Path, version: &str, n: usize) -> io::Result<String> {
    let mut out = format!(
        "DMail 版本={}，系统={}，架构={}，导出时间={}\n",
        version,
        std::env::consts::OS,
        std::env::consts::ARCH,
        Local::now()
    );
    let paths = match files(dir) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => vec![],
        other => other?,
    };
    for suffix in [".log", ".panic.log"] {
        let latest = paths.iter().rev().find(|p| {
            let name = p.file_name().unwrap().to_string_lossy();
            name.ends_with(suffix) && name.contains(".panic.") == (suffix == ".panic.log")
        });
        if let Some(p) = latest {
            const TAIL: u64 = 256 * 1024;
            let mut file = fs::File::open(p)?;
            let start = file.metadata()?.len().saturating_sub(TAIL);
            file.seek(SeekFrom::Start(start))?;
            let mut data = Vec::new();
            file.take(TAIL).read_to_end(&mut data)?;
            // Avoid exporting a credential suffix without its key.
            if start > 0 {
                let skip = data
                    .iter()
                    .position(|&b| b == b'\n')
                    .map_or(data.len(), |i| i + 1);
                data.drain(..skip);
            }
            let content = String::from_utf8_lossy(&data);
            out.push_str(&format!(
                "--- {} ---\n",
                p.file_name().unwrap().to_string_lossy()
            ));
            for line in content
                .lines()
                .rev()
                .take(n)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
            {
                out.push_str(line);
                out.push('\n');
            }
        } else if suffix == ".log" {
            out.push_str("暂无可导出的运行日志\n");
        }
    }
    Ok(redact_log_text(&out))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn privacy() {
        assert_eq!(
            redact_log_text(r#"password="abc\"def""#),
            "password=<redacted>"
        );
        let line = "[12:34:56] INFO http://localhost:8080/home/a https://github.com/org/repo";
        assert_eq!(redact_log_text(line), line);
        for path in [
            r"C:\Users\Alice\test",
            "D:/Users/Alice/file",
            r"C:\Work\客户\合同.pdf",
            "D:/foo/bar.txt",
            r"\\server\share\file.txt",
            "/home/alice/file",
            "/Users/alice/file",
        ] {
            assert_eq!(redact_log_text(path), "<path>");
        }
        assert_eq!(redact_log_text("https://example.org/home/user a@b.cc Password=x authorization: Bearer xyz token=y secret=z"),"https://example.org/home/user <email> Password=<redacted> authorization: <redacted> token=<redacted> secret=<redacted>");
    }
    #[test]
    fn panic_limit_and_tail() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("dmail-{}.panic.log", date()));
        write_panic(&path, &"x".repeat(LIMIT as usize + 1)).unwrap();
        assert_eq!(fs::metadata(&path).unwrap().len(), LIMIT);
        write_panic(&path, "new\n").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "new\n");
        fs::write(&path, format!("old\n{}\nlast\n", "x".repeat(256 * 1024))).unwrap();
        let result = export(&dir, "1", 300).unwrap();
        assert!(result.ends_with("last\n") && !result.contains("old") && result.len() < 1024);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rotation_and_export() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        assert!(export(&dir, "1", 2).unwrap().contains("暂无"));
        fs::create_dir_all(&dir).unwrap();
        let unicode = dir.join("dmail-２０２６-１２-３１.log");
        fs::write(&unicode, "ignored").unwrap();
        clean(&dir);
        assert!(unicode.exists());
        assert!(files(&dir).unwrap().is_empty());
        let dated = |days| {
            dir.join(format!(
                "dmail-{}.panic.log",
                (Local::now() - chrono::Duration::days(days)).format("%Y-%m-%d")
            ))
        };
        let old = dated(8);
        let retained = dated(7);
        fs::write(&retained, "keep").unwrap();
        fs::write(&old, "old").unwrap();
        let p = dir.join(format!("dmail-{}.log", date()));
        let mut w = Writer {
            dir: dir.clone(),
            day: date(),
        };
        for _ in 0..2 {
            fs::File::create(&p).unwrap().set_len(LIMIT).unwrap();
            w.write_all(b"hello\n").unwrap();
        }
        assert!(!old.exists());
        assert!(retained.exists());
        assert!(p.with_extension("log.1").exists());
        assert_eq!(LIMIT, 2 * 1024 * 1024);
        w.write_all(&vec![b'x'; LIMIT as usize + 1]).unwrap();
        assert_eq!(fs::metadata(&p).unwrap().len(), LIMIT);
        assert_eq!(fs::read(p.with_extension("log.1")).unwrap(), b"hello\n");
        assert!(!p.with_extension("log.2").exists());
        fs::write(&p, "skip\nuser@example.com").unwrap();
        fs::write(p.with_extension("panic.log"), "token=abc").unwrap();
        let s = export(&dir, "1", 1).unwrap();
        assert!(s.contains("<email>") && s.contains("token=<redacted>") && !s.contains("skip"));
        fs::remove_dir_all(dir).unwrap();
    }
}
