use std::{collections::{HashMap, HashSet}, fs, io::{Cursor, Read, Write}, path::{Component, Path, PathBuf}, sync::{Mutex, RwLock, RwLockReadGuard, RwLockWriteGuard}};
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageFormat, metadata::Orientation, imageops::FilterType};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;
use crate::{db::Database, models::{AttachmentInput, AttachmentInspectItem, LocalStorageSummary, MailAttachment}};

pub const MAX_ATTACHMENT_COUNT: usize = 10;
pub const MAX_TOTAL_ATTACHMENT_BYTES: u64 = 25 * 1024 * 1024;
pub const MAX_RAW_SOURCE_FILE_BYTES: u64 = 100 * 1024 * 1024;
const MAX_PREVIEW_EDGE: u32 = 2560;
const MAX_IMAGE_EDGE: u32 = 16384;
const MAX_ANIMATED_PREVIEW_BYTES: u64 = 128 * 1024 * 1024;
const MAX_STATIC_PREVIEW_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentPreviewPayload {
    pub data_url: String,
    pub mime_type: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

type ThumbnailCache = HashMap<(String, u32), Option<String>>;

pub struct AttachmentStore {
    base_dir: PathBuf,
    io_lock: RwLock<()>,
    compress_lock: Mutex<()>,
    preview_lock: Mutex<()>,
    staged: Mutex<HashMap<String, StagedAttachment>>,
    thumbnails: Mutex<ThumbnailCache>,
}

#[derive(Clone)]
struct StagedAttachment {
    storage_file_name: String, file_name: String, original_file_name: String, mime_type: String,
    size_bytes: u64, original_size_bytes: u64, compressed: bool, sha256: String,
}

fn reject_link(meta: &fs::Metadata) -> Result<(), String> {
    if meta.file_type().is_symlink() { return Err("不允许使用符号链接或重解析点作为附件".into()); }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 { return Err("不允许使用符号链接或重解析点作为附件".into()); }
    }
    Ok(())
}

fn open_snapshot(path: &Path) -> Result<fs::File, String> {
    reject_link(&fs::symlink_metadata(path).map_err(|e| e.to_string())?)?;
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    { use std::os::windows::fs::OpenOptionsExt; opts.custom_flags(0x00200000); }
    let file = opts.open(path).map_err(|e| e.to_string())?;
    let meta = file.metadata().map_err(|e| e.to_string())?;
    reject_link(&meta)?;
    if !meta.is_file() { return Err("附件快照不是普通文件".into()); }
    Ok(file)
}

fn animated(bytes: &[u8]) -> bool {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        let mut pos = 8usize;
        while let Some(head) = bytes.get(pos..pos.saturating_add(8)) {
            let len = u32::from_be_bytes(head[..4].try_into().unwrap()) as usize;
            if &head[4..8] == b"acTL" { return true; }
            if &head[4..8] == b"IDAT" { break; }
            let Some(next) = pos.checked_add(12).and_then(|n| n.checked_add(len)) else { break };
            if next > bytes.len() { break; } pos = next;
        }
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        let mut pos = 12usize;
        while let Some(head) = bytes.get(pos..pos.saturating_add(8)) {
            let len = u32::from_le_bytes(head[4..8].try_into().unwrap()) as usize;
            if &head[..4] == b"ANIM" || (&head[..4] == b"VP8X" && len > 0 && bytes.get(pos + 8).is_some_and(|b| b & 2 != 0)) { return true; }
            let Some(next) = pos.checked_add(8).and_then(|n| n.checked_add(len)).and_then(|n| n.checked_add(len & 1)) else { break };
            if next > bytes.len() { break; } pos = next;
        }
    }
    false
}

fn file_info(path: &Path) -> Result<(String, u64, String, bool), String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() { return Err("附件不是普通文件".into()); }
    if meta.len() > MAX_RAW_SOURCE_FILE_BYTES { return Err("附件源文件超过 100 MB".into()); }
    let name = path.file_name().ok_or("附件文件名无效")?.to_string_lossy().into_owned();
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let (mime, compressible) = match ext.as_str() {
        "jpg" | "jpeg" => ("image/jpeg", true), "png" => ("image/png", true),
        "webp" => ("image/webp", true), "bmp" => ("image/bmp", true),
        "gif" => ("image/gif", false), "svg" => ("image/svg+xml", false),
        "pdf" => ("application/pdf", false), "txt" => ("text/plain", false),
        "md" => ("text/markdown", false), "csv" => ("text/csv", false), "json" => ("application/json", false),
        "zip" => ("application/zip", false), "7z" => ("application/x-7z-compressed", false), "rar" => ("application/vnd.rar", false),
        "gz" => ("application/gzip", false), "tar" => ("application/x-tar", false),
        "doc" => ("application/msword", false), "docx" => ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", false),
        "xls" => ("application/vnd.ms-excel", false), "xlsx" => ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", false),
        "ppt" => ("application/vnd.ms-powerpoint", false), "pptx" => ("application/vnd.openxmlformats-officedocument.presentationml.presentation", false),
        "mp3" => ("audio/mpeg", false), "mp4" => ("video/mp4", false),
        _ => ("application/octet-stream", false),
    };
    Ok((name, meta.len(), mime.into(), compressible))
}

fn has_transparency(img: &DynamicImage) -> bool {
    img.color().has_alpha() && img.to_rgba8().pixels().any(|p| p.0[3] < 255)
}

fn image_source_decoder(bytes: &[u8], max_alloc: u64) -> image::ImageResult<impl ImageDecoder + '_> {
    let mut reader = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_IMAGE_EDGE);
    limits.max_image_height = Some(MAX_IMAGE_EDGE);
    limits.max_alloc = Some(max_alloc);
    reader.limits(limits);
    reader.into_decoder()
}

fn valid_image_dimensions((w, h): (u32, u32)) -> bool {
    w > 0 && h > 0 && w <= MAX_IMAGE_EDGE && h <= MAX_IMAGE_EDGE
}

fn within_preview_budget(dimensions: (u32, u32), max_bytes: u64) -> bool {
    let (w, h) = dimensions;
    valid_image_dimensions(dimensions) && u64::from(w) * u64::from(h) * 4 <= max_bytes
}

fn decode_oriented_image(bytes: &[u8], max_alloc: u64, is_preview: bool) -> Result<(DynamicImage, Orientation), String> {
    let mut decoder = image_source_decoder(bytes, max_alloc).map_err(|e| e.to_string())?;
    let dimensions = decoder.dimensions();
    if !valid_image_dimensions(dimensions) || decoder.total_bytes() > max_alloc
        || (is_preview && !within_preview_budget(dimensions, max_alloc))
    {
        return Err("图片尺寸或解码内存超过限制".into());
    }
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| e.to_string())?;
    img.apply_orientation(orientation);
    Ok((img, orientation))
}

fn encode_image(img: &DynamicImage, quality: u8) -> Result<(Vec<u8>, &'static str, &'static str), String> {
    let mut buf = Vec::new();
    if has_transparency(img) {
        let rgba = img.to_rgba8();
        image::codecs::png::PngEncoder::new(&mut buf).write_image(rgba.as_raw(), rgba.width(), rgba.height(), image::ExtendedColorType::Rgba8).map_err(|e| e.to_string())?;
        Ok((buf, "png", "image/png"))
    } else {
        let rgb = img.to_rgb8();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, quality.clamp(40, 95)).encode_image(&rgb).map_err(|e| e.to_string())?;
        Ok((buf, "jpg", "image/jpeg"))
    }
}

fn compress_image_bytes(bytes: &[u8], max_dimension: u32, quality: u8) -> Result<(Vec<u8>, &'static str, &'static str), String> {
    if animated(bytes) { return Err("动画图片不压缩".into()); }
    let (mut img, _) = decode_oriented_image(bytes, 128 * 1024 * 1024, false)?;
    if max_dimension > 0 && (img.width() > max_dimension || img.height() > max_dimension) {
        img = img.resize(max_dimension, max_dimension, FilterType::Lanczos3);
    }
    encode_image(&img, quality)
}

fn read_image_source(file: fs::File) -> Option<Vec<u8>> {
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > MAX_TOTAL_ATTACHMENT_BYTES {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MAX_TOTAL_ATTACHMENT_BYTES + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= MAX_TOTAL_ATTACHMENT_BYTES).then_some(bytes)
}

fn thumbnail_data_url(bytes: &[u8], max_edge: u32) -> Option<String> {
    let (mut img, _) = decode_oriented_image(bytes, 128 * 1024 * 1024, false).ok()?;
    if img.width() > max_edge || img.height() > max_edge {
        img = img.thumbnail(max_edge, max_edge);
    }
    let (encoded, _, mime) = encode_image(&img, 80).ok()?;
    Some(format!("data:{mime};base64,{}", STANDARD.encode(encoded)))
}

fn preview_payload(bytes: &[u8], mime: &str, dimensions: Option<(u32, u32)>) -> AttachmentPreviewPayload {
    let (width, height) = dimensions.unzip();
    AttachmentPreviewPayload {
        data_url: format!("data:{mime};base64,{}", STANDARD.encode(bytes)),
        mime_type: mime.to_owned(),
        width,
        height,
    }
}

fn image_preview(bytes: &[u8]) -> Option<AttachmentPreviewPayload> {
    let format = image::guess_format(bytes).ok()?;
    let mime = match format {
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::Png => "image/png",
        ImageFormat::WebP => "image/webp",
        ImageFormat::Bmp => "image/bmp",
        ImageFormat::Gif => {
            // The logical screen dimensions are stored in the GIF header.
            let header = bytes.get(6..13)?;
            let width = u16::from_le_bytes([header[0], header[1]]).into();
            let height = u16::from_le_bytes([header[2], header[3]]).into();
            if !within_preview_budget((width, height), MAX_ANIMATED_PREVIEW_BYTES) {
                return None;
            }
            return Some(preview_payload(bytes, "image/gif", Some((width, height))));
        }
        _ => return None,
    };

    if matches!(format, ImageFormat::Png | ImageFormat::WebP) && animated(bytes) {
        let dimensions = image_source_decoder(bytes, MAX_ANIMATED_PREVIEW_BYTES).ok()?.dimensions();
        if !within_preview_budget(dimensions, MAX_ANIMATED_PREVIEW_BYTES) {
            return None;
        }
        return Some(preview_payload(bytes, mime, Some(dimensions)));
    }

    let (mut img, orientation) = decode_oriented_image(bytes, MAX_STATIC_PREVIEW_BYTES, true).ok()?;
    let oversized = img.width() > MAX_PREVIEW_EDGE || img.height() > MAX_PREVIEW_EDGE;
    if !oversized && orientation == Orientation::NoTransforms && format != ImageFormat::Bmp {
        return Some(preview_payload(bytes, mime, Some((img.width(), img.height()))));
    }
    if oversized {
        // Avoid the full-width RGBA32F intermediate used by Lanczos resizing.
        img = img.thumbnail(MAX_PREVIEW_EDGE, MAX_PREVIEW_EDGE);
    }
    let (encoded, _, mime) = encode_image(&img, 90).ok()?;
    Some(preview_payload(&encoded, mime, Some((img.width(), img.height()))))
}

impl AttachmentStore {
    pub fn new(base_dir: PathBuf) -> Self {
        Self {
            base_dir,
            io_lock: RwLock::new(()),
            compress_lock: Mutex::new(()),
            preview_lock: Mutex::new(()),
            staged: Mutex::new(HashMap::new()),
            thumbnails: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn stored_thumbnail(&self, storage_key: &str, max_edge: u32) -> Option<String> {
        let path = self.resolve_safe_path(storage_key).ok()?;
        self.cached_thumbnail(storage_key.to_owned(), &path, max_edge)
    }

    pub(crate) fn staged_thumbnail(&self, token: &str, max_edge: u32) -> Option<String> {
        let file_name = self.staged.lock().ok()?.get(token)?.storage_file_name.clone();
        let dir = self.base_dir.join(".staging");
        reject_link(&fs::symlink_metadata(&dir).ok()?).ok()?;
        self.cached_thumbnail(format!(".staging/{token}"), &dir.join(file_name), max_edge)
    }

    pub(crate) fn local_thumbnail(path: &Path, max_edge: u32) -> Option<String> {
        if !fs::metadata(path).ok()?.is_file() {
            return None;
        }
        let bytes = read_image_source(fs::File::open(path).ok()?)?;
        thumbnail_data_url(&bytes, max_edge)
    }

    fn cached_thumbnail(&self, key: String, path: &Path, max_edge: u32) -> Option<String> {
        let file = open_snapshot(path).ok()?;
        let key = (key, max_edge);
        if let Some(cached) = self.thumbnails.lock().ok()?.get(&key) {
            return cached.clone();
        }
        let bytes = read_image_source(file)?;
        let result = thumbnail_data_url(&bytes, max_edge);
        if let Ok(mut cache) = self.thumbnails.lock() {
            if cache.len() >= 256 {
                cache.clear();
            }
            cache.insert(key, result.clone());
        }
        result
    }

    pub(crate) fn stored_preview(&self, storage_key: &str) -> Option<AttachmentPreviewPayload> {
        let _guard = self.lock_prepare().ok()?;
        let path = self.resolve_safe_path(storage_key).ok()?;
        self.read_preview(&path)
    }

    pub(crate) fn staged_preview(&self, token: &str) -> Option<AttachmentPreviewPayload> {
        let _guard = self.lock_prepare().ok()?;
        let file_name = self.staged.lock().ok()?.get(token)?.storage_file_name.clone();
        self.read_preview(&self.base_dir.join(".staging").join(file_name))
    }

    pub(crate) fn local_preview(&self, path: &Path) -> Option<AttachmentPreviewPayload> {
        let _preview = self.preview_lock.lock().ok()?;
        if !fs::metadata(path).ok()?.is_file() {
            return None;
        }
        let bytes = read_image_source(fs::File::open(path).ok()?)?;
        image_preview(&bytes)
    }

    fn read_preview(&self, path: &Path) -> Option<AttachmentPreviewPayload> {
        let _preview = self.preview_lock.lock().ok()?;
        if !path.is_absolute() || path.components().any(|part| part == Component::ParentDir) {
            return None;
        }
        for parent in path.ancestors().skip(1) {
            reject_link(&fs::symlink_metadata(parent).ok()?).ok()?;
        }
        let bytes = read_image_source(open_snapshot(path).ok()?)?;
        image_preview(&bytes)
    }

    pub fn lock_prepare(&self) -> Result<RwLockReadGuard<'_, ()>, String> {
        self.io_lock.read().map_err(|e| e.to_string())
    }
    pub(crate) fn lock_mutation(&self) -> Result<RwLockWriteGuard<'_, ()>, String> {
        self.io_lock.write().map_err(|e| e.to_string())
    }
    pub(crate) fn persist_attachments<T>(
        &self,
        db: &Database,
        inputs: &[AttachmentInput],
        compress_images: Option<bool>,
        editing_task_id: Option<&str>,
        consume_staged: bool,
        persist: impl FnOnce(Vec<MailAttachment>) -> Result<T, String>,
    ) -> Result<T, String> {
        let result = (|| {
            let _guard = self.lock_mutation()?;
            let settings = db.get_settings()?;
            let attachments = self.prepare_attachments(
                db, inputs, compress_images.unwrap_or(settings.image_compress_enabled),
                settings.image_max_dimension, settings.image_quality, editing_task_id,
            )?;
            let saved = persist(attachments)?;
            // Keep staged tokens usable on a failed save and after every recovery snapshot.
            if consume_staged {
                let tokens: Vec<_> = inputs.iter().filter_map(|input| match input {
                    AttachmentInput::Staged { staged_token } => Some(staged_token.clone()),
                    _ => None,
                }).collect();
                self.discard_staged_tokens(&tokens);
            }
            Ok(saved)
        })();
        let _ = self.cleanup_unreferenced(db);
        result
    }
    fn prepare_attachments(&self, db: &Database, inputs: &[AttachmentInput], compress_enabled: bool, max_dimension: u32, quality: u8, editing_task_id: Option<&str>) -> Result<Vec<MailAttachment>, String> {
        if inputs.len() > MAX_ATTACHMENT_COUNT { return Err("附件最多 10 个".into()); }
        let mut total = 0u64;
        let mut result = Vec::new();
        for input in inputs {
            let att = match input {
                AttachmentInput::LocalPath { source_path } => self.store_local_file(Path::new(source_path), compress_enabled, max_dimension, quality)?,
                AttachmentInput::Staged { staged_token } => self.materialize_staged(staged_token)?,
                AttachmentInput::Existing { source_task_id, attachment_id } => {
                    let task = db.get_task(source_task_id)?.ok_or("源任务不存在")?;
                    let mut att = task.attachments.into_iter().find(|a| a.id == *attachment_id).ok_or("附件不存在")?;
                    if !att.available() { return Err("该附件的本地副本已清理".into()); }
                    self.resolve_safe_path(&att.storage_key)?;
                    if editing_task_id != Some(source_task_id.as_str()) { att.id = Uuid::new_v4().to_string(); }
                    att
                }
                AttachmentInput::ExistingDraft { source_draft_id, attachment_id } => {
                    let draft = db.get_draft(source_draft_id)?.ok_or("源草稿不存在")?;
                    let mut att = draft.attachments.into_iter().find(|a| a.id == *attachment_id).ok_or("附件不存在")?;
                    if !att.available() { return Err("该附件的本地副本已清理".into()); }
                    self.resolve_safe_path(&att.storage_key)?;
                    att.id = Uuid::new_v4().to_string();
                    att
                }
            };
            total = total.saturating_add(att.size_bytes);
            if total > MAX_TOTAL_ATTACHMENT_BYTES { return Err("附件总大小不能超过 25 MB".into()); }
            result.push(att);
        }
        Ok(result)
    }
    fn referenced_keys(db: &Database) -> Result<HashSet<String>, String> {
        let task_attachments = db.list_tasks()?.into_iter().flat_map(|task| task.attachments);
        let draft_attachments = db.list_all_drafts_including_recovery()?.into_iter().flat_map(|draft| draft.attachments);
        Ok(task_attachments.chain(draft_attachments).filter(MailAttachment::available).map(|attachment| attachment.storage_key).collect())
    }
    pub fn cleanup_unreferenced(&self, db: &Database) -> Result<usize, String> {
        self.cleanup_with(|| Self::referenced_keys(db))
    }
    pub fn cleanup_on_startup(&self, db: &Database) -> Result<usize, String> {
        self.cleanup_impl(|| Self::referenced_keys(db), true)
    }
    pub fn cleanup_temp_previews() -> Result<usize, String> {
        Self::cleanup_temp_previews_in(&std::env::temp_dir().join("dmail-preview"))
    }
    fn cleanup_temp_previews_in(dir: &Path) -> Result<usize, String> {
        let meta = match fs::symlink_metadata(dir) {
            Ok(meta) => meta,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
            Err(e) => return Err(e.to_string()),
        };
        reject_link(&meta)?;
        if !meta.is_dir() {
            return Ok(0);
        }
        let mut removed = 0;
        for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let Ok(entry) = entry else { continue };
            let path = entry.path();
            let Ok(entry_meta) = fs::symlink_metadata(&path) else { continue };
            if reject_link(&entry_meta).is_err() {
                continue;
            }
            if entry_meta.is_dir() {
                let Ok(children) = fs::read_dir(&path) else { continue };
                for child in children.flatten() {
                    let child_path = child.path();
                    if let Ok(child_meta) = fs::symlink_metadata(&child_path) {
                        if reject_link(&child_meta).is_ok() && child_meta.is_file() {
                            let _ = fs::remove_file(&child_path);
                        }
                    }
                }
                if fs::remove_dir(&path).is_ok() {
                    removed += 1;
                }
            } else if entry_meta.is_file() && fs::remove_file(&path).is_ok() {
                removed += 1;
            }
        }
        let _ = fs::remove_dir(dir);
        Ok(removed)
    }
    fn reject_dangerous_open_extension(display_file_name: &str) -> Result<(), String> {
        let ext = display_file_name.trim_end_matches([' ', '.']).rsplit('.').next().unwrap_or("").to_ascii_lowercase();
        if ["exe","com","bat","cmd","ps1","psm1","vbs","vbe","js","jse","wsf","wsh","msi","msp","scr","pif","cpl","lnk","reg","hta","dll","sys","inf","jar","appref-ms"].contains(&ext.as_str()) {
            return Err("出于安全考虑，不能直接打开可执行文件、脚本或快捷方式附件".into());
        }
        Ok(())
    }

    fn copy_to_temp_preview(mut src: fs::File, display_file_name: &str, scope: &str, item_id: &str) -> Result<PathBuf, String> {
        let safe_id = |s: &str| -> String { let v: String = s.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(64).collect(); if v.is_empty() { "unknown".into() } else { v } };
        let name: String = display_file_name.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).take(180).collect();
        let name = name.trim_matches([' ', '.']);
        let name = if name.is_empty() { "attachment" } else { name };
        let dir = std::env::temp_dir().join("dmail-preview").join(format!("{}-{}-{}", safe_id(scope), safe_id(item_id), Uuid::new_v4()));
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let dest = dir.join(name);
        let mut out = fs::OpenOptions::new().write(true).create_new(true).open(&dest).map_err(|e| e.to_string())?;
        std::io::copy(&mut src, &mut out).map_err(|e| e.to_string())?;
        Ok(dest)
    }

    pub fn prepare_preview_copy(&self, storage_key: &str, display_file_name: &str, task_id: &str, attachment_id: &str) -> Result<PathBuf, String> {
        let _guard = self.lock_prepare()?;
        Self::reject_dangerous_open_extension(display_file_name)?;
        let (hash, suffix) = storage_key.split_once('.').map_or((storage_key, None), |(h, s)| (h, Some(s)));
        if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) || suffix.is_some_and(|s| s.is_empty() || s.len() > 12 || !s.bytes().all(|b| b.is_ascii_alphanumeric())) { return Err("附件存储键无效".into()); }
        reject_link(&fs::symlink_metadata(&self.base_dir).map_err(|e| e.to_string())?)?;
        let base = fs::canonicalize(&self.base_dir).map_err(|e| e.to_string())?;
        let path = self.base_dir.join(storage_key);
        let canonical = fs::canonicalize(&path).map_err(|e| e.to_string())?;
        if canonical.parent() != Some(base.as_path()) { return Err("附件路径不安全".into()); }
        let src = open_snapshot(&path)?;
        Self::copy_to_temp_preview(src, display_file_name, task_id, attachment_id)
    }

    pub fn prepare_staged_preview_copy(&self, token: &str) -> Result<PathBuf, String> {
        let _guard = self.lock_prepare()?;
        let staged = self.staged.lock().map_err(|e| e.to_string())?.get(token).cloned().ok_or("暂存附件已失效，请重新添加")?;
        Self::reject_dangerous_open_extension(&staged.file_name)?;
        let dir = self.base_dir.join(".staging");
        reject_link(&fs::symlink_metadata(&dir).map_err(|e| e.to_string())?)?;
        let src = open_snapshot(&dir.join(&staged.storage_file_name))?;
        Self::copy_to_temp_preview(src, &staged.file_name, "staged", token)
    }

    pub fn validate_local_open_path(source_path: &str) -> Result<PathBuf, String> {
        let trimmed = source_path.trim();
        if trimmed.is_empty() {
            return Err("附件路径为空".into());
        }
        let path = PathBuf::from(trimmed);
        let meta = fs::metadata(&path).map_err(|_| "本地附件不存在或无法访问".to_string())?;
        if !meta.is_file() {
            return Err("本地附件不是有效文件".into());
        }
        let file_name = path.file_name().and_then(|name| name.to_str()).unwrap_or("");
        Self::reject_dangerous_open_extension(file_name)?;
        Ok(path)
    }
    pub fn inspect_and_stage_paths(&self, paths: &[String], compress_enabled: bool, max_dimension: u32, quality: u8) -> Result<Vec<AttachmentInspectItem>, String> {
        let _guard = self.lock_prepare()?;
        let mut created = Vec::new();
        let result = (|| {
            let mut items = Vec::new();
            for source_path in paths {
                let path = Path::new(source_path);
                let (name, size, mime, compressible) = file_info(path)?;
                let mut item = AttachmentInspectItem { source_path: source_path.clone(), file_name: name.clone(), original_file_name: name.clone(), size_bytes: size, original_size_bytes: size, mime_type: mime, compressible_image: compressible, compressed: false, staged_token: None };
                if compressible && (compress_enabled || matches!(path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str(), "png" | "webp")) {
                    let _compression = self.compress_lock.lock().map_err(|e| e.to_string())?;
                    let mut bytes = Vec::new();
                    fs::File::open(path).map_err(|e| e.to_string())?.take(MAX_RAW_SOURCE_FILE_BYTES + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
                    if bytes.len() as u64 > MAX_RAW_SOURCE_FILE_BYTES { return Err("附件源文件超过 100 MB".into()); }
                    item.size_bytes = bytes.len() as u64; item.original_size_bytes = bytes.len() as u64;
                    if animated(&bytes) { item.compressible_image = false; }
                    else if compress_enabled {
                        if let Ok((encoded, ext, mime)) = compress_image_bytes(&bytes, max_dimension, quality) {
                            if encoded.len() < bytes.len() {
                                let token = Uuid::new_v4().to_string();
                                let storage_file_name = format!("{token}.{ext}");
                                let dir = self.base_dir.join(".staging");
                                fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
                                reject_link(&fs::symlink_metadata(&dir).map_err(|e| e.to_string())?)?;
                                let tmp = dir.join(format!(".tmp-{}", Uuid::new_v4()));
                                let dest = dir.join(&storage_file_name);
                                let write_result = (|| {
                                    let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(|e| e.to_string())?;
                                    f.write_all(&encoded).map_err(|e| e.to_string())?;
                                    drop(f);
                                    fs::rename(&tmp, &dest).map_err(|e| e.to_string())
                                })();
                                let _ = fs::remove_file(&tmp);
                                write_result?;
                                let file_name = Path::new(&name).with_extension(ext).to_string_lossy().into_owned();
                                let staged = StagedAttachment { storage_file_name, file_name: file_name.clone(), original_file_name: name.clone(), mime_type: mime.into(), size_bytes: encoded.len() as u64, original_size_bytes: bytes.len() as u64, compressed: true, sha256: format!("{:x}", Sha256::digest(&encoded)) };
                                match self.staged.lock() {
                                    Ok(mut index) => { index.insert(token.clone(), staged); },
                                    Err(e) => { let _ = fs::remove_file(dest); return Err(e.to_string()); }
                                }
                                created.push(token.clone());
                                item.file_name = file_name; item.mime_type = mime.into(); item.size_bytes = encoded.len() as u64; item.compressed = true; item.staged_token = Some(token);
                            }
                        }
                    }
                }
                items.push(item);
            }
            Ok(items)
        })();
        if result.is_err() { self.discard_staged_tokens(&created); }
        result
    }
    pub fn discard_staged_tokens(&self, tokens: &[String]) {
        let removed: Vec<_> = match self.staged.lock() {
            Ok(mut index) => tokens.iter().filter_map(|token| index.remove(token)).collect(),
            Err(_) => return,
        };
        for entry in removed { let _ = fs::remove_file(self.base_dir.join(".staging").join(entry.storage_file_name)); }
    }
    fn materialize_staged(&self, token: &str) -> Result<MailAttachment, String> {
        let invalid = || "图片压缩缓存已失效，请重新添加该附件".to_string();
        let staged = self.staged.lock().map_err(|e| e.to_string())?.get(token).cloned().ok_or_else(invalid)?;
        if staged.size_bytes > MAX_TOTAL_ATTACHMENT_BYTES { return Err("附件超过 25 MB".into()); }
        let dir = self.base_dir.join(".staging");
        reject_link(&fs::symlink_metadata(&dir).map_err(|_| invalid())?).map_err(|_| invalid())?;
        let file = open_snapshot(&dir.join(&staged.storage_file_name)).map_err(|_| invalid())?;
        let mut bytes = Vec::new();
        file.take(MAX_TOTAL_ATTACHMENT_BYTES + 1).read_to_end(&mut bytes).map_err(|_| invalid())?;
        if bytes.len() as u64 != staged.size_bytes || format!("{:x}", Sha256::digest(&bytes)) != staged.sha256 { return Err(invalid()); }
        let storage_key = self.store_bytes(&bytes, &staged.file_name)?;
        Ok(MailAttachment { purged: false, purged_at: None, id: Uuid::new_v4().to_string(), storage_key, file_name: staged.file_name, original_file_name: staged.original_file_name, mime_type: staged.mime_type, size_bytes: staged.size_bytes, original_size_bytes: staged.original_size_bytes, compressed: staged.compressed })
    }
    pub fn store_local_file(&self, source_path: &Path, compress_enabled: bool, max_dimension: u32, quality: u8) -> Result<MailAttachment, String> {
        let (original_file_name, original_size_bytes, mut mime_type, compressible) = file_info(source_path)?;
        if !(compress_enabled && compressible) && original_size_bytes > MAX_TOTAL_ATTACHMENT_BYTES {
            return Err("附件超过 25 MB".into());
        }
        let file = fs::File::open(source_path).map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        file.take(MAX_RAW_SOURCE_FILE_BYTES + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
        if bytes.len() as u64 > MAX_RAW_SOURCE_FILE_BYTES { return Err("附件源文件超过 100 MB".into()); }
        let original_size_bytes = bytes.len() as u64;
        let mut file_name = original_file_name.clone();
        let mut compressed = false;
        if compress_enabled && compressible {
            let _compress_guard = self.compress_lock.lock().map_err(|e| e.to_string())?;
            if let Ok((encoded, ext, mime)) = compress_image_bytes(&bytes, max_dimension, quality) {
                if encoded.len() < bytes.len() {
                    bytes = encoded;
                    file_name = Path::new(&original_file_name).with_extension(ext).to_string_lossy().into_owned();
                    mime_type = mime.into();
                    compressed = true;
                }
            }
        }
        if bytes.len() as u64 > MAX_TOTAL_ATTACHMENT_BYTES { return Err("附件超过 25 MB".into()); }
        let storage_key = self.store_bytes(&bytes, &file_name)?;
        Ok(MailAttachment { purged: false, purged_at: None, id: Uuid::new_v4().to_string(), file_name, original_file_name, mime_type, size_bytes: bytes.len() as u64, original_size_bytes, compressed, storage_key })
    }
    fn store_bytes(&self, bytes: &[u8], file_name: &str) -> Result<String, String> {
        let hash = format!("{:x}", Sha256::digest(bytes));
        let ext: String = Path::new(&file_name).extension().and_then(|e| e.to_str()).unwrap_or("").chars().filter(|c| c.is_ascii_alphanumeric()).take(12).collect();
        let storage_key = if ext.is_empty() { hash.clone() } else { format!("{hash}.{ext}") };
        fs::create_dir_all(&self.base_dir).map_err(|e| e.to_string())?;
        let dest = self.base_dir.join(&storage_key);
        let replace = match fs::symlink_metadata(&dest) {
            Ok(_) => {
                let mut file = open_snapshot(&dest)?;
                let mut hasher = Sha256::new();
                std::io::copy(&mut file, &mut hasher).map_err(|e| e.to_string())?;
                format!("{:x}", hasher.finalize()) != hash
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => true,
            Err(e) => return Err(e.to_string()),
        };
        if replace {
            let tmp = self.base_dir.join(format!(".tmp-{}", Uuid::new_v4()));
            let result = (|| -> Result<(), String> {
                let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(|e| e.to_string())?;
                f.write_all(bytes).map_err(|e| e.to_string())?;
                drop(f);
                fs::rename(&tmp, &dest).map_err(|e| e.to_string())?;
                Ok(())
            })();
            let _ = fs::remove_file(&tmp);
            result?;
        }
        Ok(storage_key)
    }
    pub fn resolve_safe_path(&self, storage_key: &str) -> Result<PathBuf, String> {
        if storage_key.is_empty() || storage_key.contains("..") || storage_key.contains(['/', '\\', ':', '\0']) {
            return Err("附件存储键无效".into());
        }
        let path = self.base_dir.join(storage_key);
        if !path.is_file() { return Err("附件快照不存在".into()); }
        Ok(path)
    }
    pub fn cleanup_unreferenced_keys(&self, referenced: &HashSet<String>) -> Result<usize, String> {
        self.cleanup_with(|| Ok(referenced.clone()))
    }
    pub fn cleanup_with<F>(&self, collect_referenced: F) -> Result<usize, String> where F: FnOnce() -> Result<HashSet<String>, String> {
        self.cleanup_impl(collect_referenced, false)
    }
    pub fn storage_summary(&self, db: &Database, days: Option<u32>, now: i64) -> Result<LocalStorageSummary, String> {
        let mut protected = HashSet::new();
        for draft in db.list_all_drafts_including_recovery()? {
            protected.extend(draft.attachments.into_iter().filter(MailAttachment::available).map(|a| a.storage_key));
        }
        let mut kept = HashSet::new();
        let mut matching = HashSet::new();
        let mut summary = LocalStorageSummary {
            database_bytes: db.database_disk_bytes(), other_bytes: 0,
            total_attachment_files: 0, total_attachment_bytes: 0, protected_attachment_bytes: 0,
            reclaimable_attachment_bytes: 0, terminal_task_count: 0, matching_task_count: 0,
            matching_tasks_with_attachments_count: 0, matching_purgeable_attachment_count: 0,
            matching_reclaimable_bytes: 0,
        };
        for task in db.list_tasks()? {
            let keys = task.attachments.iter().filter(|a| a.available()).map(|a| a.storage_key.clone());
            if !task.matches_history(None, now) {
                protected.extend(keys);
                continue;
            }
            summary.terminal_task_count += 1;
            if task.matches_history(days, now) {
                summary.matching_task_count += 1;
                summary.matching_tasks_with_attachments_count += usize::from(!task.attachments.is_empty());
                for key in keys {
                    summary.matching_purgeable_attachment_count += 1;
                    matching.insert(key);
                }
            } else {
                kept.extend(keys);
            }
        }
        let entries = match fs::read_dir(&self.base_dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(summary),
            Err(e) => return Err(e.to_string()),
        };
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            let key = entry.file_name().to_string_lossy().into_owned();
            let meta = entry.metadata().map_err(|e| e.to_string())?;
            if key == ".staging" && meta.is_dir() {
                for staged in fs::read_dir(entry.path()).map_err(|e| e.to_string())? {
                    let staged = staged.and_then(|file| file.metadata()).map_err(|e| e.to_string())?;
                    if staged.is_file() {
                        summary.total_attachment_files += 1;
                        summary.other_bytes += staged.len();
                    }
                }
                continue;
            }
            if !meta.is_file() { continue; }
            summary.total_attachment_files += 1;
            if key.starts_with(".tmp-") {
                summary.other_bytes += meta.len();
            } else if protected.contains(&key) {
                summary.protected_attachment_bytes += meta.len();
            } else if matching.contains(&key) || kept.contains(&key) {
                summary.reclaimable_attachment_bytes += meta.len();
                if !kept.contains(&key) { summary.matching_reclaimable_bytes += meta.len(); }
            } else {
                summary.other_bytes += meta.len();
            }
        }
        summary.total_attachment_bytes = summary.protected_attachment_bytes
            + summary.reclaimable_attachment_bytes + summary.other_bytes;
        Ok(summary)
    }

    // Caller holds the mutation lock across database changes and file removal.
    pub fn cleanup_unreferenced_with_bytes(&self, db: &Database) -> Result<(usize, u64, usize), String> {
        self.cleanup_locked(Self::referenced_keys(db)?, false, true)
    }

    fn cleanup_impl<F>(&self, collect_referenced: F, startup: bool) -> Result<usize, String> where F: FnOnce() -> Result<HashSet<String>, String> {
        let _guard = self.lock_mutation()?;
        self.cleanup_locked(collect_referenced()?, startup, false).map(|result| result.0)
    }
    fn cleanup_locked(&self, referenced: HashSet<String>, startup: bool, best_effort: bool) -> Result<(usize, u64, usize), String> {
        let mut freed = 0;
        let mut skipped = 0;
        let entries = match fs::read_dir(&self.base_dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((0, 0, 0)),
            Err(e) => return Err(e.to_string()),
        };
        let mut removed = 0;
        if startup {
            let dir = self.base_dir.join(".staging");
            match fs::symlink_metadata(&dir) {
                Ok(meta) => {
                    reject_link(&meta)?;
                    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
                        let entry = entry.map_err(|e| e.to_string())?;
                        if entry.file_type().map_err(|e| e.to_string())?.is_file() {
                            fs::remove_file(entry.path()).map_err(|e| e.to_string())?;
                            removed += 1;
                        }
                    }
                    self.staged.lock().map_err(|e| e.to_string())?.clear();
                },
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                Err(e) => return Err(e.to_string()),
            }
        }
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if (startup || !name.starts_with(".tmp-")) && !referenced.contains(&name) && entry.file_type().map_err(|e| e.to_string())?.is_file() {
                let size = entry.metadata().map_err(|e| e.to_string())?.len();
                if let Err(error) = fs::remove_file(entry.path()) {
                    if !best_effort { return Err(error.to_string()); }
                    skipped += 1;
                    continue;
                }
                freed += size;
                removed += 1;
            }
        }
        Ok((removed, freed, skipped))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{DraftSourceKind, MailDraft, TaskMode};

    fn decode_thumbnail(url: &str, mime: &str, format: image::ImageFormat) -> DynamicImage {
        let prefix = format!("data:{mime};base64,");
        let bytes = STANDARD.decode(url.strip_prefix(&prefix).unwrap()).unwrap();
        image::load_from_memory_with_format(&bytes, format).unwrap()
    }

    #[test]
    fn opaque_png_and_jpeg_thumbnails_are_jpeg_with_bounded_dimensions() {
        let opaque = DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
            200, 100, image::Rgba([10, 20, 30, 255]),
        ));
        for format in [image::ImageFormat::Png, image::ImageFormat::Jpeg] {
            let mut source = Cursor::new(Vec::new());
            opaque.write_to(&mut source, format).unwrap();
            let url = thumbnail_data_url(source.get_ref(), 64).unwrap();
            let decoded = decode_thumbnail(&url, "image/jpeg", image::ImageFormat::Jpeg);
            assert_eq!((decoded.width(), decoded.height()), (64, 32));
        }
    }

    #[test]
    fn transparent_png_thumbnail_preserves_alpha_without_upscaling() {
        let transparent = DynamicImage::new_rgba8(20, 10);
        let mut source = Cursor::new(Vec::new());
        transparent.write_to(&mut source, image::ImageFormat::Png).unwrap();
        let url = thumbnail_data_url(source.get_ref(), 96).unwrap();
        let decoded = decode_thumbnail(&url, "image/png", image::ImageFormat::Png);
        assert_eq!((decoded.width(), decoded.height()), (20, 10));
        assert!(has_transparency(&decoded));
    }

    #[test]
    fn thumbnail_ignores_non_images_and_missing_staged_tokens() {
        let path = std::env::temp_dir().join(format!("dmail-thumbnail-{}.txt", Uuid::new_v4()));
        fs::write(&path, b"not an image").unwrap();
        let thumbnail = AttachmentStore::local_thumbnail(&path, 96);
        fs::remove_file(&path).unwrap();
        assert_eq!(thumbnail, None);
        assert_eq!(thumbnail_data_url(b"\x89PNG\r\n\x1a\n", 96), None);
        let store = AttachmentStore::new(path);
        assert_eq!(store.staged_thumbnail("missing", 96), None);
    }

    #[test]
    fn static_png_and_jpeg_previews_preserve_bytes_and_dimensions() {
        for (format, mime) in [
            (ImageFormat::Png, "image/png"),
            (ImageFormat::Jpeg, "image/jpeg"),
        ] {
            let mut source = Cursor::new(Vec::new());
            DynamicImage::new_rgb8(20, 10).write_to(&mut source, format).unwrap();
            let preview = image_preview(source.get_ref()).unwrap();
            assert_eq!(preview.mime_type, mime);
            assert_eq!((preview.width, preview.height), (Some(20), Some(10)));
            assert_eq!(preview.data_url, format!("data:{mime};base64,{}", STANDARD.encode(source.get_ref())));
        }
    }

    #[test]
    fn oversized_preview_is_resized_proportionally() {
        let mut source = Cursor::new(Vec::new());
        DynamicImage::new_rgb8(3200, 10).write_to(&mut source, ImageFormat::Png).unwrap();
        let preview = image_preview(source.get_ref()).unwrap();
        assert_eq!(preview.mime_type, "image/jpeg");
        assert_eq!((preview.width, preview.height), (Some(2560), Some(8)));
        let decoded = decode_thumbnail(&preview.data_url, "image/jpeg", ImageFormat::Jpeg);
        assert_eq!((decoded.width(), decoded.height()), (2560, 8));
    }

    #[test]
    fn gif_previews_preserve_original_bytes() {
        let mut bytes = STANDARD.decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7").unwrap();
        for signature in [b"GIF87a", b"GIF89a"] {
            bytes[..6].copy_from_slice(signature);
            let preview = image_preview(&bytes).unwrap();
            assert_eq!(preview.mime_type, "image/gif");
            assert_eq!((preview.width, preview.height), (Some(1), Some(1)));
            assert_eq!(preview.data_url, format!("data:image/gif;base64,{}", STANDARD.encode(&bytes)));
        }
    }

    #[test]
    fn oversized_animated_previews_are_rejected() {
        let mut gif = STANDARD.decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7").unwrap();
        for (width, height) in [(0u16, 1u16), (16385, 1), (8192, 4097)] {
            gif[6..8].copy_from_slice(&width.to_le_bytes());
            gif[8..10].copy_from_slice(&height.to_le_bytes());
            assert!(image_preview(&gif).is_none());
        }

        let mut png = Cursor::new(Vec::new());
        DynamicImage::new_rgb8(1, 1).write_to(&mut png, ImageFormat::Png).unwrap();
        let mut apng = png.into_inner();
        apng.splice(33..33, *b"\0\0\0\x08acTL\0\0\0\x01\0\0\0\0\xb4\x2d\xe9\xa0");
        for (width, height, crc) in [(8192u32, 4097u32, 0x9ef72bf9u32), (16385, 1, 0x463f4a31)] {
            apng[16..20].copy_from_slice(&width.to_be_bytes());
            apng[20..24].copy_from_slice(&height.to_be_bytes());
            apng[29..33].copy_from_slice(&crc.to_be_bytes());
            assert!(animated(&apng));
            if width <= MAX_IMAGE_EDGE {
                assert_eq!(image_source_decoder(&apng, MAX_ANIMATED_PREVIEW_BYTES).unwrap().dimensions(), (width, height));
            }
            assert!(image_preview(&apng).is_none());
        }

        let mut frame = Cursor::new(Vec::new());
        DynamicImage::new_rgb8(1, 1).write_to(&mut frame, ImageFormat::WebP).unwrap();
        let frame_chunk = &frame.get_ref()[12..];
        let mut webp = b"RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\x02\0\0\0\0\0\0\0\0\0ANIM\x06\0\0\0\0\0\0\0\0\0ANMF".to_vec();
        webp.extend_from_slice(&(16 + frame_chunk.len() as u32).to_le_bytes());
        webp.extend_from_slice(&[0; 16]); // Frame position, size minus one, duration and flags.
        webp.extend_from_slice(frame_chunk);
        let riff_size = (webp.len() - 8) as u32;
        webp[4..8].copy_from_slice(&riff_size.to_le_bytes());
        assert!(image_preview(&webp).is_some());
        webp[24..27].copy_from_slice(&[0xff, 0x1f, 0]); // Canvas width 8192.
        webp[27..30].copy_from_slice(&[0, 0x10, 0]); // Canvas height 4097.
        assert_eq!(image_source_decoder(&webp, MAX_ANIMATED_PREVIEW_BYTES).unwrap().dimensions(), (8192, 4097));
        assert!(image_preview(&webp).is_none());
    }

    #[test]
    fn preview_rejects_non_images_and_invalid_static_images() {
        for bytes in [
            b"<svg xmlns='http://www.w3.org/2000/svg'/>".as_slice(),
            b"plain text",
            b"\x89PNG\r\n\x1a\n",
            b"\x89PNG\r\n\x1a\n\0\0\0\0acTL\0\0\0\0",
            b"RIFF\x0e\0\0\0WEBPVP8X\x01\0\0\0\x02\0",
        ] {
            assert!(image_preview(bytes).is_none());
        }
    }

    #[test]
    fn preview_rejects_paths_outside_storage() {
        let dir = std::env::temp_dir().join(format!("dmail-preview-{}", Uuid::new_v4()));
        let base = dir.join("attachments");
        fs::create_dir_all(&base).unwrap();
        let outside = dir.join("outside.png");
        DynamicImage::new_rgb8(2, 1).save(&outside).unwrap();
        let stored = base.join("inside.png");
        fs::copy(&outside, &stored).unwrap();
        let store = AttachmentStore::new(base.clone());
        let inside = store.stored_preview("inside.png");
        let escaped_key = store.stored_preview("../outside.png");
        let escaped_path = store.read_preview(&base.join("../outside.png"));
        fs::remove_dir_all(&dir).unwrap();
        assert!(inside.is_some());
        assert!(escaped_key.is_none());
        assert!(escaped_path.is_none());
    }

    fn draft(id: &str, attachments: Vec<MailAttachment>) -> MailDraft {
        MailDraft {
            id: id.into(), sender_id: None, sender_email: String::new(), recipient_email: String::new(),
            subject: String::new(), body: String::new(), mode: TaskMode::Immediate, scheduled_at: None,
            timezone: String::new(), attachments, compress_images: None, source_kind: DraftSourceKind::Manual,
            created_at: 1, updated_at: 1,
        }
    }

    #[test]
    fn runtime_and_startup_gc_preserve_manual_and_recovery_attachments() {
        let root = std::env::temp_dir().join(format!("dmail-draft-gc-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let store = AttachmentStore::new(root.join("store"));
        let db = Database::open_in_memory().unwrap();
        let source = root.join("source.txt");
        for (id, recovery) in [("manual", false), ("recovery", true)] {
            fs::write(&source, id).unwrap();
            let attachment = store.store_local_file(&source, false, 0, 78).unwrap();
            db.upsert_draft(&draft(id, vec![attachment]), recovery).unwrap();
        }
        let orphan = store.store_bytes(b"orphan", "orphan.txt").unwrap();
        assert_eq!(store.cleanup_unreferenced(&db).unwrap(), 1);
        assert!(store.resolve_safe_path(&orphan).is_err());
        store.store_bytes(b"orphan", "orphan.txt").unwrap();
        assert_eq!(store.cleanup_on_startup(&db).unwrap(), 1);
        for draft in db.list_all_drafts_including_recovery().unwrap() {
            assert!(store.resolve_safe_path(&draft.attachments[0].storage_key).is_ok());
        }
        db.delete_recovery_drafts().unwrap();
        db.delete_draft("manual").unwrap();
        assert_eq!(store.cleanup_unreferenced(&db).unwrap(), 2);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_persistence_preserves_staged_token_for_manual_save() {
        let root = std::env::temp_dir().join(format!("dmail-draft-stage-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let source = root.join("photo.bmp");
        DynamicImage::new_rgb8(300, 300).save(&source).unwrap();
        let store = AttachmentStore::new(root.join("store"));
        let db = Database::open_in_memory().unwrap();
        let staged = store.inspect_and_stage_paths(&[source.to_string_lossy().into_owned()], true, 100, 78).unwrap();
        let token = staged[0].staged_token.clone().unwrap();
        let entry = store.staged.lock().unwrap().get(&token).unwrap().clone();
        let staged_path = store.base_dir.join(".staging").join(entry.storage_file_name);
        let inputs = [AttachmentInput::Staged { staged_token: token.clone() }];
        store.persist_attachments(&db, &inputs, None, None, false, |attachments| {
            db.upsert_draft(&draft("recovery", attachments), true)
        }).unwrap();
        assert!(staged_path.is_file());
        assert!(store.staged.lock().unwrap().contains_key(&token));
        let recovered = db.get_draft("recovery").unwrap().unwrap();

        store.persist_attachments(&db, &inputs, None, None, true, |attachments| {
            assert_eq!(attachments[0].storage_key, recovered.attachments[0].storage_key);
            db.save_manual_draft(&draft("manual", attachments))
        }).unwrap();
        assert!(db.get_draft("recovery").unwrap().is_none());
        assert!(!staged_path.exists());
        assert!(!store.staged.lock().unwrap().contains_key(&token));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[cfg(windows)]
    fn locked_orphan_is_skipped() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = std::env::temp_dir().join(format!("dmail-lock-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let store = AttachmentStore::new(root.clone());
        let db = Database::open_in_memory().unwrap();
        let path = root.join("locked");
        fs::write(&path, b"locked").unwrap();
        let file = fs::OpenOptions::new().read(true).share_mode(0).open(&path).unwrap();
        fs::write(root.join("other"), b"abc").unwrap();
        {
            let _guard = store.lock_mutation().unwrap();
            assert_eq!(store.cleanup_unreferenced_with_bytes(&db).unwrap(), (1, 3, 1));
        }
        assert!(path.exists());
        drop(file);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn storage_breakdown_includes_database_and_staging() {
        assert_eq!(Database::open_in_memory().unwrap().database_disk_bytes(), 0);
        let root = std::env::temp_dir().join(format!("dmail-summary-{}", Uuid::new_v4()));
        let dir = root.join("attachments");
        fs::create_dir_all(dir.join(".staging")).unwrap();
        let db = Database::open(root.join("dmail.sqlite3")).unwrap();
        let store = AttachmentStore::new(dir.clone());
        fs::write(dir.join("orphan"), b"abc").unwrap();
        fs::write(dir.join(".tmp-test"), b"ab").unwrap();
        fs::write(dir.join(".staging/file"), b"abcd").unwrap();
        let summary = store.storage_summary(&db, None, 0).unwrap();
        let bytes: u64 = ["dmail.sqlite3", "dmail.sqlite3-wal", "dmail.sqlite3-shm"].iter()
            .map(|name| fs::metadata(root.join(name)).unwrap().len()).sum();
        assert!(bytes > 0);
        assert_eq!(db.database_disk_bytes(), bytes);
        assert_eq!(summary.database_bytes, bytes);
        assert_eq!(summary.other_bytes, 9);
        assert_eq!(summary.total_attachment_bytes, 9);
        assert_eq!(summary.total_attachment_bytes, summary.protected_attachment_bytes
            + summary.reclaimable_attachment_bytes + summary.other_bytes);
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn shared_history_storage() {
        use crate::models::*;
        let root = std::env::temp_dir().join(format!("dmail-history-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let source = root.join("note.txt");
        let store = AttachmentStore::new(root.join("store"));
        let db = Database::open_in_memory().unwrap();
        let save = |bytes: &[u8]| {
            fs::write(&source, bytes).unwrap();
            store.store_local_file(&source, false, 0, 78).unwrap()
        };
        let shared = save(b"shared");
        let unique = save(b"one");
        db.upsert_draft(&draft("draft", vec![save(b"shared")]), false).unwrap();
        let mut item = MailTask {
            id: "old".into(), mode: TaskMode::Scheduled, status: TaskStatus::Failed, sender_email: "sender@example.com".into(),
            sender_id: None, smtp_host: "smtp.example.com".into(), smtp_port: 465, smtp_security: SmtpSecurity::Ssl,
            smtp_username: "sender@example.com".into(), smtp_allow_invalid_tls: false,
            sender_display_name: Some("Original".into()), recipient_email: "recipient@example.com".into(),
            recipient_label: None, subject: "subject".into(), body: "body".into(), message_id: "<id@example.com>".into(),
            timezone: "UTC".into(), scheduled_at: None, started_at: None, smtp_accepted_at: None,
            imap_received_at: None, imap_folder: None, imap_status: ImapTrackStatus::NotConfigured,
            imap_reason: None, clock_jump_detected: false, clock_jump_note: None, failure_stage: None,
            failure_reason: None, attachments: vec![shared.clone(), unique], smtp_transcript: vec![], created_at: 1, updated_at: 1,
        };
        db.insert_task(&item).unwrap();
        item.id = "recent".into();
        item.updated_at = 2;
        item.attachments = vec![save(b"shared")];
        db.insert_task(&item).unwrap();
        let summary = store.storage_summary(&db, Some(1), 86400002).unwrap();
        assert_eq!(summary.protected_attachment_bytes, 6);
        assert_eq!(summary.matching_reclaimable_bytes, 3);
        db.purge_terminal_task_attachments(Some(1),86400002).unwrap();
        {
            let _guard = store.lock_mutation().unwrap();
            assert_eq!(store.cleanup_unreferenced_with_bytes(&db).unwrap(), (1,3,0));
        }
        assert!(store.base_dir.join(&shared.storage_key).exists());
        let input = AttachmentInput::Existing { source_task_id: "old".into(), attachment_id: shared.id };
        assert_eq!(store.prepare_attachments(&db, &[input], false, 0, 78, None).unwrap_err(), "该附件的本地副本已清理");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn existing_draft_attachment_reuses_storage_and_requires_snapshot() {
        let root = std::env::temp_dir().join(format!("dmail-draft-reuse-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let source = root.join("note.txt");
        fs::write(&source, b"note").unwrap();
        let store = AttachmentStore::new(root.join("store"));
        let db = Database::open_in_memory().unwrap();
        let original = store.store_local_file(&source, false, 0, 78).unwrap();
        db.upsert_draft(&draft("source", vec![original.clone()]), false).unwrap();
        let inputs = [AttachmentInput::ExistingDraft {
            source_draft_id: "source".into(), attachment_id: original.id.clone(),
        }];
        let reused = store.prepare_attachments(&db, &inputs, false, 0, 78, None).unwrap().remove(0);
        assert_ne!(reused.id, original.id);
        assert_eq!(reused.storage_key, original.storage_key);
        assert_eq!(reused.file_name, original.file_name);
        fs::remove_file(store.resolve_safe_path(&original.storage_key).unwrap()).unwrap();
        assert!(store.prepare_attachments(&db, &inputs, false, 0, 78, None).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn staging_precompress_retry_materialize_discard_and_startup() {
        let root = std::env::temp_dir().join(format!("dmail-stage-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let source = root.join("photo.bmp");
        DynamicImage::new_rgb8(300, 300).save(&source).unwrap();
        let store = AttachmentStore::new(root.join("store"));
        let db = crate::db::Database::open_in_memory().unwrap();
        let item = store.inspect_and_stage_paths(&[source.to_string_lossy().into_owned()], true, 100, 78).unwrap().remove(0);
        assert!(item.compressed && item.compressible_image);
        assert!(item.size_bytes < item.original_size_bytes);
        assert_eq!(item.file_name, "photo.jpg");
        let token = item.staged_token.unwrap();
        let entry = store.staged.lock().unwrap().get(&token).unwrap().clone();
        let staged_path = store.base_dir.join(".staging").join(&entry.storage_file_name);
        let expected = fs::read(&staged_path).unwrap();
        let input = AttachmentInput::Staged { staged_token: token.clone() };
        let too_many = vec![input.clone(); MAX_ATTACHMENT_COUNT + 1];
        assert!(store.prepare_attachments(&db, &too_many, true, 100, 78, None).is_err());
        assert!(staged_path.exists());
        let _guard = store.lock_prepare().unwrap();
        let attachments = store.prepare_attachments(&db, &[input], true, 100, 78, None).unwrap();
        assert_eq!(fs::read(store.resolve_safe_path(&attachments[0].storage_key).unwrap()).unwrap(), expected);
        assert_eq!(attachments[0].original_file_name, "photo.bmp");
        drop(_guard);
        store.discard_staged_tokens(&[token.clone()]);
        assert!(!staged_path.exists());
        assert!(store.prepare_attachments(&db, &[AttachmentInput::Staged { staged_token: token }], true, 100, 78, None).unwrap_err().contains("缓存已失效"));
        let leftover = store.base_dir.join(".staging").join("old.jpg");
        fs::write(&leftover, b"old").unwrap();
        store.cleanup_on_startup(&db).unwrap();
        assert!(!leftover.exists());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn animations_are_not_compressed() {
        let root = std::env::temp_dir().join(format!("dmail-anim-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let store = AttachmentStore::new(root.join("store"));
        let png = b"\x89PNG\r\n\x1a\n\0\0\0\0acTL\0\0\0\0";
        let webp = b"RIFF\x0e\0\0\0WEBPVP8X\x01\0\0\0\x02\0";
        for (name, data) in [("animation.png", png.as_slice()), ("animation.webp", webp.as_slice())] {
            let path = root.join(name); fs::write(&path, data).unwrap();
            assert!(animated(data));
            let att = store.store_local_file(&path, true, 100, 78).unwrap();
            assert!(!att.compressed);
            assert_eq!(fs::read(store.resolve_safe_path(&att.storage_key).unwrap()).unwrap(), data);
        }
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn preview_is_isolated_and_corrupt_dedup_is_repaired() {
        let root = std::env::temp_dir().join(format!("dmail-preview-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let path = root.join("safe.txt"); fs::write(&path, b"original").unwrap();
        let store = AttachmentStore::new(root.join("store"));
        let att = store.store_local_file(&path, false, 0, 78).unwrap();
        let snapshot = store.resolve_safe_path(&att.storage_key).unwrap();
        fs::write(&snapshot, b"corrupt").unwrap();
        store.store_local_file(&path, false, 0, 78).unwrap();
        assert_eq!(fs::read(&snapshot).unwrap(), b"original");
        for name in ["evil.EXE", "evil.cmd.", "evil.lnk "] { assert!(store.prepare_preview_copy(&att.storage_key, name, "task", "att").is_err()); }
        assert!(store.prepare_preview_copy("../bad", "safe.txt", "task", "att").is_err());
        let preview = store.prepare_preview_copy(&att.storage_key, "safe.txt", "task", "att").unwrap();
        fs::write(&preview, b"changed").unwrap();
        assert_eq!(fs::read(&snapshot).unwrap(), b"original");
        fs::remove_dir_all(preview.parent().unwrap()).unwrap();
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn startup_removes_temporary_files_runtime_preserves_them() {
        let root = std::env::temp_dir().join(format!("dmail-startup-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join(".tmp-old"), b"temp").unwrap();
        let store = AttachmentStore::new(root.clone());
        let db = crate::db::Database::open_in_memory().unwrap();
        assert_eq!(store.cleanup_unreferenced(&db).unwrap(), 0);
        assert_eq!(store.cleanup_on_startup(&db).unwrap(), 1);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn attachments_storage_dedup_cleanup_and_traversal() {
        let root = std::env::temp_dir().join(format!("dmail-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let source = root.join("a.gif"); fs::write(&source, b"GIF89a").unwrap();
        let store = AttachmentStore::new(root.join("store"));
        let a = store.store_local_file(&source, true, 100, 78).unwrap();
        let b = store.store_local_file(&source, true, 100, 78).unwrap();
        assert!(!a.compressed); assert_eq!(a.storage_key, b.storage_key);
        assert!(store.resolve_safe_path("../a").is_err());
        assert!(store.resolve_safe_path("C:\\a").is_err());
        assert_eq!(store.cleanup_unreferenced_keys(&HashSet::from([a.storage_key.clone()])).unwrap(), 0);
        assert_eq!(store.cleanup_unreferenced_keys(&HashSet::new()).unwrap(), 1);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn attachments_resize_and_alpha() {
        let opaque = DynamicImage::new_rgb8(200, 100);
        let mut original = Cursor::new(Vec::new());
        opaque.write_to(&mut original, image::ImageFormat::Png).unwrap();
        let (jpeg, ext, _) = compress_image_bytes(original.get_ref(), 50, 78).unwrap();
        assert_eq!(ext, "jpg"); assert_eq!((image::load_from_memory(&jpeg).unwrap().width(), image::load_from_memory(&jpeg).unwrap().height()), (50, 25));
        let (small, _, _) = compress_image_bytes(original.get_ref(), 400, 78).unwrap();
        assert_eq!(image::load_from_memory(&small).unwrap().width(), 200);
        let transparent = DynamicImage::new_rgba8(40, 40);
        let mut png = Cursor::new(Vec::new()); transparent.write_to(&mut png, image::ImageFormat::Png).unwrap();
        assert_eq!(compress_image_bytes(png.get_ref(), 100, 78).unwrap().1, "png");
    }
    #[test]
    fn attachments_exif_orientation_six() {
        let img = DynamicImage::new_rgb8(40, 20);
        let mut jpeg = Cursor::new(Vec::new());
        img.write_to(&mut jpeg, image::ImageFormat::Jpeg).unwrap();
        // APP1 EXIF, little-endian TIFF with orientation=6.
        let exif: &[u8] = b"Exif\0\0II\x2a\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
        let original = jpeg.into_inner();
        let mut oriented = original[..2].to_vec();
        oriented.extend_from_slice(&[0xff, 0xe1]);
        oriented.extend_from_slice(&((exif.len() + 2) as u16).to_be_bytes());
        oriented.extend_from_slice(exif);
        oriented.extend_from_slice(&original[2..]);
        let (encoded, _, _) = compress_image_bytes(&oriented, 0, 78).unwrap();
        let decoded = image::load_from_memory(&encoded).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (20, 40));
        let preview = image_preview(&oriented).unwrap();
        assert_eq!((preview.width, preview.height), (Some(20), Some(40)));
        let decoded = decode_thumbnail(&preview.data_url, "image/jpeg", ImageFormat::Jpeg);
        assert_eq!((decoded.width(), decoded.height()), (20, 40));
    }
    #[test]
    fn attachments_negative_optimization_keeps_original() {
        let root = std::env::temp_dir().join(format!("dmail-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let path = root.join("tiny.png");
        DynamicImage::new_rgb8(1, 1).save(&path).unwrap();
        let store = AttachmentStore::new(root.join("store"));
        let a = store.store_local_file(&path, true, 1920, 78).unwrap();
        assert!(!a.compressed);
        assert_eq!(a.file_name, "tiny.png");
        assert_eq!(fs::read(store.resolve_safe_path(&a.storage_key).unwrap()).unwrap(), fs::read(path).unwrap());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn cleanup_temp_previews_removes_preview_copies_and_handles_missing_dir() {
        let root = std::env::temp_dir().join(format!("dmail-preview-gc-{}", Uuid::new_v4()));
        assert_eq!(AttachmentStore::cleanup_temp_previews_in(&root).unwrap(), 0);
        let sub_a = root.join("task-1-uuid-a");
        let sub_b = root.join("draft-2-uuid-b");
        fs::create_dir_all(&sub_a).unwrap();
        fs::create_dir_all(&sub_b).unwrap();
        fs::write(sub_a.join("report.pdf"), b"pdf").unwrap();
        fs::write(sub_b.join("photo.jpg"), b"jpg").unwrap();
        fs::write(root.join("stray.tmp"), b"tmp").unwrap();
        assert_eq!(AttachmentStore::cleanup_temp_previews_in(&root).unwrap(), 3);
        assert!(!root.exists());
    }
}
