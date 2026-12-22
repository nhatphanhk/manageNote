//! Parser theo dòng cho Daily Note / Note: task, độ ưu tiên, hạn, tag, thống kê cho Calendar.

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

pub const SNIPPET_MAX_CHARS: usize = 120;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    P1,
    P2,
    P3,
    None,
}

impl Priority {
    /// Thứ tự sắp xếp: P1 -> P2 -> P3 -> Thường.
    pub fn rank(self) -> u8 {
        match self {
            Priority::P1 => 0,
            Priority::P2 => 1,
            Priority::P3 => 2,
            Priority::None => 3,
        }
    }

    #[cfg(test)]
    pub fn token(self) -> Option<&'static str> {
        match self {
            Priority::P1 => Some("!p1"),
            Priority::P2 => Some("!p2"),
            Priority::P3 => Some("!p3"),
            Priority::None => None,
        }
    }

    /// Nhận token dạng "!p1" (không phân biệt hoa thường).
    pub fn from_token(tok: &str) -> Option<Priority> {
        let b = tok.as_bytes();
        if b.len() != 3 || b[0] != b'!' || !(b[1] == b'p' || b[1] == b'P') {
            return None;
        }
        match b[2] {
            b'1' => Some(Priority::P1),
            b'2' => Some(Priority::P2),
            b'3' => Some(Priority::P3),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TaskStatus {
    Pending,
    Done,
    Migrated,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParsedTask {
    pub line_index: usize,
    pub indent: usize,
    pub status: TaskStatus,
    pub priority: Priority,
    pub due_date: Option<String>,
    pub planned_date: Option<String>,
    pub raw: String,
    pub tags: Vec<String>,
    pub text: String,
}

/// Các phần của một dòng task: "<indent>- [<status>] <body>".
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TaskLineParts<'a> {
    pub indent: usize,
    pub status_char: char,
    /// Vị trí byte của ký tự trạng thái trong dòng.
    pub status_pos: usize,
    /// Vị trí byte bắt đầu phần nội dung (sau "] " ).
    pub body_start: usize,
    pub body: &'a str,
}

fn is_ws(c: char) -> bool {
    c == ' ' || c == '\t'
}

/// Tách dòng task theo cú pháp ^(\s*)-\s\[( |x|X|>)\](\s+(.*))?$
pub fn split_task_line(line: &str) -> Option<TaskLineParts<'_>> {
    let line = line.strip_suffix('\r').unwrap_or(line);
    let trimmed = line.trim_start_matches(is_ws);
    let indent = line.len() - trimmed.len();
    let rest = trimmed.strip_prefix("- [")?;
    let status_char = rest.chars().next()?;
    if !matches!(status_char, ' ' | 'x' | 'X' | '>') {
        return None;
    }
    let after = rest[status_char.len_utf8()..].strip_prefix(']')?;
    if !after.is_empty() && !after.starts_with(is_ws) {
        return None;
    }
    let body_trim_start = after.trim_start_matches(is_ws);
    let body_start = line.len() - body_trim_start.len();
    Some(TaskLineParts {
        indent,
        status_char,
        status_pos: indent + 3,
        body_start,
        body: body_trim_start.trim_end(),
    })
}

pub fn status_from_char(c: char) -> TaskStatus {
    match c {
        'x' | 'X' => TaskStatus::Done,
        '>' => TaskStatus::Migrated,
        _ => TaskStatus::Pending,
    }
}

pub fn is_iso_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    if !b
        .iter()
        .enumerate()
        .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
    {
        return false;
    }
    NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok()
}

fn is_tag_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '-'
}

/// Trả về tag hợp lệ ở đầu token "#tag..." (nếu có) và cờ cho biết toàn bộ token là tag.
fn tag_of_token(tok: &str) -> Option<(&str, bool)> {
    let rest = tok.strip_prefix('#')?;
    let end = rest.find(|c: char| !is_tag_char(c)).unwrap_or(rest.len());
    if end == 0 {
        return None;
    }
    Some((&rest[..end], end == rest.len()))
}

fn push_unique(v: &mut Vec<String>, s: &str) {
    if !v.iter().any(|x| x.eq_ignore_ascii_case(s)) {
        v.push(s.to_string());
    }
}

/// Bóc token !pN, @YYYY-MM-DD, #tag khỏi nội dung task.
pub fn parse_task_body(body: &str) -> (Priority, Option<String>, Option<String>, Vec<String>, String) {
    let mut priority = Priority::None;
    let mut due = None;
    let mut planned = None;
    let mut tags = Vec::new();
    let mut clean: Vec<&str> = Vec::new();
    for tok in body.split_whitespace() {
        if let Some(p) = Priority::from_token(tok) {
            if priority == Priority::None {
                priority = p;
            }
            continue;
        }
        if let Some(d) = tok.strip_prefix("plan:").filter(|s| is_iso_date(s)) {
            planned.get_or_insert_with(|| d.to_string());
            continue;
        }
        if let Some(d) = tok.strip_prefix('@') {
            if is_iso_date(d) {
                if due.is_none() {
                    due = Some(d.to_string());
                }
                continue;
            }
        }
        if let Some((tag, whole)) = tag_of_token(tok) {
            push_unique(&mut tags, tag);
            if whole {
                continue;
            }
        }
        clean.push(tok);
    }
    (priority, due, planned, tags, clean.join(" "))
}

pub fn parse_task_line(line: &str, line_index: usize) -> Option<ParsedTask> {
    let parts = split_task_line(line)?;
    let (priority, due_date, planned_date, tags, text) = parse_task_body(parts.body);
    Some(ParsedTask {
        line_index,
        indent: parts.indent,
        status: status_from_char(parts.status_char),
        priority,
        due_date,
        planned_date,
        raw: line.trim_end_matches('\r').to_string(),
        tags,
        text,
    })
}

/// Dòng heading Markdown: "#", "##"... theo sau là khoảng trắng hoặc hết dòng.
pub fn is_heading(trimmed: &str) -> bool {
    let rest = trimmed.trim_start_matches('#');
    let hashes = trimmed.len() - rest.len();
    (1..=6).contains(&hashes) && (rest.is_empty() || rest.starts_with(is_ws))
}

pub fn count_words(s: &str) -> u32 {
    s.split_whitespace()
        .filter(|w| w.chars().any(char::is_alphanumeric))
        .count() as u32
}

/// Bỏ ký hiệu danh sách đầu dòng ("- ", "* ", "+ ", "> ", "1. ").
fn strip_list_marker(t: &str) -> &str {
    for p in ["- ", "* ", "+ ", "> "] {
        if let Some(r) = t.strip_prefix(p) {
            return r.trim_start();
        }
    }
    let digits = t.len() - t.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    if digits > 0 {
        if let Some(r) = t[digits..].strip_prefix(". ") {
            return r.trim_start();
        }
    }
    t
}

pub fn truncate_chars(s: &str, max: usize) -> String {
    match s.char_indices().nth(max) {
        None => s.to_string(),
        Some((idx, _)) => {
            let mut out = s[..idx].trim_end().to_string();
            out.push('…');
            out
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ParsedFile {
    pub tasks: Vec<ParsedTask>,
    pub note_line_count: u32,
    pub word_count: u32,
    pub tags: Vec<String>,
    pub snippet: String,
}

impl ParsedFile {
    #[cfg(test)]
    pub fn pending_count(&self) -> u32 {
        self.tasks
            .iter()
            .filter(|t| t.status == TaskStatus::Pending)
            .count() as u32
    }
}

/// Phân tích toàn bộ nội dung một file .md theo từng dòng.
pub fn parse_content(content: &str) -> ParsedFile {
    let mut out = ParsedFile::default();
    let mut in_frontmatter = false;
    for (i, raw) in content.lines().enumerate() {
        if i == 0 && raw.trim_end() == "---" {
            in_frontmatter = true;
            continue;
        }
        if in_frontmatter {
            let t = raw.trim_end();
            if t == "---" || t == "..." {
                in_frontmatter = false;
            }
            continue;
        }
        let t = raw.trim();
        if t.is_empty() || is_heading(t) {
            continue;
        }
        if let Some(task) = parse_task_line(raw, i) {
            out.word_count += count_words(&task.text);
            for tag in &task.tags {
                push_unique(&mut out.tags, tag);
            }
            out.tasks.push(task);
            continue;
        }
        let body = strip_list_marker(t);
        out.word_count += count_words(body);
        out.note_line_count += 1;
        for tok in body.split_whitespace() {
            if let Some((tag, _)) = tag_of_token(tok) {
                push_unique(&mut out.tags, tag);
            }
        }
        if out.snippet.is_empty() && !body.is_empty() {
            out.snippet = truncate_chars(body, SNIPPET_MAX_CHARS);
        }
    }
    out
}

/// Chuẩn hóa 1 ký tự để tìm kiếm: chữ thường + bỏ dấu tiếng Việt.
pub fn fold_char(c: char) -> char {
    let c = if c.is_ascii() {
        c.to_ascii_lowercase()
    } else {
        c.to_lowercase().next().unwrap_or(c)
    };
    match c {
        'à' | 'á' | 'ả' | 'ã' | 'ạ' | 'ă' | 'ằ' | 'ắ' | 'ẳ' | 'ẵ' | 'ặ' | 'â' | 'ầ' | 'ấ' | 'ẩ'
        | 'ẫ' | 'ậ' => 'a',
        'è' | 'é' | 'ẻ' | 'ẽ' | 'ẹ' | 'ê' | 'ề' | 'ế' | 'ể' | 'ễ' | 'ệ' => 'e',
        'ì' | 'í' | 'ỉ' | 'ĩ' | 'ị' => 'i',
        'ò' | 'ó' | 'ỏ' | 'õ' | 'ọ' | 'ô' | 'ồ' | 'ố' | 'ổ' | 'ỗ' | 'ộ' | 'ơ' | 'ờ' | 'ớ' | 'ở'
        | 'ỡ' | 'ợ' => 'o',
        'ù' | 'ú' | 'ủ' | 'ũ' | 'ụ' | 'ư' | 'ừ' | 'ứ' | 'ử' | 'ữ' | 'ự' => 'u',
        'ỳ' | 'ý' | 'ỷ' | 'ỹ' | 'ỵ' => 'y',
        'đ' => 'd',
        other => other,
    }
}

/// Chuỗi đã chuẩn hóa (bỏ cả dấu tổ hợp U+0300..U+036F của dạng NFD).
pub fn fold(s: &str) -> String {
    s.chars()
        .filter(|c| !('\u{0300}'..='\u{036F}').contains(c))
        .map(fold_char)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_task_line_with_tokens() {
        let t = parse_task_line(
            "- [ ] Hoàn thiện tài liệu !p1 @2026-12-06 #docs #ui",
            3,
        )
        .unwrap();
        assert_eq!(t.line_index, 3);
        assert_eq!(t.status, TaskStatus::Pending);
        assert_eq!(t.priority, Priority::P1);
        assert_eq!(t.due_date.as_deref(), Some("2026-12-06"));
        assert_eq!(t.tags, vec!["docs", "ui"]);
        assert_eq!(t.text, "Hoàn thiện tài liệu");
    }

    #[test]
    fn parses_statuses_and_indent() {
        assert_eq!(parse_task_line("- [x] a", 0).unwrap().status, TaskStatus::Done);
        assert_eq!(parse_task_line("- [X] a", 0).unwrap().status, TaskStatus::Done);
        assert_eq!(parse_task_line("- [>] a", 0).unwrap().status, TaskStatus::Migrated);
        let nested = parse_task_line("    - [ ] con", 0).unwrap();
        assert_eq!(nested.indent, 4);
        assert!(parse_task_line("- [ ]", 0).is_some());
        assert!(parse_task_line("- [ ]abc", 0).is_none());
        assert!(parse_task_line("- [-] a", 0).is_none());
        assert!(parse_task_line("* [ ] a", 0).is_none());
        assert!(parse_task_line("- ghi chú", 0).is_none());
    }

    #[test]
    fn priority_case_insensitive_and_invalid_tokens_kept() {
        let t = parse_task_line("- [ ] Viết test !P2 @2026-13-40 C#", 0).unwrap();
        assert_eq!(t.priority, Priority::P2);
        assert_eq!(t.due_date, None);
        assert_eq!(t.text, "Viết test @2026-13-40 C#");
    }

    #[test]
    fn day_summary_stats() {
        let content = "---\ndate: 2026-12-06\n---\n# 2026-12-06 — Chủ nhật\n\n## Trọng tâm hôm nay\n- [ ] A !p1 #docs\n- [x] B !p3 #setup\n- [>] C\n\n## Ghi chú nhanh\n- 09:30 Daily note được tích hợp #ui\n- 14:20 Thử nghiệm atomic write\n";
        let p = parse_content(content);
        assert_eq!(p.tasks.len(), 3);
        assert_eq!(p.pending_count(), 1);
        assert_eq!(p.tasks[0].line_index, 6);
        assert_eq!(p.note_line_count, 2);
        assert_eq!(p.snippet, "09:30 Daily note được tích hợp #ui");
        assert_eq!(p.tags, vec!["docs", "setup", "ui"]);
        assert_eq!(p.word_count, 3 + 7 + 5);
    }

    #[test]
    fn snippet_is_truncated() {
        let long = "x".repeat(300);
        let p = parse_content(&long);
        assert_eq!(p.snippet.chars().count(), SNIPPET_MAX_CHARS + 1);
    }

    #[test]
    fn heading_detection() {
        assert!(is_heading("# Tiêu đề"));
        assert!(is_heading("##"));
        assert!(!is_heading("#tag"));
        assert!(!is_heading("####### bảy"));
    }

    #[test]
    fn folds_vietnamese() {
        assert_eq!(fold("Trọng Tâm HÔM NAY Đã"), "trong tam hom nay da");
        assert_eq!(fold("Tie\u{0302}\u{0301}ng"), "tieng");
    }
}
