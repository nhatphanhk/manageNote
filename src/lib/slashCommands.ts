// Logic thuần cho menu chèn nhanh bằng `/` ở đầu dòng trống.
// Bỏ qua 21/12, URL, văn bản dán, frontmatter, code block và tự đóng giữ nguyên chữ nếu gõ đường dẫn.
import { fold } from "./taskSyntax";
import { findFrontmatterEndLine } from "./markdownFormat";

export type SlashIconName = "h1" | "h2" | "h3" | "task" | "bullet" | "ordered" | "quote";

export interface SlashItem {
  id: string;
  label: string;
  description: string;
  insert: string;
  icon: SlashIconName;
  keywords: string;
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: "h1", label: "Tiêu đề lớn", description: "Tiêu đề cấp 1", insert: "# ", icon: "h1", keywords: "h1 tieu de lon heading 1" },
  { id: "h2", label: "Tiêu đề mục", description: "Tiêu đề cấp 2", insert: "## ", icon: "h2", keywords: "h2 tieu de muc heading 2" },
  { id: "h3", label: "Tiêu đề nhỏ", description: "Tiêu đề cấp 3", insert: "### ", icon: "h3", keywords: "h3 tieu de nho heading 3" },
  { id: "task", label: "Danh sách việc", description: "Công việc có ô tích", insert: "- [ ] ", icon: "task", keywords: "task viec todo checkbox o tich cong viec" },
  { id: "bullet", label: "Danh sách chấm", description: "Gạch đầu dòng", insert: "- ", icon: "bullet", keywords: "list bullet danh sach cham gach dau dong" },
  { id: "ordered", label: "Danh sách đánh số", description: "Đánh số thứ tự 1. 2. 3.", insert: "1. ", icon: "ordered", keywords: "number ordered danh sach so thu tu 1" },
  { id: "quote", label: "Trích dẫn", description: "Khối trích dẫn", insert: "> ", icon: "quote", keywords: "quote trich dan blockquote" },
];

export interface SlashTrigger {
  /** Vị trí bắt đầu dấu `/` (0-based tính trong dòng). */
  slashOffset: number;
  /** Phần từ khóa sau dấu `/` (không chứa khoảng trắng hay `/` thứ hai). */
  query: string;
}

/** Kiểm tra dòng (1-based) có nằm trong khối YAML frontmatter hoặc fenced code block (``` / ~~~) không. */
export function isBlockedSlashLine(docText: string, lineNumber1Based: number): boolean {
  const fmEnd = findFrontmatterEndLine(docText);
  if (fmEnd > 0 && lineNumber1Based <= fmEnd) return true;

  const lines = docText.split("\n");
  let fenceChar: "`" | "~" | null = null;
  let fenceLen = 0;
  for (let i = 0; i < Math.min(lineNumber1Based - 1, lines.length); i++) {
    const m = /^[ \t]*(`{3,}|~{3,})/.exec(lines[i]);
    if (!m) continue;
    const ch = m[1][0] as "`" | "~";
    const len = m[1].length;
    if (!fenceChar) {
      fenceChar = ch;
      fenceLen = len;
    } else if (ch === fenceChar && len >= fenceLen && lines[i].trim().slice(len).trim() === "") {
      fenceChar = null;
      fenceLen = 0;
    }
  }
  return fenceChar !== null;
}

/**
 * Nhận diện ngữ cảnh kích hoạt menu `/` trên dòng hiện tại.
 * - Chỉ khớp khi `/` nằm ở đầu dòng (hoặc ngay sau thụt lề), phần sau con trỏ trống.
 * - Không khớp ngày `21/12`, URL `https://...`, chuỗi có `/` thứ 2 (`/etc/hosts`) hay có khoảng trắng.
 */
export function detectSlashTrigger(lineText: string, colInLine: number, blocked = false): SlashTrigger | null {
  if (blocked) return null;
  if (colInLine <= 0 || colInLine > lineText.length) return null;
  if (lineText.slice(colInLine).trim() !== "") return null;

  const before = lineText.slice(0, colInLine);
  const m = /^([ \t]*)\/([^\s\/]*)$/.exec(before);
  if (!m) return null;

  return { slashOffset: m[1].length, query: m[2] };
}

/** Lọc danh sách mục chèn theo từ khóa sau `/` (không phân biệt dấu tiếng Việt). */
export function filterSlashItems(query: string): SlashItem[] {
  const q = fold(query.trim());
  if (!q) return SLASH_ITEMS;
  return SLASH_ITEMS.filter((item) => {
    const hay = fold(`${item.id} ${item.label} ${item.keywords}`);
    return hay.includes(q);
  });
}
