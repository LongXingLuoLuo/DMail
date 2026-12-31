pub use dmail_core::{credentials, db, imap, models};
pub mod commands;
mod logging;
pub mod smtp;
pub mod scheduler;
pub mod win32;

use std::sync::{Arc, atomic::Ordering};
use tauri::{Emitter, Manager, menu::{Menu, MenuItem}, tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent}};
use tauri_plugin_notification::NotificationExt;
use scheduler::{AppState, EventSink};
use models::*;

struct TauriEvents(tauri::AppHandle);
impl EventSink for TauriEvents {
    fn task_updated(&self, task: &MailTask) { let _ = self.0.emit("dmail:task-updated", task); }
    fn engine_updated(&self, status: &EngineStatus) { let _ = self.0.emit("dmail:engine-updated", status); }
    fn notify(&self, title: &str, body: &str) { let _ = self.0.notification().builder().title(title).body(body).show(); }
}
fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") { let _ = window.show(); let _ = window.unminimize(); let _ = window.set_focus(); }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|arg| arg == win32::AUTOSTART_ARG) { show_main(app); }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            app.manage(logging::init(&app.path().app_data_dir()?.join("logs")));
            tracing::info!("DMail 正在启动");
            let is_autostart = std::env::args().any(|arg| arg == win32::AUTOSTART_ARG);
            let path = app.path().app_data_dir()?;
            std::fs::create_dir_all(&path)?;
            let db = Arc::new(db::Database::open(path.join("dmail.sqlite3")).map_err(std::io::Error::other)?);
            let settings = db.get_settings().map_err(std::io::Error::other)?;
            if settings.auto_start_enabled && matches!(win32::is_auto_start_enabled(), Ok(true)) {
                if let Err(e) = win32::set_auto_start(true) { tracing::error!("刷新开机自启失败: {e}"); }
            }
            let now = scheduler::now_ms();
            db.recover_on_startup(now, settings.missed_grace_seconds).map_err(std::io::Error::other)?;
            let recovered_draft_ids = db.promote_recovery_drafts_on_startup(now).map_err(std::io::Error::other)?;
            let attachments = Arc::new(attachments::AttachmentStore::new(path.join("attachments")));
            if settings.auto_purge_attachments_enabled {
                let _ = db.purge_terminal_task_attachments(Some(u32::from(settings.auto_purge_attachments_days)), now);
            }
            let _ = attachments.cleanup_on_startup(&db);
            let _ = attachments::AttachmentStore::cleanup_temp_previews();
            let mut state = AppState::with_attachments(db, attachments, Arc::new(TauriEvents(app.handle().clone())));
            state.recovered_draft_ids = Arc::new(recovered_draft_ids);
            app.manage(state.clone());
            tauri::async_runtime::spawn(scheduler::run_scheduler(state));
            let open = MenuItem::with_id(app, "open", "打开 DMail", true, None::<&str>)?;
            let exit = MenuItem::with_id(app, "exit", "彻底退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &exit])?;
            let mut tray = TrayIconBuilder::new().tooltip("DMail").menu(&menu).on_menu_event(|app, event| {
                match event.id.as_ref() {
                    "open" => show_main(app),
                    "exit" => {
                        let state = app.state::<AppState>();
                        if let Ok(status) = state.engine_status() {
                            if status.scheduled_count + status.sending_count > 0 {
                                show_main(app);
                                let _ = app.emit("dmail:exit-confirm-required", ExitConfirmPayload { scheduled_count: status.scheduled_count, sending_count: status.sending_count });
                                state.notify("DMail", "仍有邮件任务，请确认是否彻底退出");
                            } else {
                                state.force_exit_allowed.store(true, Ordering::SeqCst);
                                let _ = state.wake_lock.set(false);
                                app.exit(0);
                            }
                        }
                    },
                    _ => (),
                }
            }).on_tray_icon_event(|tray, event| {
                if matches!(event, TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }) { show_main(tray.app_handle()); }
            });
            if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
            tray.build(app)?;
            if !is_autostart { show_main(app.handle()); }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                if !state.force_exit_allowed.load(Ordering::SeqCst) && !state.update_installing.load(Ordering::SeqCst) {
                    match state.db.get_settings().and_then(|settings| state.engine_status().map(|status| settings.always_minimize_to_tray || (settings.close_to_tray && status.scheduled_count + status.sending_count > 0))) {
                        Ok(true) => { api.prevent_close(); let _ = window.hide(); },
                        Ok(false) => (),
                        Err(e) => { tracing::error!("无法检查关闭条件，已阻止关闭: {e}"); api.prevent_close(); },
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_diagnostic_log_text, commands::open_log_directory,
            commands::get_bootstrap_state, commands::check_engine_status,
            commands::update_settings, commands::upsert_sender, commands::delete_sender, commands::set_default_sender,
            commands::upsert_recipient, commands::delete_recipient, commands::test_imap_connection,
            commands::test_sender_smtp, commands::create_mail_task, commands::update_mail_task,
            commands::cancel_mail_task, commands::delete_mail_task, commands::recheck_task_imap, commands::confirm_force_exit,
            commands::prepare_for_update_install, commands::inspect_attachment_paths, commands::discard_staged_attachments, commands::open_task_attachment,
            commands::save_draft, commands::save_recovery_draft, commands::discard_recovery_draft,
            commands::delete_draft, commands::open_draft_attachment, commands::open_attachment_source, commands::get_attachment_thumbnail,
            commands::get_local_storage_summary, commands::purge_history_attachments, commands::delete_history_tasks, commands::get_attachment_preview
        ])
        .run(tauri::generate_context!())
        .expect("运行 DMail 失败");
}
pub mod attachments;
