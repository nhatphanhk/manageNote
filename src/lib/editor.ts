// CodeMirror 6 tối giản: 1 EditorView duy nhất, thay EditorState khi chuyển note.
import { Annotation, Compartment, EditorSelection, EditorState, Prec, type ChangeSpec, type Extension } from "@codemirror/state";
import {
  Decoration, EditorView, MatchDecorator, ViewPlugin, drawSelection, highlightActiveLine, keymap, lineNumbers,
  type DecorationSet, type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, LanguageSupport, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import type { Priority } from "./types";
import { setPriorityLine, toggleTaskFormat, toggleTaskLine } from "./taskSyntax";
import { timeHHmm } from "./dates";

export interface EditorCallbacks {
  onChange: () => void;
  onCursor: (line: number, col: number) => void;
  onSaveNow: () => void;
}

export interface EditorOptions {
  fontSize: number;
  tabSize: number;
  lineNumbers: boolean;
}

/** Đánh dấu thay đổi đến từ đồng bộ (không phải người dùng gõ) -> không kích hoạt autosave. */
const syncAnnotation = Annotation.define<boolean>();

const highlight = HighlightStyle.define([
  { tag: t.heading1, class: "md-h md-h1" },
  { tag: t.heading2, class: "md-h md-h2" },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], class: "md-h" },
  { tag: t.strong, class: "md-strong" },
  { tag: t.emphasis, class: "md-em" },
  { tag: t.strikethrough, class: "md-strike" },
  { tag: [t.monospace], class: "md-code" },
  { tag: [t.link, t.url], class: "md-link" },
  { tag: t.quote, class: "md-quote" },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], class: "md-meta" },
  { tag: t.list, class: "md-list" },
]);

function markPlugin(re: RegExp, cls: (m: RegExpExecArray) => string | null, groupOffset = 0) {
  const deco = new MatchDecorator({
    regexp: re,
    decorate: (add, from, to, m) => {
      const c = cls(m);
      if (c) add(from + (groupOffset ? m[groupOffset].length : 0), to, Decoration.mark({ class: c }));
    },
  });
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = deco.createDeco(view);
      }
      update(u: ViewUpdate) {
        this.decorations = deco.updateDeco(u, this.decorations);
      }
    },
    { decorations: (v) => v.decorations },
  );
}

const tokenDecorations = [
  markPlugin(/^[ \t]*- \[[xX]\].*$/gm, () => "cm-task-done"),
  markPlugin(/^[ \t]*- \[>\].*$/gm, () => "cm-task-migrated"),
  markPlugin(/(^|\s)(![pP][123])(?=\s|$)/g, (m) => "tok-prio tok-" + m[2].slice(1).toLowerCase(), 1),
  markPlugin(/(^|\s)(#[A-Za-z0-9_-]+)/g, () => "tok-tag", 1),
  markPlugin(/(^|\s)((?:plan:|@)\d{4}-\d{2}-\d{2})(?=\s|$)/g, () => "tok-due", 1),
  markPlugin(/\(↪ \d{4}-\d{2}-\d{2}\)/g, () => "tok-carry"),
];

/** Làm mờ YAML frontmatter (--- ... ---) để không bị hiểu nhầm thành heading setext. */
function frontmatterDeco(state: EditorState): DecorationSet {
  const doc = state.doc;
  if (doc.lines < 2 || doc.line(1).text.trimEnd() !== "---") return Decoration.none;
  for (let n = 2; n <= Math.min(doc.lines, 40); n++) {
    const tx = doc.line(n).text.trimEnd();
    if (tx === "---" || tx === "...") {
      const deco = Decoration.line({ class: "cm-frontmatter" });
      return Decoration.set(Array.from({ length: n }, (_, i) => deco.range(doc.line(i + 1).from)));
    }
  }
  return Decoration.none;
}

const frontmatterPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = frontmatterDeco(view.state);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = frontmatterDeco(u.state);
    }
  },
  { decorations: (v) => v.decorations },
);

function minimalChange(from: number, oldText: string, newText: string): ChangeSpec | null {
  if (oldText === newText) return null;
  let p = 0;
  while (p < oldText.length && p < newText.length && oldText[p] === newText[p]) p++;
  let s = 0;
  while (s < oldText.length - p && s < newText.length - p && oldText[oldText.length - 1 - s] === newText[newText.length - 1 - s]) s++;
  return { from: from + p, to: from + oldText.length - s, insert: newText.slice(p, newText.length - s) };
}

/** Áp dụng f lên mọi dòng có con trỏ/vùng chọn. */
function transformLines(view: EditorView, f: (line: string) => string): boolean {
  const { state } = view;
  const seen = new Set<number>();
  const changes: ChangeSpec[] = [];
  let caretToEnd: number | null = null;
  for (const r of state.selection.ranges) {
    const a = state.doc.lineAt(r.from).number;
    const b = state.doc.lineAt(r.to).number;
    for (let n = a; n <= b; n++) {
      if (seen.has(n)) continue;
      seen.add(n);
      const line = state.doc.line(n);
      const ch = minimalChange(line.from, line.text, f(line.text));
      if (ch) changes.push(ch);
      if (state.selection.ranges.length === 1 && r.empty && r.head === line.to) caretToEnd = n;
    }
  }
  if (!changes.length) return true;
  const changeSet = state.changes(changes);
  let selection = state.selection.map(changeSet);
  if (caretToEnd !== null) {
    const newDoc = changeSet.apply(state.doc);
    selection = EditorSelection.single(newDoc.line(caretToEnd).to);
  }
  view.dispatch({ changes: changeSet, selection, scrollIntoView: true, userEvent: "input" });
  return true;
}

const setPrio = (p: Priority) => (view: EditorView) => transformLines(view, (l) => setPriorityLine(l, p));

export class NoteEditorController {
  view: EditorView;
  private cb: EditorCallbacks;
  private optsComp = new Compartment();
  private gutterComp = new Compartment();
  private opts: EditorOptions;

  constructor(parent: HTMLElement, cb: EditorCallbacks, opts: EditorOptions) {
    this.cb = cb;
    this.opts = opts;
    this.view = new EditorView({ parent, state: this.createState("") });
  }

  private optionExtensions(o: EditorOptions): Extension {
    return [
      EditorState.tabSize.of(o.tabSize),
      indentUnit.of(" ".repeat(o.tabSize)),
      EditorView.theme({ "&": { fontSize: o.fontSize + "px" } }),
    ];
  }

  private createState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        Prec.highest(
          keymap.of([
            { key: "Mod-Enter", run: (v) => transformLines(v, toggleTaskLine) },
            { key: "Mod-Shift-x", run: (v) => transformLines(v, toggleTaskFormat) },
            { key: "Alt-1", run: setPrio("p1") },
            { key: "Alt-2", run: setPrio("p2") },
            { key: "Alt-3", run: setPrio("p3") },
            { key: "Alt-0", run: setPrio("none") },
            {
              key: "Mod-Shift-t",
              run: (v) => {
                v.dispatch(v.state.replaceSelection(timeHHmm() + " "));
                return true;
              },
            },
            {
              key: "Mod-s",
              run: () => {
                this.cb.onSaveNow();
                return true;
              },
            },
          ]),
        ),
        history(),
        drawSelection(),
        highlightActiveLine(),
        EditorView.lineWrapping,
        // Chỉ dùng ngôn ngữ Markdown (GFM), không gọi markdown() để tránh kéo theo lang-html/css/js.
        new LanguageSupport(markdownLanguage),
        keymap.of(markdownKeymap),
        syntaxHighlighting(highlight),
        tokenDecorations,
        frontmatterPlugin,
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        this.gutterComp.of(this.opts.lineNumbers ? lineNumbers() : []),
        this.optsComp.of(this.optionExtensions(this.opts)),
        EditorView.contentAttributes.of({ spellcheck: "false", "aria-label": "Trình soạn thảo ghi chú" }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !u.transactions.some((tr) => tr.annotation(syncAnnotation))) this.cb.onChange();
          if (u.selectionSet || u.docChanged) {
            const head = u.state.selection.main.head;
            const line = u.state.doc.lineAt(head);
            this.cb.onCursor(line.number, head - line.from + 1);
          }
        }),
      ],
    });
  }

  /** Mở note khác: thay toàn bộ state (reset undo history), giữ nguyên DOM. */
  setDocument(content: string, lineIndex?: number) {
    this.view.setState(this.createState(content));
    if (lineIndex !== undefined) this.goToLine(lineIndex);
    else this.cb.onCursor(1, 1);
  }

  /** Đồng bộ nội dung mới của cùng note (Task Panel / file watcher) mà không làm nhảy con trỏ. */
  syncContent(content: string) {
    const ch = minimalChange(0, this.view.state.doc.toString(), content);
    if (ch) this.view.dispatch({ changes: ch, annotations: [syncAnnotation.of(true)] });
  }

  toggleTask() {
    transformLines(this.view, toggleTaskLine);
    this.focus();
  }

  setPriority(p: Priority) {
    transformLines(this.view, (l) => setPriorityLine(l, p));
    this.focus();
  }

  insertTime() {
    this.view.dispatch(this.view.state.replaceSelection(timeHHmm() + " "));
    this.focus();
  }

  /** Sửa đúng 1 dòng (0-based) như người dùng gõ -> kích hoạt autosave. */
  editLine(lineIndex: number, f: (line: string) => string): boolean {
    const doc = this.view.state.doc;
    if (lineIndex < 0 || lineIndex >= doc.lines) return false;
    const line = doc.line(lineIndex + 1);
    const ch = minimalChange(line.from, line.text, f(line.text));
    if (ch) this.view.dispatch({ changes: ch, userEvent: "input" });
    return true;
  }

  lineText(lineIndex: number): string | null {
    const doc = this.view.state.doc;
    return lineIndex >= 0 && lineIndex < doc.lines ? doc.line(lineIndex + 1).text : null;
  }

  getContent(): string {
    return this.view.state.doc.toString();
  }

  goToLine(lineIndex: number) {
    const doc = this.view.state.doc;
    const line = doc.line(Math.min(Math.max(lineIndex + 1, 1), doc.lines));
    this.view.dispatch({
      selection: EditorSelection.cursor(line.to),
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    this.focus();
  }

  focus() {
    this.view.focus();
  }

  reconfigure(o: EditorOptions) {
    this.opts = o;
    this.view.dispatch({
      effects: [this.optsComp.reconfigure(this.optionExtensions(o)), this.gutterComp.reconfigure(o.lineNumbers ? lineNumbers() : [])],
    });
  }

  destroy() {
    this.view.destroy();
  }
}
