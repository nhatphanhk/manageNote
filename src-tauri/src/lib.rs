//! manageNote — Rust core: Vault .md, parser, index, task engine, search, watcher, tray.

mod config;
mod index;
mod parser;
mod search;
mod state;
mod tasks;
mod tray;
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
use parser::{parse_task_line, Priority};
use search::SearchHit;
use state::AppState;
use vault::{fmt_date, parse_date, NotePayload, Vault, FOCUS_HEADING, QUICK_NOTES_HEADING};

type CmdResult<T> = Result<T, String>;

fn today() -> NaiveDate {
    chrono::Local::now().date_naive()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveResult {
    modified_at_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CarryOverResult {
    moved_count: usize,
    target_file_key: String,
    updated_content: String,
    changed_keys: Vec<String>,
}

fn task_entry_at(vault: &Vault, key: &str, content: &str, line_index: usize) -> CmdResult<TaskEntry> {
    let line = tasks::line_at(content, line_index).ok_or("Dòng không tồn tại")?;
    let t = parse_task_line(line, line_index).ok_or("Dòng này không phải task")?;
    let file_date = vault.date_from_key(key);
    Ok(TaskEntry {
        id: format!("{key}::{line_index}"),
        file_key: key.to_string(),
        file_date: file_date.map(fmt_date),
        line_index,
        status: t.status,
        priority: t.priority,
        due_date: t.due_date,
        tags: t.tags,
        text: t.text,
        is_old_unfinished: t.status == parser::TaskStatus::Pending && file_date.map(|d| d < today()).unwrap_or(false),
    })
}

/// Nội dung hiện tại của Daily Note (tạo từ template nếu chưa có — chưa ghi).
fn daily_content(vault: &Vault, d: NaiveDate) -> CmdResult<(String, String)> {
    let key = vault.daily_key(d);
    let content = if vault.exists(&key) { vault.read(&key)?.content } else { vault.render_daily_template(d) };
    Ok((key, content))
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
async fn save_note(state: State<'_, AppState>, file_key: String, content: String) -> CmdResult<SaveResult> {
    let _io = state.io_lock();
    let vault = state.vault();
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
async fn quick_capture(state: State<'_, AppState>, text: String, as_task: bool, priority: Priority) -> CmdResult<NotePayload> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return Err("Nội dung trống".into());
    }
    let _io = state.io_lock();
    let vault = state.vault();
    let (key, content) = daily_content(&vault, today())?;
    let new_content = if as_task {
        let has_prio = text.split_whitespace().any(|t| Priority::from_token(t).is_some());
        let line = match priority.token() {
            Some(tok) if !has_prio => format!("- [ ] {text} {tok}"),
            _ => format!("- [ ] {text}"),
        };
        tasks::insert_under_heading(&content, FOCUS_HEADING, &[line], true)
    } else {
        let time = chrono::Local::now().format("%H:%M").to_string();
        tasks::insert_under_heading(&content, QUICK_NOTES_HEADING, &[format!("- {time} {text}")], true)
    };
    state.write_note(&vault, &key, &new_content)?;
    vault.read(&key)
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

#[tauri::command]
async fn toggle_task_at(state: State<'_, AppState>, file_key: String, line_index: usize) -> CmdResult<TaskEntry> {
    let _io = state.io_lock();
    let vault = state.vault();
    let content = vault.read(&file_key)?.content;
    let updated = tasks::replace_line(&content, line_index, tasks::toggle_task_line)?;
    state.write_note(&vault, &file_key, &updated)?;
    task_entry_at(&vault, &file_key, &updated, line_index)
}

#[tauri::command]
async fn set_task_priority(state: State<'_, AppState>, file_key: String, line_index: usize, priority: Priority) -> CmdResult<TaskEntry> {
    let _io = state.io_lock();
    let vault = state.vault();
    let content = vault.read(&file_key)?.content;
    let updated = tasks::replace_line(&content, line_index, |l| tasks::set_priority_line(l, priority))?;
    state.write_note(&vault, &file_key, &updated)?;
    task_entry_at(&vault, &file_key, &updated, line_index)
}

#[tauri::command]
async fn carry_over_tasks(state: State<'_, AppState>, target_date: String) -> CmdResult<CarryOverResult> {
    let target = parse_date(&target_date)?;
    let _io = state.io_lock();
    let vault = state.vault();
    let sources = state.index_read().daily_with_pending_before(target);
    let mut carried_all: Vec<String> = Vec::new();
    let mut changed = Vec::new();
    let mut moved_count = 0;
    for (key, d) in sources {
        let content = vault.read(&key)?.content;
        let (updated, carried) = tasks::extract_carry_over(&content, &fmt_date(d));
        if carried.is_empty() {
            continue;
        }
        moved_count += carried.iter().filter(|l| l.starts_with("- [ ]")).count();
        state.write_note(&vault, &key, &updated)?;
        changed.push(key);
        carried_all.extend(carried);
    }
    let (target_key, content) = daily_content(&vault, target)?;
    let updated_content = tasks::insert_under_heading(&content, FOCUS_HEADING, &carried_all, false);
    if moved_count > 0 || !vault.exists(&target_key) {
        state.write_note(&vault, &target_key, &updated_content)?;
    }
    changed.push(target_key.clone());
    Ok(CarryOverResult { moved_count, target_file_key: target_key, updated_content, changed_keys: changed })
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
            quick_capture,
            list_notes,
            get_month_activity,
            get_task_overview,
            toggle_task_at,
            set_task_priority,
            carry_over_tasks,
            search_vault,
            get_config,
            save_config
        ])
        .run(tauri::generate_context!())
        .expect("không khởi chạy được manageNote");
}
