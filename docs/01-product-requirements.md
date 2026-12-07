# 01. Tài liệu Yêu cầu Sản phẩm (PRD) — `manageNote`

## 1. Bối cảnh & Tầm nhìn

Nhiều ứng dụng ghi chú và quản lý công việc hiện đại (Notion, Obsidian kèm nhiều plugin, Electron-based apps) thường gặp hai vấn đề lớn khi sử dụng hằng ngày:
1. **Tiêu thụ bộ nhớ cao (150–400+ MB RAM)** và khởi động chậm.
2. **Giao diện nhiều thành phần gây phân tâm** (nhiều thanh điều hướng, bảng thuộc tính phức tạp), buộc phải dùng chuột liên tục.

**manageNote** giải quyết bài toán trên bằng một desktop app **gọn nhẹ, tốc độ phản hồi tức thì**, coi **ghi chú theo ngày (Daily Note)** làm trung tâm, gắn chặt **quản lý công việc theo độ ưu tiên** ngay trong file Markdown cục bộ, và vận hành mượt mà hoàn toàn qua **bàn phím**.

---

## 2. Chân dung người dùng mục tiêu

- Người dùng cá nhân (developer, knowledge worker) làm việc chủ yếu trên máy tính Windows (mở rộng đa nền tảng qua Tauri).
- Có thói quen ghi chú nhanh trong ngày, theo dõi công việc hằng ngày, thích dữ liệu thuộc toàn quyền sở hữu dưới dạng file `.md`.
- Ưu tiên thao tác phím tắt (`Ctrl+Enter`, `Ctrl+K`, `Alt+1/2/3`, `Ctrl+Shift+N`) hơn việc click chuột qua nhiều menu.

---

## 3. Phạm vi & Non-Goals (Những gì cố tình KHÔNG làm ở v1)

Để giữ giao diện đơn giản và mức tiêu thụ RAM thấp, v1.0 **không** triển khai:
- ❌ Đồng bộ đám mây tự build server, tài khoản đăng nhập hoặc cộng tác thời gian thực (người dùng tự đồng bộ thư mục Vault qua Git/OneDrive/Syncthing nếu muốn).
- ❌ Trình soạn thảo block phức tạp kiểu Notion (database quan hệ, nhúng biểu đồ nặng, canvas vô hạn).
- ❌ Hệ thống plugin JavaScript/WASM của bên thứ ba.
- ❌ Cơ sở dữ liệu ngoài như SQLite/PostgreSQL (nguồn chân lý duy nhất là file `.md` trên ổ đĩa).

---

## 4. Yêu cầu chức năng (Functional Requirements)

### FR-01: Ghi chú theo ngày (Daily Notes) & Ghi chú độc lập
- **FR-01.1:** Tự động mở hoặc tạo mới Daily Note của ngày hiện tại (`daily/YYYY/YYYY-MM-DD.md`) dựa trên template mặc định khi khởi động app.
- **FR-01.2:** Chuyển đổi nhanh giữa các ngày (`Hôm nay`, `Ngày trước`, `Ngày sau`, `Nhảy tới ngày bất kỳ`) bằng phím tắt hoặc click trực tiếp trên Calendar.
- **FR-01.3:** Hỗ trợ **Ghi chú độc lập (`notes/*.md`)** cho các nội dung không gắn theo ngày (tài liệu tham chiếu, danh sách ý tưởng dài hạn), hiển thị gọn dạng strip trong Side Panel hoặc mở qua Command Palette.
- **FR-01.4:** **Ghi chú nhanh (Quick Capture):** Mở hộp thoại nhập nhanh 1 dòng (từ trong app hoặc qua Global Hotkey) để chèn thẳng ghi chú có kèm timestamp `HH:mm` hoặc tạo task mới vào Daily Note hôm nay mà không làm mất vị trí làm việc hiện tại.

### FR-02: Lịch tích hợp thông tin Note (Calendar-First Daily Overview)
- **FR-02.1:** Bỏ hoàn toàn danh sách Daily Notes dạng list dài; tích hợp việc điều hướng Daily Notes trực tiếp vào **Calendar** trong Side Panel.
- **FR-02.2:** Mỗi ô ngày trên Calendar hiển thị trực quan trạng thái của ngày đó:
  - Số công việc chưa hoàn thành, tô màu theo **mức ưu tiên cao nhất** còn tồn (`P1` đỏ, `P2` vàng, `P3` xanh).
  - Ký hiệu đã hoàn thành hết (`✓`) hoặc có ghi chú văn bản (`·¶`).
- **FR-02.3:** Khi chọn hoặc rê chuột/focus vào bất kỳ ô ngày nào trên Calendar, hiển thị **Thẻ tóm tắt ngày** ngay dưới lịch gồm: tổng task (`chưa xong / đã xong`), số lượng `P1/P2/P3`, số dòng ghi chú, số từ, danh sách `#tag` và dòng trích dẫn đầu tiên của ghi chú ngày đó.

### FR-03: Quản lý công việc (Daily-First Task Management)
- **FR-03.1:** Nhận diện công việc chuẩn Markdown checkbox `- [ ]` (chưa xong), `- [x]` (hoàn thành), `- [>]` (đã chuyển tiếp sang ngày mới).
- **FR-03.2:** **Phân loại độ ưu tiên:** Hỗ trợ 4 mức trực tiếp bằng cú pháp văn bản và phím tắt nhanh:
  - `!p1` — **Cao (High)**
  - `!p2` — **Trung bình (Medium)**
  - `!p3` — **Thấp (Low)**
  - Không gắn — **Thường (None)**
- **FR-03.3:** Hỗ trợ metadata gọn trong dòng task: hạn hoàn thành `@YYYY-MM-DD`, nhãn `#tag`, và dòng chú thích con thụt lề ngay bên dưới task (`  - Ghi chú chi tiết...`).
- **FR-03.4:** **Task Panel tổng hợp:** Quét toàn bộ Vault `.md`, tự động nhóm theo độ ưu tiên (`P1` -> `P2` -> `P3` -> `Thường`) và cung cấp bộ lọc nhanh: `Tất cả (chưa xong)`, `P1`, `P2`, `P3`, `Ngày cũ (tồn đọng)`, `Đã xong`.
- **FR-03.5:** **Đồng bộ 2 chiều theo dòng:** Đánh dấu hoàn thành hoặc đổi độ ưu tiên từ Task Panel phải cập nhật chính xác dòng tương ứng trong file `.md` gốc; ngược lại khi gõ trong Editor, Task Panel và Calendar cập nhật tức thì.

### FR-04: Chuyển tiếp công việc (Carry-over)
- **FR-04.1:** Thu thập các task chưa hoàn thành (`- [ ]`) từ các Daily Note trước ngày hôm nay.
- **FR-04.2:** Khi người dùng kích hoạt Carry-over (nút bấm hoặc phím tắt `Ctrl+Shift+C`), ứng dụng chuyển task sang Daily Note hôm nay kèm dấu vết ngày gốc `(↪ YYYY-MM-DD)` và đổi trạng thái ở ngày cũ thành `- [>]` để **không làm mất lịch sử** và tránh đếm trùng.

### FR-05: Ưu tiên bàn phím & Tìm kiếm
- **FR-05.1:** Command Palette (`Ctrl+K`) tìm kiếm mờ (fuzzy search) mọi lệnh, ngày, và file `.md` trong Vault.
- **FR-05.2:** Full-text search (`Ctrl+Shift+F`) tìm nội dung xuyên suốt tất cả file `.md` trong Vault.
- **FR-05.3:** Tương thích **IME gõ tiếng Việt (Telex/VNI)**: Không kích hoạt hành động submit/chọn nhầm khi đang gõ dấu (`isComposing`).

### FR-06: Lưu trữ an toàn & Tích hợp hệ thống
- **FR-06.1:** Tự động lưu (autosave) có debounce (`300–400 ms`) bằng kỹ thuật atomic write.
- **FR-06.2:** Theo dõi thay đổi file từ bên ngoài (File Watcher) để đồng bộ khi người dùng sửa `.md` bằng VS Code hoặc đồng bộ Git.
- **FR-06.3:** Tùy chọn thu nhỏ xuống System Tray và bật bằng Global Hotkey để giảm thiểu tài nguyên khi không thao tác trực tiếp.

---

## 5. Yêu cầu phi chức năng & Ngân sách hiệu năng

| Chỉ số | Mục tiêu bắt buộc (Target) | Ngưỡng cảnh báo (Max) |
| :--- | :--- | :--- |
| **RAM khi chạy nền / idle (Windows Working Set)** | `35 – 50 MB` | `< 60 MB` |
| **RAM khi đang soạn thảo & tìm kiếm** | `50 – 70 MB` | `< 85 MB` |
| **Thời gian khởi động nguội (Cold Start)** | `< 400 ms` | `< 600 ms` |
| **Thời gian chuyển ngày / mở note** | `< 15 ms` | `< 30 ms` |
| **Thời gian tìm kiếm toàn Vault (1.000 file `.md`)** | `< 40 ms` | `< 100 ms` |
| **Dung lượng bộ cài đặt (`.msi` / `.exe`)** | `4 – 7 MB` | `< 10 MB` |
| **An toàn dữ liệu** | 0% mất/hỏng file `.md` khi crash | Atomic write + `.tmp` |
