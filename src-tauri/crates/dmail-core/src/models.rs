use serde::{Deserialize, Serialize};

macro_rules! model_enum {
    ($name:ident { $($variant:ident),+ $(,)? }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
        #[serde(rename_all = "camelCase")]
        pub enum $name { $($variant),+ }
    };
}
model_enum!(TaskMode { Scheduled, Immediate });
model_enum!(TaskStatus { Scheduled, Sending, Accepted, Missed, Uncertain, Failed, Cancelled });
model_enum!(ImapSecurity { Ssl, Starttls });
model_enum!(ThemeMode { System, Light, Dark });

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SmtpSecurity { #[default] Ssl, Starttls, None }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImapTrackStatus { NotConfigured, Polling, Found, NotFound, Error }

macro_rules! model {
    ($name:ident { $($(#[$attr:meta])* $field:ident : $ty:ty),* $(,)? }) => {
        #[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
        #[serde(rename_all = "camelCase")]
        pub struct $name { $($(#[$attr])* pub $field: $ty),* }
    };
}
model!(SenderRecord {
    id: String, email: String, #[serde(skip_serializing_if = "Option::is_none")] display_name: Option<String>, is_default: bool, created_at: i64, updated_at: i64,
    smtp_host: String,
    smtp_port: u16,
    #[serde(default)] smtp_security: SmtpSecurity,
    smtp_username: String,
    #[serde(default)] smtp_allow_invalid_tls: bool,
    #[serde(default)] has_smtp_password: bool
});
model!(SenderInput {
    #[serde(skip_serializing_if = "Option::is_none")] id: Option<String>, email: String, #[serde(skip_serializing_if = "Option::is_none")] display_name: Option<String>, is_default: bool,
    smtp_host: String,
    smtp_port: u16,
    #[serde(default)] smtp_security: SmtpSecurity,
    smtp_username: String,
    #[serde(default)] smtp_allow_invalid_tls: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_password: Option<String>
});
model!(RecipientRecord {
    id: String, email: String, #[serde(skip_serializing_if = "Option::is_none")] label: Option<String>, imap_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")] imap_host: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] imap_port: Option<u16>, imap_security: ImapSecurity,
    #[serde(skip_serializing_if = "Option::is_none")] imap_username: Option<String>, has_imap_password: bool, created_at: i64, updated_at: i64
});
model!(RecipientInput {
    #[serde(skip_serializing_if = "Option::is_none")] id: Option<String>, email: String, #[serde(skip_serializing_if = "Option::is_none")] label: Option<String>, imap_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")] imap_host: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] imap_port: Option<u16>, imap_security: ImapSecurity,
    #[serde(skip_serializing_if = "Option::is_none")] imap_username: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] imap_password: Option<String>
});
model!(SmtpTranscriptEntry { stage: String, #[serde(skip_serializing_if = "Option::is_none")] command: Option<String>, response: String, duration_ms: i64, ok: bool });
model!(MailAttachment { id: String, file_name: String, original_file_name: String, mime_type: String, size_bytes: u64, original_size_bytes: u64, compressed: bool, storage_key: String,
    #[serde(default)] purged: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")] purged_at: Option<i64>
});
impl MailAttachment {
    pub fn available(&self) -> bool { !self.purged && !self.storage_key.is_empty() }
}
model!(LocalStorageSummary {
    #[serde(default)] database_bytes: u64,
    #[serde(default)] other_bytes: u64,
    total_attachment_files: usize, total_attachment_bytes: u64, protected_attachment_bytes: u64,
    reclaimable_attachment_bytes: u64, terminal_task_count: usize, matching_task_count: usize,
    matching_tasks_with_attachments_count: usize, matching_purgeable_attachment_count: usize,
    matching_reclaimable_bytes: u64
});
model!(StorageCleanupResult {
    affected_tasks: usize, purged_attachments: usize, removed_files: usize, freed_bytes: u64,
    #[serde(default)] skipped_files: usize
});
impl MailTask {
    pub fn matches_history(&self, days: Option<u32>, now: i64) -> bool {
        !matches!(self.status, TaskStatus::Scheduled | TaskStatus::Sending)
            && days.is_none_or(|d| self.updated_at < now.saturating_sub(i64::from(d) * 86_400_000))
    }
}
#[test]
fn legacy_storage_defaults() {
    let settings: AppSettings = serde_json::from_str("{}").unwrap();
    assert!(!settings.auto_purge_attachments_enabled);
    assert_eq!(settings.auto_purge_attachments_days, 90);
    let att: MailAttachment = serde_json::from_str(r#"{"id":"a","fileName":"a","originalFileName":"a","mimeType":"text/plain","sizeBytes":1,"originalSizeBytes":1,"compressed":false,"storageKey":"k"}"#).unwrap();
    assert!(att.available() && att.purged_at.is_none());
}
model!(AttachmentInspectItem { source_path: String, file_name: String, original_file_name: String, size_bytes: u64, original_size_bytes: u64, mime_type: String, compressible_image: bool, compressed: bool, #[serde(default, skip_serializing_if = "Option::is_none")] staged_token: Option<String> });
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AttachmentInput {
    LocalPath { #[serde(rename = "sourcePath")] source_path: String },
    Existing { #[serde(rename = "sourceTaskId")] source_task_id: String, #[serde(rename = "attachmentId")] attachment_id: String },
    Staged { #[serde(rename = "stagedToken")] staged_token: String },
    ExistingDraft { #[serde(rename = "sourceDraftId")] source_draft_id: String, #[serde(rename = "attachmentId")] attachment_id: String },
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DraftSourceKind {
    #[default]
    Manual,
    Recovery,
}
model!(MailDraft {
    id: String,
    sender_id: Option<String>,
    sender_email: String,
    recipient_email: String,
    subject: String,
    body: String,
    mode: TaskMode,
    #[serde(skip_serializing_if = "Option::is_none")] scheduled_at: Option<i64>,
    timezone: String,
    #[serde(default)] attachments: Vec<MailAttachment>,
    #[serde(default, skip_serializing_if = "Option::is_none")] compress_images: Option<bool>,
    #[serde(default)] source_kind: DraftSourceKind,
    created_at: i64,
    updated_at: i64,
});
model!(SaveDraftInput {
    #[serde(default, skip_serializing_if = "Option::is_none")] id: Option<String>,
    #[serde(default)] sender_email: String,
    #[serde(default)] recipient_email: String,
    #[serde(default)] subject: String,
    #[serde(default)] body: String,
    mode: TaskMode,
    #[serde(default, skip_serializing_if = "Option::is_none")] scheduled_at: Option<i64>,
    #[serde(default)] timezone: String,
    #[serde(default)] attachments: Vec<AttachmentInput>,
    #[serde(default, skip_serializing_if = "Option::is_none")] compress_images: Option<bool>,
});
model!(MailTask {
    id: String, mode: TaskMode, status: TaskStatus, sender_email: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] sender_id: Option<String>,
    smtp_host: String,
    smtp_port: u16,
    #[serde(default)] smtp_security: SmtpSecurity,
    smtp_username: String,
    #[serde(default)] smtp_allow_invalid_tls: bool,
    #[serde(skip_serializing_if = "Option::is_none")] sender_display_name: Option<String>, recipient_email: String, #[serde(skip_serializing_if = "Option::is_none")] recipient_label: Option<String>,
    subject: String, body: String, message_id: String, timezone: String,
    #[serde(skip_serializing_if = "Option::is_none")] scheduled_at: Option<i64>, #[serde(skip_serializing_if = "Option::is_none")] started_at: Option<i64>, #[serde(skip_serializing_if = "Option::is_none")] smtp_accepted_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")] imap_received_at: Option<i64>, #[serde(skip_serializing_if = "Option::is_none")] imap_folder: Option<String>, imap_status: ImapTrackStatus,
    #[serde(skip_serializing_if = "Option::is_none")] imap_reason: Option<String>, clock_jump_detected: bool, #[serde(skip_serializing_if = "Option::is_none")] clock_jump_note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] failure_stage: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] failure_reason: Option<String>,
    smtp_transcript: Vec<SmtpTranscriptEntry>, created_at: i64, updated_at: i64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")] attachments: Vec<MailAttachment>
});
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub theme: ThemeMode,
    pub auto_purge_attachments_enabled: bool,
    pub auto_purge_attachments_days: u16,
    pub close_to_tray: bool,
    pub auto_start_enabled: bool,
    pub always_minimize_to_tray: bool,
    pub smtp_preconnect_enabled: bool,
    pub smtp_preconnect_lead_seconds: u16,
    pub wake_lock_enabled: bool,
    pub desktop_notifications: bool,
    pub missed_grace_seconds: i64,
    pub auto_check_updates: bool,
    pub image_compress_enabled: bool,
    pub image_max_dimension: u32,
    pub image_quality: u8,
}
impl Default for AppSettings {
    fn default() -> Self {
        Self { theme: ThemeMode::System, auto_purge_attachments_enabled: false, auto_purge_attachments_days: 90, close_to_tray: true, auto_start_enabled: false, always_minimize_to_tray: false, smtp_preconnect_enabled: true, smtp_preconnect_lead_seconds: 3, wake_lock_enabled: true, desktop_notifications: true, missed_grace_seconds: 5, auto_check_updates: true, image_compress_enabled: true, image_max_dimension: 1920, image_quality: 78 }
    }
}
#[cfg(test)]
mod settings_tests {
    use super::AppSettings;

    #[test]
    fn legacy_settings_default_auto_update_check_and_preserve_false() {
        let mut legacy = serde_json::json!({
            "theme": "system", "closeToTray": true, "wakeLockEnabled": true,
            "desktopNotifications": true, "missedGraceSeconds": 5
        });
        let settings: AppSettings = serde_json::from_value(legacy.clone()).unwrap();
        assert!(!settings.auto_start_enabled && !settings.always_minimize_to_tray);
        assert!(settings.smtp_preconnect_enabled);
        assert_eq!(settings.smtp_preconnect_lead_seconds, 3);
        assert!(settings.auto_check_updates);
        assert!(settings.image_compress_enabled);
        assert_eq!(settings.image_max_dimension, 1920);
        assert_eq!(settings.image_quality, 78);
        legacy["autoCheckUpdates"] = false.into();
        legacy["imageCompressEnabled"] = false.into();
        legacy["imageMaxDimension"] = 800.into();
        legacy["imageQuality"] = 50.into();
        let settings: AppSettings = serde_json::from_value(legacy).unwrap();
        assert!(!settings.auto_check_updates);
        assert!(!settings.image_compress_enabled);
        assert_eq!(settings.image_max_dimension, 800);
        assert_eq!(settings.image_quality, 50);
    }
}
model!(EngineStatus { ready: bool, mode: String, wake_lock_active: bool, scheduled_count: i64, sending_count: i64, last_checked_at: i64, #[serde(skip_serializing_if = "Option::is_none")] error_reason: Option<String> });
model!(SenderSmtpTestInput { #[serde(default, skip_serializing_if = "Option::is_none")] sender_id: Option<String>, host: String, port: u16, #[serde(default)] security: SmtpSecurity, username: String, #[serde(default, skip_serializing_if = "Option::is_none")] password: Option<String>, #[serde(default)] allow_invalid_tls: bool });
model!(SenderSmtpTestResult { ok: bool, message: String, duration_ms: i64, #[serde(skip_serializing_if = "Option::is_none")] auth_mechanism: Option<String> });
model!(ImapTestInput { #[serde(skip_serializing_if = "Option::is_none")] recipient_id: Option<String>, host: String, port: u16, security: ImapSecurity, username: String, #[serde(skip_serializing_if = "Option::is_none")] password: Option<String> });
model!(ImapTestResult { ok: bool, message: String, duration_ms: i64, mailboxes: Vec<String> });
model!(CreateTaskInput { mode: TaskMode, sender_email: String, recipient_email: String, subject: String, body: String, timezone: String, #[serde(skip_serializing_if = "Option::is_none")] scheduled_at: Option<i64>, #[serde(default)] attachments: Vec<AttachmentInput>, #[serde(default, skip_serializing_if = "Option::is_none")] compress_images: Option<bool>, #[serde(default, skip_serializing_if = "Option::is_none")] source_draft_id: Option<String> });
model!(UpdateTaskInput { sender_email: String, recipient_email: String, subject: String, body: String, timezone: String, scheduled_at: i64, #[serde(default)] attachments: Vec<AttachmentInput>, #[serde(default, skip_serializing_if = "Option::is_none")] compress_images: Option<bool> });
model!(ExitConfirmPayload { scheduled_count: i64, sending_count: i64 });
model!(BootstrapState {
    engine_status: EngineStatus, settings: AppSettings, senders: Vec<SenderRecord>,
    recipients: Vec<RecipientRecord>, tasks: Vec<MailTask>,
    #[serde(default)] drafts: Vec<MailDraft>,
    #[serde(default)] recovered_draft_ids: Vec<String>,
});
