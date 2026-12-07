// Wrapper gọi Tauri invoke() có kiểu chặt chẽ. Khi chạy ngoài Tauri (npm run dev trên trình duyệt)
// tự chuyển sang mock backend lưu trong localStorage để phát triển UI.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  AppConfig, CarryOverResult, DaySummary, NotePayload, Priority, SearchHit, TaskEntry, TaskFilter,
} from "./types";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type MockModule = typeof import("./mockBackend");
let mock: Promise<MockModule> | null = null;
const getMock = () => (mock ??= import("./mockBackend"));

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri) return invoke<T>(cmd, args);
  return (await getMock()).mockInvoke<T>(cmd, args ?? {});
}

export const api = {
  loadDailyNote: (date: string, createIfMissing: boolean) =>
    call<NotePayload>("load_daily_note", { date, createIfMissing }),
  loadNote: (fileKey: string) => call<NotePayload>("load_note", { fileKey }),
  saveNote: (fileKey: string, content: string) => call<{ modifiedAtMs: number }>("save_note", { fileKey, content }),
  createStandaloneNote: (slug: string, title: string) => call<NotePayload>("create_standalone_note", { slug, title }),
  quickCapture: (text: string, asTask: boolean, priority: Priority) =>
    call<NotePayload>("quick_capture", { text, asTask, priority }),
  getMonthActivity: (year: number, month: number) => call<DaySummary[]>("get_month_activity", { year, month }),
  getTaskOverview: (filter: TaskFilter) => call<TaskEntry[]>("get_task_overview", { filter }),
  toggleTaskAt: (fileKey: string, lineIndex: number) => call<TaskEntry>("toggle_task_at", { fileKey, lineIndex }),
  setTaskPriority: (fileKey: string, lineIndex: number, priority: Priority) =>
    call<TaskEntry>("set_task_priority", { fileKey, lineIndex, priority }),
  carryOverTasks: (targetDate: string) => call<CarryOverResult>("carry_over_tasks", { targetDate }),
  listNotes: () => call<string[]>("list_notes"),
  searchVault: (query: string, limit = 50) => call<SearchHit[]>("search_vault", { query, limit }),
  getConfig: () => call<AppConfig>("get_config"),
  saveConfig: (config: AppConfig) => call<AppConfig>("save_config", { config }),
};

export async function onEvent<T>(name: string, cb: (payload: T) => void): Promise<() => void> {
  if (isTauri) return listen<T>(name, (e) => cb(e.payload));
  return (await getMock()).mockListen(name, cb as (p: unknown) => void);
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
}
