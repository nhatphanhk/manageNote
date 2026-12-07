# 06. Hướng dẫn Cài đặt Môi trường, Phát triển & Đóng gói (Build Guide)

## 1. Yêu cầu Môi trường trên Windows

Trước khi khởi tạo và biên dịch ứng dụng **Tauri v2**, máy phát triển Windows 10/11 cần có:

1. **Node.js (LTS >= 20) & npm:** Dùng để build Frontend (`Svelte 5 + Vite + CodeMirror 6`).
2. **Microsoft C++ Build Tools (Desktop development with C++):**
   - Tải *Visual Studio Build Tools* và chọn workload **Desktop development with C++** (bao gồm MSVC v143 + Windows 10/11 SDK).
3. **Rust Toolchain (`rustup`, `rustc`, `cargo`):**
   - Cài qua `winget` hoặc trình cài đặt chính thức từ `rustup.rs`:
     ```powershell
     winget install Rustlang.Rustup
     ```
   - Khởi động lại terminal và kiểm tra:
     ```powershell
     rustc --version
     cargo --version
     ```
4. **WebView2 Runtime:** Đã được cài sẵn trên Windows 11 (và hầu hết Windows 10). Nếu thiếu, cài *Evergreen Standalone Installer* từ Microsoft.

---

## 2. Khởi tạo Dự án Tauri v2 Tối giản

### 2.1. Tạo khung ứng dụng (Svelte + TypeScript)
Chạy trong thư mục gốc dự án hoặc thư mục tạm rồi gộp vào `d:\project\manageNote`:

```powershell
npm create tauri-app@latest . -- --template svelte-ts --manager npm
npm install
```

### 2.2. Cài đặt Dependencies tối thiểu
**Frontend (`package.json`):** Chỉ cài các gói cốt lõi của CodeMirror 6 để giữ bundle JS nhỏ:
```powershell
npm install @codemirror/state @codemirror/view @codemirror/commands @codemirror/lang-markdown
```

**Backend (`src-tauri/Cargo.toml`):** Các crate nhẹ, không phụ thuộc nặng:
```toml
[dependencies]
tauri = { version = "2", features = ["tray-icon"] }
tauri-plugin-global-shortcut = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
toml = "0.8"
chrono = { version = "0.4", default-features = false, features = ["clock", "std"] }
walkdir = "2"
notify = { version = "7", default-features = false, features = ["macos_kqueue"] }
regex = { version = "1", default-features = false, features = ["std", "unicode-perl"] }
```

> [!IMPORTANT]
> **Những thứ nên tránh** để giữ RAM `< 60 MB` và binary `< 10 MB`:
> - Không cài `rusqlite` / `sqlx` (vì dữ liệu đã lưu trực tiếp bằng `.md` + in-memory index).
> - Không cài `@codemirror/theme-*` hay `codemirror` meta-package (chỉ import đúng 4 gói liệt kê ở trên).
> - Không cài thư viện UI/icon nặng (MUI, Lucide full bundle không tree-shake).

---

## 3. Cấu hình Tối ưu Dung lượng & Bộ nhớ

### 3.1. Profile Release trong `src-tauri/Cargo.toml`
Thêm khối cấu hình release sau để giảm kích thước binary và mức tiêu thụ RAM của phần Rust:

```toml
[profile.release]
panic = "abort"       # Bỏ unwind tables, giảm kích thước binary
codegen-units = 1     # Tối ưu toàn cục tốt hơn
lto = true            # Link-Time Optimization
opt-level = "s"       # Tối ưu kích thước & cache locality
strip = true          # Xóa debug symbols khỏi file .exe
```

### 3.2. Cấu hình `src-tauri/tauri.conf.json`
- Thiết lập **1 cửa sổ duy nhất** (`label: "main"`), kích thước tối thiểu gọn gàng (`minWidth: 720, minHeight: 520`), bật `devtools: false` ở bản release.
- Chỉ cấp quyền tối thiểu trong `src-tauri/capabilities/default.json` (tập trung vào `core:default`, `global-shortcut:allow-register`, `core:tray:default`); toàn bộ đọc/ghi file `.md` đi qua Rust commands kiểm soát path thay vì mở quyền `fs` rộng cho JS.

### 3.3. Cấu hình Vite (`vite.config.ts`)
- Bật minify `esbuild`, tắt sourcemap ở bản production (`build.sourcemap = false`) và đặt `build.target = "esnext"` (vì WebView2 trên Windows là Chromium hiện đại).

---

## 4. Quy trình Phát triển & Kiểm thử

### 4.1. Chạy môi trường Development
```powershell
npm run tauri dev
```

### 4.2. Kiểm thử Tự động
- **Backend Rust (Unit & Integration Tests):**
  Kiểm tra parser task/priority (`!p1`, `!p2`, `!p3`), trích xuất `DaySummary` cho Calendar, atomic write và logic Carry-over:
  ```powershell
  cd src-tauri; cargo test
  ```
- **Frontend (Typecheck & Build):**
  ```powershell
  npm run check
  npm run build
  ```

### 4.3. Đo kiểm Bộ nhớ (Memory Benchmark Checklist)
Sau khi build bản release (`npm run tauri build`), chạy trực tiếp file `.exe` release (không đo trên bản `dev` vì bản `dev` mang theo Vite HMR & debug symbols):
1. Mở **Windows Task Manager** -> tab **Details** (hoặc dùng PowerShell đo `WorkingSet64` / `PrivateMemorySize64` của cả `manageNote.exe` và các tiến trình con `msedgewebview2.exe` thuộc cây tiến trình đó):
   ```powershell
   Get-Process manageNote, msedgewebview2 -ErrorAction SilentlyContinue |
     Select-Object Name, Id, @{N='WS_MB';E={[math]::Round($_.WorkingSet64/1MB,1)}}, @{N='Private_MB';E={[math]::Round($_.PrivateMemorySize64/1MB,1)}}
   ```
2. Kiểm tra 3 kịch bản:
   - **Idle sau khi mở 30 giây:** Tổng `< 60 MB`.
   - **Chuyển liên tiếp qua 30 ngày trên Calendar + gõ note:** Tổng `< 85 MB` và không tăng tuyến tính (không memory leak).
   - **Thu nhỏ xuống System Tray (nếu ẩn WebView hoặc idle):** Giảm xuống mức tối thiểu.

---

## 5. Đóng gói & Phát hành (Release Build)

Chạy lệnh sau để tạo bộ cài đặt Windows (`.msi` và NSIS `.exe`):

```powershell
npm run tauri build
```

Sản phẩm sau khi build nằm tại:
- `src-tauri\target\release\manage-note.exe` (file chạy độc lập)
- `src-tauri\target\release\bundle\nsis\manageNote_x.x.x_x64-setup.exe`
- `src-tauri\target\release\bundle\msi\manageNote_x.x.x_x64_en-US.msi`
