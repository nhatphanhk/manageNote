# 04. Thiết kế Giao diện (UI/UX) & Hệ thống Phím tắt

## 1. Triết lý Giao diện: 2 Vùng (2-Pane) Tối giản

Để tối đa hóa diện tích đọc/viết ghi chú và giảm nhiễu thị giác, `manageNote` sử dụng bố cục **chỉ 2 vùng chính**:

1. **Vùng 1 — Trình soạn thảo Note (Chiếm ~70–75% chiều rộng, hoặc 100% khi ẩn Side Panel):** Không viền rườm rà, hỗ trợ bật/tắt chia đôi Xem trước Markdown (`Ctrl+M`).
2. **Vùng 2 — Side Panel duy nhất bên phải (`~340–372 px`, ẩn/hiện tức thì bằng `Ctrl+B` / `Ctrl+J`):**
   - **Khối trên — Calendar tích hợp Daily Notes & Thông tin Note:** Bỏ hoàn toàn danh sách Daily Notes dạng list dài. Mỗi ô ngày trên lịch đại diện trực tiếp cho `daily/YYYY/YYYY-MM-DD.md`, hiển thị sẵn số việc còn lại theo màu ưu tiên và ký hiệu ghi chú, kèm **Thẻ tóm tắt ngày** bên dưới khi chọn hoặc rê chuột qua từng ngày, cùng dải chip gọn cho `notes/` độc lập.
   - **Khối dưới — Task & Priority Panel:** Lọc nhanh theo độ ưu tiên (`P1`, `P2`, `P3`), việc tồn đọng ngày cũ và kích hoạt `Carry-over`.

---

## 2. Wireframe Giao diện

### 2.1. Màn hình chính (2-Pane Layout)

```text
+---------------------------------------------------------------------------------------------------+
| [manageNote] [◀] [Hôm nay] [▶]  daily/2026/2026-12-06.md    [Tìm lệnh Ctrl+K] [+ Ghi nhanh] [L&T] |
+--------------------------------------------------------------+------------------------------------+
| 2026-12-06 — Chủ nhật · Hôm nay  ● Đã lưu                    | ▾ Lịch Daily Notes · 12/2026       |
| [✓ Task Ctrl+Enter] [!P1|!P2|!P3|×0] [🕒 Giờ] [Xem trước]    |  T2  T3  T4  T5  T6  T7  CN        |
+--------------------------------------------------------------+      1   2   3   4   5  [6]  7     |
|                                                              |                  2·¶ 2·¶ 4·¶       |
| # 2026-12-06 — Chủ nhật                                      |  8   9  10  11  12  13  14         |
|                                                              | +--------------------------------+ |
| ## Trọng tâm hôm nay                                         | | 2026-12-06 · Hôm nay  4 việc   | |
| - [ ] Hoàn thiện tài liệu kiến trúc & phím tắt !p1 #docs     | | P1:2 P2:1  2 ghi chú · 58 từ   | |
| - [ ] Thử nghiệm giao diện 2 vùng tối ưu diện tích !p1 #ui   | | ↳ Daily note được tích hợp...  | |
| - [ ] Dọn dẹp cấu hình build release Cargo.toml !p2 #build   | +--------------------------------+ |
| - [x] Khởi tạo repo manageNote trên Git !p3 #setup           | Notes: [shortcuts-spec] [+ Mới]    |
|                                                              +------------------------------------+
| ## Ghi chú nhanh                                             | Công việc           [↪ Carry (2)]  |
| - 09:30 Daily note được tích hợp thẳng vào ô ngày Calendar.  | [Tất cả][P1][P2][P3][Ngày cũ][Xong]|
|                                                              | ƯU TIÊN CAO (P1)                   |
|                                                              | [ ] Hoàn thiện tài liệu... P1 Hôm  |
|                                                              | [ ] Viết bộ test parser... P1 12-05|
|                                                              | ƯU TIÊN TRUNG BÌNH (P2)            |
|                                                              | [ ] Dọn dẹp cấu hình...    P2 Hôm  |
+--------------------------------------------------------------+------------------------------------+
| Ln 8, Col 42   Tasks: 1/5 xong   2-Pane · RAM ~40 MB         | Ctrl+Enter Xong | Alt+1/2/3 Ưu tiên|
+---------------------------------------------------------------------------------------------------+
```

### 2.2. Hiển thị thông tin Note trực tiếp trên Calendar
- **Trên từng ô ngày:**
  - Nền nổi (`card`) nếu ngày đó đã có file `.md`; viền nhấn nếu là **Hôm nay**; nền màu chính (`primary`) nếu đang mở.
  - Dòng dưới số ngày hiển thị trực tiếp trạng thái:
    - **`N` (màu Đỏ / Vàng / Xanh):** Có `N` công việc chưa xong; màu theo mức ưu tiên cao nhất còn tồn (`P1` đỏ, `P2` vàng, `P3`/thường xanh).
    - **`·¶`:** Ngày đó có nội dung ghi chú văn bản (ngoài task).
    - **`✓` (Xanh lá):** Tất cả công việc trong ngày đã hoàn thành hết.
    - **`¶N`:** Ngày chỉ có ghi chú văn bản (`N` dòng), không có task.
- **Thẻ tóm tắt dưới lịch (`Day Summary Card`):**
  - Rê chuột hoặc focus vào bất kỳ ô ngày nào sẽ **xem trước tức thì** thông tin ngày đó mà chưa cần mở file: `ngày`, `chưa xong / đã xong`, đếm `P1 / P2 / P3`, số dòng ghi chú, số từ, `#tags` và dòng trích dẫn đầu tiên. Rời chuột sẽ tự quay về tóm tắt của ngày đang mở.

### 2.3. Command Palette (`Ctrl+K`) & Quick Capture (`Ctrl+Shift+N`)

```text
+----------------------------------------------------+
| >_  Gõ lệnh, tên note hoặc ngày (vd: 12-05, p1)... |
+----------------------------------------------------+
| > Về Daily Note hôm nay (2026-12-06)      Ctrl+T   |
|   Hoàn thành / Mở lại task tại con trỏ    Ctrl+Ent |
|   Chuyển tiếp việc chưa xong (Carry-over) Ctrl+Sh+C|
|   Mở file: daily/2026/2026-12-05.md       Vault    |
+----------------------------------------------------+
```

---

## 3. Ma trận Phím tắt Chuẩn hóa (Keyboard-First)

> [!TIP]
> Trên macOS, thay `Ctrl` bằng `Cmd` (`⌘`) và `Alt` bằng `Option` (`⌥`). Trong ứng dụng desktop Tauri v2, phím tắt được đăng ký trực tiếp ở tầng ứng dụng nên không bị xung đột bởi phím tắt trình duyệt (như `Ctrl+T` mở tab mới).

### 3.1. Phím tắt Thao tác Ghi chú (Notes)

| Phím tắt (Windows) | Hành động | Ngữ cảnh |
| :--- | :--- | :--- |
| `Ctrl + T` | Mở / Tạo **Daily Note hôm nay** | Toàn cục trong app |
| `Alt + Left` / `Alt + Right` | Chuyển tới **Ngày trước** / **Ngày sau** | Toàn cục trong app |
| `Ctrl + G` | Mở hộp thoại **Nhảy tới ngày bất kỳ** | Toàn cục trong app |
| `Ctrl + N` | Tạo **Ghi chú độc lập mới** (`notes/*.md`) | Toàn cục trong app |
| `Ctrl + Shift + N` | Mở hộp thoại **Ghi chú nhanh (Quick Capture)** chèn vào hôm nay | Toàn cục trong app |
| `Ctrl + Alt + N` | **Global Hotkey:** Đưa `manageNote` lên trên cùng & mở Quick Capture | Hệ điều hành (Global) |
| `Ctrl + Shift + T` | Chèn nhanh **giờ hiện tại (`HH:mm `)** tại con trỏ | Trong Editor |
| `Ctrl + M` | Bật / Tắt chế độ **Xem trước Markdown** | Toàn cục trong app |
| `Ctrl + S` | Lưu ngay lập tức (bỏ qua debounce 350ms) | Trong Editor |
| `Ctrl + E` | Đưa con trỏ quay ngay về **Editor** | Toàn cục trong app |

### 3.2. Phím tắt Quản lý Task & Hoàn thành nhanh

| Phím tắt (Windows) | Hành động | Ngữ cảnh |
| :--- | :--- | :--- |
| `Ctrl + Enter` | **Đánh dấu hoàn thành / Mở lại task** tại dòng con trỏ (`- [ ]` ↔ `- [x]`); nếu là dòng thường thì biến thành `- [ ]` | Trong Editor |
| `Ctrl + Shift + X` | Bật / Bỏ định dạng task (`- [ ] `) trên dòng hiện tại | Trong Editor |
| `Space` hoặc `Enter` | **Đánh dấu hoàn thành / Mở lại task** đang được chọn | Trong Task Panel |
| `Alt + Up` / `Alt + Down` | Di chuyển dòng / task hiện tại lên hoặc xuống 1 dòng | Trong Editor |
| `Ctrl + Shift + C` | Thực hiện **Carry-over** công việc tồn đọng sang hôm nay | Toàn cục trong app |

### 3.3. Phím tắt Phân loại Độ ưu tiên

| Phím tắt (Windows) | Hành động | Ngữ cảnh |
| :--- | :--- | :--- |
| `Alt + 1` | Gắn độ ưu tiên **Cao (`!p1`)** cho dòng hiện tại | Trong Editor |
| `Alt + 2` | Gắn độ ưu tiên **Trung bình (`!p2`)** cho dòng hiện tại | Trong Editor |
| `Alt + 3` | Gắn độ ưu tiên **Thấp (`!p3`)** cho dòng hiện tại | Trong Editor |
| `Alt + 0` | **Xóa độ ưu tiên** khỏi dòng hiện tại | Trong Editor |
| `1` / `2` / `3` / `0` | Đổi nhanh độ ưu tiên (`!p1`/`!p2`/`!p3`/xóa) của task đang focus | Trong Task Panel |

### 3.4. Phím tắt Điều hướng Giao diện & Tìm kiếm

| Phím tắt (Windows) | Hành động | Ngữ cảnh |
| :--- | :--- | :--- |
| `Ctrl + K` | Mở **Command Palette** (tìm lệnh, ngày, note) | Toàn cục trong app |
| `Ctrl + Shift + F` | Mở **Tìm kiếm toàn Vault** (Full-text search) | Toàn cục trong app |
| `Ctrl + B` hoặc `Ctrl + J` | Ẩn / Hiện **Side Panel** (Lịch & Tasks) để phóng rộng Note 100% | Toàn cục trong app |
| `F1` hoặc `Ctrl + /` | Mở **Bảng tra cứu phím tắt** | Toàn cục trong app |
| `Esc` | Đóng hộp thoại/modal đang mở và **trả focus về Editor** | Toàn cục trong app |

---

## 4. Quy tắc Focus & Tương thích Bộ gõ Tiếng Việt (IME)

1. **Focus Return Rule:** Mọi modal sử dụng phần tử native `<dialog>` mở bằng `showModal()`. Khi nhấn `Esc` hoặc hoàn thành tác vụ trong Command Palette / Quick Capture, focus luôn tự động trả về trình soạn thảo.
2. **IME-Safe Enter (Telex/VNI):** Các ô nhập liệu có hành động `Enter` (Command Palette, Quick Capture, Tạo note mới, Tìm kiếm) **bắt buộc** kiểm tra `if (event.isComposing || event.keyCode === 229) return;` trước khi submit để tránh gửi nhầm từ chưa bỏ dấu xong.
3. **Scroll Containment:** Các modal dùng `overscroll-behavior: contain` để thao tác cuộn trong danh sách kết quả không làm trôi vùng soạn thảo bên dưới.
