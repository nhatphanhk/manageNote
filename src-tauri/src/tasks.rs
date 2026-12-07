//! Thao tác sửa đúng 1 dòng task (toggle, priority), chèn nội dung theo mục và Carry-over.

use crate::parser::{split_task_line, status_from_char, Priority, TaskStatus, is_heading};

/// Áp dụng f lên dòng line_index, giữ nguyên các dòng khác và kiểu xuống dòng.
pub fn replace_line<F>(content: &str, line_index: usize, f: F) -> Result<String, String>
where
    F: FnOnce(&str) -> Result<String, String>,
{
    let mut lines: Vec<String> = content.split('\n').map(str::to_string).collect();
    // Dòng rỗng cuối do "\n" kết thúc file không phải là một dòng thật.
    let real_len = if content.ends_with('\n') { lines.len() - 1 } else { lines.len() };
    if line_index >= real_len {
        return Err(format!("Dòng {} không tồn tại", line_index + 1));
    }
    let line = &lines[line_index];
    let (body, cr) = match line.strip_suffix('\r') {
        Some(b) => (b, "\r"),
        None => (line.as_str(), ""),
    };
    let new_line = f(body)? + cr;
    lines[line_index] = new_line;
    Ok(lines.join("\n"))
}

pub fn line_at(content: &str, line_index: usize) -> Option<&str> {
    content.lines().nth(line_index)
}

/// "[ ]" <-> "[x]". Task đã chuyển tiếp "[>]" không đổi được.
pub fn toggle_task_line(line: &str) -> Result<String, String> {
    let parts = split_task_line(line).ok_or("Dòng này không phải task")?;
    let new_char = match status_from_char(parts.status_char) {
        TaskStatus::Pending => 'x',
        TaskStatus::Done => ' ',
        TaskStatus::Migrated => return Err("Task đã được chuyển tiếp (- [>]), không thể đổi trạng thái".into()),
    };
    let mut s = String::with_capacity(line.len());
    s.push_str(&line[..parts.status_pos]);
    s.push(new_char);
    s.push_str(&line[parts.status_pos + parts.status_char.len_utf8()..]);
    Ok(s)
}

/// Xóa mọi token !p1/!p2/!p3 (đứng riêng) khỏi chuỗi, gộp khoảng trắng thừa quanh token.
pub fn strip_priority_tokens(s: &str) -> String {
    let toks: Vec<&str> = s.split(' ').collect();
    let kept: Vec<&str> = toks.into_iter().filter(|t| Priority::from_token(t).is_none()).collect();
    let mut out = String::with_capacity(s.len());
    let mut prev_empty = false;
    for (i, t) in kept.iter().enumerate() {
        // tránh sinh ra 2 khoảng trắng liền nhau tại chỗ token bị xóa
        if t.is_empty() && prev_empty {
            continue;
        }
        if i > 0 {
            out.push(' ');
        }
        out.push_str(t);
        prev_empty = t.is_empty();
    }
    out
}

pub fn set_priority_line(line: &str, p: Priority) -> Result<String, String> {
    let parts = split_task_line(line).ok_or("Dòng này không phải task")?;
    let prefix = &line[..parts.body_start];
    let cleaned = strip_priority_tokens(parts.body);
    let cleaned = cleaned.trim();
    let body = match p.token() {
        None => cleaned.to_string(),
        Some(tok) if cleaned.is_empty() => tok.to_string(),
        Some(tok) => format!("{cleaned} {tok}"),
    };
    let prefix = if body.is_empty() { prefix.trim_end() } else { prefix };
    let mut out = prefix.to_string();
    if !body.is_empty() && !out.ends_with(' ') && !out.ends_with('\t') {
        out.push(' ');
    }
    out.push_str(&body);
    Ok(out)
}

/// Chèn các dòng vào cuối nội dung của mục heading (trước các dòng trống cuối mục).
/// Nếu không có heading: tạo mới heading (create_heading = true) hoặc thêm vào cuối file.
pub fn insert_under_heading(content: &str, heading: &str, new_lines: &[String], create_heading: bool) -> String {
    if new_lines.is_empty() {
        return content.to_string();
    }
    let mut lines: Vec<String> = content.split('\n').map(str::to_string).collect();
    let had_final_newline = content.ends_with('\n');
    if had_final_newline {
        lines.pop();
    }
    let norm = |s: &str| s.trim().to_string();
    let heading_norm = norm(heading);
    if let Some(h) = lines.iter().position(|l| norm(l) == heading_norm) {
        let end = (h + 1..lines.len())
            .find(|&i| is_heading(lines[i].trim()))
            .unwrap_or(lines.len());
        let insert_at = (h + 1..end)
            .rev()
            .find(|&i| !lines[i].trim().is_empty())
            .map(|i| i + 1)
            .unwrap_or(h + 1);
        for (k, l) in new_lines.iter().enumerate() {
            lines.insert(insert_at + k, l.clone());
        }
        // giữ 1 dòng trống trước heading tiếp theo
        let after = insert_at + new_lines.len();
        if after < lines.len() && is_heading(lines[after].trim()) {
            lines.insert(after, String::new());
        }
    } else {
        while lines.last().map(|l| l.trim().is_empty()).unwrap_or(false) {
            lines.pop();
        }
        if !lines.is_empty() {
            lines.push(String::new());
        }
        if create_heading {
            lines.push(heading.to_string());
        }
        lines.extend(new_lines.iter().cloned());
    }
    let mut out = lines.join("\n");
    out.push('\n');
    out
}

pub const CARRY_MARK: &str = "(↪ ";

/// Đánh dấu các task "- [ ]" trong một file ngày cũ thành "- [>]" và trả về các dòng
/// cần chép sang hôm nay (kèm ghi chú con thụt lề, dấu vết "(↪ YYYY-MM-DD)").
pub fn extract_carry_over(content: &str, source_date: &str) -> (String, Vec<String>) {
    let mut lines: Vec<String> = content.split('\n').map(str::to_string).collect();
    let real_len = if content.ends_with('\n') { lines.len() - 1 } else { lines.len() };
    let mut carried = Vec::new();
    let mut i = 0;
    while i < real_len {
        let line = lines[i].trim_end_matches('\r').to_string();
        let Some(parts) = split_task_line(&line) else {
            i += 1;
            continue;
        };
        if status_from_char(parts.status_char) != TaskStatus::Pending {
            i += 1;
            continue;
        }
        let body = parts.body.to_string();
        let indent = parts.indent;
        let new_body = if body.contains(CARRY_MARK) {
            body
        } else if body.is_empty() {
            format!("{CARRY_MARK}{source_date})")
        } else {
            format!("{body} {CARRY_MARK}{source_date})")
        };
        carried.push(format!("- [ ] {new_body}"));
        // đổi trạng thái tại dòng gốc
        let cr = if lines[i].ends_with('\r') { "\r" } else { "" };
        let mut marked = String::with_capacity(line.len());
        marked.push_str(&line[..parts.status_pos]);
        marked.push('>');
        marked.push_str(&line[parts.status_pos + 1..]);
        lines[i] = marked + cr;
        // chép ghi chú con: các dòng ngay sau, thụt sâu hơn, không phải task
        let mut j = i + 1;
        while j < real_len {
            let sub = lines[j].trim_end_matches('\r');
            let sub_indent = sub.len() - sub.trim_start_matches([' ', '\t']).len();
            if sub.trim().is_empty() || sub_indent <= indent || split_task_line(sub).is_some() {
                break;
            }
            carried.push(sub[indent..].to_string());
            j += 1;
        }
        i = j;
    }
    (lines.join("\n"), carried)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toggles_exact_line_only() {
        let c = "# T\n- [ ] a !p1\n- [x] b\n";
        let r = replace_line(c, 1, toggle_task_line).unwrap();
        assert_eq!(r, "# T\n- [x] a !p1\n- [x] b\n");
        let r = replace_line(&r, 2, toggle_task_line).unwrap();
        assert_eq!(r, "# T\n- [x] a !p1\n- [ ] b\n");
        assert!(replace_line(c, 0, toggle_task_line).is_err());
        assert!(replace_line(c, 3, toggle_task_line).is_err());
        assert!(toggle_task_line("- [>] c").is_err());
    }

    #[test]
    fn preserves_crlf() {
        let c = "- [ ] a\r\n- [ ] b\r\n";
        assert_eq!(replace_line(c, 1, toggle_task_line).unwrap(), "- [ ] a\r\n- [x] b\r\n");
    }

    #[test]
    fn sets_and_removes_priority() {
        assert_eq!(set_priority_line("- [ ] Viết test #dev", Priority::P1).unwrap(), "- [ ] Viết test #dev !p1");
        assert_eq!(set_priority_line("- [ ] Viết !p1 test", Priority::P2).unwrap(), "- [ ] Viết test !p2");
        assert_eq!(set_priority_line("  - [x] A !P3", Priority::None).unwrap(), "  - [x] A");
        assert_eq!(set_priority_line("- [ ] !p1", Priority::None).unwrap(), "- [ ]");
        assert_eq!(set_priority_line("- [ ]", Priority::P3).unwrap(), "- [ ] !p3");
        assert!(set_priority_line("ghi chú", Priority::P1).is_err());
    }

    #[test]
    fn inserts_under_heading() {
        let c = "# D\n\n## Trọng tâm hôm nay\n- [ ] a\n\n## Ghi chú nhanh\n";
        let r = insert_under_heading(c, "## Trọng tâm hôm nay", &["- [ ] b".into()], false);
        assert_eq!(r, "# D\n\n## Trọng tâm hôm nay\n- [ ] a\n- [ ] b\n\n## Ghi chú nhanh\n");
        let empty = "## Trọng tâm hôm nay\n## Ghi chú nhanh\n";
        let r = insert_under_heading(empty, "## Trọng tâm hôm nay", &["- [ ] x".into()], false);
        assert_eq!(r, "## Trọng tâm hôm nay\n- [ ] x\n\n## Ghi chú nhanh\n");
        let r = insert_under_heading("# D\n", "## Ghi chú nhanh", &["- 09:00 a".into()], true);
        assert_eq!(r, "# D\n\n## Ghi chú nhanh\n- 09:00 a\n");
        let r = insert_under_heading("# D\nabc", "## X", &["- [ ] y".into()], false);
        assert_eq!(r, "# D\nabc\n\n- [ ] y\n");
    }

    #[test]
    fn carry_over_marks_and_copies() {
        let c = "# D\n- [ ] Viết test parser !p1\n  - ghi chú con\n- [x] Xong\n- [ ] Cũ hơn (↪ 2026-12-01)\n- [>] Đã chuyển\n";
        let (updated, carried) = extract_carry_over(c, "2026-12-05");
        assert_eq!(
            updated,
            "# D\n- [>] Viết test parser !p1\n  - ghi chú con\n- [x] Xong\n- [>] Cũ hơn (↪ 2026-12-01)\n- [>] Đã chuyển\n"
        );
        assert_eq!(
            carried,
            vec![
                "- [ ] Viết test parser !p1 (↪ 2026-12-05)".to_string(),
                "  - ghi chú con".to_string(),
                "- [ ] Cũ hơn (↪ 2026-12-01)".to_string(),
            ]
        );
        let (again, none) = extract_carry_over(&updated, "2026-12-05");
        assert_eq!(again, updated);
        assert!(none.is_empty());
    }

    #[test]
    fn carry_over_nested_task_reindents() {
        let c = "- [x] cha\n    - [ ] con\n        - chú thích\n";
        let (_u, carried) = extract_carry_over(c, "2026-12-05");
        assert_eq!(carried, vec!["- [ ] con (↪ 2026-12-05)".to_string(), "    - chú thích".to_string()]);
    }
}
