// Cú pháp task / priority theo docs/03 — bản TypeScript tương đương parser.rs & tasks.rs.
import type { Priority, TaskStatus } from "./types";

export interface TaskLineParts {
  indent: number;
  statusChar: string;
  statusPos: number;
  bodyStart: number;
  body: string;
}

export interface ParsedTask {
  lineIndex: number;
  indent: number;
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  plannedDate: string | null;
  tags: string[];
  text: string;
}

const TASK_RE = /^([ \t]*)- \[( |x|X|>)\](?:([ \t]+)(.*?))?[ \t]*$/;

export function splitTaskLine(line: string): TaskLineParts | null {
  const m = TASK_RE.exec(line.replace(/\r$/, ""));
  if (!m) return null;
  const indent = m[1].length;
  const bodyStart = indent + 5 + (m[3]?.length ?? 0);
  return { indent, statusChar: m[2], statusPos: indent + 3, bodyStart, body: (m[4] ?? "").trim() };
}

export function statusFromChar(c: string): TaskStatus {
  return c === "x" || c === "X" ? "done" : c === ">" ? "migrated" : "pending";
}

export function priorityFromToken(tok: string): Priority | null {
  const m = /^!([pP])([123])$/.exec(tok);
  return m ? (("p" + m[2]) as Priority) : null;
}

export function isIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
}

function tagOfToken(tok: string): [string, boolean] | null {
  const m = /^#([\p{L}\p{N}_-]+)/u.exec(tok);
  return m ? [m[1], m[0].length === tok.length] : null;
}

function pushUnique(arr: string[], s: string) {
  if (!arr.some((x) => x.toLowerCase() === s.toLowerCase())) arr.push(s);
}

export function parseTaskBody(body: string) {
  let priority: Priority = "none";
  let dueDate: string | null = null;
  let plannedDate: string | null = null;
  const tags: string[] = [];
  const clean: string[] = [];
  for (const tok of body.split(/\s+/).filter(Boolean)) {
    const p = priorityFromToken(tok);
    if (p) {
      if (priority === "none") priority = p;
      continue;
    }
    if (tok.startsWith("plan:") && isIsoDate(tok.slice(5))) {
      plannedDate ??= tok.slice(5);
      continue;
    }
    if (tok.startsWith("@") && isIsoDate(tok.slice(1))) {
      dueDate ??= tok.slice(1);
      continue;
    }
    const tag = tagOfToken(tok);
    if (tag) {
      pushUnique(tags, tag[0]);
      if (tag[1]) continue;
    }
    clean.push(tok);
  }
  return { priority, dueDate, plannedDate, tags, text: clean.join(" ") };
}

export function parseTaskLine(line: string, lineIndex: number): ParsedTask | null {
  const parts = splitTaskLine(line);
  if (!parts) return null;
  return { lineIndex, indent: parts.indent, status: statusFromChar(parts.statusChar), ...parseTaskBody(parts.body) };
}

export function isHeading(trimmed: string): boolean {
  return /^#{1,6}(\s|$)/.test(trimmed);
}

// ------------------------------------------------------------------ Sửa 1 dòng

/** Ctrl+Enter: "[ ]" <-> "[x]"; dòng thường -> "- [ ] ..."; "[>]" giữ nguyên. */
export function toggleTaskLine(line: string): string {
  const p = splitTaskLine(line);
  if (p) {
    const st = statusFromChar(p.statusChar);
    if (st === "migrated") return line;
    return line.slice(0, p.statusPos) + (st === "pending" ? "x" : " ") + line.slice(p.statusPos + 1);
  }
  return makeTask(line);
}

function makeTask(line: string): string {
  const m = /^([ \t]*)(?:[-*+] (?!\[))?(.*)$/.exec(line)!;
  return m[1] + "- [ ] " + m[2];
}

/** Ctrl+Shift+X: bật/bỏ định dạng task. */
export function toggleTaskFormat(line: string): string {
  const p = splitTaskLine(line);
  if (p) return line.slice(0, p.indent) + line.slice(p.bodyStart).trimEnd();
  return makeTask(line);
}

export function stripPriorityTokens(s: string): string {
  return s
    .split(" ")
    .filter((t) => !priorityFromToken(t))
    .join(" ")
    .replace(/ {2,}/g, " ");
}

/** Gắn/đổi/xóa !pN. Áp dụng được cho cả dòng thường (Alt+1/2/3/0 trong Editor). */
export function setPriorityLine(line: string, p: Priority): string {
  const parts = splitTaskLine(line);
  const start = parts ? parts.bodyStart : (/^[ \t]*/.exec(line)![0].length);
  const prefix = line.slice(0, start);
  const cleaned = stripPriorityTokens(line.slice(start).trimEnd()).trim();
  const body = p === "none" ? cleaned : cleaned ? cleaned + " !" + p : "!" + p;
  if (!body) return parts ? prefix.trimEnd() : prefix;
  return (prefix && !/[ \t]$/.test(prefix) ? prefix + " " : prefix) + body;
}

// ------------------------------------------------------------------ Nhiều dòng

export function insertUnderHeading(content: string, heading: string, newLines: string[], createHeading: boolean): string {
  if (!newLines.length) return content;
  const lines = content.split("\n");
  if (content.endsWith("\n")) lines.pop();
  const h = lines.findIndex((l) => l.trim() === heading.trim());
  if (h >= 0) {
    let end = lines.length;
    for (let i = h + 1; i < lines.length; i++) if (isHeading(lines[i].trim())) { end = i; break; }
    let at = h + 1;
    for (let i = end - 1; i > h; i--) if (lines[i].trim()) { at = i + 1; break; }
    lines.splice(at, 0, ...newLines);
    const after = at + newLines.length;
    if (after < lines.length && isHeading(lines[after].trim())) lines.splice(after, 0, "");
  } else {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (lines.length) lines.push("");
    if (createHeading) lines.push(heading);
    lines.push(...newLines);
  }
  return lines.join("\n") + "\n";
}

export const CARRY_MARK = "(↪ ";

export function extractCarryOver(content: string, sourceDate: string): [string, string[]] {
  const lines = content.split("\n");
  const realLen = content.endsWith("\n") ? lines.length - 1 : lines.length;
  const carried: string[] = [];
  let i = 0;
  while (i < realLen) {
    const p = splitTaskLine(lines[i]);
    if (!p || statusFromChar(p.statusChar) !== "pending") { i++; continue; }
    const body = p.body.includes(CARRY_MARK) ? p.body : (p.body ? p.body + " " : "") + CARRY_MARK + sourceDate + ")";
    carried.push("- [ ] " + body);
    lines[i] = lines[i].slice(0, p.statusPos) + ">" + lines[i].slice(p.statusPos + 1);
    let j = i + 1;
    while (j < realLen) {
      const sub = lines[j].replace(/\r$/, "");
      const subIndent = sub.length - sub.replace(/^[ \t]+/, "").length;
      if (!sub.trim() || subIndent <= p.indent || splitTaskLine(sub)) break;
      carried.push(sub.slice(p.indent));
      j++;
    }
    i = j;
  }
  return [lines.join("\n"), carried];
}

// ------------------------------------------------------------------ Phân tích file

export interface ParsedFile {
  tasks: ParsedTask[];
  noteLineCount: number;
  wordCount: number;
  tags: string[];
  snippet: string;
}

const countWords = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function stripListMarker(t: string): string {
  return t.replace(/^(?:[-*+>] |\d+\. )\s*/, "");
}

export function truncateChars(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join("").trimEnd() + "…";
}

export function parseContent(content: string): ParsedFile {
  const out: ParsedFile = { tasks: [], noteLineCount: 0, wordCount: 0, tags: [], snippet: "" };
  const lines = content.split("\n");
  if (content.endsWith("\n")) lines.pop();
  let fm = false;
  lines.forEach((raw0, i) => {
    const raw = raw0.replace(/\r$/, "");
    if (i === 0 && raw.trimEnd() === "---") { fm = true; return; }
    if (fm) { if (raw.trimEnd() === "---" || raw.trimEnd() === "...") fm = false; return; }
    const t = raw.trim();
    if (!t || isHeading(t)) return;
    const task = parseTaskLine(raw, i);
    if (task) {
      out.wordCount += countWords(task.text);
      task.tags.forEach((g) => pushUnique(out.tags, g));
      out.tasks.push(task);
      return;
    }
    const body = stripListMarker(t);
    out.wordCount += countWords(body);
    out.noteLineCount++;
    for (const tok of body.split(/\s+/)) {
      const tag = tagOfToken(tok);
      if (tag) pushUnique(out.tags, tag[0]);
    }
    if (!out.snippet && body) out.snippet = truncateChars(body, 120);
  });
  return out;
}

/** Chuẩn hóa để tìm kiếm: chữ thường, bỏ dấu tiếng Việt. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();
}
