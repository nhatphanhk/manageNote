import { timeHHmm } from "./dates";
import { insertUnderHeading, isIsoDate, parseTaskBody, splitTaskLine } from "./taskSyntax";
import type { Priority, TaskEntry, TaskFilter } from "./types";

export interface TaskDraft {
  name: string;
  priority: Priority;
  due: string;
  plan: string;
}

export function draftFor(t?: TaskEntry): TaskDraft {
  const body = t ? splitTaskLine(t.raw)?.body ?? t.text : "";
  const name = body.split(/\s+/).filter(token => {
    const part = parseTaskBody(token);
    return part.priority === "none" && !part.plannedDate && !part.dueDate;
  }).join(" ");
  return { name, priority: t?.priority ?? "none", due: t?.dueDate ?? "", plan: t?.plannedDate ?? "" };
}

export function taskBody(d: TaskDraft) {
  const value = d.name.trim().replace(/\s+/g, " ");
  if (!value) throw new Error("Hãy nhập tên công việc.");
  const parts = parseTaskBody(value);
  const plan = d.plan || parts.plannedDate;
  const due = d.due || parts.dueDate;
  if ((due && !isIsoDate(due)) || (plan && !isIsoDate(plan))) throw new Error("Ngày không hợp lệ.");
  const name = value.split(" ").filter(token => {
    const p = parseTaskBody(token);
    return p.priority === "none" && !p.plannedDate && !p.dueDate;
  }).join(" ");
  if (!name) throw new Error("Hãy nhập tên công việc.");
  const priority = d.priority === "none" ? parts.priority : d.priority;
  return [name, plan && "plan:" + plan, due && "@" + due, priority !== "none" && "!" + priority].filter(Boolean).join(" ");
}

export function capture(content: string, value: string, task: boolean, daily: boolean) {
  const text = value.trim().replace(/\s+/g, " ");
  if (!text) throw new Error("Nội dung trống.");
  const heading = task ? (daily ? "## Trọng tâm hôm nay" : "## Công việc") : "## Ghi chú nhanh";
  const line = task ? "- [ ] " + text : "- " + timeHHmm() + " " + text;
  return insertUnderHeading(content, heading, [line], true);
}

export function checkLine(content: string, t: TaskEntry) {
  const raw = content.split(/\r?\n/)[t.lineIndex];
  if (raw !== t.raw || !splitTaskLine(raw)) throw new Error("Việc đã thay đổi vị trí. Hãy kiểm tra lại danh sách.");
}

export function changeLine(content: string, t: TaskEntry, change: (raw: string) => string) {
  checkLine(content, t);
  const lines = content.split("\n");
  lines[t.lineIndex] = change(t.raw) + (lines[t.lineIndex].endsWith("\r") ? "\r" : "");
  return lines.join("\n");
}

export function editBody(raw: string, draft: TaskDraft) {
  const p = splitTaskLine(raw)!;
  return raw.slice(0, p.statusPos + 2) + " " + taskBody(draft);
}

export function taskGroups(tasks: TaskEntry[], filter: TaskFilter, key: string, date: string | null, today: string, tag: string) {
  const groups = new Map<string, TaskEntry[]>([["Quá hạn", []], ["Đến hạn trong ngày", []], ["Việc trong ngày", []]]);
  for (const t of tasks) {
    if (t.status === "migrated" || (filter === "done") !== (t.status === "done")) continue;
    if (tag && !t.tags.some(s => s.toLowerCase() === tag.toLowerCase())) continue;
    let name: string;
    if (filter === "context") {
      if (!date) {
        if (t.fileKey !== key) continue;
        name = "Trong ghi chú";
      } else if (t.dueDate && t.dueDate < today) name = "Quá hạn";
      else if (t.dueDate === date) name = "Đến hạn trong ngày";
      else if ((t.plannedDate ?? t.fileDate) === date) name = "Việc trong ngày";
      else continue;
    } else if (filter === "done") name = "Đã hoàn thành";
    else if (filter === "old") {
      if (t.dueDate) continue;
      name = "Chưa đặt hạn";
    } else {
      if (filter !== "all" && t.priority !== filter) continue;
      name = "Chưa hoàn thành";
    }
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(t);
  }
  return [...groups].filter(([, items]) => items.length);
}

export function dueCounts(tasks: TaskEntry[]) {
  const counts = new Map<string, number>();
  for (const t of tasks) if (t.status === "pending" && t.dueDate)
    counts.set(t.dueDate, (counts.get(t.dueDate) ?? 0) + 1);
  return counts;
}

export function renameHeading(content: string, title: string) {
  const value = title.trim().replace(/[\r\n]+/g, " ");
  if (!value) throw new Error("Tiêu đề trống.");
  const lines = content.split("\n");
  const idx = lines.findIndex((line,i) => i < 30 && /^# \S/.test(line));
  if (idx >= 0) lines[idx] = "# " + value + (lines[idx].endsWith("\r") ? "\r" : "");
  else {
    const end = lines[0].trim() === "---" ? lines.findIndex((l,i) => i > 0 && /^(---|\.\.\.)$/.test(l.trim())) : -1;
    lines.splice(end + 1, 0, "# " + value, "");
  }
  return lines.join("\n");
}
