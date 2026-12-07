// Trạng thái ứng dụng (Svelte 5 runes) + các hành động điều phối Editor <-> Rust core.
import { api, errorText, isTauri, onEvent } from "../ipc";
import type { AppConfig, DaySummary, ExternalChangePayload, NotePayload, Priority, TaskEntry, TaskFilter } from "../types";
import { dateFromKey, todayStr } from "../dates";
import { parseContent, setPriorityLine, splitTaskLine, toggleTaskLine } from "../taskSyntax";
import { renderMarkdown } from "../markdown";
import type { NoteEditorController } from "../editor";

export type ModalKind = "palette" | "capture" | "search" | "jump" | "newNote" | "help" | "settings";

class AppStore {
  ready = $state(false);
  config = $state<AppConfig | null>(null);
  /** Note đang mở (nội dung thực nằm trong CodeMirror, không giữ bản sao ở đây). */
  note = $state<Omit<NotePayload, "content"> | null>(null);
  today = $state(todayStr());
  dirty = $state(false);
  saving = $state(false);
  saveError = $state<string | null>(null);

  sidePanelOpen = $state(true);
  calendarCollapsed = $state(false);
  previewOpen = $state(false);
  previewHtml = $state("");

  viewYear = $state(new Date().getFullYear());
  viewMonth = $state(new Date().getMonth() + 1);
  monthDays = $state<DaySummary[]>([]);
  tasks = $state<TaskEntry[]>([]);
  taskFilter = $state<TaskFilter>("all");
  oldPendingCount = $state(0);
  notes = $state<string[]>([]);

  cursor = $state({ line: 1, col: 1 });
  noteStats = $state({ done: 0, total: 0 });
  modal = $state<ModalKind | null>(null);
  toastMsg = $state<string | null>(null);
  isBrowserMock = !isTauri;

  dailyFolder = $derived(this.config?.vault.daily_folder ?? "daily");
  noteDate = $derived(this.note ? dateFromKey(this.note.fileKey, this.dailyFolder) : null);
}

export const store = new AppStore();

let editor: NoteEditorController | null = null;
export function registerEditor(e: NoteEditorController | null) {
  editor = e;
}
export function getEditor() {
  return editor;
}
export function focusEditor() {
  editor?.focus();
}

// ------------------------------------------------------------------ Toast & modal

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string, ms = 2600) {
  store.toastMsg = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (store.toastMsg = null), ms);
}

export function openModal(kind: ModalKind) {
  store.modal = kind;
}

export function closeModal() {
  store.modal = null;
  setTimeout(() => {
    if (!store.modal) focusEditor();
  }, 0);
}

// ------------------------------------------------------------------ Autosave

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saveChain: Promise<void> = Promise.resolve();

export function onEditorChange() {
  store.dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushSave(), store.config?.editor.autosave_debounce_ms ?? 350);
  scheduleStats();
}

/** Lưu ngay nếu có thay đổi (bỏ qua debounce). Các lần lưu được tuần tự hóa. */
export function flushSave(): Promise<void> {
  clearTimeout(saveTimer);
  saveChain = saveChain.then(async () => {
    if (!store.dirty || !store.note || !editor) return;
    const key = store.note.fileKey;
    const content = editor.getContent();
    store.dirty = false;
    store.saving = true;
    try {
      const r = await api.saveNote(key, content);
      if (store.note?.fileKey === key) {
        store.note.exists = true;
        store.note.modifiedAtMs = r.modifiedAtMs;
      }
      store.saveError = null;
      scheduleSideRefresh();
    } catch (e) {
      store.dirty = true;
      store.saveError = errorText(e);
      toast("Lỗi lưu file: " + store.saveError, 5000);
    } finally {
      store.saving = false;
    }
  });
  return saveChain;
}

let statsTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleStats() {
  clearTimeout(statsTimer);
  statsTimer = setTimeout(computeStats, 200);
}

function computeStats() {
  if (!editor) return;
  const content = editor.getContent();
  const tasks = parseContent(content).tasks.filter((t) => t.status !== "migrated");
  store.noteStats = { done: tasks.filter((t) => t.status === "done").length, total: tasks.length };
  if (store.previewOpen) store.previewHtml = renderMarkdown(content);
}

// ------------------------------------------------------------------ Mở note & điều hướng

function showNote(p: NotePayload, lineIndex?: number) {
  const { content, ...meta } = p;
  store.note = meta;
  store.dirty = false;
  editor?.setDocument(content, lineIndex);
  computeStats();
  if (lineIndex === undefined) focusEditor();
}

export async function openDaily(date: string, lineIndex?: number) {
  try {
    await flushSave();
    const createIfMissing = date === todayStr() && (store.config?.behavior.auto_open_today ?? true);
    const p = await api.loadDailyNote(date, createIfMissing);
    showNote(p, lineIndex);
    const y = +date.slice(0, 4);
    const m = +date.slice(5, 7);
    if (y !== store.viewYear || m !== store.viewMonth) {
      store.viewYear = y;
      store.viewMonth = m;
    }
    if (createIfMissing) scheduleSideRefresh(0);
    else void refreshMonth();
  } catch (e) {
    toast(errorText(e), 4000);
  }
}

export async function openNote(fileKey: string, lineIndex?: number) {
  if (store.note?.fileKey === fileKey) {
    if (lineIndex !== undefined) editor?.goToLine(lineIndex);
    else focusEditor();
    return;
  }
  const d = dateFromKey(fileKey, store.dailyFolder);
  if (d) return openDaily(d, lineIndex);
  try {
    await flushSave();
    showNote(await api.loadNote(fileKey), lineIndex);
  } catch (e) {
    toast(errorText(e), 4000);
  }
}

export const goToday = () => openDaily(todayStr());

export function shiftDay(delta: number) {
  const base = store.noteDate ?? todayStr();
  const d = new Date(+base.slice(0, 4), +base.slice(5, 7) - 1, +base.slice(8, 10) + delta);
  const iso = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  return openDaily(iso);
}

export function shiftMonth(delta: number) {
  let m = store.viewMonth + delta;
  let y = store.viewYear;
  while (m < 1) { m += 12; y--; }
  while (m > 12) { m -= 12; y++; }
  store.viewYear = y;
  store.viewMonth = m;
  void refreshMonth();
}

// ------------------------------------------------------------------ Side panel data

export async function refreshMonth() {
  try {
    store.monthDays = await api.getMonthActivity(store.viewYear, store.viewMonth);
  } catch (e) {
    toast(errorText(e));
  }
}

export async function refreshTasks() {
  try {
    const [list, old] = await Promise.all([api.getTaskOverview(store.taskFilter), api.getTaskOverview("old")]);
    store.tasks = list;
    store.oldPendingCount = old.length;
  } catch (e) {
    toast(errorText(e));
  }
}

export async function refreshNotes() {
  try {
    store.notes = await api.listNotes();
  } catch {
    /* không quan trọng */
  }
}

export function refreshSide() {
  return Promise.all([refreshMonth(), refreshTasks(), refreshNotes()]);
}

let sideTimer: ReturnType<typeof setTimeout> | undefined;
export function scheduleSideRefresh(ms = 250) {
  clearTimeout(sideTimer);
  sideTimer = setTimeout(() => void refreshSide(), ms);
}

export function setTaskFilter(f: TaskFilter) {
  store.taskFilter = f;
  void refreshTasks();
}

// ------------------------------------------------------------------ Task actions (Task Panel)

/**
 * Sửa task: nếu task nằm trong note đang mở thì sửa ngay trong Editor (giữ nguyên undo & con trỏ,
 * không xung đột với nội dung chưa lưu) rồi lưu; ngược lại gọi Rust sửa trực tiếp file .md.
 */
async function mutateTask(task: TaskEntry, local: (l: string) => string, remote: () => Promise<unknown>) {
  try {
    if (store.note?.fileKey === task.fileKey && editor) {
      const line = editor.lineText(task.lineIndex);
      if (line === null || !splitTaskLine(line)) {
        await flushSave();
        throw new Error("Task đã thay đổi vị trí, hãy thử lại");
      }
      editor.editLine(task.lineIndex, local);
      await flushSave();
    } else {
      await flushSave();
      await remote();
    }
  } catch (e) {
    toast(errorText(e), 4000);
  }
  await refreshSide();
}

export function toggleTask(task: TaskEntry) {
  if (task.status === "migrated") return toast("Task đã được chuyển tiếp (- [>])");
  return mutateTask(task, toggleTaskLine, () => api.toggleTaskAt(task.fileKey, task.lineIndex));
}

export function setTaskPriority(task: TaskEntry, p: Priority) {
  return mutateTask(task, (l) => setPriorityLine(l, p), () => api.setTaskPriority(task.fileKey, task.lineIndex, p));
}

async function resyncCurrent(keys: string[], contentForKey?: Record<string, string>) {
  const key = store.note?.fileKey;
  if (!key || !keys.includes(key) || !editor) return;
  if (store.dirty) {
    toast("File đang mở vừa bị thay đổi bên ngoài — nội dung trong app sẽ được giữ và ghi đè khi lưu.", 5000);
    return;
  }
  const content = contentForKey?.[key] ?? (await api.loadNote(key)).content;
  editor.syncContent(content);
  store.note = { ...store.note!, exists: true };
  computeStats();
}

export async function carryOver() {
  try {
    await flushSave();
    const today = todayStr();
    const r = await api.carryOverTasks(today);
    toast(r.movedCount ? "Đã chuyển " + r.movedCount + " việc tồn đọng sang hôm nay" : "Không có việc tồn đọng");
    if (store.note?.fileKey === r.targetFileKey) await resyncCurrent(r.changedKeys, { [r.targetFileKey]: r.updatedContent });
    else if (r.movedCount) {
      await resyncCurrent(r.changedKeys);
      if (store.noteDate !== today) await openDaily(today);
    }
  } catch (e) {
    toast(errorText(e), 4000);
  }
  await refreshSide();
}

export async function quickCapture(text: string, asTask: boolean, priority: Priority) {
  try {
    await flushSave();
    const p = await api.quickCapture(text, asTask, priority);
    await resyncCurrent([p.fileKey], { [p.fileKey]: p.content });
    toast(asTask ? "Đã thêm task vào hôm nay" : "Đã ghi nhanh vào hôm nay");
  } catch (e) {
    toast(errorText(e), 4000);
  }
  scheduleSideRefresh(0);
}

export async function createNote(title: string) {
  try {
    await flushSave();
    const p = await api.createStandaloneNote("", title);
    showNote(p, p.content.split("\n").length - 1);
    void refreshNotes();
  } catch (e) {
    toast(errorText(e), 4000);
  }
}

// ------------------------------------------------------------------ UI & config

export function applyTheme(theme: string) {
  document.documentElement.dataset.theme = theme;
}

let cfgTimer: ReturnType<typeof setTimeout> | undefined;
let pendingUiConfigSave = Promise.resolve();
function persistUiConfig() {
  if (!store.config) return;
  store.config.ui.side_panel_open = store.sidePanelOpen;
  store.config.ui.calendar_collapsed = store.calendarCollapsed;
  clearTimeout(cfgTimer);
  const snapshot = $state.snapshot(store.config) as AppConfig;
  cfgTimer = setTimeout(() => {
    pendingUiConfigSave = pendingUiConfigSave.then(async () => {
      await api.saveConfig(snapshot).catch(() => {});
    });
  }, 600);
}

export function toggleSidePanel() {
  store.sidePanelOpen = !store.sidePanelOpen;
  persistUiConfig();
}

export function toggleCalendar() {
  store.calendarCollapsed = !store.calendarCollapsed;
  persistUiConfig();
}

export function togglePreview() {
  store.previewOpen = !store.previewOpen;
  if (store.previewOpen) computeStats();
  else store.previewHtml = "";
}

export async function saveSettings(cfg: AppConfig) {
  await flushSave();
  if (store.dirty) throw new Error("Hãy lưu ghi chú đang mở trước khi thay đổi cài đặt.");
  clearTimeout(cfgTimer);
  await pendingUiConfigSave;
  const saved = await api.saveConfig(cfg);
  const previous = store.config?.vault;
  const locationChanged = previous?.path !== saved.vault.path ||
    previous?.daily_folder !== saved.vault.daily_folder || previous?.notes_folder !== saved.vault.notes_folder;
  store.config = saved;
  applyTheme(saved.ui.theme);
  editor?.reconfigure({ fontSize: saved.editor.font_size, tabSize: saved.editor.tab_size, lineNumbers: saved.editor.show_line_numbers });
  if (locationChanged) {
    store.note = null;
    editor?.setDocument("");
    computeStats();
    await goToday();
  }
  await refreshSide();
  toast("Đã lưu cài đặt");
}

export function focusTaskPanel() {
  if (!store.sidePanelOpen) store.sidePanelOpen = true;
  setTimeout(() => (document.querySelector(".task-item") as HTMLElement | null)?.focus(), 0);
}

// ------------------------------------------------------------------ Khởi động

export async function init() {
  try {
    const cfg = await api.getConfig();
    store.config = cfg;
    store.sidePanelOpen = cfg.ui.side_panel_open;
    store.calendarCollapsed = cfg.ui.calendar_collapsed;
    applyTheme(cfg.ui.theme);
    editor?.reconfigure({ fontSize: cfg.editor.font_size, tabSize: cfg.editor.tab_size, lineNumbers: cfg.editor.show_line_numbers });
  } catch (e) {
    toast("Không đọc được cấu hình: " + errorText(e), 5000);
  }
  await goToday();
  await refreshSide();
  store.ready = true;
  if (store.config?.behavior.prompt_carry_over_on_launch && store.oldPendingCount > 0) {
    toast("Có " + store.oldPendingCount + " việc tồn đọng — nhấn Ctrl+Shift+C để chuyển sang hôm nay", 6000);
  }

  await onEvent<ExternalChangePayload>("vault://external-change", async (p) => {
    await resyncCurrent(p.changedKeys);
    scheduleSideRefresh(0);
  });
  await onEvent("app://open-quick-capture", () => openModal("capture"));
  await onEvent<{ date: string }>("app://open-today", (p) => void openDaily(p?.date ?? todayStr()));
  await onEvent<string>("app://error", (msg) => toast(msg, 5000));

  // Lưu khi rời cửa sổ / ẩn xuống tray.
  window.addEventListener("blur", () => void flushSave());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void flushSave();
  });
  // Qua ngày mới khi app vẫn mở.
  setInterval(() => {
    const t = todayStr();
    if (t !== store.today) {
      store.today = t;
      void refreshSide();
    }
  }, 60_000);
}
