// Danh sách lệnh dùng chung cho Command Palette và bộ định tuyến phím tắt toàn cục.
import {
  carryOver, flushSave, focusEditor, focusTaskPanel, getEditor, goToday, openModal, setTaskFilter, shiftDay,
  toggleCalendar, togglePreview, toggleSidePanel,
} from "./stores/appState.svelte";

export interface Command {
  id: string;
  label: string;
  /** Phím hiển thị */
  keys?: string;
  /** Tổ hợp kích hoạt toàn cục (theo comboFromEvent) */
  combos?: string[];
  run: () => unknown;
}

export const COMMANDS: Command[] = [
  { id: "today", label: "Về Daily Note hôm nay", keys: "Ctrl+T", combos: ["Ctrl+T"], run: goToday },
  { id: "prev-day", label: "Ngày trước", keys: "Alt+←", combos: ["Alt+ArrowLeft"], run: () => shiftDay(-1) },
  { id: "next-day", label: "Ngày sau", keys: "Alt+→", combos: ["Alt+ArrowRight"], run: () => shiftDay(1) },
  { id: "jump", label: "Nhảy tới ngày…", keys: "Ctrl+G", combos: ["Ctrl+G"], run: () => openModal("jump") },
  { id: "new-note", label: "Tạo ghi chú độc lập mới", keys: "Ctrl+N", combos: ["Ctrl+N"], run: () => openModal("newNote") },
  { id: "capture", label: "Ghi chú nhanh (Quick Capture)", keys: "Ctrl+Shift+N", combos: ["Ctrl+Shift+N"], run: () => openModal("capture") },
  { id: "carry", label: "Chuyển tiếp việc chưa xong (Carry-over)", keys: "Ctrl+Shift+C", combos: ["Ctrl+Shift+C"], run: carryOver },
  { id: "toggle-task", label: "Hoàn thành / Mở lại task tại con trỏ", keys: "Ctrl+Enter", run: () => getEditor()?.toggleTask() },
  { id: "search", label: "Tìm kiếm toàn Vault", keys: "Ctrl+Shift+F", combos: ["Ctrl+Shift+F"], run: () => openModal("search") },
  { id: "palette", label: "Command Palette", keys: "Ctrl+K", combos: ["Ctrl+K"], run: () => openModal("palette") },
  { id: "side", label: "Ẩn / hiện Side Panel", keys: "Ctrl+B", combos: ["Ctrl+B", "Ctrl+J"], run: toggleSidePanel },
  { id: "calendar", label: "Thu gọn / mở rộng Lịch", run: toggleCalendar },
  { id: "preview", label: "Bật / tắt Xem trước Markdown", keys: "Ctrl+M", combos: ["Ctrl+M"], run: togglePreview },
  { id: "save", label: "Lưu ngay", keys: "Ctrl+S", combos: ["Ctrl+S"], run: flushSave },
  { id: "focus-editor", label: "Đưa con trỏ về Editor", keys: "Ctrl+E", combos: ["Ctrl+E"], run: focusEditor },
  { id: "focus-tasks", label: "Đưa focus tới Task Panel", keys: "Ctrl+Shift+L", combos: ["Ctrl+Shift+L"], run: focusTaskPanel },
  { id: "filter-all", label: "Task: Tất cả (chưa xong)", run: () => setTaskFilter("all") },
  { id: "filter-p1", label: "Task: lọc P1 (cao)", run: () => setTaskFilter("p1") },
  { id: "filter-p2", label: "Task: lọc P2 (trung bình)", run: () => setTaskFilter("p2") },
  { id: "filter-p3", label: "Task: lọc P3 (thấp)", run: () => setTaskFilter("p3") },
  { id: "filter-old", label: "Task: việc tồn đọng ngày cũ", run: () => setTaskFilter("old") },
  { id: "filter-done", label: "Task: đã xong", run: () => setTaskFilter("done") },
  { id: "help", label: "Bảng tra cứu phím tắt", keys: "F1", combos: ["F1", "Ctrl+/"], run: () => openModal("help") },
  { id: "settings", label: "Cài đặt (Vault, giao diện, phím tắt toàn cục)", keys: "Ctrl+,", combos: ["Ctrl+,"], run: () => openModal("settings") },
];

const byCombo = new Map<string, Command>();
for (const c of COMMANDS) for (const k of c.combos ?? []) byCombo.set(k, c);

export function commandForCombo(combo: string): Command | undefined {
  return byCombo.get(combo);
}
