# manageNote

Ứng dụng desktop ghi chú cá nhân và quản lý công việc **local-first**, tập trung vào **lưu trữ theo ngày bằng Markdown (`.md`)**, **ưu tiên thao tác bàn phím (keyboard-first)**, **giao diện 2 vùng tối giản** và **tiêu thụ bộ nhớ thấp**.

## Mục tiêu cốt lõi

- **Ghi chú & Lưu trữ theo ngày:** Mỗi ngày tương ứng một file `daily/YYYY/YYYY-MM-DD.md` thuần văn bản, dễ đọc, dễ sao lưu bằng Git/Cloud và mở được bằng mọi trình soạn thảo.
- **Quản lý công việc gắn liền Daily Note:** Task nằm trực tiếp trong file `.md`, hỗ trợ phân loại độ ưu tiên (`!p1`, `!p2`, `!p3`), tổng hợp công việc tồn đọng và chuyển tiếp có kiểm soát (*carry-over*) sang ngày hôm nay.
- **Ưu tiên phím tắt:** Toàn bộ luồng chính (mở hôm nay, tạo ghi chú nhanh, đánh dấu hoàn thành task, gắn độ ưu tiên, bật/tắt panel, mở Command Palette) thực hiện trọn vẹn không cần chạm chuột.
- **Giao diện 2 vùng đơn giản:** Tối đa hóa diện tích viết ghi chú; tích hợp điều hướng Daily Notes và thông tin tóm tắt từng ngày trực tiếp trên Calendar.
- **Bộ nhớ ít:** Xây dựng trên **Tauri v2 (Rust + WebView2)** + **Svelte 5 + CodeMirror 6**, không dùng Electron hay database nặng nề, hướng tới `< 50–60 MB` RAM khi chạy nền/idle.

## Tech Stack đề xuất

| Thành phần | Công nghệ | Lý do lựa chọn |
| :--- | :--- | :--- |
| Desktop Runtime | **Tauri v2** (Rust) | Tận dụng WebView2 có sẵn trên Windows 10/11, bộ cài `< 10 MB`, RAM thấp hơn Electron đáng kể. |
| Frontend UI | **Svelte 5 + TypeScript** | Biên dịch trực tiếp sang DOM thuần, không Virtual DOM, overhead JS cực nhỏ. |
| Markdown Editor | **CodeMirror 6** (minimal setup) | Xử lý tốt IME tiếng Việt, phím tắt theo dòng, Undo/Redo nhẹ hơn Monaco/ProseMirror. |
| Dữ liệu & Lưu trữ | **Local `.md` Vault** | Toàn bộ dữ liệu là file `.md` thuần; Rust chỉ giữ index metadata gọn nhẹ trên RAM. |

## Bộ tài liệu phát triển (`docs/`)

| STT | Tài liệu | Nội dung chính |
| :---: | :--- | :--- |
| 01 | [Yêu cầu sản phẩm (PRD)](./docs/01-product-requirements.md) | Mục tiêu, phạm vi MVP, non-goals, yêu cầu chức năng và ngân sách hiệu năng/RAM. |
| 02 | [Kiến trúc & Ngân sách bộ nhớ](./docs/02-architecture-and-memory-budget.md) | Sơ đồ kiến trúc Tauri v2, luồng dữ liệu, chiến lược tối ưu RAM và atomic file write. |
| 03 | [Định dạng dữ liệu & Lưu trữ](./docs/03-data-format-and-storage.md) | Cấu trúc Vault `.md`, YAML frontmatter, ngữ pháp Task/Priority và cơ chế Carry-over. |
| 04 | [Thiết kế UI/UX & Phím tắt](./docs/04-ui-ux-and-shortcuts.md) | Wireframe giao diện 2 vùng, thông tin trên Calendar, quy tắc focus và bảng phím tắt chuẩn. |
| 05 | [Đặc tả Module & Tauri IPC](./docs/05-api-and-module-spec.md) | Cấu trúc thư mục mã nguồn, module Rust, danh sách `invoke` commands, events và types. |
| 06 | [Hướng dẫn Cài đặt & Build](./docs/06-development-and-build-guide.md) | Cài đặt môi trường Windows, khởi tạo dự án, cấu hình release tối ưu và đóng gói `.msi`/`.exe`. |
| 07 | [Lộ trình & MVP Checklist](./docs/07-roadmap-and-mvp-checklist.md) | Kế hoạch triển khai 4 Phase và tiêu chí nghiệm thu (Definition of Done) từng giai đoạn. |

## Phát triển

Yêu cầu: Node.js ≥ 20, Rust (`rustup`), Microsoft C++ Build Tools, WebView2 — xem [docs/06](./docs/06-development-and-build-guide.md).

```powershell
npm install
npm run tauri dev        # chạy app desktop (Rust core + WebView2)
npm run dev              # chỉ chạy UI trên trình duyệt với mock backend (localStorage)
npm run check            # svelte-check (TypeScript)
npm test                 # unit test frontend (vitest)
cd src-tauri; cargo test # unit test Rust: parser, tasks, vault, index, search, config
npm run tauri build      # đóng gói .msi / .exe (NSIS)
```

Vault mặc định: `~/Documents/manageNote` (đổi trong Cài đặt `Ctrl+,`; đường dẫn được ghi nhớ ở thư mục config của app).

### Cấu trúc mã nguồn

| Đường dẫn | Vai trò |
| :--- | :--- |
| `src-tauri/src/parser.rs` | Parse task / `!p1..3` / `@due` / `#tag`, thống kê `DaySummary`, chuẩn hóa tìm kiếm không dấu |
| `src-tauri/src/vault.rs` | Đường dẫn Vault, chống path traversal, template, atomic write (`.tmp` → `rename`) |
| `src-tauri/src/index.rs` | `VaultIndex` trên RAM (chỉ metadata + task, không giữ nội dung file) |
| `src-tauri/src/tasks.rs` | Sửa đúng 1 dòng (toggle, priority), chèn theo mục, Carry-over |
| `src-tauri/src/search.rs` | Full-text search streaming trên ổ đĩa |
| `src-tauri/src/watcher.rs` | File watcher có debounce, bỏ qua lần ghi của chính app (so hash) |
| `src-tauri/src/tray.rs` | System tray, Global Hotkey `Ctrl+Alt+N` |
| `src-tauri/src/lib.rs` | `AppState` + toàn bộ Tauri commands |
| `src/lib/editor.ts` | CodeMirror 6 tối giản (1 `EditorView`), keymap task/ưu tiên, decorations |
| `src/lib/stores/appState.svelte.ts` | Trạng thái (Svelte 5 runes), autosave debounce, đồng bộ Editor ↔ Task Panel |
| `src/lib/taskSyntax.ts` | Bản TypeScript của cú pháp task (dùng cho Editor và mock backend) |
| `src/components/` | 2-Pane UI: Editor, Calendar, Task Panel, Command Palette, Quick Capture, Search… |

## Giấy phép

Phát hành theo giấy phép [MIT](./LICENSE).
