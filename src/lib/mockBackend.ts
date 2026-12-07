// Mock backend chỉ dùng khi chạy UI trên trình duyệt (không có Tauri). Không được đóng gói vào
// luồng chính của bản desktop (được import động trong ipc.ts).
import type { AppConfig, DaySummary, NotePayload, Priority, SearchHit, TaskEntry } from "./types";
import { addDays, dailyKey, dateFromKey, timeHHmm, todayStr, weekdayVi } from "./dates";
import {
  extractCarryOver, fold, insertUnderHeading, parseContent, parseTaskLine, priorityFromToken,
  setPriorityLine, splitTaskLine, toggleTaskLine, truncateChars,
} from "./taskSyntax";

const STORE_KEY = "manageNote.mockVault.v1";
const TEMPLATE = "---\ndate: {{date}}\n---\n# {{date}} — {{weekday}}\n\n## Trọng tâm hôm nay\n\n## Ghi chú nhanh\n";

const defaultConfig = (): AppConfig => ({
  vault: { path: "(trình duyệt) localStorage", daily_folder: "daily", notes_folder: "notes" },
  editor: { autosave_debounce_ms: 350, font_size: 14, tab_size: 2, show_line_numbers: false },
  behavior: { auto_open_today: true, prompt_carry_over_on_launch: false, close_to_tray: true, global_quick_capture_hotkey: "Ctrl+Alt+N" },
  ui: { theme: "system", side_panel_open: true, side_panel_width: 372, calendar_collapsed: false },
});

interface Store { files: Record<string, { content: string; mtime: number }>; config: AppConfig }

function render(date: string) {
  return TEMPLATE.replaceAll("{{date}}", date).replaceAll("{{weekday}}", weekdayVi(date));
}

function seed(): Store {
  const t = todayStr();
  const y = addDays(t, -1);
  const y2 = addDays(t, -3);
  const files: Store["files"] = {};
  const put = (k: string, c: string) => (files[k] = { content: c, mtime: Date.now() });
  put(dailyKey(y2), render(y2).replace("## Trọng tâm hôm nay\n", "## Trọng tâm hôm nay\n- [x] Khởi tạo repo manageNote trên Git !p3 #setup\n- [ ] Đọc lại hướng dẫn Tauri v2 capabilities #security\n").replace("## Ghi chú nhanh\n", "## Ghi chú nhanh\n- 10:05 Phác thảo bố cục 2 vùng.\n"));
  put(dailyKey(y), render(y).replace("## Trọng tâm hôm nay\n", "## Trọng tâm hôm nay\n- [ ] Viết bộ test parser !p1 #dev\n  - Bao gồm cả carry-over\n- [x] Chốt định dạng Vault !p2\n").replace("## Ghi chú nhanh\n", "## Ghi chú nhanh\n- 16:40 Thẻ tóm tắt ngày hiển thị khi rê chuột.\n"));
  put(dailyKey(t), render(t).replace("## Trọng tâm hôm nay\n", "## Trọng tâm hôm nay\n- [ ] Hoàn thiện tài liệu kiến trúc & phím tắt !p1 @" + t + " #docs\n- [ ] Dọn dẹp cấu hình build release Cargo.toml !p2 #build\n").replace("## Ghi chú nhanh\n", "## Ghi chú nhanh\n- 09:30 Daily note được tích hợp thẳng vào ô ngày trên Calendar.\n"));
  put("notes/shortcuts-spec.md", "# Shortcuts spec\n\n- Ctrl+K: Command Palette\n- [ ] Rà soát xung đột phím tắt !p3 #ux\n");
  return { files, config: defaultConfig() };
}

let store: Store = (() => {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw) as Store;
  } catch { /* bỏ qua */ }
  return seed();
})();
const persist = () => localStorage.setItem(STORE_KEY, JSON.stringify(store));
persist();

const listeners = new Map<string, Set<(p: unknown) => void>>();
export function mockListen(name: string, cb: (p: unknown) => void): () => void {
  if (!listeners.has(name)) listeners.set(name, new Set());
  listeners.get(name)!.add(cb);
  return () => listeners.get(name)?.delete(cb);
}

function titleFor(key: string, content: string) {
  const d = dateFromKey(key);
  if (d) return d + " — " + weekdayVi(d);
  const h = /^# (.+)$/m.exec(content);
  return h ? h[1].trim() : key.split("/").pop()!.replace(/\.md$/, "");
}

function read(key: string): NotePayload {
  const f = store.files[key];
  if (!f) throw new Error("Không tìm thấy " + key);
  return { fileKey: key, title: titleFor(key, f.content), content: f.content, exists: true, modifiedAtMs: f.mtime };
}

function write(key: string, content: string) {
  if (!/^(daily|notes|templates)\/.+\.md$/.test(key) || key.includes("..")) throw new Error("Đường dẫn không hợp lệ: " + key);
  store.files[key] = { content, mtime: Date.now() };
  persist();
  return store.files[key].mtime;
}

function replaceLine(content: string, idx: number, f: (l: string) => string): string {
  const lines = content.split("\n");
  if (idx >= (content.endsWith("\n") ? lines.length - 1 : lines.length)) throw new Error("Dòng không tồn tại");
  lines[idx] = f(lines[idx]);
  return lines.join("\n");
}

function entryAt(key: string, content: string, idx: number): TaskEntry {
  const t = parseTaskLine(content.split("\n")[idx] ?? "", idx);
  if (!t) throw new Error("Dòng này không phải task");
  const fd = dateFromKey(key);
  return {
    id: key + "::" + idx, fileKey: key, fileDate: fd, lineIndex: idx, status: t.status, priority: t.priority,
    dueDate: t.dueDate, tags: t.tags, text: t.text, isOldUnfinished: t.status === "pending" && !!fd && fd < todayStr(),
  };
}

function summary(date: string): DaySummary {
  const key = dailyKey(date);
  const s: DaySummary = { date, fileKey: key, exists: false, totalTasks: 0, pendingTasks: 0, doneTasks: 0, p1Count: 0, p2Count: 0, p3Count: 0, noteLineCount: 0, wordCount: 0, tags: [], snippet: "" };
  const f = store.files[key];
  if (!f) return s;
  const p = parseContent(f.content);
  s.exists = true;
  for (const t of p.tasks) {
    if (t.status === "migrated") continue;
    s.totalTasks++;
    if (t.status === "done") s.doneTasks++;
    else {
      s.pendingTasks++;
      if (t.priority === "p1") s.p1Count++;
      if (t.priority === "p2") s.p2Count++;
      if (t.priority === "p3") s.p3Count++;
    }
  }
  return { ...s, noteLineCount: p.noteLineCount, wordCount: p.wordCount, tags: p.tags, snippet: p.snippet };
}

const RANK: Record<Priority, number> = { p1: 0, p2: 1, p3: 2, none: 3 };

type Args = Record<string, any>;
const handlers: Record<string, (a: Args) => unknown> = {
  load_daily_note: ({ date, createIfMissing }) => {
    const key = dailyKey(date);
    if (store.files[key]) return read(key);
    const content = render(date);
    if (createIfMissing) { write(key, content); return read(key); }
    return { fileKey: key, title: titleFor(key, content), content, exists: false, modifiedAtMs: 0 };
  },
  load_note: ({ fileKey }) => read(fileKey),
  save_note: ({ fileKey, content }) => ({ modifiedAtMs: write(fileKey, content) }),
  create_standalone_note: ({ slug, title }) => {
    const base = fold(String(slug || title)).replace(/[^a-z0-9_]+/g, "-").replace(/^-+|-+$/g, "") || "ghi-chu";
    let key = "notes/" + base + ".md";
    for (let n = 2; store.files[key]; n++) key = "notes/" + base + "-" + n + ".md";
    write(key, "# " + (title || base) + "\n\n");
    return read(key);
  },
  quick_capture: ({ text, asTask, priority }) => {
    const clean = String(text).split(/\s+/).filter(Boolean).join(" ");
    if (!clean) throw new Error("Nội dung trống");
    const t = todayStr();
    const key = dailyKey(t);
    const content = store.files[key]?.content ?? render(t);
    const hasPrio = clean.split(" ").some((x) => priorityFromToken(x));
    const next = asTask
      ? insertUnderHeading(content, "## Trọng tâm hôm nay", ["- [ ] " + clean + (priority !== "none" && !hasPrio ? " !" + priority : "")], true)
      : insertUnderHeading(content, "## Ghi chú nhanh", ["- " + timeHHmm() + " " + clean], true);
    write(key, next);
    return read(key);
  },
  list_notes: () => {
    const keys = Object.keys(store.files);
    return [...keys.filter((k) => k.startsWith("notes/")).sort(), ...keys.filter((k) => dateFromKey(k)).sort().reverse()];
  },
  get_month_activity: ({ year, month }) => {
    const days = new Date(year, month, 0).getDate();
    return Array.from({ length: days }, (_, i) => summary(year + "-" + String(month).padStart(2, "0") + "-" + String(i + 1).padStart(2, "0")));
  },
  get_task_overview: ({ filter }) => {
    const today = todayStr();
    const out: TaskEntry[] = [];
    for (const [key, f] of Object.entries(store.files)) {
      if (key.startsWith("templates/")) continue;
      const fd = dateFromKey(key);
      for (const t of parseContent(f.content).tasks) {
        const old = t.status === "pending" && !!fd && fd < today;
        const keep = filter === "done" ? t.status === "done" : filter === "old" ? old
          : filter === "p1" || filter === "p2" || filter === "p3" ? t.status === "pending" && t.priority === filter
          : t.status === "pending";
        if (keep) out.push({ id: key + "::" + t.lineIndex, fileKey: key, fileDate: fd, lineIndex: t.lineIndex, status: t.status, priority: t.priority, dueDate: t.dueDate, tags: t.tags, text: t.text, isOldUnfinished: old });
      }
    }
    if (filter === "done") return out.sort((a, b) => (b.fileDate ?? "").localeCompare(a.fileDate ?? ""));
    return out.sort((a, b) => RANK[a.priority] - RANK[b.priority] || (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9") || (a.fileDate ?? "9").localeCompare(b.fileDate ?? "9") || a.lineIndex - b.lineIndex);
  },
  toggle_task_at: ({ fileKey, lineIndex }) => {
    const c = read(fileKey).content;
    if (!splitTaskLine(c.split("\n")[lineIndex] ?? "")) throw new Error("Dòng này không phải task");
    const u = replaceLine(c, lineIndex, toggleTaskLine);
    write(fileKey, u);
    return entryAt(fileKey, u, lineIndex);
  },
  set_task_priority: ({ fileKey, lineIndex, priority }) => {
    const c = read(fileKey).content;
    if (!splitTaskLine(c.split("\n")[lineIndex] ?? "")) throw new Error("Dòng này không phải task");
    const u = replaceLine(c, lineIndex, (l) => setPriorityLine(l, priority));
    write(fileKey, u);
    return entryAt(fileKey, u, lineIndex);
  },
  carry_over_tasks: ({ targetDate }) => {
    const changed: string[] = [];
    const carried: string[] = [];
    let moved = 0;
    const sources = Object.keys(store.files).map((k) => [k, dateFromKey(k)] as const).filter(([, d]) => d && d < targetDate).sort((a, b) => a[1]!.localeCompare(b[1]!));
    for (const [key, d] of sources) {
      const [u, c] = extractCarryOver(store.files[key].content, d!);
      if (!c.length) continue;
      moved += c.filter((l) => l.startsWith("- [ ]")).length;
      write(key, u);
      changed.push(key);
      carried.push(...c);
    }
    const tkey = dailyKey(targetDate);
    const updated = insertUnderHeading(store.files[tkey]?.content ?? render(targetDate), "## Trọng tâm hôm nay", carried, false);
    if (moved || !store.files[tkey]) write(tkey, updated);
    changed.push(tkey);
    return { movedCount: moved, targetFileKey: tkey, updatedContent: updated, changedKeys: changed };
  },
  search_vault: ({ query, limit }) => {
    const q = fold(String(query).trim());
    if (!q) return [];
    const hits: SearchHit[] = [];
    for (const key of Object.keys(store.files).sort().reverse()) {
      if (key.startsWith("templates/")) continue;
      const lines = store.files[key].content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (fold(lines[i]).includes(q)) hits.push({ fileKey: key, lineIndex: i, linePreview: truncateChars(lines[i].trim(), 200) });
        if (hits.length >= (limit ?? 50)) return hits;
      }
    }
    return hits;
  },
  get_config: () => store.config,
  save_config: ({ config }) => { store.config = config; persist(); return config; },
};

export async function mockInvoke<T>(cmd: string, args: Args): Promise<T> {
  const h = handlers[cmd];
  if (!h) throw new Error("mock: lệnh không hỗ trợ " + cmd);
  return structuredClone(h(args)) as T;
}

// Cho phép giả lập thay đổi từ bên ngoài trong console: window.__mockExternalEdit(key, content)
(window as any).__mockExternalEdit = (key: string, content: string) => {
  write(key, content);
  listeners.get("vault://external-change")?.forEach((cb) => cb({ changedKeys: [key] }));
};
