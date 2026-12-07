# 03. Định dạng Dữ liệu, Cấu trúc Vault & Ngữ pháp Markdown

## 1. Triết lý lưu trữ: Pure Local `.md`

Toàn bộ dữ liệu của `manageNote` được lưu bằng **file Markdown thuần (UTF-8, line ending `\n`)** ngay trên ổ đĩa máy người dùng. Không sử dụng file `.db` nhị phân hay định dạng độc quyền:
- Có thể mở, sửa, tìm kiếm bằng bất kỳ công cụ nào (VS Code, Notepad++, Git, grep).
- Dễ dàng đồng bộ giữa nhiều máy bằng Git, OneDrive, Dropbox hoặc Syncthing.

---

## 2. Cấu trúc thư mục Vault

Thư mục gốc của Vault (mặc định `~/Documents/manageNote`, có thể đổi trong cài đặt) được tổ chức như sau:

```text
manageNote/
├── .managenote/
│   └── config.toml            # Cấu hình ứng dụng (vault path, hotkey, theme, carry-over)
├── templates/
│   └── daily.md               # Mẫu mặc định khi khởi tạo một ngày mới
├── daily/
│   └── 2026/
│       ├── 2026-12-04.md
│       ├── 2026-12-05.md
│       └── 2026-12-06.md      # Daily Note phân nhóm theo năm (YYYY/YYYY-MM-DD.md)
└── notes/
    ├── shortcuts-spec.md      # Ghi chú độc lập không gắn theo ngày
    └── architecture-ideas.md
```

> [!NOTE]
> Chia `daily/` theo thư mục năm (`daily/YYYY/YYYY-MM-DD.md`) giúp mỗi thư mục chỉ chứa tối đa 366 file, giữ thao tác duyệt thư mục trên Windows Explorer và quá trình quét file của Rust luôn nhanh dù sử dụng nhiều năm.

---

## 3. Cấu trúc chuẩn của một Daily Note

Mỗi file `YYYY-MM-DD.md` gồm phần YAML Frontmatter tối giản ở đầu và nội dung Markdown tự do bên dưới:

```markdown
---
date: 2026-12-06
---
# 2026-12-06 — Chủ nhật

## Trọng tâm hôm nay
- [ ] Hoàn thiện tài liệu kiến trúc & phím tắt !p1 @2026-12-06 #docs
- [ ] Thử nghiệm giao diện 2 vùng tối ưu diện tích note !p1 #ui
- [ ] Dọn dẹp cấu hình build release Cargo.toml !p2 #build
- [x] Khởi tạo repo manageNote trên Git !p3 #setup
- [ ] Đọc lại hướng dẫn Tauri v2 capabilities #security

## Ghi chú nhanh
- 09:30 Daily note được tích hợp thẳng vào ô ngày trên Calendar để tiết kiệm không gian.
- 14:20 Thử nghiệm atomic write khi autosave.
```

### Quy tắc Template (`templates/daily.md`)
- Hỗ trợ các biến thay thế đơn giản khi tạo file mới:
  - `{{date}}` → `2026-12-06`
  - `{{weekday}}` → `Chủ nhật` (theo ngôn ngữ cấu hình)
- Nếu `templates/daily.md` chưa tồn tại, backend dùng template mặc định gắn sẵn trong binary.

---

## 4. Đặc tả Cú pháp Task, Độ ưu tiên & Ghi chú con

Parser trong Rust phân tích **theo từng dòng** để xác định chính xác số dòng (`line_number` 0-based) và vị trí ký tự, đảm bảo mọi thao tác cập nhật từ Task Panel chỉ sửa đúng dòng mục tiêu mà **không làm xáo trộn phần văn bản còn lại** trong file `.md`.

### 4.1. Cú pháp dòng Task

```text
<indent>- [<status>] <nội dung> [!p1|!p2|!p3] [@YYYY-MM-DD] [#tag...]
```

| Thành phần | Cú pháp hợp lệ | Ý nghĩa |
| :--- | :--- | :--- |
| **Trạng thái (`status`)** | `[ ]` | Công việc chưa hoàn thành (Active/Pending) |
| | `[x]` hoặc `[X]` | Công việc đã hoàn thành (Done) |
| | `[>]` | Công việc đã được **Carry-over** sang ngày mới (không tính là tồn đọng nữa, giữ nguyên lịch sử) |
| **Độ ưu tiên (`priority`)** | `!p1` | **Cao (P1 - Urgent/High)** |
| | `!p2` | **Trung bình (P2 - Medium)** |
| | `!p3` | **Thấp (P3 - Low)** |
| | *(không ghi)* | **Thường (None)** |
| **Hạn hoàn thành (`due`)** | `@YYYY-MM-DD` | Ngày đến hạn (tùy chọn), dùng để cảnh báo quá hạn |
| **Nhãn (`tags`)** | `#ten-tag` | Nhãn phân loại (`[a-zA-Z0-9_-]+`) |
| **Ghi chú con (Sub-note)** | Dòng kế tiếp thụt lề `  - ...` | Chú thích bổ sung gắn với task phía trên (không bị parser tính thành task riêng nếu không có `[ ]`) |

### 4.2. Quy tắc Regex & Trích xuất thông tin cho Calendar

- **Task Line Regex:**
  `^(\s*)-\s\[( |x|X|>)\]\s+(.*)$`
- **Priority Token Regex:**
  `\s*!(p[123])\b` (case-insensitive)
- **Due Date Token Regex:**
  `\s*@(\d{4}-\d{2}-\d{2})\b`
- **Tag Token Regex:**
  `#([a-zA-Z0-9_-]+)`
- **Thông tin Note cho Calendar (`DaySummary`):**
  Sau khi bỏ phần YAML frontmatter (`--- ... ---`) và các dòng heading (`# ...`), các dòng không phải task được tính là **dòng ghi chú (`note_line_count`)**; dòng ghi chú đầu tiên được trích xuất làm `snippet` hiển thị trên thẻ tóm tắt của Calendar.

---

## 5. Quy trình Chuyển tiếp Công việc (Carry-over)

Để tránh mất lịch sử ngày cũ và tránh tình trạng một công việc bị nhân bản đếm 2 lần trên Task Panel:

```mermaid
flowchart LR
    Old["Ngày cũ: - [ ] Viết test parser !p1"] -->|"Ctrl+Shift+C (Carry-over)"| MarkOld["Ngày cũ đổi thành: - [>] Viết test parser !p1"]
    Old -->|"Sao chép sang hôm nay"| NewToday["Hôm nay: - [ ] Viết test parser !p1 (↪ 2026-12-05)"]
```

1. **Tìm nguồn:** Quét các file trong `daily/` có ngày nhỏ hơn ngày hôm nay (`file_date < today`) và có task ở trạng thái `- [ ]`.
2. **Xác nhận hoặc Thực thi nhanh:** Người dùng bấm `Carry-over` hoặc nhấn `Ctrl+Shift+C`.
3. **Cập nhật file cũ:** Đổi `- [ ]` thành `- [>]` tại đúng dòng tương ứng (atomic write). Parser bỏ qua `[>]` khi đếm task chưa xong, nhưng người dùng mở lại file ngày cũ vẫn đọc rõ mình đã dời việc gì đi.
4. **Chèn vào file hôm nay:** Nếu file hôm nay chưa có thì tự tạo từ template; chèn các task đã chuyển tiếp vào dưới mục `## Trọng tâm hôm nay` (hoặc cuối file) kèm nguồn `(↪ YYYY-MM-DD)`. Nếu task đó đã có dấu `(↪ ...)` từ trước, thay thế bằng ngày gốc mới nhất hoặc giữ nguyên nguồn ban đầu tùy cấu hình.

---

## 6. Cấu hình ứng dụng (`.managenote/config.toml`)

```toml
[vault]
path = "D:\\Documents\\manageNote"
daily_folder = "daily"
notes_folder = "notes"

[editor]
autosave_debounce_ms = 350
font_size = 14
tab_size = 2
show_line_numbers = false

[behavior]
auto_open_today = true
prompt_carry_over_on_launch = false
close_to_tray = true
global_quick_capture_hotkey = "Ctrl+Alt+N"

[ui]
theme = "system" # "system" | "light" | "dark"
side_panel_open = true
side_panel_width = 372
calendar_collapsed = false
```
