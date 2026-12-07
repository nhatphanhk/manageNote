# 07. Lộ trình Phát triển & MVP Checklist

Lộ trình triển khai `manageNote` được chia thành **4 Phase** nối tiếp nhau. Mỗi Phase có sản phẩm chạy được độc lập và tiêu chí nghiệm thu (*Definition of Done*) rõ ràng.

---

## Phase 1: Core Vault & Trình soạn thảo 2-Pane (MVP Nền tảng)

**Mục tiêu:** Mở, viết và lưu trữ Daily Note hằng ngày bằng file `.md` ổn định, giao diện 2 vùng gọn nhẹ.

- [ ] Khởi tạo skeleton Tauri v2 + Svelte 5 + CodeMirror 6 tối giản.
- [ ] Module `config.rs`: tạo/đọc `.managenote/config.toml` và chọn thư mục Vault mặc định.
- [ ] Module `vault.rs`: đọc/tạo `daily/YYYY/YYYY-MM-DD.md` từ `templates/daily.md`, hỗ trợ `notes/*.md`.
- [ ] Triển khai **Atomic Write** (`.tmp` -> `rename`) kết hợp debounced autosave (`350 ms`).
- [ ] Giao diện 2 vùng tối giản: Vùng 1 Editor toàn chiều rộng (`Ctrl+M` xem trước) + Vùng 2 Side Panel bật/tắt bằng `Ctrl+B`/`Ctrl+J`.
- [ ] Điều hướng ngày nhanh bằng phím tắt: `Ctrl+T` (Hôm nay), `Alt+Left/Right` (Lùi/Tiến ngày), `Ctrl+G` (Nhảy tới ngày).

**Definition of Done (Phase 1):**
- Mở app tự động load `YYYY-MM-DD.md` của hôm nay trong `< 500 ms`.
- Gõ tiếng Việt Telex/VNI mượt, autosave không mất dữ liệu khi tắt app đột ngột.

---

## Phase 2: Calendar Thông minh, Task Engine & Phân loại Độ ưu tiên

**Mục tiêu:** Tích hợp Daily Notes + thông tin note trực tiếp lên Calendar; quản lý công việc 2 chiều với phân loại `!p1`/`!p2`/`!p3` và Carry-over.

- [ ] Module `parser.rs` & `index.rs`: parse toàn bộ Vault theo dòng vào `InMemoryIndex` (`DaySummary` + `TaskEntry`).
- [ ] **Calendar nâng cao:** Hiển thị số task còn lại theo màu ưu tiên cao nhất (`P1`/`P2`/`P3`), ký hiệu ghi chú `·¶` / hoàn thành `✓` trực tiếp trên từng ô ngày.
- [ ] **Thẻ tóm tắt ngày trên Calendar:** Hover/focus vào bất kỳ ô ngày nào để xem ngay số task, `P1/P2/P3`, số dòng ghi chú, số từ, `#tags` và trích dẫn đầu tiên.
- [ ] **Task Panel:** Nhóm theo độ ưu tiên, lọc nhanh (`Tất cả`, `P1`, `P2`, `P3`, `Ngày cũ`, `Đã xong`).
- [ ] **Phím tắt hoàn thành & ưu tiên:**
  - `Ctrl+Enter` trong Editor và `Space`/`Enter` trong Task Panel để hoàn thành/mở lại task.
  - `Alt+1` / `Alt+2` / `Alt+3` / `Alt+0` trong Editor (và `1/2/3/0` trong Task Panel) để đổi độ ưu tiên.
- [ ] **Carry-over (`Ctrl+Shift+C`):** Chuyển việc `- [ ]` từ ngày cũ sang hôm nay kèm `(↪ YYYY-MM-DD)` và đổi dòng cũ thành `- [>]`.
- [ ] Viết đầy đủ unit test Rust (`cargo test`) cho `parser.rs` và `tasks.rs`.

**Definition of Done (Phase 2):**
- Tick hoặc đổi ưu tiên trong Task Panel cập nhật chính xác dòng tương ứng trong file `.md` gốc.
- Rê chuột trên Calendar thấy đầy đủ trạng thái task và tóm tắt ghi chú của từng ngày.

---

## Phase 3: Keyboard-First Engine, Command Palette & Tìm kiếm

**Mục tiêu:** Toàn bộ luồng làm việc vận hành 100% bằng bàn phím, tìm kiếm tức thì trên toàn Vault.

- [ ] **Command Palette (`Ctrl+K`):** Tìm kiếm mờ lệnh, ngày và file `.md`, hỗ trợ phím mũi tên + `Enter` an toàn với IME tiếng Việt (`isComposing`).
- [ ] **Quick Capture (`Ctrl+Shift+N`):** Hộp thoại ghi chú nhanh / tạo task trực tiếp vào hôm nay; `Ctrl+Shift+T` chèn giờ `HH:mm`.
- [ ] **Full-text Search (`Ctrl+Shift+F`):** Streaming search trên ổ đĩa qua `search.rs`, nhảy thẳng tới file và dòng khớp.
- [ ] **File Watcher (`watcher.rs`):** Phát hiện chỉnh sửa từ bên ngoài (VS Code, Git) và đồng bộ lại UI + `InMemoryIndex` mà không làm giật con trỏ khi app tự lưu.
- [ ] **Bảng tra cứu phím tắt (`F1` / `Ctrl+/`):** Luôn hiển thị đầy đủ phím tắt đang hoạt động, `Esc` luôn trả focus về Editor.

**Definition of Done (Phase 3):**
- Có thể thực hiện trọn vẹn 1 ngày làm việc (mở app, ghi chú, tạo/hoàn thành/phân loại task, tìm lại ghi chú tuần trước, carry-over) không cần dùng chuột.
- Tìm kiếm trên tập thử nghiệm 1.000 file `.md` phản hồi `< 50 ms`.

---

## Phase 4: System Tray, Tối ưu RAM & Đóng gói Release

**Mục tiêu:** Đạt ngân sách bộ nhớ thấp và xuất bộ cài đặt hoàn chỉnh cho Windows.

- [ ] **System Tray & Global Hotkey (`Ctrl+Alt+N`):** Gọi cửa sổ hoặc Quick Capture ngay lập tức từ bất kỳ ứng dụng nào; tùy chọn đóng xuống tray.
- [ ] **Tối ưu Release Profile:** Bật `lto = true`, `opt-level = "s"`, `strip = true`, kiểm tra tree-shaking của bundle Svelte/CodeMirror.
- [ ] **Memory & Leak Audit:** Đo Working Set thực tế trên Windows với kịch bản mở/chuyển 30+ ngày liên tiếp, đảm bảo RAM idle `< 60 MB`.
- [ ] **Packaging:** Build thành công `.msi` và `.exe` (NSIS), kiểm thử cài đặt sạch trên máy Windows.

**Definition of Done (Phase 4):**
- Bộ cài `.exe`/`.msi` `< 10 MB`.
- RAM idle đo thực tế trên bản release `< 60 MB`.
- Cold start `< 500 ms`.
