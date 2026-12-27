// Logic thuần định dạng nội dòng (bold/italic/strike/code) trực tiếp trên chuỗi Markdown gốc.
// Bảo toàn hoàn toàn YAML frontmatter, block prefix (#, - [ ], 1., >) và metadata task (!p1, plan:, @due, #tag).
import type { ChangeSpec } from "@codemirror/state";
import { isIsoDate, priorityFromToken, splitTaskLine } from "./taskSyntax";

export type InlineFormat = "bold" | "italic" | "strike" | "code";

export interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  code: boolean;
}

export interface FormatResult {
  changes: ChangeSpec[];
  selection: { anchor: number; head: number };
}

const MARKERS: Record<InlineFormat, string> = {
  bold: "**",
  italic: "*",
  strike: "~~",
  code: "`",
};

/** Trả về số dòng (1-based) kết thúc YAML frontmatter (--- ... ---), hoặc 0 nếu không có. */
export function findFrontmatterEndLine(docText: string): number {
  const lines = docText.split("\n");
  if (lines.length < 2 || lines[0].trimEnd() !== "---") return 0;
  const max = Math.min(lines.length, 40);
  for (let i = 1; i < max; i++) {
    const t = lines[i].trimEnd();
    if (t === "---" || t === "...") return i + 1;
  }
  return 0;
}

/** Độ dài tiền tố đầu dòng cần giữ nguyên (heading, task, bullet, ordered list, quote, indent). */
export function blockPrefixLength(lineText: string): number {
  const task = splitTaskLine(lineText);
  if (task) return task.bodyStart;
  const m = /^([ \t]*(?:#{1,6}[ \t]+|[-*+][ \t]+|\d+\.[ \t]+|(?:>[ \t]?)+|[ \t]*))/.exec(lineText);
  return m ? m[1].length : 0;
}

/** Kiểm tra một token cuối dòng task có phải metadata (priority/plan/due/tag) cần giữ ngoài marker định dạng không. */
function isTaskMetaToken(tok: string): boolean {
  if (!tok) return false;
  if (priorityFromToken(tok)) return true;
  if (tok.startsWith("plan:") && isIsoDate(tok.slice(5))) return true;
  if (tok.startsWith("@") && isIsoDate(tok.slice(1))) return true;
  if (/^#[\p{L}\p{N}_-]+$/u.test(tok)) return true;
  return false;
}

/**
 * Trả về vị trí giới hạn cuối cùng của phần nội dung chữ trên dòng task (trước chuỗi metadata trailing như !p1, @due, plan:, #tag, (↪ ...)).
 * Với dòng không phải task, trả về lineText.length.
 */
export function editableContentEnd(lineText: string): number {
  const task = splitTaskLine(lineText);
  if (!task) return lineText.length;
  let end = lineText.length;
  while (end > task.bodyStart && /[ \t]/.test(lineText[end - 1])) end--;

  // Lùi qua chuỗi metadata trailing từ phải sang trái để giữ nguyên chúng ngoài ** / *.
  while (end > task.bodyStart) {
    const slice = lineText.slice(task.bodyStart, end);
    const carry = /[ \t]*\(↪ \d{4}-\d{2}-\d{2}\)$/.exec(slice);
    if (carry) {
      end -= carry[0].length;
      continue;
    }
    const lastTok = /(?:^|[ \t]+)([^ \t]+)$/.exec(slice);
    if (lastTok && isTaskMetaToken(lastTok[1])) {
      end -= lastTok[0].length;
      continue;
    }
    break;
  }
  return end > task.bodyStart ? end : lineText.length;
}

function countStarsLeft(s: string, pos: number): number {
  let n = 0;
  while (pos - 1 - n >= 0 && s[pos - 1 - n] === "*") n++;
  return n;
}

function countStarsRight(s: string, pos: number): number {
  let n = 0;
  while (pos + n < s.length && s[pos + n] === "*") n++;
  return n;
}

function countInnerStarsLeft(s: string): number {
  let n = 0;
  while (n < s.length && s[n] === "*") n++;
  return n;
}

function countInnerStarsRight(s: string): number {
  let n = 0;
  while (n < s.length && s[s.length - 1 - n] === "*") n++;
  return n;
}

interface SpanMatch {
  from: number;
  to: number;
  innerFrom: number;
  innerTo: number;
}

/** Tìm tất cả span định dạng (cùng 1 dòng) cho loại format chỉ định. */
function findInlineSpans(lineText: string, format: InlineFormat): SpanMatch[] {
  const spans: SpanMatch[] = [];
  if (format === "code") {
    const re = /`([^`\n]+)`/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(lineText))) {
      spans.push({ from: m.index, to: m.index + m[0].length, innerFrom: m.index + 1, innerTo: m.index + m[0].length - 1 });
    }
    return spans;
  }
  if (format === "strike") {
    const re = /~~([^~\n]+)~~/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(lineText))) {
      spans.push({ from: m.index, to: m.index + m[0].length, innerFrom: m.index + 2, innerTo: m.index + m[0].length - 2 });
    }
    return spans;
  }
  if (format === "bold") {
    // Khớp **...** hoặc ***...*** (không nuốt dấu * thứ 3 vào bold).
    const re = /\*\*(?!\s)(.+?)(?<!\s)\*\*/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(lineText))) {
      spans.push({ from: m.index, to: m.index + m[0].length, innerFrom: m.index + 2, innerTo: m.index + m[0].length - 2 });
    }
    return spans;
  }
  // italic: khớp *...* (1 sao) hoặc ***...*** (3 sao), tránh **...** thuần túy.
  const re = /(?<!\*)\*(?!\*)(?!\s)([^\n*]+?)(?<!\s)\*(?!\*)|\*\*\*(?!\s)([^\n*]+?)(?<!\s)\*\*\*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(lineText))) {
    const isTriple = m[0].startsWith("***");
    const outer = m.index;
    const end = m.index + m[0].length;
    spans.push({
      from: outer,
      to: end,
      innerFrom: isTriple ? outer + 1 : outer + 1,
      innerTo: isTriple ? end - 1 : end - 1,
    });
  }
  return spans;
}

/** Chuẩn hóa biên chọn khi 1 đầu nằm trong marker ẩn và đầu kia bao luôn marker đóng/mở (rất hay gặp khi chọn nhiều dòng). */
function alignMarkerBounds(lineText: string, a: number, b: number, format: InlineFormat): [number, number] {
  const seg = lineText.slice(a, b);
  if (format === "bold") {
    if (countStarsLeft(lineText, a) >= 2 && countStarsRight(lineText, b) === 0 && countInnerStarsRight(seg) >= 2 && b - a > 2) {
      return [a, b - 2];
    }
    if (countStarsLeft(lineText, a) === 0 && countStarsRight(lineText, b) >= 2 && countInnerStarsLeft(seg) >= 2 && b - a > 2) {
      return [a + 2, b];
    }
    return [a, b];
  }
  if (format === "italic") {
    if (countStarsLeft(lineText, a) % 2 === 1 && countStarsRight(lineText, b) % 2 === 0 && countInnerStarsRight(seg) % 2 === 1 && b - a > 1) {
      return [a, b - 1];
    }
    if (countStarsLeft(lineText, a) % 2 === 0 && countStarsRight(lineText, b) % 2 === 1 && countInnerStarsLeft(seg) % 2 === 1 && b - a > 1) {
      return [a + 1, b];
    }
    return [a, b];
  }
  const marker = MARKERS[format];
  const ml = marker.length;
  if (lineText.slice(a - ml, a) === marker && lineText.slice(b, b + ml) !== marker && seg.endsWith(marker) && b - a > ml) {
    return [a, b - ml];
  }
  if (lineText.slice(a - ml, a) !== marker && lineText.slice(b, b + ml) === marker && seg.startsWith(marker) && b - a > ml) {
    return [a + ml, b];
  }
  return [a, b];
}

function hasFormatAtRange(lineText: string, rawA: number, rawB: number, format: InlineFormat): boolean {
  const [a, b] = alignMarkerBounds(lineText, rawA, rawB, format);
  if (a >= b) return false;
  const marker = MARKERS[format];
  const seg = lineText.slice(a, b);

  if (format === "bold") {
    if (countStarsLeft(lineText, a) >= 2 && countStarsRight(lineText, b) >= 2) return true;
    const il = countInnerStarsLeft(seg);
    const ir = countInnerStarsRight(seg);
    if (il >= 2 && ir >= 2 && seg.length > il + ir && !seg.slice(2, -2).includes("**")) return true;
  } else if (format === "italic") {
    const l = countStarsLeft(lineText, a);
    const r = countStarsRight(lineText, b);
    if (l % 2 === 1 && r % 2 === 1) return true;
    const il = countInnerStarsLeft(seg);
    const ir = countInnerStarsRight(seg);
    if (il % 2 === 1 && ir % 2 === 1 && seg.length > il + ir) {
      const inner = seg.slice(1, -1);
      if (!/(?<!\*)\*(?!\*)/.test(inner)) return true;
    }
  } else {
    const ml = marker.length;
    if (lineText.slice(a - ml, a) === marker && lineText.slice(b, b + ml) === marker) return true;
    if (seg.startsWith(marker) && seg.endsWith(marker) && seg.length > ml * 2 && !seg.slice(ml, -ml).includes(marker)) {
      return true;
    }
  }

  // Hoặc nằm trọn bên trong một span có sẵn trên dòng
  return findInlineSpans(lineText, format).some((sp) => a >= sp.innerFrom && b <= sp.innerTo);
}

/** Cắt khoảng trắng hai đầu trong phạm vi [from, to] để marker sát chữ đúng chuẩn CommonMark. */
function trimRange(lineText: string, from: number, to: number): [number, number] {
  let a = from;
  let b = to;
  while (a < b && /[ \t]/.test(lineText[a])) a++;
  while (b > a && /[ \t]/.test(lineText[b - 1])) b--;
  return [a, b];
}

/** Mở rộng con trỏ rỗng sang từ Unicode tại vị trí con trỏ. */
function wordRangeAt(lineText: string, pos: number, minPos: number, maxPos: number): [number, number] | null {
  const isWord = (ch: string) => /[\p{L}\p{N}_]/u.test(ch);
  let a = pos;
  let b = pos;
  if (a < maxPos && isWord(lineText[a])) {
    while (a > minPos && isWord(lineText[a - 1])) a--;
    while (b < maxPos && isWord(lineText[b])) b++;
    return [a, b];
  }
  if (a > minPos && isWord(lineText[a - 1])) {
    while (a > minPos && isWord(lineText[a - 1])) a--;
    return [a, b];
  }
  return null;
}

interface LineEdit {
  from: number;
  to: number;
  insert: string;
  newSelFrom: number;
  newSelTo: number;
}

/** Tính toán chỉnh sửa cho 1 đoạn [a, b] (đã trim khoảng trắng, 0-based trong lineText). */
function editLineSegment(lineText: string, rawA: number, rawB: number, format: InlineFormat, forceRemove?: boolean): LineEdit {
  const [a, b] = alignMarkerBounds(lineText, rawA, rawB, format);
  const marker = MARKERS[format];
  const ml = marker.length;
  const seg = lineText.slice(a, b);
  const remove = forceRemove ?? hasFormatAtRange(lineText, a, b, format);

  if (remove) {
    // 1. Marker nằm ngay bên ngoài [a, b]
    if (format === "bold" && countStarsLeft(lineText, a) >= 2 && countStarsRight(lineText, b) >= 2) {
      return { from: a - 2, to: b + 2, insert: seg, newSelFrom: a - 2, newSelTo: a - 2 + seg.length };
    }
    if (format === "italic" && countStarsLeft(lineText, a) % 2 === 1 && countStarsRight(lineText, b) % 2 === 1) {
      return { from: a - 1, to: b + 1, insert: seg, newSelFrom: a - 1, newSelTo: a - 1 + seg.length };
    }
    if ((format === "strike" || format === "code") && lineText.slice(a - ml, a) === marker && lineText.slice(b, b + ml) === marker) {
      return { from: a - ml, to: b + ml, insert: seg, newSelFrom: a - ml, newSelTo: a - ml + seg.length };
    }

    // 2. Marker nằm ở đầu/cuối ngay bên trong [a, b]
    if (format === "bold" && countInnerStarsLeft(seg) >= 2 && countInnerStarsRight(seg) >= 2 && seg.length > 4) {
      const inner = seg.slice(2, -2);
      return { from: a, to: b, insert: inner, newSelFrom: a, newSelTo: a + inner.length };
    }
    if (format === "italic" && countInnerStarsLeft(seg) % 2 === 1 && countInnerStarsRight(seg) % 2 === 1 && seg.length > 2) {
      const inner = seg.slice(1, -1);
      return { from: a, to: b, insert: inner, newSelFrom: a, newSelTo: a + inner.length };
    }
    if ((format === "strike" || format === "code") && seg.startsWith(marker) && seg.endsWith(marker) && seg.length > ml * 2) {
      const inner = seg.slice(ml, -ml);
      return { from: a, to: b, insert: inner, newSelFrom: a, newSelTo: a + inner.length };
    }

    // 3. [a, b] nằm bên trong một span lớn hơn -> tách span sạch chuẩn CommonMark
    const enclosing = findInlineSpans(lineText, format).find((sp) => a >= sp.innerFrom && b <= sp.innerTo);
    if (enclosing) {
      const leftRaw = lineText.slice(enclosing.innerFrom, a);
      const rightRaw = lineText.slice(b, enclosing.innerTo);

      const leftTrimEnd = leftRaw.trimEnd();
      const leftTrail = leftRaw.slice(leftTrimEnd.length);
      const leftOut = leftTrimEnd ? marker + leftTrimEnd + marker + leftTrail : leftRaw;

      const rightTrimStart = rightRaw.trimStart();
      const rightLead = rightRaw.slice(0, rightRaw.length - rightTrimStart.length);
      const rightOut = rightTrimStart ? rightLead + marker + rightTrimStart + marker : rightRaw;

      const insert = leftOut + seg + rightOut;
      const newSelFrom = enclosing.from + leftOut.length;
      return { from: enclosing.from, to: enclosing.to, insert, newSelFrom, newSelTo: newSelFrom + seg.length };
    }

    // Không tìm thấy gì để gỡ -> giữ nguyên
    return { from: a, to: b, insert: seg, newSelFrom: a, newSelTo: b };
  }

  // Thêm định dạng (bọc marker)
  const insert = marker + seg + marker;
  return { from: a, to: b, insert, newSelFrom: a + ml, newSelTo: a + ml + seg.length };
}

/**
 * Tính các thay đổi định dạng nội dòng cho vùng chọn `[from, to]` (0-based trên toàn tài liệu).
 * Trả về `null` nếu không có nội dung hợp lệ để định dạng (vd: dòng trống, frontmatter).
 */
export function computeInlineFormatChanges(
  docText: string,
  from: number,
  to: number,
  format: InlineFormat,
): FormatResult | null {
  const fmEndLine = findFrontmatterEndLine(docText);
  const lines = docText.split("\n");

  // Tính offset bắt đầu của mỗi dòng (1-based index -> char offset)
  const lineStarts: number[] = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    lineStarts.push(offset);
    offset += lines[i].length + 1;
  }

  const lineOfPos = (pos: number) => {
    let lo = 0;
    let hi = lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo; // 0-based
  };

  const startIdx = lineOfPos(from);
  const endIdx = lineOfPos(to);

  // Trường hợp con trỏ rỗng trên 1 dòng: mở rộng sang từ tại con trỏ
  if (from === to) {
    if (startIdx + 1 <= fmEndLine) return null;
    const lineText = lines[startIdx];
    const lineStart = lineStarts[startIdx];
    const prefixEnd = blockPrefixLength(lineText);
    const contentEnd = editableContentEnd(lineText);
    const localPos = from - lineStart;
    if (localPos < prefixEnd || localPos > contentEnd) return null;
    const word = wordRangeAt(lineText, localPos, prefixEnd, contentEnd);
    if (!word) return null;
    const ed = editLineSegment(lineText, word[0], word[1], format);
    const delta = ed.newSelFrom - word[0];
    const newCaret = lineStart + Math.max(ed.newSelFrom, Math.min(ed.newSelTo, localPos + delta));
    return {
      changes: [{ from: lineStart + ed.from, to: lineStart + ed.to, insert: ed.insert }],
      selection: { anchor: newCaret, head: newCaret },
    };
  }

  // Thu thập các đoạn hợp lệ trên từng dòng
  interface TargetSeg {
    lineIdx: number;
    lineStart: number;
    lineText: string;
    a: number;
    b: number;
    hasFormat: boolean;
  }
  const targets: TargetSeg[] = [];

  for (let i = startIdx; i <= endIdx; i++) {
    if (i + 1 <= fmEndLine) continue;
    const lineText = lines[i];
    if (!lineText.trim()) continue;
    const lineStart = lineStarts[i];
    const rawFrom = i === startIdx ? from - lineStart : 0;
    const rawTo = i === endIdx ? to - lineStart : lineText.length;

    const prefixEnd = blockPrefixLength(lineText);
    const contentEnd = editableContentEnd(lineText);
    const clampedFrom = Math.max(rawFrom, prefixEnd);
    // Nếu vùng chọn bao trọn cả dòng task tới cuối dòng, dừng trước metadata trailing để bảo toàn !p1/@due/plan:/#tag.
    const clampedTo = rawTo > contentEnd && clampedFrom < contentEnd ? contentEnd : rawTo;
    if (clampedFrom >= clampedTo) continue;

    const [a, b] = trimRange(lineText, clampedFrom, clampedTo);
    if (a >= b) continue;

    targets.push({
      lineIdx: i,
      lineStart,
      lineText,
      a,
      b,
      hasFormat: hasFormatAtRange(lineText, a, b, format),
    });
  }

  if (!targets.length) return null;

  const allHaveFormat = targets.every((t) => t.hasFormat);
  const changes: ChangeSpec[] = [];
  let shift = 0;
  let newFrom = from;
  let newTo = to;

  targets.forEach((t, idx) => {
    const ed = editLineSegment(t.lineText, t.a, t.b, format, allHaveFormat);
    const absFrom = t.lineStart + ed.from;
    const absTo = t.lineStart + ed.to;
    if (ed.insert !== t.lineText.slice(ed.from, ed.to)) {
      changes.push({ from: absFrom, to: absTo, insert: ed.insert });
    }
    const selFromAfter = t.lineStart + ed.newSelFrom + shift;
    const selToAfter = t.lineStart + ed.newSelTo + shift;
    if (idx === 0) newFrom = selFromAfter;
    if (idx === targets.length - 1) newTo = selToAfter;
    shift += ed.insert.length - (ed.to - ed.from);
  });

  if (!changes.length) return null;
  return { changes, selection: { anchor: newFrom, head: newTo } };
}

/** Trả về trạng thái bật/tắt của từng định dạng tại vùng chọn `[from, to]`. */
export function getActiveFormats(docText: string, from: number, to: number): ActiveFormats {
  const fmEndLine = findFrontmatterEndLine(docText);
  const lines = docText.split("\n");
  const lineStarts: number[] = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    lineStarts.push(offset);
    offset += lines[i].length + 1;
  }

  const lineOfPos = (pos: number) => {
    let lo = 0;
    let hi = lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  const startIdx = lineOfPos(from);
  const endIdx = lineOfPos(to);
  const segs: { lineText: string; a: number; b: number }[] = [];

  for (let i = startIdx; i <= endIdx; i++) {
    if (i + 1 <= fmEndLine) continue;
    const lineText = lines[i];
    if (!lineText.trim()) continue;
    const lineStart = lineStarts[i];
    const rawFrom = i === startIdx ? from - lineStart : 0;
    const rawTo = i === endIdx ? to - lineStart : lineText.length;
    const prefixEnd = blockPrefixLength(lineText);
    const contentEnd = editableContentEnd(lineText);
    const clampedFrom = Math.max(rawFrom, prefixEnd);
    const clampedTo = rawTo > contentEnd && clampedFrom < contentEnd ? contentEnd : rawTo;
    const [a, b] = trimRange(lineText, clampedFrom, clampedTo);
    if (a < b) segs.push({ lineText, a, b });
  }

  if (!segs.length) return { bold: false, italic: false, strike: false, code: false };
  const check = (f: InlineFormat) => segs.every((s) => hasFormatAtRange(s.lineText, s.a, s.b, f));
  return {
    bold: check("bold"),
    italic: check("italic"),
    strike: check("strike"),
    code: check("code"),
  };
}
