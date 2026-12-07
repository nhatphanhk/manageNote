# 05. Đặc tả Module Backend (Rust) & Hợp đồng Tauri IPC

## 1. Cấu trúc thư mục mã nguồn đề xuất

```text
manageNote/
├── docs/                        # Bộ tài liệu phát triển
├── src/                         # Frontend (Svelte 5 + TypeScript + CodeMirror 6)
│   ├── main.ts
│   ├── App.svelte               # Bố cục 2-Pane & Global shortcut listener
│   ├── lib/
│   │   ├── ipc.ts               # Wrapper gọi Tauri invoke() có kiểu TypeScript chặt chẽ
│   │   ├── shortcuts.ts         # Bảng phím tắt & IME-safe helper
│   │   └── stores/
│   │       └── appState.svelte.ts
│   └── components/
│       ├── NoteEditor.svelte    # CodeMirror 6 tối giản + Preview toggle
│       ├── SidePanel.svelte     # Vùng phải: Calendar + Task Panel
│       ├── CalendarBox.svelte   # Lịch Daily Notes + thẻ tóm tắt ngày
│       ├── TaskPanel.svelte     # Danh sách task nhóm theo P1/P2/P3 & Carry-over
│       ├── CommandPalette.svelte
│       └── QuickCaptureDialog.svelte
└── src-tauri/                   # Backend Rust (Tauri v2)
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json         # Quyền tối thiểu theo Tauri v2 security model
    └── src/
        ├── main.rs
        ├── lib.rs               # Khởi tạo AppState, plugins & register commands
        ├── config.rs            # Đọc/ghi .managenote/config.toml
        ├── vault.rs             # Quản lý đường dẫn Vault, lazy-load, atomic write
        ├── parser.rs            # Parse task, priority (!p1..p3), tags, snippet
        ├── index.rs             # InMemoryIndex (DayActivity + TaskEntry)
        ├── tasks.rs             # Toggle dòng, đổi priority, logic Carry-over
        ├── search.rs            # Streaming full-text search trên file .md
        ├── watcher.rs           # notify file watcher + debounce lọc internal writes
        └── tray.rs              # System tray & Global hotkey
```

---

## 2. Trách nhiệm các Module Rust

| Module | Trách nhiệm chính | Lưu ý bộ nhớ / an toàn |
| :--- | :--- | :--- |
| `vault.rs` | Resolve đường dẫn `daily/YYYY/YYYY-MM-DD.md` & `notes/*.md`, tạo từ template, ghi file atomic (`.tmp` -> `rename`). | Kiểm tra path traversal (chỉ cho phép thao tác bên trong `vault_root`). |
| `parser.rs` | Parse từng file bằng `BufReader`, trích xuất `Vec<TaskEntry>` và `DaySummary`. | Không giữ toàn bộ `String` nội dung file sau khi parse xong. |
| `index.rs` | Giữ `RwLock<VaultIndex>` gồm `HashMap<String, DaySummary>` và `Vec<TaskEntry>`. | Kích thước trên RAM < 1 MB ngay cả với 2.000 ngày ghi chú. |
| `tasks.rs` | Sửa trực tiếp 1 dòng tại `line_index` (toggle `[ ]` ↔ `[x]`, chèn/đổi `!p1..p3`, carry-over sang hôm nay). | Cập nhật đồng bộ cả file `.md` (atomic) và `VaultIndex`. |
| `search.rs` | Duyệt các file `.md` trong Vault bằng `walkdir`, tìm khớp không phân biệt hoa thường/regex, trả tối đa 50 kết quả. | Đọc streaming từng file, không nạp cả Vault vào RAM. |
| `watcher.rs` | Lắng nghe thay đổi từ bên ngoài (VS Code, Git), re-parse chỉ file bị đổi và phát event `vault://external-change`. | Bỏ qua sự kiện trong vòng `500 ms` sau khi app vừa tự ghi file đó. |

---

## 3. Hợp đồng giao tiếp Tauri IPC (`invoke` Commands)

### 3.1. Kiểu dữ liệu dùng chung (Rust `Serialize` ↔ TypeScript)

```typescript
export type Priority = "p1" | "p2" | "p3" | "none";
export type TaskStatus = "pending" | "done" | "migrated";

export interface NotePayload {
  fileKey: string;       // vd: "daily/2026/2026-12-06.md" hoặc "notes/ideas.md"
  title: string;
  content: string;
  exists: boolean;
  modifiedAtMs: number;
}

export interface TaskEntry {
  id: string;            // "{fileKey}::{lineIndex}"
  fileKey: string;
  fileDate: string | null;
  lineIndex: number;     // 0-based line number trong file .md
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  tags: string[];
  text: string;          // Nội dung đã làm sạch token
  isOldUnfinished: boolean;
}

export interface DaySummary {
  date: string;          // "YYYY-MM-DD"
  fileKey: string;
  exists: boolean;
  totalTasks: number;
  pendingTasks: number;
  doneTasks: number;
  p1Count: number;
  p2Count: number;
  p3Count: number;
  noteLineCount: number; // Số dòng ghi chú không phải task/heading
  wordCount: number;
  tags: string[];
  snippet: string;       // Trích dẫn dòng ghi chú đầu tiên (<= 120 ký tự)
}

export interface SearchHit {
  fileKey: string;
  lineIndex: number;
  linePreview: string;
}

export interface CarryOverResult {
  movedCount: number;
  targetFileKey: string;
  updatedContent: string;
}
```

### 3.2. Danh sách Tauri Commands

| Command | Tham số đầu vào | Kết quả trả về | Mô tả |
| :--- | :--- | :--- | :--- |
| `load_daily_note` | `{ date: string, createIfMissing: boolean }` | `NotePayload` | Mở Daily Note theo ngày (`YYYY-MM-DD`); tạo từ template nếu chưa có và `createIfMissing = true`. |
| `load_note` | `{ fileKey: string }` | `NotePayload` | Đọc một file bất kỳ trong `daily/` hoặc `notes/`. |
| `save_note` | `{ fileKey: string, content: string }` | `{ modifiedAtMs: number }` | Ghi atomic xuống file `.md` và cập nhật lại `VaultIndex` cho file đó. |
| `create_standalone_note` | `{ slug: string, title: string }` | `NotePayload` | Tạo file mới trong `notes/<slug>.md`. |
| `quick_capture` | `{ text: string, asTask: boolean, priority: Priority }` | `NotePayload` | Chèn nhanh 1 task hoặc dòng ghi chú kèm giờ `HH:mm` vào Daily Note hôm nay. |
| `get_month_activity` | `{ year: number, month: number }` | `DaySummary[]` | Trả về thông tin chi tiết từng ngày trong tháng để hiển thị trực tiếp lên Calendar & thẻ tóm tắt. |
| `get_task_overview` | `{ filter?: string }` | `TaskEntry[]` | Lấy toàn bộ task đang index (nhóm/lọc theo `p1..p3`, `overdue`, `done`, `all`). |
| `toggle_task_at` | `{ fileKey: string, lineIndex: number }` | `TaskEntry` | Đảo trạng thái `[ ]` ↔ `[x]` trực tiếp trên file `.md` gốc tại đúng `lineIndex`. |
| `set_task_priority` | `{ fileKey: string, lineIndex: number, priority: Priority }` | `TaskEntry` | Thêm, đổi hoặc xóa `!p1`/`!p2`/`!p3` trực tiếp trên file `.md` gốc. |
| `carry_over_tasks` | `{ targetDate: string }` | `CarryOverResult` | Chuyển các task `- [ ]` từ ngày cũ sang `targetDate` và đánh dấu `- [>]` ở file gốc. |
| `list_notes` | `{}` | `string[]` | Liệt kê danh sách `notes/*.md` và các ngày gần nhất cho Command Palette. |
| `search_vault` | `{ query: string, limit?: number }` | `SearchHit[]` | Tìm kiếm toàn văn trên ổ đĩa. |
| `get_config` / `save_config` | `AppConfig` | `AppConfig` | Đọc / lưu cấu hình `.managenote/config.toml`. |

### 3.3. Tauri Events (Backend -> Frontend)

| Tên Event | Payload | Khi nào phát |
| :--- | :--- | :--- |
| `vault://external-change` | `{ changedKeys: string[] }` | Khi `watcher.rs` phát hiện file `.md` bị sửa bởi ứng dụng khác ngoài `manageNote`. |
| `app://open-quick-capture` | `{}` | Khi người dùng nhấn Global Hotkey (`Ctrl+Alt+N`) từ ngoài ứng dụng. |
| `app://open-today` | `{ date: string }` | Khi click chọn "Mở hôm nay" từ System Tray. |
