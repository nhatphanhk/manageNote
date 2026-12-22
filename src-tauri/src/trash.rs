//! Per-vault recovery records. Write the record before changing the source.
use crate::{parser::parse_task_line, state::{content_hash, AppState}, vault::{self, Vault}, CmdResult};
use serde::{Deserialize, Serialize};
use std::{fs, io, path::PathBuf};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    id: String,
    file_key: String,
    title: String,
    deleted_at: i64,
    line_index: Option<usize>,
}

#[derive(Serialize, Deserialize)]
struct Backup {
    item: TrashItem,
    original: String,
    remaining_hash: Option<u64>,
}

fn folder(v: &Vault) -> PathBuf {
    v.root.join(".managenote").join("trash")
}

fn io_error(e: io::Error) -> String { format!("Thùng rác: {e}") }

fn read_record(path: &std::path::Path) -> CmdResult<Backup> {
    serde_json::from_slice(&fs::read(path).map_err(io_error)?).map_err(|e| e.to_string())
}

pub fn list(v: &Vault) -> CmdResult<Vec<TrashItem>> {
    let dir = folder(v);
    if !dir.exists() { return Ok(vec![]); }
    let mut out = Vec::new();
    for entry in fs::read_dir(dir).map_err(io_error)? {
        let path = entry.map_err(io_error)?.path();
        if path.extension().is_some_and(|s| s == "json") {
            out.push(read_record(&path)?.item);
        }
    }
    out.sort_by_key(|t| std::cmp::Reverse(t.deleted_at));
    Ok(out)
}

pub fn check(v: &Vault, key: &str, expected: Option<&str>) -> CmdResult<()> {
    if !key.starts_with(&format!("{}/", v.daily_folder)) && !key.starts_with(&format!("{}/", v.notes_folder)) {
        return Err("Chỉ thao tác trong thư mục ghi chú.".into());
    }
    let path = v.resolve(key)?;
    match (fs::read_to_string(path), expected) {
        (Ok(text), Some(before)) if text == before => Ok(()),
        (Err(e), None) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        (Err(e), _) if e.kind() != io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Err("Ghi chú đã thay đổi bên ngoài. Hãy giữ bản nháp và kiểm tra lại tệp.".into()),
    }
}

pub fn remove(state: &AppState, key: String, expected: String, index: Option<usize>) -> CmdResult<TrashItem> {
    let _io = state.io_lock();
    let v = state.vault();
    check(&v, &key, Some(&expected))?;
    let (title, original, remaining) = if let Some(i) = index {
        let mut lines: Vec<_> = expected.split_inclusive('\n').collect();
        let line = lines.get(i).ok_or("Không tìm thấy dòng cần xóa.")?;
        let t = parse_task_line(line.trim_end_matches(['\r','\n']), i).ok_or("Dòng này đã thay đổi.")?;
        let original = lines.remove(i).to_string();
        (t.text, original, Some(lines.concat()))
    } else {
        (v.title_for(&key, &expected), expected, None)
    };
    let dir = folder(&v);
    fs::create_dir_all(&dir).map_err(io_error)?;
    let mut id = chrono::Utc::now().timestamp_micros();
    while dir.join(format!("{id}.json")).exists() { id += 1; }
    let path = dir.join(format!("{id}.json"));
    let item = TrashItem { id: id.to_string(), file_key: key.clone(), title, deleted_at: id / 1000, line_index: index };
    let backup = Backup { item: item.clone(), original, remaining_hash: remaining.as_deref().map(content_hash) };
    vault::atomic_write(&path, &serde_json::to_vec(&backup).map_err(|e| e.to_string())?).map_err(io_error)?;
    let result = if let Some(content) = remaining {
        state.write_note(&v, &key, &content).map(|_| ())
    } else {
        fs::remove_file(v.resolve(&key)?).map_err(io_error).map(|_| {
            state.index_write().remove(&key);
            if let Ok(mut map) = state.internal_writes.lock() { map.remove(&key); }
        })
    };
    if let Err(e) = result {
        let _ = fs::remove_file(path);
        return Err(e);
    }
    Ok(item)
}

pub fn restore(state: &AppState, id: &str) -> CmdResult<String> {
    let _io = state.io_lock();
    let v = state.vault();
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) { return Err("Mã khôi phục không hợp lệ.".into()); }
    let path = folder(&v).join(format!("{id}.json"));
    let backup = read_record(&path)?;
    let key = backup.item.file_key;
    let text = if let Some(i) = backup.item.line_index {
        let current = v.read(&key).map_err(|_| "Hãy khôi phục ghi chú gốc trước.")?.content;
        check(&v, &key, Some(&current))?;
        if backup.remaining_hash == Some(content_hash(&current)) {
            let mut lines: Vec<_> = current.split_inclusive('\n').collect();
            if i > lines.len() { return Err("Vị trí khôi phục không hợp lệ.".into()); }
            lines.insert(i, &backup.original);
            lines.concat()
        } else {
            let line = backup.original.trim_end_matches(['\r','\n']);
            if current.lines().any(|l| l == line) { return Err("Đã có việc giống hệt trong ghi chú. Bản đã xóa vẫn được giữ.".into()); }
            let separator = if current.is_empty() || current.ends_with('\n') { "" } else { "\n" };
            format!("{current}{separator}{}", backup.original)
        }
    } else {
        if v.exists(&key) { return Err("Ghi chú cùng tên đã tồn tại. Bản đã xóa vẫn được giữ.".into()); }
        check(&v, &key, None)?;
        backup.original
    };
    state.write_note(&v, &key, &text)?;
    fs::remove_file(path).map_err(io_error)?;
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{config::AppConfig, index::VaultIndex};
    fn open(v: &Vault) -> AppState {
        AppState::new(v.clone(), AppConfig::default(), VaultIndex::build(v))
    }

    #[test]
    fn project_task_survives_restart_and_stale_writes_are_rejected() {
        let tmp = tempfile::tempdir().unwrap();
        let v = Vault::new(tmp.path().to_owned(), "daily", "notes");
        v.ensure_structure().unwrap();
        let key = "notes/a.md";
        let text = "# A\r\n- [ ] Thiết kế plan:2026-12-26 @2026-12-28 !p1 #work\r\nmô tả";
        v.write(key, text).unwrap();
        let state = open(&v);
        assert!(remove(&state, key.into(), "stale".into(), Some(1)).is_err());
        let item = remove(&state, key.into(), text.into(), Some(1)).unwrap();
        assert_eq!(v.read(key).unwrap().content, "# A\r\nmô tả");
        let state = open(&v);
        assert_eq!(list(&v).unwrap().len(), 1);
        restore(&state, &item.id).unwrap();
        assert_eq!(v.read(key).unwrap().content, text);
        assert!(list(&v).unwrap().is_empty());
        let tasks = state.index_read().tasks("all", crate::today());
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].planned_date.as_deref(), Some("2026-12-26"));
        assert_eq!(tasks[0].due_date.as_deref(), Some("2026-12-28"));
        assert_eq!(tasks[0].text, "Thiết kế");
        let note = remove(&state, key.into(), text.into(), None).unwrap();
        assert!(!v.exists(key));
        let reopened = open(&v);
        restore(&reopened, &note.id).unwrap();
        assert_eq!(v.read(key).unwrap().content, text);
        let again = remove(&reopened, key.into(), text.into(), None).unwrap();
        v.write(key, "bản mới").unwrap();
        assert!(restore(&reopened, &again.id).is_err());
        assert_eq!(v.read(key).unwrap().content, "bản mới");
        assert_eq!(list(&v).unwrap().len(), 1);
    }
}
