//! Đọc/ghi cấu hình .managenote/config.toml trong Vault.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

use crate::vault::atomic_write;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct VaultConfig {
    pub path: String,
    pub daily_folder: String,
    pub notes_folder: String,
}

impl Default for VaultConfig {
    fn default() -> Self {
        Self {
            path: String::new(),
            daily_folder: "daily".into(),
            notes_folder: "notes".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct EditorConfig {
    pub autosave_debounce_ms: u32,
    pub font_size: u32,
    pub tab_size: u32,
    pub show_line_numbers: bool,
}

impl Default for EditorConfig {
    fn default() -> Self {
        Self {
            autosave_debounce_ms: 350,
            font_size: 14,
            tab_size: 2,
            show_line_numbers: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct BehaviorConfig {
    pub auto_open_today: bool,
    pub prompt_carry_over_on_launch: bool,
    pub close_to_tray: bool,
    pub global_quick_capture_hotkey: String,
}

impl Default for BehaviorConfig {
    fn default() -> Self {
        Self {
            auto_open_today: true,
            prompt_carry_over_on_launch: false,
            close_to_tray: true,
            global_quick_capture_hotkey: "Ctrl+Alt+N".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct UiConfig {
    pub theme: String,
    pub side_panel_open: bool,
    pub side_panel_width: u32,
    pub calendar_collapsed: bool,
}

impl Default for UiConfig {
    fn default() -> Self {
        Self {
            theme: "system".into(),
            side_panel_open: false,
            side_panel_width: 372,
            calendar_collapsed: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(default)]
pub struct AppConfig {
    pub vault: VaultConfig,
    pub editor: EditorConfig,
    pub behavior: BehaviorConfig,
    pub ui: UiConfig,
}

impl AppConfig {
    /// Chuẩn hóa giá trị người dùng nhập tay để tránh cấu hình hỏng.
    pub fn sanitized(mut self) -> Self {
        let folder_ok = |s: &str| {
            !s.is_empty() && !s.contains(['/', '\\', ':']) && s != "." && s != ".." && !s.starts_with('.')
        };
        if !folder_ok(&self.vault.daily_folder) {
            self.vault.daily_folder = "daily".into();
        }
        if !folder_ok(&self.vault.notes_folder) {
            self.vault.notes_folder = "notes".into();
        }
        self.editor.autosave_debounce_ms = self.editor.autosave_debounce_ms.clamp(100, 5000);
        self.editor.font_size = self.editor.font_size.clamp(9, 32);
        self.editor.tab_size = self.editor.tab_size.clamp(1, 8);
        self.ui.side_panel_width = self.ui.side_panel_width.clamp(280, 560);
        if !matches!(self.ui.theme.as_str(), "system" | "light" | "dark") {
            self.ui.theme = "system".into();
        }
        self
    }
}

pub fn config_path(vault_root: &Path) -> PathBuf {
    vault_root.join(".managenote").join("config.toml")
}

/// Đọc cấu hình; nếu chưa có thì ghi file mặc định. File lỗi cú pháp -> dùng mặc định (không ghi đè).
pub fn load(vault_root: &Path) -> AppConfig {
    let path = config_path(vault_root);
    let mut cfg = match fs::read_to_string(&path) {
        Ok(text) => toml::from_str::<AppConfig>(&text).unwrap_or_else(|e| {
            eprintln!("[manageNote] config.toml không hợp lệ, dùng mặc định: {e}");
            AppConfig::default()
        }),
        Err(_) => {
            let mut def = AppConfig::default();
            def.vault.path = vault_root.to_string_lossy().into_owned();
            let _ = save(vault_root, &def);
            def
        }
    }
    .sanitized();
    cfg.vault.path = vault_root.to_string_lossy().into_owned();
    cfg
}

pub fn save(vault_root: &Path, cfg: &AppConfig) -> Result<(), String> {
    let path = config_path(vault_root);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = toml::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    atomic_write(&path, text.as_bytes()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = load(dir.path());
        assert_eq!(cfg.editor.autosave_debounce_ms, 350);
        assert!(config_path(dir.path()).exists());
        let mut c2 = cfg.clone();
        c2.ui.theme = "dark".into();
        save(dir.path(), &c2).unwrap();
        assert_eq!(load(dir.path()).ui.theme, "dark");
    }

    #[test]
    fn partial_toml_uses_defaults() {
        let cfg: AppConfig = toml::from_str("[ui]\ntheme = \"light\"\n").unwrap();
        assert_eq!(cfg.ui.theme, "light");
        assert_eq!(cfg.behavior.global_quick_capture_hotkey, "Ctrl+Alt+N");
        let bad = AppConfig { ui: UiConfig { theme: "neon".into(), ..Default::default() }, ..Default::default() };
        assert_eq!(bad.sanitized().ui.theme, "system");
    }
}
