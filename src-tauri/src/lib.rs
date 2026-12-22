//! manageNote — Rust core: Vault .md, parser, index, task engine, search, watcher, tray.

mod config;
mod index;
mod parser;
mod search;
mod state;
// Keep the legacy Markdown operations as compatibility fixtures.
#[cfg(test)]
mod tasks;
mod tray;
mod trash;
mod vault;
mod watcher;

use chrono::NaiveDate;
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::ShortcutState;

use config::AppConfig;
use index::{DaySummary, TaskEntry, VaultIndex};
use search::SearchHit;
use state::AppState;
use vault::{parse_date, NotePayload, Vault};

type CmdResult<T> = Result<T, String>;

fn today() -> NaiveDate {
    chrono::Local::now().date_naive()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveResult {
    modified_at_ms: u64,
}

// ---------------------------------------------------------------- Notes

#[tauri::command]
async fn load_daily_note(state: State<'_, AppState>, date: String, create_if_missing: bool) -> CmdResult<NotePayload> {
    let d = parse_date(&date)?;
    let _io = state.io_lock();
    let vault = state.vault();
    let key = vault.daily_key(d);
    if vault.exists(&key) {
        return vault.read(&key);
    }
    let content = vault.render_daily_template(d);
    if create_if_missing {
        state.write_note(&vault, &key, &content)?;
        return vault.read(&key);
    }
    Ok(NotePayload { title: vault.title_for(&key, &content), file_key: key, content, exists: false, modified_at_ms: 0 })
}

#[tauri::command]
async fn load_note(state: State<'_, AppState>, file_key: String) -> CmdResult<NotePayload> {
    state.vault().read(&file_key)
}

#[tauri::command]
async fn save_note(state: State<'_, AppState>, file_key: String, content: String, expected: Option<String>) -> CmdResult<SaveResult> {
    let _io = state.io_lock();
    let vault = state.vault();
    trash::check(&vault, &file_key, expected.as_deref())?;
    let modified_at_ms = state.write_note(&vault, &file_key, &content)?;
    Ok(SaveResult { modified_at_ms })
}

#[tauri::command]
async fn create_standalone_note(state: State<'_, AppState>, slug: String, title: String) -> CmdResult<NotePayload> {
    let title = title.trim();
    let base = if slug.trim().is_empty() { title } else { slug.trim() };
    let _io = state.io_lock();
    let vault = state.vault();
    let key = vault.free_note_key(base);
    let heading = if title.is_empty() { base } else { title };
    let content = format!("# {}\n\n", heading.replace('\n', " "));
    state.write_note(&vault, &key, &content)?;
    vault.read(&key)
}

#[tauri::command]
async fn note_titles(state: State<'_, AppState>) -> CmdResult<std::collections::HashMap<String, String>> {
    Ok(state.index_read().titles())
}

#[tauri::command]
async fn list_trash(state: State<'_, AppState>) -> CmdResult<Vec<trash::TrashItem>> {
    let _io = state.io_lock();
    trash::list(&state.vault())
}

#[tauri::command]
async fn trash_item(state: State<'_, AppState>, file_key: String, expected: String, line_index: Option<usize>) -> CmdResult<trash::TrashItem> {
    trash::remove(&state, file_key, expected, line_index)
}

#[tauri::command]
async fn restore_item(state: State<'_, AppState>, id: String) -> CmdResult<String> {
    trash::restore(&state, &id)
}

#[tauri::command]
async fn list_notes(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    let idx = state.index_read();
    let mut v = idx.note_keys();
    v.extend(idx.recent_daily_keys(120));
    Ok(v)
}

// ---------------------------------------------------------------- Calendar & Tasks

#[tauri::command]
async fn get_month_activity(state: State<'_, AppState>, year: i32, month: u32) -> CmdResult<Vec<DaySummary>> {
    let vault = state.vault();
    Ok(state.index_read().month_activity(&vault, year, month))
}

#[tauri::command]
async fn get_task_overview(state: State<'_, AppState>, filter: Option<String>) -> CmdResult<Vec<TaskEntry>> {
    Ok(state.index_read().tasks(filter.as_deref().unwrap_or("all"), today()))
}

// ---------------------------------------------------------------- Search & Config

#[tauri::command]
async fn search_vault(state: State<'_, AppState>, query: String, limit: Option<usize>) -> CmdResult<Vec<SearchHit>> {
    let vault = state.vault();
    Ok(search::search(&vault, &query, limit.unwrap_or(search::DEFAULT_LIMIT)))
}

#[tauri::command]
async fn get_config(state: State<'_, AppState>) -> CmdResult<AppConfig> {
    Ok(state.config())
}

#[tauri::command]
async fn save_config(app: AppHandle, state: State<'_, AppState>, config: AppConfig) -> CmdResult<AppConfig> {
    let io = state.io_lock();
    let mut cfg = config.sanitized();
    let current = state.vault();
    let requested = PathBuf::from(cfg.vault.path.trim());
    let vault_changed = !cfg.vault.path.trim().is_empty() && requested != current.root;
    let root = if vault_changed { requested } else { current.root.clone() };
    cfg.vault.path = root.to_string_lossy().into_owned();
    if vault_changed && config::config_path(&root).is_file() {
        let destination = config::load(&root).vault;
        if cfg.vault.daily_folder == current.daily_folder {
            cfg.vault.daily_folder = destination.daily_folder;
        }
        if cfg.vault.notes_folder == current.notes_folder {
            cfg.vault.notes_folder = destination.notes_folder;
        }
    }
    let folders_changed = cfg.vault.daily_folder != current.daily_folder || cfg.vault.notes_folder != current.notes_folder;
    if vault_changed || folders_changed {
        let vault = Vault::new(root.clone(), &cfg.vault.daily_folder, &cfg.vault.notes_folder);
        vault.ensure_structure().map_err(|e| format!("Không tạo được Vault: {e}"))?;
        let idx = VaultIndex::build(&vault);
        config::save(&root, &cfg)?;
        if vault_changed {
            write_vault_pointer(&app, &root)?;
        }
        *state.vault.write().unwrap_or_else(|e| e.into_inner()) = vault;
        *state.index_write() = idx;
        if vault_changed {
            state.internal_writes.lock().unwrap_or_else(|e| e.into_inner()).clear();
            start_watcher(&app);
        }
    } else {
        config::save(&root, &cfg)?;
    }
    *state.config.write().unwrap_or_else(|e| e.into_inner()) = cfg.clone();
    drop(io);
    if let Err(e) = tray::register_hotkey(&app, &cfg.behavior.global_quick_capture_hotkey) {
        let _ = app.emit("app://error", e);
    }
    Ok(cfg)
}

// ---------------------------------------------------------------- Khởi động

fn pointer_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("vault-path.txt"))
}

fn write_vault_pointer(app: &AppHandle, root: &std::path::Path) -> CmdResult<()> {
    let path = pointer_file(app).ok_or("Không tìm được thư mục cấu hình của manageNote.")?;
    vault::atomic_write(&path, root.to_string_lossy().as_bytes())
        .map_err(|e| format!("Không lưu được vị trí Vault: {e}"))
}

/// Vault mặc định: ~/Documents/manageNote (có thể đổi trong cài đặt, lưu con trỏ trong app config dir).
fn resolve_vault_root(app: &AppHandle) -> PathBuf {
    #[cfg(debug_assertions)]
    if let Some(path) = std::env::var_os("MANAGENOTE_DEV_VAULT") {
        return PathBuf::from(path);
    }
    if let Some(p) = pointer_file(app) {
        if let Ok(s) = fs::read_to_string(p) {
            let s = s.trim();
            if !s.is_empty() {
                return PathBuf::from(s);
            }
        }
    }
    app.path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("manageNote")
}

fn open_vault(root: &std::path::Path) -> CmdResult<(Vault, AppConfig, VaultIndex)> {
    fs::create_dir_all(root).map_err(|e| format!("Không tạo được thư mục Vault {}: {e}", root.display()))?;
    let cfg = config::load(root);
    let vault = Vault::new(root.to_path_buf(), &cfg.vault.daily_folder, &cfg.vault.notes_folder);
    vault.ensure_structure().map_err(|e| e.to_string())?;
    let idx = VaultIndex::build(&vault);
    Ok((vault, cfg, idx))
}

fn start_watcher(app: &AppHandle) {
    let state = app.state::<AppState>();
    let root = state.vault().root;
    let mut slot = state.watcher.lock().unwrap_or_else(|e| e.into_inner());
    *slot = None; // drop watcher cũ -> thread cũ tự kết thúc
    match watcher::start(app.clone(), &root) {
        Ok(w) => *slot = Some(w),
        Err(e) => eprintln!("[manageNote] không khởi động được file watcher: {e}"),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        tray::show_main(app);
                        let _ = app.emit("app://open-quick-capture", ());
                    }
                })
                .build(),
        )
        .setup(|app| {
            let handle = app.handle().clone();
            let root = resolve_vault_root(&handle);
            let (vault, cfg, idx) = open_vault(&root)?;
            let hotkey = cfg.behavior.global_quick_capture_hotkey.clone();
            app.manage(AppState::new(vault, cfg, idx));
            start_watcher(&handle);
            tray::build_tray(&handle)?;
            if let Err(e) = tray::register_hotkey(&handle, &hotkey) {
                eprintln!("[manageNote] {e}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let close_to_tray = window.state::<AppState>().config().behavior.close_to_tray;
                if close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_daily_note,
            load_note,
            save_note,
            create_standalone_note,
            note_titles,
            list_trash,
            trash_item,
            restore_item,
            list_notes,
            get_month_activity,
            get_task_overview,
            search_vault,
            get_config,
            save_config
        ])
        .run(tauri::generate_context!())
        .expect("không khởi chạy được manageNote");
}
