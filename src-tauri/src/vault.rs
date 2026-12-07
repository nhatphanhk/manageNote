//! Quản lý đường dẫn Vault, template, đọc lazy và ghi atomic.

use chrono::{Datelike, NaiveDate, Weekday};
use serde::Serialize;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const TEMPLATES_FOLDER: &str = "templates";
pub const DEFAULT_DAILY_TEMPLATE: &str = "---\ndate: {{date}}\n---\n# {{date}} — {{weekday}}\n\n## Trọng tâm hôm nay\n\n## Ghi chú nhanh\n";
pub const FOCUS_HEADING: &str = "## Trọng tâm hôm nay";
pub const QUICK_NOTES_HEADING: &str = "## Ghi chú nhanh";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotePayload {
    pub file_key: String,
    pub title: String,
    pub content: String,
    pub exists: bool,
    pub modified_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Vault {
    pub root: PathBuf,
    pub daily_folder: String,
    pub notes_folder: String,
}

pub fn weekday_vi(d: NaiveDate) -> &'static str {
    match d.weekday() {
        Weekday::Mon => "Thứ hai",
        Weekday::Tue => "Thứ ba",
        Weekday::Wed => "Thứ tư",
        Weekday::Thu => "Thứ năm",
        Weekday::Fri => "Thứ sáu",
        Weekday::Sat => "Thứ bảy",
        Weekday::Sun => "Chủ nhật",
    }
}

pub fn parse_date(s: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").map_err(|_| format!("Ngày không hợp lệ: {s}"))
}

pub fn fmt_date(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

/// Ghi atomic: ghi file tạm ".<tên>.tmp" cùng thư mục -> sync_all -> rename ghi đè.
pub fn atomic_write(path: &Path, content: &[u8]) -> io::Result<()> {
    let dir = path.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no parent"))?;
    fs::create_dir_all(dir)?;
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name"))?
        .to_string_lossy();
    let tmp = dir.join(format!(".{name}.tmp"));
    {
        let mut f = File::create(&tmp)?;
        f.write_all(content)?;
        f.sync_all()?;
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

pub fn modified_ms(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Đọc file .md dưới dạng UTF-8 (byte lỗi được thay thế thay vì báo lỗi).
pub fn read_text(path: &Path) -> io::Result<String> {
    let bytes = fs::read(path)?;
    Ok(match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => String::from_utf8_lossy(e.as_bytes()).into_owned(),
    })
}

/// Chuyển tiêu đề thành slug an toàn cho tên file (bỏ dấu tiếng Việt).
pub fn slugify(s: &str) -> String {
    let mut out = String::new();
    for c in crate::parser::fold(s).chars() {
        if c.is_ascii_alphanumeric() || c == '_' {
            out.push(c);
        } else if (c == '-' || c.is_whitespace() || c == '.') && !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let out = out.trim_matches('-').to_string();
    if out.is_empty() { "ghi-chu".into() } else { out.chars().take(80).collect() }
}

impl Vault {
    pub fn new(root: PathBuf, daily_folder: &str, notes_folder: &str) -> Self {
        Self { root, daily_folder: daily_folder.to_string(), notes_folder: notes_folder.to_string() }
    }

    pub fn ensure_structure(&self) -> io::Result<()> {
        fs::create_dir_all(self.root.join(&self.daily_folder))?;
        fs::create_dir_all(self.root.join(&self.notes_folder))?;
        fs::create_dir_all(self.root.join(".managenote"))?;
        let tpl = self.root.join(TEMPLATES_FOLDER).join("daily.md");
        if !tpl.exists() {
            atomic_write(&tpl, DEFAULT_DAILY_TEMPLATE.as_bytes())?;
        }
        Ok(())
    }

    pub fn daily_key(&self, d: NaiveDate) -> String {
        format!("{}/{}/{}.md", self.daily_folder, d.format("%Y"), d.format("%Y-%m-%d"))
    }

    /// "daily/2026/2026-12-06.md" -> 2026-12-06
    pub fn date_from_key(&self, key: &str) -> Option<NaiveDate> {
        let rest = key.strip_prefix(&self.daily_folder)?.strip_prefix('/')?;
        let (year, file) = rest.split_once('/')?;
        let stem = file.strip_suffix(".md")?;
        let d = NaiveDate::parse_from_str(stem, "%Y-%m-%d").ok()?;
        (d.format("%Y").to_string() == year).then_some(d)
    }

    pub fn is_md(path: &Path) -> bool {
        path.extension().map(|e| e.eq_ignore_ascii_case("md")).unwrap_or(false)
            && !path
                .file_name()
                .map(|n| n.to_string_lossy().starts_with('.'))
                .unwrap_or(true)
    }

    /// Kiểm tra path traversal: chỉ cho phép file .md bên trong daily/, notes/ hoặc templates/.
    pub fn resolve(&self, key: &str) -> Result<PathBuf, String> {
        let norm = key.replace('\\', "/");
        let bad = || format!("Đường dẫn không hợp lệ: {key}");
        if norm.is_empty() || norm.starts_with('/') || norm.contains(':') || !norm.to_ascii_lowercase().ends_with(".md") {
            return Err(bad());
        }
        let parts: Vec<&str> = norm.split('/').collect();
        if parts.len() < 2 || parts.iter().any(|p| p.is_empty() || *p == "." || *p == ".." || p.starts_with('.')) {
            return Err(bad());
        }
        if parts[0] != self.daily_folder && parts[0] != self.notes_folder && parts[0] != TEMPLATES_FOLDER {
            return Err(bad());
        }
        let mut path = self.root.clone();
        for p in &parts {
            path.push(p);
        }
        // Phòng thủ thêm: mọi component phải là Normal.
        let only_normal = path
            .strip_prefix(&self.root)
            .map(|r| r.components().all(|c| matches!(c, Component::Normal(_))))
            .unwrap_or(false);
        if !only_normal {
            return Err(bad());
        }
        Ok(path)
    }

    pub fn key_for_path(&self, path: &Path) -> Option<String> {
        let rel = path.strip_prefix(&self.root).ok()?;
        let parts: Vec<String> = rel
            .components()
            .map(|c| match c {
                Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
                _ => None,
            })
            .collect::<Option<Vec<_>>>()?;
        let key = parts.join("/");
        self.resolve(&key).ok().map(|_| key)
    }

    pub fn title_for(&self, key: &str, content: &str) -> String {
        if let Some(d) = self.date_from_key(key) {
            return format!("{} — {}", fmt_date(d), weekday_vi(d));
        }
        for line in content.lines().take(30) {
            if let Some(h) = line.strip_prefix("# ") {
                let h = h.trim();
                if !h.is_empty() {
                    return h.to_string();
                }
            }
        }
        key.rsplit('/').next().unwrap_or(key).trim_end_matches(".md").to_string()
    }

    pub fn render_daily_template(&self, d: NaiveDate) -> String {
        let tpl = read_text(&self.root.join(TEMPLATES_FOLDER).join("daily.md"))
            .unwrap_or_else(|_| DEFAULT_DAILY_TEMPLATE.to_string());
        tpl.replace("\r\n", "\n")
            .replace("{{date}}", &fmt_date(d))
            .replace("{{weekday}}", weekday_vi(d))
    }

    pub fn read(&self, key: &str) -> Result<NotePayload, String> {
        let path = self.resolve(key)?;
        let content = read_text(&path).map_err(|e| format!("Không đọc được {key}: {e}"))?;
        Ok(NotePayload {
            file_key: key.to_string(),
            title: self.title_for(key, &content),
            modified_at_ms: modified_ms(&path),
            content,
            exists: true,
        })
    }

    pub fn exists(&self, key: &str) -> bool {
        self.resolve(key).map(|p| p.is_file()).unwrap_or(false)
    }

    /// Ghi atomic, trả về thời điểm sửa đổi (ms).
    pub fn write(&self, key: &str, content: &str) -> Result<u64, String> {
        let path = self.resolve(key)?;
        atomic_write(&path, content.as_bytes()).map_err(|e| format!("Không ghi được {key}: {e}"))?;
        Ok(modified_ms(&path))
    }

    /// Tìm key chưa tồn tại cho note độc lập: notes/<slug>.md, notes/<slug>-2.md...
    pub fn free_note_key(&self, slug: &str) -> String {
        let base = slugify(slug);
        let mut key = format!("{}/{}.md", self.notes_folder, base);
        let mut n = 2;
        while self.exists(&key) {
            key = format!("{}/{}-{}.md", self.notes_folder, base, n);
            n += 1;
        }
        key
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let v = Vault::new(dir.path().to_path_buf(), "daily", "notes");
        v.ensure_structure().unwrap();
        (dir, v)
    }

    #[test]
    fn daily_key_and_date_roundtrip() {
        let (_d, v) = vault();
        let date = NaiveDate::from_ymd_opt(2026, 12, 6).unwrap();
        let key = v.daily_key(date);
        assert_eq!(key, "daily/2026/2026-12-06.md");
        assert_eq!(v.date_from_key(&key), Some(date));
        assert_eq!(v.date_from_key("daily/2025/2026-12-06.md"), None);
        assert_eq!(v.date_from_key("notes/2026-12-06.md"), None);
    }

    #[test]
    fn rejects_path_traversal() {
        let (_d, v) = vault();
        for bad in ["../x.md", "daily/../../x.md", "/etc/x.md", "C:/x.md", "other/x.md", "notes/x.txt", "notes/.x.md", "notes//x.md", "x.md"] {
            assert!(v.resolve(bad).is_err(), "{bad}");
        }
        assert!(v.resolve("notes/ideas.md").is_ok());
        assert!(v.resolve("notes\\sub\\ideas.md").is_ok());
    }

    #[test]
    fn template_rendering() {
        let (_d, v) = vault();
        let s = v.render_daily_template(NaiveDate::from_ymd_opt(2026, 12, 6).unwrap());
        assert!(s.contains("# 2026-12-06 — Chủ nhật"));
        assert!(s.contains("date: 2026-12-06"));
    }

    #[test]
    fn atomic_write_replaces_and_cleans_tmp() {
        let (_d, v) = vault();
        v.write("notes/a.md", "một").unwrap();
        v.write("notes/a.md", "hai").unwrap();
        assert_eq!(v.read("notes/a.md").unwrap().content, "hai");
        assert!(!v.root.join("notes/.a.md.tmp").exists());
        let key = v.key_for_path(&v.root.join("notes").join("a.md")).unwrap();
        assert_eq!(key, "notes/a.md");
    }

    #[test]
    fn slug_and_free_key() {
        let (_d, v) = vault();
        assert_eq!(slugify("Ý tưởng Kiến trúc!"), "y-tuong-kien-truc");
        assert_eq!(slugify("  "), "ghi-chu");
        v.write("notes/y-tuong.md", "x").unwrap();
        assert_eq!(v.free_note_key("Ý tưởng"), "notes/y-tuong-2.md");
    }
}
