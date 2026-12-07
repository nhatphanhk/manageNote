//! Tìm kiếm toàn văn dạng streaming trên ổ đĩa (không giữ inverted index trên RAM).

use serde::Serialize;
use std::path::Path;
use walkdir::WalkDir;

use crate::parser::{fold, truncate_chars};
use crate::vault::{read_text, Vault};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub file_key: String,
    pub line_index: usize,
    pub line_preview: String,
}

pub const DEFAULT_LIMIT: usize = 50;
const PREVIEW_CHARS: usize = 200;

/// Tìm không phân biệt hoa thường và không phân biệt dấu tiếng Việt.
/// Daily note mới nhất được ưu tiên (duyệt theo key giảm dần).
pub fn search(vault: &Vault, query: &str, limit: usize) -> Vec<SearchHit> {
    let q = fold(query.trim());
    if q.is_empty() {
        return Vec::new();
    }
    let limit = limit.clamp(1, 500);
    let mut files: Vec<(String, std::path::PathBuf)> = Vec::new();
    for folder in [&vault.notes_folder, &vault.daily_folder] {
        collect_md(vault, &vault.root.join(folder), &mut files);
    }
    files.sort_by(|a, b| b.0.cmp(&a.0));
    let mut hits = Vec::new();
    for (key, path) in files {
        let Ok(content) = read_text(&path) else { continue };
        for (i, line) in content.lines().enumerate() {
            if fold(line).contains(&q) {
                hits.push(SearchHit {
                    file_key: key.clone(),
                    line_index: i,
                    line_preview: truncate_chars(line.trim(), PREVIEW_CHARS),
                });
                if hits.len() >= limit {
                    return hits;
                }
            }
        }
    }
    hits
}

fn collect_md(vault: &Vault, dir: &Path, out: &mut Vec<(String, std::path::PathBuf)>) {
    for entry in WalkDir::new(dir)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
        .filter_map(Result::ok)
    {
        if entry.file_type().is_file() && Vault::is_md(entry.path()) {
            if let Some(key) = vault.key_for_path(entry.path()) {
                out.push((key, entry.into_path()));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_accent_insensitive() {
        let dir = tempfile::tempdir().unwrap();
        let v = Vault::new(dir.path().to_path_buf(), "daily", "notes");
        v.ensure_structure().unwrap();
        v.write("daily/2026/2026-12-05.md", "a\nThử nghiệm Atomic Write\n").unwrap();
        v.write("daily/2026/2026-12-06.md", "thu nghiem lan 2\n").unwrap();
        v.write("notes/x.md", "không liên quan\n").unwrap();
        let hits = search(&v, "thu nghiem", 10);
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].file_key, "daily/2026/2026-12-06.md");
        assert_eq!(hits[1].line_index, 1);
        assert_eq!(search(&v, "ATOMIC", 10).len(), 1);
        assert!(search(&v, "   ", 10).is_empty());
        assert_eq!(search(&v, "thu", 1).len(), 1);
    }
}
