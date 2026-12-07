# 02. Kiến trúc Hệ thống & Chiến lược Tối ưu Bộ nhớ

## 1. Sơ đồ kiến trúc tổng thể

`manageNote` tách biệt hoàn toàn lớp hiển thị (Frontend chạy trong WebView2) và lớp xử lý tệp/index/hệ điều hành (Backend viết bằng Rust). Toàn bộ dữ liệu nằm trên ổ đĩa dưới dạng file `.md` thuần, không chạy tiến trình database nền.

```mermaid
flowchart TB
    subgraph UI["Frontend - WebView2 (Svelte 5 + CodeMirror 6 - 2-Pane)"]
        Editor["Pane 1: Full-Width Markdown Editor"]
        SidePanel["Pane 2: Calendar (Daily Notes + Info) & Priority Task Panel"]
        Modals["Native Dialogs (Command Palette / Quick Capture / Jump Date)"]
        Router["Keyboard Shortcut Router (IME-safe)"]
    end

    subgraph IPC["Tauri v2 IPC Bridge"]
        Invoke["invoke() Async Commands"]
        Events["Typed Events (vault://changed, app://quick-capture)"]
    end

    subgraph Core["Rust Core (src-tauri)"]
        VaultFS["Vault FS & Atomic Writer"]
        Parser["Zero-Copy Line & Task Parser"]
        MemIndex["In-Memory Compact Index"]
        Search["Streaming Full-Text Search"]
        Watcher["Debounced File Watcher (notify)"]
        Tray["System Tray & Global Hotkey"]
    end

    subgraph Disk["Local Disk (.md Vault)"]
        Daily["daily/YYYY/YYYY-MM-DD.md"]
        Notes["notes/*.md"]
        Templates["templates/daily.md"]
        Config[".managenote/config.toml"]
    end

    UI <--> Invoke
    Events --> UI
    Invoke <--> Core
    VaultFS <--> Daily
    VaultFS <--> Notes
    VaultFS <--> Templates
    VaultFS <--> Config
    Parser --> MemIndex
    Watcher --> Parser
    Search --> Disk
```

---

## 2. Phân bổ Ngân sách Bộ nhớ (Memory Budget)

Mục tiêu tổng RAM tiêu thụ (Windows Working Set / Private Bytes) khi chạy bình thường là **`35 – 55 MB`**, thấp hơn 3–5 lần so với ứng dụng Electron tương đương.

| Thành phần | Mục tiêu RAM | Kỹ thuật kiểm soát |
| :--- | :---: | :--- |
| **Rust Core Process** | `4 – 8 MB` | Không dùng ORM/SQLite; chỉ giữ `InMemoryIndex` chứa metadata & task chưa hoàn thành/tóm tắt gọn. |
| **WebView2 Runtime Process** | `28 – 42 MB` | Dùng 1 cửa sổ duy nhất (`single-window`), không mở DevTools ở release, hạn chế DOM node và hiệu ứng blur/shadow nặng. |
| **JS Bundle & Editor State** | `3 – 6 MB` | Svelte 5 (no Virtual DOM) + CodeMirror 6 chỉ nạp gói `basic-minimal` + `markdown` syntax; không nạp theme/icon pack dư thừa. |
| **Tổng cộng (Idle / Đang viết)** | **`35 – 56 MB`** | Giảm về tối thiểu khi ẩn cửa sổ xuống System Tray. |

---

## 3. 7 Nguyên tắc Kiến trúc để giữ Bộ nhớ thấp

### 3.1. Không cache toàn bộ nội dung `.md` trên RAM
- Khi khởi động, Rust quét thư mục Vault và parse từng file theo từng dòng (`BufReader`), **chỉ giữ lại metadata nhẹ**:
  - Cho Calendar: `DayActivity` (tổng task, số task chưa xong, số lượng P1/P2/P3, số dòng ghi chú, số từ, `snippet` 120 ký tự đầu, `tags`).
  - Cho Task Panel: `TaskEntry` (file key, line number, status, priority, due date, tags, nội dung ngắn).
- **Nội dung đầy đủ của file `.md` chỉ được đọc (lazy-load)** khi người dùng mở ngày/note đó. Khi chuyển sang ngày khác, buffer của note cũ được giải phóng khỏi Editor và bộ nhớ ngay lập tức.

### 3.2. Tìm kiếm Streaming trên ổ đĩa (Không giữ Inverted Index lớn trên RAM)
- Với quy mô ghi chú cá nhân (500 – 5.000 file `.md`, tổng ~5–30 MB văn bản), Rust dùng `walkdir` + đọc tuần tự kết hợp `memchr` / `regex` (tương tự cơ chế `ripgrep`) tìm trực tiếp trên ổ đĩa.
- Kết quả: tốn **~0 MB RAM thường trực** cho search index nhưng vẫn đạt tốc độ `< 40 ms` trên SSD hiện đại.

### 3.3. Editor nhẹ bằng CodeMirror 6 (Minimal Bundle)
- Tránh Monaco Editor (nặng ~20–40 MB JS heap) hoặc các trình soạn thảo WYSIWYG cồng kềnh.
- Chỉ cài `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/lang-markdown` (không nạp `highlight` cho 100 ngôn ngữ lập trình khác).
- Khởi tạo **duy nhất 1 instance `EditorView`**, khi chuyển ngày chỉ thay thế `EditorState` hoặc dispatch transaction cập nhật document thay vì hủy/tạo lại DOM.

### 3.4. Giao diện tối giản, không thư viện UI nặng
- Không cài Material UI, Ant Design, Radix nặng hay thư viện icon SVG hàng nghìn biểu tượng.
- Dùng CSS thuần kết hợp biến màu (CSS Custom Properties) cho Light/Dark mode và inline SVG tối thiểu (< 15 icon).

### 3.5. Ghi file An toàn (Debounced Autosave + Atomic Write)
- Frontend debounce sự kiện thay đổi nội dung **`350 ms`** trước khi gọi `invoke("save_note")`.
- Backend Rust thực hiện **Atomic Write**:
  1. Ghi toàn bộ nội dung mới vào file tạm cùng thư mục: `.YYYY-MM-DD.md.tmp`.
  2. Gọi `flush()` / `sync_all()` (tùy chọn an toàn).
  3. Đổi tên (`std::fs::rename`) ghi đè file đích.
- Đảm bảo không bao giờ xảy ra tình trạng file `.md` bị cắt cụt (0 byte) nếu máy tắt nguồn đột ngột.

### 3.6. Chống vòng lặp File Watcher
- Khi Rust tự ghi file qua `save_note`, ghi nhận `(path, timestamp/hash)` vào `recent_internal_writes` trong `500 ms` để `notify` File Watcher bỏ qua sự kiện tự ghi, tránh re-parse và render lại Editor gây giật con trỏ.
- Chỉ phát sự kiện `vault://external-change` lên UI khi file bị sửa từ tiến trình bên ngoài (như VS Code, Git pull, Syncthing).

### 3.7. Quản lý Vòng đời Cửa sổ & System Tray
- Cung cấp tùy chọn `close_to_tray = true` trong cấu hình:
  - Khi người dùng bấm đóng (`X`) hoặc thu nhỏ vào khay hệ thống, có thể ẩn cửa sổ WebView hoặc giải phóng trạng thái preview nặng, giữ tiến trình Rust lắng nghe Global Hotkey (`Ctrl+Alt+N`).
  - Khi gọi lại bằng phím tắt, cửa sổ hiện lên tức thì (`< 50 ms`) và tự động focus vào ô soạn thảo.
