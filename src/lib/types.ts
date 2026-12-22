// Hợp đồng dữ liệu Rust <-> TypeScript (xem docs/05-api-and-module-spec.md).

export type Priority = "p1" | "p2" | "p3" | "none";
export type TaskStatus = "pending" | "done" | "migrated";
export type TaskFilter = "context" | "all" | "p1" | "p2" | "p3" | "old" | "done";

export interface NotePayload {
  fileKey: string;
  title: string;
  content: string;
  exists: boolean;
  modifiedAtMs: number;
}

export interface TaskEntry {
  id: string;
  fileKey: string;
  fileDate: string | null;
  lineIndex: number;
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  plannedDate: string | null;
  raw: string;
  tags: string[];
  text: string;
  isOldUnfinished: boolean;
}

export interface DaySummary {
  date: string;
  fileKey: string;
  exists: boolean;
  totalTasks: number;
  pendingTasks: number;
  doneTasks: number;
  p1Count: number;
  p2Count: number;
  p3Count: number;
  noteLineCount: number;
  wordCount: number;
  tags: string[];
  snippet: string;
}

export interface SearchHit {
  fileKey: string;
  lineIndex: number;
  linePreview: string;
}

export interface TrashItem {
  id: string;
  fileKey: string;
  title: string;
  deletedAt: number;
  lineIndex: number | null;
}

export interface AppConfig {
  vault: { path: string; daily_folder: string; notes_folder: string };
  editor: { autosave_debounce_ms: number; font_size: number; tab_size: number; show_line_numbers: boolean };
  behavior: {
    auto_open_today: boolean;
    prompt_carry_over_on_launch: boolean;
    close_to_tray: boolean;
    global_quick_capture_hotkey: string;
  };
  ui: { theme: "system" | "light" | "dark"; side_panel_open: boolean; side_panel_width: number; calendar_collapsed: boolean };
}

export interface ExternalChangePayload {
  changedKeys: string[];
}
