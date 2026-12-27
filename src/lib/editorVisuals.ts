// Lớp hiển thị trực quan kiểu Notion trên nền CodeMirror 6 (Single Source of Truth = chuỗi Markdown gốc).
// Luôn ẩn các dấu Markdown định dạng (#, **, *, ~~, `, - [ ], -, >) kể cả khi đặt con trỏ trên dòng,
// đồng thời giữ nguyên 100% YAML frontmatter, danh sách đánh số và metadata công việc trong tài liệu.
import { RangeSetBuilder, StateField, type EditorState, type RangeSet, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { splitTaskLine, statusFromChar, toggleTaskFormat, toggleTaskLine } from "./taskSyntax";
import { findFrontmatterEndLine } from "./markdownFormat";
import type { TaskStatus } from "./types";

class HiddenFrontmatterWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("div");
    el.className = "cm-fm-hidden";
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

class TaskCheckboxWidget extends WidgetType {
  constructor(readonly status: TaskStatus) {
    super();
  }
  eq(other: TaskCheckboxWidget) {
    return other.status === this.status;
  }
  toDOM(view: EditorView) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cm-task-box cm-task-" + this.status;
    btn.tabIndex = -1;
    btn.setAttribute("role", "checkbox");
    btn.setAttribute("aria-checked", this.status === "done" ? "true" : "false");
    btn.setAttribute(
      "aria-label",
      this.status === "done" ? "Đánh dấu chưa xong" : this.status === "migrated" ? "Việc đã chuyển ngày" : "Đánh dấu hoàn thành",
    );
    if (this.status === "done") {
      btn.innerHTML =
        '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.2 8.4 6.5 11.7 13 4.8" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    } else if (this.status === "migrated") {
      btn.textContent = "↪";
      btn.disabled = true;
    }

    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (this.status === "migrated") return;
      const pos = view.posAtDOM(btn);
      const line = view.state.doc.lineAt(pos);
      const next = toggleTaskLine(line.text);
      if (next !== line.text) {
        view.dispatch({
          changes: { from: line.from, to: line.to, insert: next },
          userEvent: "input",
        });
      }
      view.focus();
    });
    return btn;
  }
  ignoreEvent() {
    return true;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-md-bullet";
    span.setAttribute("aria-hidden", "true");
    span.textContent = "•";
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const hr = document.createElement("span");
    hr.className = "cm-md-hr";
    hr.setAttribute("aria-hidden", "true");
    return hr;
  }
  ignoreEvent() {
    return true;
  }
}

interface VisualBundle {
  deco: DecorationSet;
  atomic: RangeSet<Decoration>;
  fmEndLine: number;
}

interface DecoItem {
  from: number;
  to: number;
  deco: Decoration;
  atomic?: boolean;
}

function buildVisualDecorations(state: EditorState): VisualBundle {
  const doc = state.doc;
  const text = doc.toString();
  const fmEndLine = findFrontmatterEndLine(text);

  const items: DecoItem[] = [];
  const replaceSpans: [number, number][] = [];

  const addReplace = (from: number, to: number, deco: Decoration, atomic = true) => {
    if (from >= to) return;
    // Tránh chồng lấn replace range (CodeMirror cấm hai replace cắt nhau).
    if (replaceSpans.some(([a, b]) => from < b && to > a)) return;
    replaceSpans.push([from, to]);
    items.push({ from, to, deco, atomic });
  };

  // 1. Ẩn khối YAML frontmatter (giữ nguyên 100% trong chuỗi Markdown gốc).
  let fmEndPos = 0;
  if (fmEndLine > 0 && fmEndLine <= doc.lines) {
    const lastFm = doc.line(fmEndLine);
    fmEndPos = lastFm.to;
    // Ẩn luôn dòng trắng nối liền sau frontmatter bằng block replace trên các dòng 1..fmEndLine.
    const replaceTo = fmEndLine < doc.lines ? doc.line(fmEndLine + 1).from - 1 : lastFm.to;
    addReplace(0, replaceTo, Decoration.replace({ widget: new HiddenFrontmatterWidget(), block: true }), true);
    // Ẩn nốt line-height của dòng cuối frontmatter bằng class đặc biệt nếu cần.
  }

  // 2. Quét từng dòng: nhận diện code fence, heading, task, bullet, ordered, quote, hr.
  let fenceChar: "`" | "~" | null = null;
  let fenceLen = 0;
  const codeBlockLines = new Set<number>();

  for (let n = fmEndLine + 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const lt = line.text;

    const fm = /^[ \t]*(`{3,}|~{3,})/.exec(lt);
    if (fm) {
      const ch = fm[1][0] as "`" | "~";
      const len = fm[1].length;
      if (!fenceChar) {
        fenceChar = ch;
        fenceLen = len;
        codeBlockLines.add(n);
        items.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-md-codeblock cm-md-fence" }) });
        continue;
      } else if (ch === fenceChar && len >= fenceLen && lt.trim().slice(len).trim() === "") {
        fenceChar = null;
        fenceLen = 0;
        codeBlockLines.add(n);
        items.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-md-codeblock cm-md-fence" }) });
        continue;
      }
    }
    if (fenceChar) {
      codeBlockLines.add(n);
      items.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-md-codeblock" }) });
      continue;
    }

    // Task: - [ ] / - [x] / - [X] / - [>]
    const task = splitTaskLine(lt);
    if (task) {
      const st = statusFromChar(task.statusChar);
      const boxFrom = line.from + task.indent;
      const boxTo = line.from + task.bodyStart;
      addReplace(boxFrom, boxTo, Decoration.replace({ widget: new TaskCheckboxWidget(st) }), true);
      items.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-task-line" }) });
      if (st === "done" && boxTo < line.to) {
        items.push({ from: boxTo, to: line.to, deco: Decoration.mark({ class: "cm-task-done-text" }) });
      } else if (st === "migrated" && boxTo < line.to) {
        items.push({ from: boxTo, to: line.to, deco: Decoration.mark({ class: "cm-task-migrated-text" }) });
      }
      continue;
    }

    // Heading: # .. ######
    const hm = /^([ \t]*)(#{1,6})([ \t]+)/.exec(lt);
    if (hm) {
      const level = Math.min(hm[2].length, 3);
      const markFrom = line.from + hm[1].length;
      const markTo = markFrom + hm[2].length + hm[3].length;
      addReplace(markFrom, markTo, Decoration.replace({}), true);
      items.push({ from: line.from, to: line.from, deco: Decoration.line({ class: `cm-md-h cm-md-h${level}` }) });
      continue;
    }

    // Horizontal rule
    if (/^[ \t]*(?:---+|\*\*\*+|___+)[ \t]*$/.test(lt)) {
      addReplace(line.from, line.to, Decoration.replace({ widget: new HrWidget() }), true);
      continue;
    }

    // Bullet list (không phải task)
    const bm = /^([ \t]*)([-*+])([ \t]+)/.exec(lt);
    if (bm) {
      const markFrom = line.from + bm[1].length;
      const markTo = markFrom + bm[2].length + bm[3].length;
      addReplace(markFrom, markTo, Decoration.replace({ widget: new BulletWidget() }), true);
      items.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-md-li" }) });
      continue;
    }

    // Ordered list: giữ nguyên số thứ tự, tô kiểu nhẹ
    const om = /^([ \t]*)(\d+\.)([ \t]+)/.exec(lt);
    if (om) {
      const numFrom = line.from + om[1].length;
      const numTo = numFrom + om[2].length;
      items.push({ from: numFrom, to: numTo, deco: Decoration.mark({ class: "cm-md-ol-num" }) });
      items.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-md-li" }) });
      continue;
    }

    // Blockquote
    const qm = /^([ \t]*)(>[ \t]?)/.exec(lt);
    if (qm) {
      const markFrom = line.from + qm[1].length;
      const markTo = markFrom + qm[2].length;
      addReplace(markFrom, markTo, Decoration.replace({}), true);
      items.push({ from: line.from, to: line.from, deco: Decoration.line({ class: "cm-md-quote" }) });
    }
  }

  // 3. Ẩn dấu định dạng nội dòng (**, *, ~~, `) dựa trên cây cú pháp Lezer Markdown.
  const tree = syntaxTree(state);
  tree.iterate({
    enter(node) {
      if (node.to <= fmEndPos) return false;
      if (node.name === "FencedCode" || node.name === "CodeBlock") return false;
      if (node.name === "EmphasisMark" || node.name === "StrikethroughMark" || node.name === "CodeMark") {
        const lineNum = doc.lineAt(node.from).number;
        if (lineNum <= fmEndLine || codeBlockLines.has(lineNum)) return;
        addReplace(node.from, node.to, Decoration.replace({}), true);
      }
    },
  });

  // Sắp xếp để đưa vào RangeSetBuilder
  const decoBuilder = new RangeSetBuilder<Decoration>();
  const atomicBuilder = new RangeSetBuilder<Decoration>();

  const sortedDeco = [...items].sort((a, b) => a.from - b.from || a.to - b.to || a.deco.startSide - b.deco.startSide);
  for (const it of sortedDeco) {
    decoBuilder.add(it.from, it.to, it.deco);
  }

  const sortedAtomic = items.filter((it) => it.atomic && it.from < it.to).sort((a, b) => a.from - b.from || a.to - b.to);
  for (const it of sortedAtomic) {
    atomicBuilder.add(it.from, it.to, it.deco);
  }

  return {
    deco: decoBuilder.finish(),
    atomic: atomicBuilder.finish(),
    fmEndLine,
  };
}

export const visualField = StateField.define<VisualBundle>({
  create(state) {
    return buildVisualDecorations(state);
  },
  update(value, tr) {
    // Re-build khi document thay đổi hoặc syntax tree cập nhật bất đồng bộ.
    if (tr.docChanged || syntaxTree(tr.state) !== syntaxTree(tr.startState)) {
      return buildVisualDecorations(tr.state);
    }
    return value;
  },
  provide(field) {
    return [
      EditorView.decorations.from(field, (v) => v.deco),
      EditorView.atomicRanges.of((view) => view.state.field(field).atomic),
    ];
  },
});

/** Vị trí bắt đầu dòng nội dung đầu tiên sau YAML frontmatter (hoặc 0 nếu không có frontmatter). */
export function firstEditablePos(state: EditorState): number {
  const fmEnd = findFrontmatterEndLine(state.doc.toString());
  if (fmEnd <= 0 || fmEnd >= state.doc.lines) return 0;
  return state.doc.line(fmEnd + 1).from;
}

/**
 * Phím Backspace và Enter tự nhiên trong chế độ trực quan như Notion:
 * - Chặn Backspace ở đầu bài xóa ngược vào YAML frontmatter đang ẩn.
 * - Backspace ngay sau tiền tố ẩn (# , - [ ] , - , > ) -> bỏ định dạng dòng về đoạn văn thường.
 * - Enter trên dòng task trống -> bỏ checkbox; Enter trên dòng task có chữ -> tiếp tục tạo task mới.
 */
const visualKeymap = keymap.of([
  {
    key: "Backspace",
    run(view) {
      if (view.composing) return false;
      const sel = view.state.selection.main;
      if (!sel.empty) return false;

      const doc = view.state.doc;
      const head = sel.head;
      const fmStart = firstEditablePos(view.state);
      if (fmStart > 0 && head <= fmStart) {
        // Không cho xóa ngược vào khối frontmatter đang ẩn.
        return true;
      }

      const line = doc.lineAt(head);
      const local = head - line.from;

      // Dòng task: Backspace ngay sau checkbox
      const task = splitTaskLine(line.text);
      if (task && local === task.bodyStart) {
        if (task.indent > 0) {
          const step = Math.min(task.indent, view.state.tabSize);
          view.dispatch({
            changes: { from: line.from, to: line.from + step, insert: "" },
            userEvent: "delete",
          });
        } else {
          const plain = toggleTaskFormat(line.text);
          view.dispatch({
            changes: { from: line.from, to: line.to, insert: plain },
            selection: { anchor: line.from },
            userEvent: "delete",
          });
        }
        return true;
      }

      // Tiêu đề: Backspace ngay sau `# ` ẩn
      const hm = /^([ \t]*#{1,6}[ \t]+)/.exec(line.text);
      if (hm && local === hm[1].length) {
        view.dispatch({
          changes: { from: line.from, to: line.from + hm[1].length, insert: "" },
          userEvent: "delete",
        });
        return true;
      }

      // Bullet / Quote: Backspace ngay sau dấu ẩn
      const bq = /^([ \t]*(?:[-*+][ \t]+|>[ \t]?))/.exec(line.text);
      if (bq && local === bq[1].length) {
        view.dispatch({
          changes: { from: line.from, to: line.from + bq[1].length, insert: "" },
          userEvent: "delete",
        });
        return true;
      }

      return false;
    },
  },
  {
    key: "Enter",
    run(view) {
      if (view.composing) return false;
      const sel = view.state.selection.main;
      if (!sel.empty) return false;
      const line = view.state.doc.lineAt(sel.head);
      const task = splitTaskLine(line.text);
      if (!task) return false;

      // Dòng task trống -> Enter bỏ checkbox về dòng trống thường
      if (!task.body && sel.head === line.to) {
        view.dispatch({
          changes: { from: line.from, to: line.to, insert: "" },
          userEvent: "input",
        });
        return true;
      }

      // Dòng task có nội dung -> Enter tạo tiếp dòng task mới cùng thụt lề
      if (sel.head >= line.from + task.bodyStart) {
        const indent = line.text.slice(0, task.indent);
        const prefix = "\n" + indent + "- [ ] ";
        view.dispatch({
          changes: { from: sel.head, to: sel.head, insert: prefix },
          selection: { anchor: sel.head + prefix.length },
          scrollIntoView: true,
          userEvent: "input",
        });
        return true;
      }
      return false;
    },
  },
]);

/** Trọn bộ extension cho chế độ soạn thảo trực quan như Notion. */
export function visualMarkdownExtension(): Extension {
  return [visualField, visualKeymap];
}
