//! System tray, Global Hotkey và vòng đời cửa sổ.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::state::AppState;
use crate::vault::fmt_date;

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn today_string() -> String {
    fmt_date(chrono::Local::now().date_naive())
}

#[derive(Clone, serde::Serialize)]
pub struct OpenToday {
    pub date: String,
}

pub fn build_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let open_today = MenuItem::with_id(app, "open_today", "Mở hôm nay", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "quick_capture", "Ghi nhanh…", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Thoát manageNote", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_today, &capture, &sep, &quit])?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("manageNote")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open_today" => {
                show_main(app);
                let _ = app.emit("app://open-today", OpenToday { date: today_string() });
            }
            "quick_capture" => {
                show_main(app);
                let _ = app.emit("app://open-quick-capture", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Đăng ký (hoặc đổi) Global Hotkey mở Quick Capture.
pub fn register_hotkey(app: &AppHandle, hotkey: &str) -> Result<(), String> {
    let state = app.state::<AppState>();
    let gs = app.global_shortcut();
    let mut current = state.hotkey.lock().map_err(|e| e.to_string())?;
    if current.as_deref() == Some(hotkey) {
        return Ok(());
    }
    if let Some(old) = current.take() {
        if let Ok(sc) = old.parse::<Shortcut>() {
            let _ = gs.unregister(sc);
        }
    }
    if hotkey.trim().is_empty() {
        return Ok(());
    }
    let sc: Shortcut = hotkey.parse().map_err(|e| format!("Phím tắt không hợp lệ '{hotkey}': {e}"))?;
    gs.register(sc).map_err(|e| format!("Không đăng ký được '{hotkey}': {e}"))?;
    *current = Some(hotkey.to_string());
    Ok(())
}
