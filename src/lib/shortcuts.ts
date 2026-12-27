// Chuẩn hóa tổ hợp phím + IME-safe helper + bảng tra cứu phím tắt.

/** true khi bộ gõ (Telex/VNI) đang ghép dấu: không được submit/chọn. */
export function isComposing(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

const CODE_NAMES: Record<string, string> = { Slash: "/", Backslash: "\\", Comma: ",", Period: ".", Space: "Space", Minus: "-", Equal: "=" };

/** "Ctrl+Shift+N", "Alt+ArrowLeft", "F1"... (dựa trên e.code để không phụ thuộc bố cục bàn phím). */
export function comboFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  let key: string;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^Numpad\d$/.test(e.code)) key = e.code.slice(6);
  else key = CODE_NAMES[e.code] ?? e.key;
  parts.push(key);
  return parts.join("+");
}

export interface ShortcutGroup {
  title: string;
  items: [keys: string, label: string][];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Soạn thảo & Ghi chú",
    items: [
      ["Ctrl+B", "In đậm (trong vùng viết)"],
      ["Ctrl+I", "In nghiêng (trong vùng viết)"],
      ["/", "Mở danh sách chèn nhanh ở đầu dòng trống"],
      ["Ctrl+Shift+N", "Ghi nhanh (mặc định vào hôm nay, Alt+D đổi nơi lưu)"],
      ["Ctrl+Alt+N", "Global: gọi app & Ghi nhanh"],
      ["Ctrl+T", "Mở / tạo Daily Note hôm nay"],
      ["Alt+← / Alt+→", "Ngày trước / Ngày sau"],
      ["Ctrl+G", "Nhảy tới ngày bất kỳ"],
      ["Ctrl+N", "Tạo ghi chú độc lập (notes/)"],
      ["Ctrl+Shift+T", "Chèn giờ hiện tại HH:mm"],
      ["Ctrl+M", "Chuyển chế độ Trực quan / Markdown gốc"],
      ["Ctrl+S", "Lưu ngay"],
      ["Ctrl+E", "Đưa con trỏ về vùng viết"],
    ],
  },
  {
    title: "Task & Ưu tiên",
    items: [
      ["Ctrl+Enter", "Hoàn thành / mở lại task (dòng thường → task)"],
      ["Ctrl+Shift+X", "Bật / bỏ định dạng task"],
      ["Alt+↑ / Alt+↓", "Di chuyển dòng lên / xuống"],
      ["Alt+1 / 2 / 3", "Gắn !p1 / !p2 / !p3"],
      ["Alt+0", "Xóa độ ưu tiên"],
      ["Ctrl+Shift+C", "Lên lịch hôm nay cho việc từ ngày cũ"],
      ["Space / Enter", "Bảng công việc: hoàn thành / mở lại"],
      ["1 / 2 / 3 / 0", "Bảng công việc: đổi độ ưu tiên"],
      ["Shift+Enter / O", "Bảng công việc: mở file tại dòng task"],
      ["↑ / ↓", "Bảng công việc: di chuyển giữa các task"],
    ],
  },
  {
    title: "Điều hướng & Tìm kiếm",
    items: [
      ["Ctrl+K", "Command Palette (lệnh, ngày, file)"],
      ["Ctrl+Shift+F", "Tìm kiếm toàn Vault"],
      ["Ctrl+J", "Ẩn / hiện bảng công việc"],
      ["Ctrl+Shift+L", "Đưa focus tới bảng công việc"],
      ["F1 / Ctrl+/", "Bảng tra cứu phím tắt"],
      ["Esc", "Đóng hộp thoại hoặc danh sách chèn, trả focus về vùng viết"],
      ["← → ↑ ↓ (trên lịch)", "Di chuyển giữa các ngày, Enter để mở"],
    ],
  },
];
