// Trạng thái ứng dụng (Svelte 5 runes) + các hành động điều phối Editor <-> Rust core.
import { api, errorText, isTauri, onEvent } from "../ipc";
import type { AppConfig, DaySummary, ExternalChangePayload, NotePayload, Priority, TaskEntry, TaskFilter, TrashItem } from "../types";
import { dailyKey, dateFromKey, todayStr } from "../dates";
import { parseContent, setPriorityLine, toggleTaskLine } from "../taskSyntax";
import { capture, changeLine, checkLine, draftFor, editBody, renameHeading, taskBody, type TaskDraft } from "../planner";
import type { NoteEditorController } from "../editor";

export type ModalKind = "palette" | "capture" | "search" | "jump" | "newNote" | "help" | "settings" | "library" | "calendar" | "trash";

class AppStore {
  ready = $state(false);
  config = $state<AppConfig | null>(null);
  /** Note đang mở (nội dung thực nằm trong CodeMirror, không giữ bản sao ở đây). */
  note = $state<Omit<NotePayload, "content"> | null>(null);
  today = $state(todayStr());
  dirty = $state(false);
  saving = $state(false);
  saveError = $state<string | null>(null);

  sidePanelOpen = $state(false);
  calendarCollapsed = $state(false);
  rawMode = $state(false);

  viewYear = $state(new Date().getFullYear());
  viewMonth = $state(new Date().getMonth() + 1);
  monthDays = $state<DaySummary[]>([]);
  tasks = $state<TaskEntry[]>([]);
  taskFilter = $state<TaskFilter>("context");
  tagsFilter = $state("");
  completed = $state<TaskEntry[]>([]);
  busy = $state(false);
  titles = $state<Record<string,string>>({});
  pinned = $state<string[]>([]);
  deleted = $state<TrashItem[]>([]);
  undo = $state<TrashItem | null>(null);
  actionError = $state("");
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
  store.undo = null;
  store.toastMsg = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (store.toastMsg = null), ms);
}

export function openModal(kind: ModalKind) {
  store.actionError = "";
  store.modal = kind;
}

export function closeModal() {
  store.modal = null;
  setTimeout(() => {
    if (!store.modal) focusEditor();
  }, 0);
}

// ------------------------------------------------------------------ Autosave

let persisted: string | null = null;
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
      const r = await api.saveNote(key, content, persisted);
      persisted = content;
      if (store.note?.fileKey === key) {
        store.note.exists = true;
        store.note.modifiedAtMs = r.modifiedAtMs;
      }
      store.saveError = null;
      scheduleSideRefresh(0);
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
}

// ------------------------------------------------------------------ Mở note & điều hướng

function showNote(p: NotePayload, lineIndex?: number) {
  const { content, ...meta } = p;
  persisted = p.exists ? content : null;
  store.saveError = null;
  store.note = meta;
  store.taskFilter = "context";
  store.tagsFilter = "";
  store.dirty = false;
  editor?.setDocument(content, lineIndex);
  computeStats();
  if (lineIndex === undefined) focusEditor();
}

// Serialize document changes; never replace an unsaved draft after a failed write.
async function transaction(action: () => Promise<void>): Promise<boolean> {
  if (store.busy) return false;
  store.busy = true;
  store.actionError = "";
  try {
    await flushSave();
    if (store.dirty || store.saveError) throw new Error(store.saveError || "Chưa lưu được ghi chú.");
    await action();
    return true;
  } catch (error) {
    store.actionError = errorText(error);
    toast(store.actionError, 5000);
    scheduleSideRefresh(0);
    return false;
  } finally {
    store.busy = false;
  }
}

async function loadDay(date: string, lineIndex?: number, create = true) {
  const make = create && date === todayStr() && (store.config?.behavior.auto_open_today ?? true)
    && !store.deleted.some(t => t.lineIndex === null && dateFromKey(t.fileKey, store.dailyFolder) === date);
  const p = await api.loadDailyNote(date, make);
  if (store.dirty) throw new Error("Ghi chú đang được sửa, hãy thử lại.");
  showNote(p, lineIndex);
  store.viewYear = +date.slice(0,4);
  store.viewMonth = +date.slice(5,7);
  await refreshMonth();
  if (make) void refreshNotes();
}

export function openDaily(date: string, lineIndex?: number) {
  return transaction(() => loadDay(date,lineIndex));
}

export function openNote(fileKey: string, lineIndex?: number) {
  return transaction(async () => {
    if (store.note?.fileKey === fileKey) {
      if (lineIndex !== undefined) editor?.goToLine(lineIndex);
      else focusEditor();
      return;
    }
    const date = dateFromKey(fileKey, store.dailyFolder);
    if (date) return loadDay(date,lineIndex);
    const note = await api.loadNote(fileKey);
    if (!store.dirty) showNote(note,lineIndex);
  });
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

let monthSeq = 0, taskSeq = 0, noteSeq = 0;
export async function refreshMonth() {
  const seq = ++monthSeq;
  try {
    const days = await api.getMonthActivity(store.viewYear, store.viewMonth);
    if (seq === monthSeq) store.monthDays = days;
  } catch (e) { toast(errorText(e)); }
}

export async function refreshTasks() {
  const seq = ++taskSeq;
  try {
    const [list, done] = await Promise.all([api.getTaskOverview("all"), api.getTaskOverview("done")]);
    if (seq !== taskSeq) return;
    store.tasks = list;
    store.completed = done;
    store.oldPendingCount = list.filter(t => t.fileDate && (t.plannedDate ?? t.fileDate) < store.today).length;
  } catch (e) { toast(errorText(e)); }
}

function pinKey() { return "manageNote.pins.v1:" + store.config?.vault.path; }
export function togglePin(key: string) {
  const pins = store.pinned.includes(key) ? store.pinned.filter(k => k !== key) : [key,...store.pinned];
  try {
    localStorage.setItem(pinKey(), JSON.stringify(pins));
    store.pinned = pins;
  } catch (e) { toast(errorText(e)); }
}
async function loadLibrary() {
  store.undo = null;
  store.deleted = [];
  store.pinned = [];
  try {
    store.deleted = await api.listTrash();
    store.pinned = JSON.parse(localStorage.getItem(pinKey()) || "[]");
  } catch (e) { toast(errorText(e)); }
}

export async function refreshNotes() {
  const seq = ++noteSeq;
  try {
    const [keys,titles] = await Promise.all([api.listNotes(),api.titles()]);
    if (seq !== noteSeq) return;
    store.notes = keys;
    store.titles = titles;
    const current = store.note?.fileKey;
    if (current && titles[current] && store.note) store.note.title = titles[current];
  } catch (e) { toast(errorText(e)); }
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
  store.tagsFilter = "";
  if (!store.sidePanelOpen) toggleSidePanel();
}

function syncOpen(key: string, content: string, modifiedAtMs: number) {
  if (store.note?.fileKey !== key) return;
  persisted = content;
  store.note.exists = true;
  store.note.modifiedAtMs = modifiedAtMs;
  editor?.syncContent(content.replace(/\r\n/g,"\n"));
  computeStats();
}

async function source(key: string) {
  if (store.note?.fileKey !== key) return (await api.loadNote(key)).content;
  return persisted ?? editor!.getContent();
}

async function rewrite(key: string, update: (content: string) => string) {
  const before = await source(key);
  const expected = store.note?.fileKey === key ? persisted : before;
  const after = update(before);
  const {modifiedAtMs} = await api.saveNote(key,after,expected);
  syncOpen(key,after,modifiedAtMs);
}

async function mutate(key: string, update: (content: string) => string) {
  return transaction(async () => {
    await rewrite(key, update);
    await refreshSide();
  });
}

function updateTask(t: TaskEntry, fn: (raw:string) => string) {
  return mutate(t.fileKey, c => changeLine(c,t,fn));
}
export const toggleTask = (t: TaskEntry) => updateTask(t,toggleTaskLine);
export const setTaskPriority = (t: TaskEntry,p: Priority) => updateTask(t,l=>setPriorityLine(l,p));
export const renameNote = (key: string,title: string) => mutate(key,c=>renameHeading(c,title));

export function saveTask(draft: TaskDraft, t?: TaskEntry) {
  if (t) return updateTask(t,l => editBody(l,draft));
  return mutate(store.note!.fileKey,c=>capture(c,taskBody(draft),true,!!store.noteDate));
}

export type CaptureTarget = "today" | "current";

export async function quickCapture(text: string, asTask: boolean, priority: Priority, target: CaptureTarget = "today"): Promise<boolean> {
  const today = todayStr();
  const todayKey = dailyKey(today, store.dailyFolder);
  const currentKey = store.note?.fileKey;
  const destKey = target === "current" && currentKey ? currentKey : todayKey;
  const isDailyDest = destKey === todayKey || !!dateFromKey(destKey, store.dailyFolder);

  let body: string;
  try {
    body = asTask ? taskBody({ ...draftFor(), name: text, priority }) : text;
  } catch (error) {
    store.actionError = errorText(error);
    return false;
  }

  // Ghi nhanh sang Nhật ký hôm nay khi đang mở ghi chú khác: ghi độc lập, không đụng Editor đang mở
  // để giữ nguyên 100% vị trí con trỏ, bản nháp chưa lưu và lịch sử hoàn tác (undo).
  if (destKey !== currentKey) {
    if (store.busy) return false;
    store.busy = true;
    store.actionError = "";
    try {
      const payload = destKey === todayKey
        ? await api.loadDailyNote(today, false)
        : await api.loadNote(destKey);
      const expected = payload.exists ? payload.content : null;
      const after = capture(payload.content, body, asTask, isDailyDest);
      await api.saveNote(destKey, after, expected);
      await refreshSide();
      toast("Đã ghi vào Nhật ký hôm nay");
      return true;
    } catch (error) {
      store.actionError = errorText(error);
      toast(store.actionError, 5000);
      return false;
    } finally {
      store.busy = false;
    }
  }

  const ok = await mutate(destKey, (c) => capture(c, body, asTask, isDailyDest));
  if (ok) toast(destKey === todayKey ? "Đã ghi vào Nhật ký hôm nay" : "Đã ghi vào " + (store.note?.title ?? "ghi chú"));
  return ok;
}

export function createNote(title: string) {
  return transaction(async () => {
    const p = await api.createStandaloneNote("",title);
    showNote(p, p.content.split("\n").length - 1);
    await refreshSide();
  });
}

export function removeItem(key: string, task?: TaskEntry) {
  return transaction(async () => {
    const before = await source(key);
    if (task) checkLine(before,task);
    const item = await api.trash(key,before,task?.lineIndex ?? null);
    store.deleted.unshift(item);
    if (store.note?.fileKey === key) {
      if (task) {
        const p = await api.loadNote(key);
        syncOpen(key,p.content,p.modifiedAtMs);
      } else await loadDay(todayStr(),undefined,false);
    }
    await refreshSide();
    toast(task ? "Đã xóa công việc" : "Đã xóa ghi chú", 8000);
    store.undo = item;
  });
}

export function restoreItem(item: TrashItem) {
  return transaction(async () => {
    const key = await api.restore(item.id);
    store.deleted = store.deleted.filter(t => t.id !== item.id);
    if (key === store.note?.fileKey) {
      const p = await api.loadNote(key);
      syncOpen(key,p.content,p.modifiedAtMs);
    }
    await refreshSide();
    toast("Đã khôi phục vào " + (store.titles[key] || dateFromKey(key,store.dailyFolder) || key));
  });
}

// Bulk shortcut reschedules pending daily work without copying it out of its source.
export function carryOver() {
  return transaction(async () => {
    const byKey = new Map<string,TaskEntry[]>();
    for (const t of store.tasks) {
      if (!t.fileDate || (t.plannedDate ?? t.fileDate) >= store.today) continue;
      if (!byKey.has(t.fileKey)) byKey.set(t.fileKey,[]);
      byKey.get(t.fileKey)!.push(t);
    }
    let count = 0;
    for (const [key,list] of byKey) {
      await rewrite(key, c => list.reduce((content,t) => changeLine(content,t,l => editBody(l,{...draftFor(t),plan:store.today})),c));
      count += list.length;
    }
    await refreshSide();
    toast("Đã lên lịch hôm nay cho " + count + " việc");
  });
}

async function resyncCurrent(keys: string[]) {
  const key = store.note?.fileKey;
  if (!key || !keys.includes(key) || store.busy) return;
  if (store.dirty || store.saving) {
    toast("Tệp đã thay đổi bên ngoài. Bản nháp vẫn được giữ.", 5000);
    return;
  }
  try {
    const previous = persisted;
    const p = await api.loadNote(key);
    if (previous === persisted && !store.busy && !store.dirty && !store.saving) syncOpen(key,p.content,p.modifiedAtMs);
  } catch (e) { toast(errorText(e)); }
}

// ------------------------------------------------------------------ UI & config

export function applyTheme(theme: string) {
  document.documentElement.dataset.theme = theme;
}

export function toggleSidePanel() {
  store.sidePanelOpen = !store.sidePanelOpen;
}

export function toggleCalendar() {
  openModal("calendar");
}

export function toggleRawMode() {
  store.rawMode = !store.rawMode;
  editor?.setVisualMode(!store.rawMode);
  toast(store.rawMode ? "Chế độ Markdown gốc" : "Chế độ soạn thảo trực quan", 1800);
}

export async function saveSettings(cfg: AppConfig) {
  await flushSave();
  if (store.dirty) throw new Error("Hãy lưu ghi chú đang mở trước khi thay đổi cài đặt.");
  const saved = await api.saveConfig(cfg);
  const previous = store.config?.vault;
  const locationChanged = previous?.path !== saved.vault.path ||
    previous?.daily_folder !== saved.vault.daily_folder || previous?.notes_folder !== saved.vault.notes_folder;
  store.config = saved;
  applyTheme(saved.ui.theme);
  editor?.reconfigure({ fontSize: saved.editor.font_size, tabSize: saved.editor.tab_size, lineNumbers: saved.editor.show_line_numbers, visualMode: !store.rawMode });
  if (locationChanged) {
    store.note = null;
    persisted = null;
    editor?.setDocument("");
    computeStats();
    await loadLibrary();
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
    // Mặc định luôn mở ở chế độ Tập trung viết (ẩn bảng công việc mỗi lần khởi động).
    store.sidePanelOpen = false;
    store.calendarCollapsed = cfg.ui.calendar_collapsed;
    applyTheme(cfg.ui.theme);
    editor?.reconfigure({ fontSize: cfg.editor.font_size, tabSize: cfg.editor.tab_size, lineNumbers: cfg.editor.show_line_numbers, visualMode: !store.rawMode });
  } catch (e) {
    toast("Không đọc được cấu hình: " + errorText(e), 5000);
  }
  await loadLibrary();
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
