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
pub enum SenderDeliveryMode { #[default] DirectMx, SmtpRelay }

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
    #[serde(default)] delivery_mode: SenderDeliveryMode,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_host: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_port: Option<u16>,
    #[serde(default)] smtp_security: SmtpSecurity,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_username: Option<String>,
    #[serde(default)] smtp_allow_invalid_tls: bool,
    #[serde(default)] has_smtp_password: bool
});
model!(SenderInput {
    #[serde(skip_serializing_if = "Option::is_none")] id: Option<String>, email: String, #[serde(skip_serializing_if = "Option::is_none")] display_name: Option<String>, is_default: bool,
    #[serde(default)] delivery_mode: SenderDeliveryMode,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_host: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_port: Option<u16>,
    #[serde(default)] smtp_security: SmtpSecurity,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_username: Option<String>,
    #[serde(default)] smtp_allow_invalid_tls: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_password: Option<String>
});
model!(RecipientRecord {
    id: String, email: String, #[serde(skip_serializing_if = "Option::is_none")] label: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] direct_host: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] direct_port: Option<u16>, allow_invalid_tls: bool, imap_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")] imap_host: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] imap_port: Option<u16>, imap_security: ImapSecurity,
    #[serde(skip_serializing_if = "Option::is_none")] imap_username: Option<String>, has_imap_password: bool, created_at: i64, updated_at: i64
});
model!(RecipientInput {
    #[serde(skip_serializing_if = "Option::is_none")] id: Option<String>, email: String, #[serde(skip_serializing_if = "Option::is_none")] label: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] direct_host: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] direct_port: Option<u16>, allow_invalid_tls: bool, imap_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")] imap_host: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] imap_port: Option<u16>, imap_security: ImapSecurity,
    #[serde(skip_serializing_if = "Option::is_none")] imap_username: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] imap_password: Option<String>
});
model!(SmtpTranscriptEntry { stage: String, #[serde(skip_serializing_if = "Option::is_none")] command: Option<String>, response: String, duration_ms: i64, ok: bool });
model!(MailTask {
    id: String, mode: TaskMode, status: TaskStatus, sender_email: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] sender_id: Option<String>,
    #[serde(default)] delivery_mode: SenderDeliveryMode,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_host: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_port: Option<u16>,
    #[serde(default)] smtp_security: SmtpSecurity,
    #[serde(default, skip_serializing_if = "Option::is_none")] smtp_username: Option<String>,
    #[serde(default)] smtp_allow_invalid_tls: bool,
    #[serde(skip_serializing_if = "Option::is_none")] sender_display_name: Option<String>, recipient_email: String, #[serde(skip_serializing_if = "Option::is_none")] recipient_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] direct_host: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] direct_port: Option<u16>, allow_invalid_tls: bool,
    subject: String, body: String, message_id: String, timezone: String,
    #[serde(skip_serializing_if = "Option::is_none")] scheduled_at: Option<i64>, #[serde(skip_serializing_if = "Option::is_none")] started_at: Option<i64>, #[serde(skip_serializing_if = "Option::is_none")] smtp_accepted_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")] imap_received_at: Option<i64>, #[serde(skip_serializing_if = "Option::is_none")] imap_folder: Option<String>, imap_status: ImapTrackStatus,
    #[serde(skip_serializing_if = "Option::is_none")] imap_reason: Option<String>, clock_jump_detected: bool, #[serde(skip_serializing_if = "Option::is_none")] clock_jump_note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] failure_stage: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] failure_reason: Option<String>,
    smtp_transcript: Vec<SmtpTranscriptEntry>, created_at: i64, updated_at: i64
});
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub theme: ThemeMode,
    pub close_to_tray: bool,
    pub wake_lock_enabled: bool,
    pub desktop_notifications: bool,
    pub missed_grace_seconds: i64,
    pub auto_check_updates: bool,
}
impl Default for AppSettings {
    fn default() -> Self {
        Self { theme: ThemeMode::System, close_to_tray: true, wake_lock_enabled: true, desktop_notifications: true, missed_grace_seconds: 5, auto_check_updates: true }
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
        assert!(settings.auto_check_updates);
        legacy["autoCheckUpdates"] = false.into();
        let settings: AppSettings = serde_json::from_value(legacy).unwrap();
        assert!(!settings.auto_check_updates);
    }
}
model!(EngineStatus { ready: bool, mode: String, wake_lock_active: bool, scheduled_count: i64, sending_count: i64, last_checked_at: i64, #[serde(skip_serializing_if = "Option::is_none")] error_reason: Option<String> });
model!(NtpStatus { status: String, #[serde(skip_serializing_if = "Option::is_none")] offset_ms: Option<i64>, #[serde(skip_serializing_if = "Option::is_none")] server: Option<String>, checked_at: i64, #[serde(skip_serializing_if = "Option::is_none")] error_reason: Option<String> });
model!(SmtpProbeStep { stage: String, status: String, detail: String, #[serde(skip_serializing_if = "Option::is_none")] duration_ms: Option<i64> });
model!(SmtpProbeRecord { id: String, target_email: String, #[serde(skip_serializing_if = "Option::is_none")] direct_host: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] direct_port: Option<u16>, ok: bool, #[serde(skip_serializing_if = "Option::is_none")] failed_stage: Option<String>, summary: String, total_ms: i64, steps: Vec<SmtpProbeStep>, checked_at: i64 });
model!(SmtpProbeInput { target_email: String, #[serde(skip_serializing_if = "Option::is_none")] direct_host: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] direct_port: Option<u16>, #[serde(skip_serializing_if = "Option::is_none")] allow_invalid_tls: Option<bool> });
model!(SenderSmtpTestInput { #[serde(default, skip_serializing_if = "Option::is_none")] sender_id: Option<String>, host: String, port: u16, #[serde(default)] security: SmtpSecurity, username: String, #[serde(default, skip_serializing_if = "Option::is_none")] password: Option<String>, #[serde(default)] allow_invalid_tls: bool });
model!(SenderSmtpTestResult { ok: bool, message: String, duration_ms: i64, #[serde(skip_serializing_if = "Option::is_none")] auth_mechanism: Option<String> });
model!(ImapTestInput { #[serde(skip_serializing_if = "Option::is_none")] recipient_id: Option<String>, host: String, port: u16, security: ImapSecurity, username: String, #[serde(skip_serializing_if = "Option::is_none")] password: Option<String> });
model!(ImapTestResult { ok: bool, message: String, duration_ms: i64, mailboxes: Vec<String> });
model!(CreateTaskInput { mode: TaskMode, sender_email: String, recipient_email: String, subject: String, body: String, timezone: String, #[serde(skip_serializing_if = "Option::is_none")] scheduled_at: Option<i64> });
model!(UpdateTaskInput { sender_email: String, recipient_email: String, subject: String, body: String, timezone: String, scheduled_at: i64 });
model!(ExitConfirmPayload { scheduled_count: i64, sending_count: i64 });
model!(BootstrapState { engine_status: EngineStatus, ntp_status: NtpStatus, settings: AppSettings, senders: Vec<SenderRecord>, recipients: Vec<RecipientRecord>, tasks: Vec<MailTask>, probe_history: Vec<SmtpProbeRecord> });
