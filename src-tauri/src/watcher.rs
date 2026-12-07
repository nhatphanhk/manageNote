//! File watcher (notify) có debounce; bỏ qua các lần ghi do chính app thực hiện.

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

use crate::state::{content_hash, AppState};
use crate::vault::{read_text, Vault};

const DEBOUNCE: Duration = Duration::from_millis(300);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalChange {
    pub changed_keys: Vec<String>,
}

pub fn start(app: AppHandle, root: &Path) -> notify::Result<RecommendedWatcher> {
    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
    let mut watcher = notify::recommended_watcher(move |res| {
        let _ = tx.send(res);
    })?;
    watcher.watch(root, RecursiveMode::Recursive)?;

    thread::Builder::new()
        .name("vault-watcher".into())
        .spawn(move || loop {
            // Kênh đóng khi watcher bị drop (đổi Vault / thoát app) -> kết thúc thread.
            let Ok(first) = rx.recv() else { return };
            let mut paths: HashSet<PathBuf> = HashSet::new();
            collect(first, &mut paths);
            let deadline = Instant::now() + DEBOUNCE;
            loop {
                let now = Instant::now();
                if now >= deadline {
                    break;
                }
                match rx.recv_timeout(deadline - now) {
                    Ok(ev) => collect(ev, &mut paths),
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => {
                        process(&app, paths);
                        return;
                    }
                }
            }
            process(&app, paths);
        })
        .map_err(|e| notify::Error::generic(&e.to_string()))?;
    Ok(watcher)
}

fn collect(ev: notify::Result<Event>, out: &mut HashSet<PathBuf>) {
    let Ok(ev) = ev else { return };
    if matches!(ev.kind, EventKind::Access(_)) {
        return;
    }
    for p in ev.paths {
        if Vault::is_md(&p) {
            out.insert(p);
        }
    }
}

fn process(app: &AppHandle, paths: HashSet<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    let _io = state.io_lock();
    let vault = state.vault();
    let mut changed = Vec::new();
    for p in paths {
        let Some(key) = vault.key_for_path(&p) else { continue };
        match read_text(&p) {
            Ok(content) => {
                if state.is_internal_write(&key, content_hash(&content)) {
                    continue;
                }
                state.index_write().update(&vault, &key, &content);
                changed.push(key);
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                if state.index_write().remove(&key) {
                    changed.push(key);
                }
            }
            Err(_) => {}
        }
    }
    if !changed.is_empty() {
        changed.sort();
        let _ = app.emit("vault://external-change", ExternalChange { changed_keys: changed });
    }
}
