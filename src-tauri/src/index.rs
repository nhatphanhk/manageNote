//! InMemoryIndex: chỉ giữ metadata (DaySummary) và task của từng file, không giữ nội dung.

use chrono::{Datelike, NaiveDate};
use serde::Serialize;
use std::collections::HashMap;
use walkdir::WalkDir;

use crate::parser::{parse_content, ParsedFile, Priority, TaskStatus};
use crate::vault::{fmt_date, read_text, Vault};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DaySummary {
    pub date: String,
    pub file_key: String,
    pub exists: bool,
    pub total_tasks: u32,
    pub pending_tasks: u32,
    pub done_tasks: u32,
    pub p1_count: u32,
    pub p2_count: u32,
    pub p3_count: u32,
    pub note_line_count: u32,
    pub word_count: u32,
    pub tags: Vec<String>,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TaskEntry {
    pub id: String,
    pub file_key: String,
    pub file_date: Option<String>,
    pub line_index: usize,
    pub status: TaskStatus,
    pub priority: Priority,
    pub due_date: Option<String>,
    pub planned_date: Option<String>,
    pub raw: String,
    pub tags: Vec<String>,
    pub text: String,
    pub is_old_unfinished: bool,
}

#[derive(Debug, Clone)]
pub struct FileIndex {
    pub title: String,
    pub file_date: Option<NaiveDate>,
    pub parsed: ParsedFile,
}

#[derive(Debug, Default)]
pub struct VaultIndex {
    files: HashMap<String, FileIndex>,
}

/// Giới hạn số task "Đã xong" trả về để danh sách không phình to.
const DONE_LIMIT: usize = 300;

impl VaultIndex {
    pub fn build(vault: &Vault) -> Self {
        let mut idx = VaultIndex::default();
        for folder in [&vault.daily_folder, &vault.notes_folder] {
            let dir = vault.root.join(folder);
            for entry in WalkDir::new(&dir)
                .into_iter()
                .filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.'))
                .filter_map(Result::ok)
            {
                if !entry.file_type().is_file() || !Vault::is_md(entry.path()) {
                    continue;
                }
                let Some(key) = vault.key_for_path(entry.path()) else { continue };
                if let Ok(content) = read_text(entry.path()) {
                    idx.update(vault, &key, &content);
                }
            }
        }
        idx
    }

    pub fn update(&mut self, vault: &Vault, key: &str, content: &str) {
        let file_date = vault.date_from_key(key);
        self.files.insert(key.to_string(), FileIndex { title: vault.title_for(key, content), file_date, parsed: parse_content(content) });
    }

    pub fn remove(&mut self, key: &str) -> bool {
        self.files.remove(key).is_some()
    }

    #[allow(dead_code)]
    pub fn len(&self) -> usize {
        self.files.len()
    }

    pub fn day_summary(&self, vault: &Vault, date: NaiveDate) -> DaySummary {
        let key = vault.daily_key(date);
        let mut s = DaySummary {
            date: fmt_date(date),
            file_key: key.clone(),
            exists: false,
            total_tasks: 0,
            pending_tasks: 0,
            done_tasks: 0,
            p1_count: 0,
            p2_count: 0,
            p3_count: 0,
            note_line_count: 0,
            word_count: 0,
            tags: Vec::new(),
            snippet: String::new(),
        };
        if let Some(f) = self.files.get(&key) {
            s.exists = true;
            for t in &f.parsed.tasks {
                match t.status {
                    TaskStatus::Migrated => continue,
                    TaskStatus::Done => s.done_tasks += 1,
                    TaskStatus::Pending => {
                        s.pending_tasks += 1;
                        match t.priority {
                            Priority::P1 => s.p1_count += 1,
                            Priority::P2 => s.p2_count += 1,
                            Priority::P3 => s.p3_count += 1,
                            Priority::None => {}
                        }
                    }
                }
                s.total_tasks += 1;
            }
            s.note_line_count = f.parsed.note_line_count;
            s.word_count = f.parsed.word_count;
            s.tags = f.parsed.tags.clone();
            s.snippet = f.parsed.snippet.clone();
        }
        s
    }

    pub fn month_activity(&self, vault: &Vault, year: i32, month: u32) -> Vec<DaySummary> {
        let Some(first) = NaiveDate::from_ymd_opt(year, month, 1) else { return Vec::new() };
        let mut out = Vec::with_capacity(31);
        let mut d = first;
        while d.month() == month {
            out.push(self.day_summary(vault, d));
            match d.succ_opt() {
                Some(n) => d = n,
                None => break,
            }
        }
        out
    }

    /// Lọc: "all" (chưa xong), "p1".."p3", "none", "overdue"/"old" (tồn đọng ngày cũ), "done".
    pub fn tasks(&self, filter: &str, today: NaiveDate) -> Vec<TaskEntry> {
        let mut out: Vec<TaskEntry> = Vec::new();
        for (key, f) in &self.files {
            for t in &f.parsed.tasks {
                let is_old = t.status == TaskStatus::Pending && f.file_date.map(|d| d < today).unwrap_or(false);
                let keep = match filter {
                    "done" => t.status == TaskStatus::Done,
                    "p1" => t.status == TaskStatus::Pending && t.priority == Priority::P1,
                    "p2" => t.status == TaskStatus::Pending && t.priority == Priority::P2,
                    "p3" => t.status == TaskStatus::Pending && t.priority == Priority::P3,
                    "none" => t.status == TaskStatus::Pending && t.priority == Priority::None,
                    "old" => is_old,
                    "overdue" => t.status == TaskStatus::Pending && t.due_date.as_ref().is_some_and(|d| d < &fmt_date(today)),
                    _ => t.status == TaskStatus::Pending,
                };
                if !keep {
                    continue;
                }
                out.push(TaskEntry {
                    id: format!("{key}::{}", t.line_index),
                    file_key: key.clone(),
                    file_date: f.file_date.map(fmt_date),
                    line_index: t.line_index,
                    status: t.status,
                    priority: t.priority,
                    due_date: t.due_date.clone(),
                    planned_date: t.planned_date.clone(),
                    raw: t.raw.clone(),
                    tags: t.tags.clone(),
                    text: t.text.clone(),
                    is_old_unfinished: is_old,
                });
            }
        }
        if filter == "done" {
            // mới nhất trước
            out.sort_by(|a, b| b.file_date.cmp(&a.file_date).then(b.file_key.cmp(&a.file_key)).then(a.line_index.cmp(&b.line_index)));
            out.truncate(DONE_LIMIT);
        } else {
            // P1 -> P2 -> P3 -> Thường; trong cùng mức: hạn gần trước, rồi ngày cũ trước
            out.sort_by(|a, b| {
                a.priority
                    .rank()
                    .cmp(&b.priority.rank())
                    .then_with(|| match (&a.due_date, &b.due_date) {
                        (Some(x), Some(y)) => x.cmp(y),
                        (Some(_), None) => std::cmp::Ordering::Less,
                        (None, Some(_)) => std::cmp::Ordering::Greater,
                        _ => std::cmp::Ordering::Equal,
                    })
                    .then_with(|| match (&a.file_date, &b.file_date) {
                        (Some(x), Some(y)) => x.cmp(y),
                        (Some(_), None) => std::cmp::Ordering::Less,
                        (None, Some(_)) => std::cmp::Ordering::Greater,
                        _ => std::cmp::Ordering::Equal,
                    })
                    .then_with(|| a.file_key.cmp(&b.file_key))
                    .then(a.line_index.cmp(&b.line_index))
            });
        }
        out
    }

    /// Các file daily có task "- [ ]" trước ngày cho trước (tăng dần theo ngày).
    #[cfg(test)]
    pub fn daily_with_pending_before(&self, date: NaiveDate) -> Vec<(String, NaiveDate)> {
        let mut v: Vec<(String, NaiveDate)> = self
            .files
            .iter()
            .filter_map(|(k, f)| {
                let d = f.file_date?;
                (d < date && f.parsed.pending_count() > 0).then(|| (k.clone(), d))
            })
            .collect();
        v.sort_by_key(|(_, d)| *d);
        v
    }

    pub fn recent_daily_keys(&self, limit: usize) -> Vec<String> {
        let mut v: Vec<(&String, NaiveDate)> = self.files.iter().filter_map(|(k, f)| f.file_date.map(|d| (k, d))).collect();
        v.sort_by(|a, b| b.1.cmp(&a.1));
        v.into_iter().take(limit).map(|(k, _)| k.clone()).collect()
    }

    pub fn titles(&self) -> HashMap<String, String> {
        self.files.iter().filter(|(_, f)| f.file_date.is_none())
            .map(|(key, f)| (key.clone(), f.title.clone())).collect()
    }

    pub fn note_keys(&self) -> Vec<String> {
        let mut v: Vec<String> = self.files.iter().filter(|(_, f)| f.file_date.is_none()).map(|(k, _)| k.clone()).collect();
        v.sort();
        v
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_index_and_summaries() {
        let dir = tempfile::tempdir().unwrap();
        let v = Vault::new(dir.path().to_path_buf(), "daily", "notes");
        v.ensure_structure().unwrap();
        v.write("daily/2026/2026-12-05.md", "# x\n- [ ] Viết test !p1\n- [x] Done !p2\n- [>] Moved\nghi chú\n").unwrap();
        v.write("daily/2026/2026-12-06.md", "- [ ] Hôm nay !p2 @2026-12-07\n- [ ] Thường\n").unwrap();
        v.write("notes/ideas.md", "# Ideas\n- [ ] Ý tưởng !p3\n").unwrap();
        let idx = VaultIndex::build(&v);
        assert_eq!(idx.len(), 3);
        let today = NaiveDate::from_ymd_opt(2026, 12, 6).unwrap();
        let s = idx.day_summary(&v, NaiveDate::from_ymd_opt(2026, 12, 5).unwrap());
        assert!(s.exists);
        assert_eq!((s.total_tasks, s.pending_tasks, s.done_tasks, s.p1_count), (2, 1, 1, 1));
        assert_eq!(s.note_line_count, 1);
        assert_eq!(s.snippet, "ghi chú");
        let month = idx.month_activity(&v, 2026, 12);
        assert_eq!(month.len(), 31);
        assert!(!month[0].exists);
        let all = idx.tasks("all", today);
        assert_eq!(all.iter().map(|t| t.text.as_str()).collect::<Vec<_>>(), vec!["Viết test", "Hôm nay", "Ý tưởng", "Thường"]);
        assert!(all[0].is_old_unfinished);
        assert_eq!(all[0].id, "daily/2026/2026-12-05.md::1");
        assert_eq!(idx.tasks("old", today).len(), 1);
        assert_eq!(idx.tasks("done", today).len(), 1);
        assert_eq!(idx.tasks("p3", today).len(), 1);
        assert_eq!(idx.daily_with_pending_before(today).len(), 1);
        assert_eq!(idx.note_keys(), vec!["notes/ideas.md".to_string()]);
    }
}
