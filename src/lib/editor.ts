// CodeMirror 6 tối giản: 1 EditorView duy nhất, thay EditorState khi chuyển note.
// Hỗ trợ chế độ hiển thị trực quan như Notion (mặc định), thanh định dạng nổi và menu chèn nhanh `/`.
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
import {
  computeInlineFormatChanges, findFrontmatterEndLine, getActiveFormats,
  type ActiveFormats, type InlineFormat,
} from "./markdownFormat";
import { detectSlashTrigger, filterSlashItems, isBlockedSlashLine, type SlashItem } from "./slashCommands";
import { firstEditablePos, visualMarkdownExtension } from "./editorVisuals";

export interface SelectionBarState {
  top: number;
  bottom: number;
  left: number;
  formats: ActiveFormats;
}

export interface SlashMenuState {
  top: number;
  bottom: number;
  left: number;
  query: string;
  items: SlashItem[];
  selectedIndex: number;
  slashFrom: number;
  replaceTo: number;
}

export interface EditorCallbacks {
  onChange: () => void;
  onCursor: (line: number, col: number) => void;
  onSaveNow: () => void;
  onSelectionBar?: (state: SelectionBarState | null) => void;
  onSlashMenu?: (state: SlashMenuState | null) => void;
}

export interface EditorOptions {
  fontSize: number;
  tabSize: number;
  lineNumbers: boolean;
  visualMode?: boolean;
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

/** Token metadata (priority, tag, plan, due, carry-over) — dùng ở cả chế độ trực quan và Markdown gốc. */
const sharedTokenDecorations = [
  markPlugin(/(^|\s)(![pP][123])(?=\s|$)/g, (m) => "tok-prio tok-" + m[2].slice(1).toLowerCase(), 1),
  markPlugin(/(^|\s)(#[\p{L}\p{N}_-]+)/gu, () => "tok-tag", 1),
  markPlugin(/(^|\s)((?:plan:|@)\d{4}-\d{2}-\d{2})(?=\s|$)/g, () => "tok-due", 1),
  markPlugin(/\(↪ \d{4}-\d{2}-\d{2}\)/g, () => "tok-carry"),
];

/** Chỉ dùng ở chế độ Markdown gốc (khi chế độ trực quan tắt). */
const rawTaskDecorations = [
  markPlugin(/^[ \t]*- \[[xX]\].*$/gm, () => "cm-task-done"),
  markPlugin(/^[ \t]*- \[>\].*$/gm, () => "cm-task-migrated"),
];

/** Làm mờ YAML frontmatter ở chế độ Markdown gốc. */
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
  private visualComp = new Compartment();
  private opts: Required<EditorOptions>;

  private pointerDown = false;
  private slashState: SlashMenuState | null = null;
  private selectionBarOpen = false;
  private cleanupListeners: (() => void)[] = [];

  constructor(parent: HTMLElement, cb: EditorCallbacks, opts: EditorOptions) {
    this.cb = cb;
    this.opts = { visualMode: true, ...opts };
    this.view = new EditorView({ parent, state: this.createState("") });
    this.bindDomListeners();
  }

  private bindDomListeners() {
    const onMouseDown = () => {
      this.pointerDown = true;
      if (this.selectionBarOpen) this.emitSelectionBar(null);
    };
    const onMouseUp = () => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      this.refreshSelectionBar();
    };
    const onScroll = () => {
      if (this.selectionBarOpen) this.refreshSelectionBar();
      if (this.slashState) this.refreshSlashPosition();
    };
    const onResize = () => {
      if (this.selectionBarOpen) this.refreshSelectionBar();
      if (this.slashState) this.refreshSlashPosition();
    };

    this.view.dom.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    this.view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    this.cleanupListeners.push(
      () => this.view.dom.removeEventListener("mousedown", onMouseDown),
      () => window.removeEventListener("mouseup", onMouseUp),
      () => this.view.scrollDOM.removeEventListener("scroll", onScroll),
      () => window.removeEventListener("resize", onResize),
    );
  }

  private emitSelectionBar(state: SelectionBarState | null) {
    this.selectionBarOpen = state !== null;
    this.cb.onSelectionBar?.(state);
  }

  private emitSlashMenu(state: SlashMenuState | null) {
    this.slashState = state;
    this.cb.onSlashMenu?.(state);
  }

  private refreshSelectionBar() {
    if (this.pointerDown || this.view.composing || !this.view.hasFocus || this.slashState) {
      if (this.selectionBarOpen) this.emitSelectionBar(null);
      return;
    }
    const sel = this.view.state.selection.main;
    if (sel.empty) {
      if (this.selectionBarOpen) this.emitSelectionBar(null);
      return;
    }
    const docText = this.view.state.doc.toString();
    const fmEnd = findFrontmatterEndLine(docText);
    const startLine = this.view.state.doc.lineAt(sel.from).number;
    const endLine = this.view.state.doc.lineAt(sel.to).number;
    if (fmEnd > 0 && endLine <= fmEnd) {
      if (this.selectionBarOpen) this.emitSelectionBar(null);
      return;
    }
    const fromPos = fmEnd > 0 && startLine <= fmEnd ? firstEditablePos(this.view.state) : sel.from;
    const c1 = this.view.coordsAtPos(fromPos);
    const c2 = this.view.coordsAtPos(sel.to);
    if (!c1 && !c2) {
      if (this.selectionBarOpen) this.emitSelectionBar(null);
      return;
    }
    const scroller = this.view.scrollDOM.getBoundingClientRect();
    const a = c1 ?? c2!;
    const b = c2 ?? c1!;
    const top = Math.min(a.top, b.top);
    const bottom = Math.max(a.bottom, b.bottom);
    if (bottom < scroller.top || top > scroller.bottom) {
      if (this.selectionBarOpen) this.emitSelectionBar(null);
      return;
    }
    const left = Math.abs(a.top - b.top) < 6 ? (a.left + b.left) / 2 : a.left + 64;
    this.emitSelectionBar({
      top,
      bottom,
      left,
      formats: getActiveFormats(docText, sel.from, sel.to),
    });
  }

  private refreshSlashPosition() {
    if (!this.slashState) return;
    const coords = this.view.coordsAtPos(this.slashState.replaceTo);
    if (!coords) {
      this.emitSlashMenu(null);
      return;
    }
    const scroller = this.view.scrollDOM.getBoundingClientRect();
    if (coords.bottom < scroller.top || coords.top > scroller.bottom) {
      this.emitSlashMenu(null);
      return;
    }
    this.emitSlashMenu({
      ...this.slashState,
      top: coords.top,
      bottom: coords.bottom,
      left: coords.left,
    });
  }

  private handleSlashUpdate(u: ViewUpdate) {
    const sel = u.state.selection.main;
    if (!sel.empty || !u.view.hasFocus) {
      if (this.slashState) this.emitSlashMenu(null);
      return;
    }

    const line = u.state.doc.lineAt(sel.head);
    const col = sel.head - line.from;
    const docText = u.state.doc.toString();
    const blocked = isBlockedSlashLine(docText, line.number);

    // Đang mở menu `/` -> cập nhật lọc hoặc tự đóng nếu người dùng gõ tiếp đường dẫn / rời dòng / xóa `/`
    if (this.slashState) {
      const trigger = detectSlashTrigger(line.text, col, blocked);
      if (!trigger) {
        this.emitSlashMenu(null);
        return;
      }
      const items = filterSlashItems(trigger.query);
      if (!items.length) {
        this.emitSlashMenu(null);
        return;
      }
      const coords = u.view.coordsAtPos(sel.head);
      if (!coords) {
        this.emitSlashMenu(null);
        return;
      }
      const slashFrom = line.from + trigger.slashOffset;
      const sameQuery = trigger.query === this.slashState.query && slashFrom === this.slashState.slashFrom;
      this.emitSlashMenu({
        top: coords.top,
        bottom: coords.bottom,
        left: coords.left,
        query: trigger.query,
        items,
        selectedIndex: sameQuery ? Math.min(this.slashState.selectedIndex, items.length - 1) : 0,
        slashFrom,
        replaceTo: sel.head,
      });
      return;
    }

    // Chưa mở -> chỉ kích hoạt khi người dùng gõ trực tiếp `/` ở đầu dòng trống (không paste/undo/sync/IME).
    if (!u.docChanged || u.view.composing) return;
    const isTyped = u.transactions.some((tr) => tr.isUserEvent("input.type") && !tr.annotation(syncAnnotation));
    if (!isTyped) return;

    const trigger = detectSlashTrigger(line.text, col, blocked);
    if (!trigger || trigger.query !== "") return;
    const items = filterSlashItems("");
    const coords = u.view.coordsAtPos(sel.head);
    if (!coords) return;

    this.emitSlashMenu({
      top: coords.top,
      bottom: coords.bottom,
      left: coords.left,
      query: "",
      items,
      selectedIndex: 0,
      slashFrom: line.from + trigger.slashOffset,
      replaceTo: sel.head,
    });
  }

  private optionExtensions(o: Required<EditorOptions>): Extension {
    return [
      EditorState.tabSize.of(o.tabSize),
      indentUnit.of(" ".repeat(o.tabSize)),
      EditorView.theme({ "&": { fontSize: o.fontSize + "px" } }),
    ];
  }

  private visualExtensions(enabled: boolean): Extension {
    return enabled ? visualMarkdownExtension() : [frontmatterPlugin, ...rawTaskDecorations];
  }

  private createState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        Prec.highest(
          keymap.of([
            {
              key: "ArrowDown",
              run: () => {
                if (!this.slashState) return false;
                const next = (this.slashState.selectedIndex + 1) % this.slashState.items.length;
                this.emitSlashMenu({ ...this.slashState, selectedIndex: next });
                return true;
              },
            },
            {
              key: "ArrowUp",
              run: () => {
                if (!this.slashState) return false;
                const len = this.slashState.items.length;
                const next = (this.slashState.selectedIndex - 1 + len) % len;
                this.emitSlashMenu({ ...this.slashState, selectedIndex: next });
                return true;
              },
            },
            {
              key: "Enter",
              run: (v) => {
                if (!this.slashState || v.composing) return false;
                const item = this.slashState.items[this.slashState.selectedIndex];
                if (item) this.applySlashItem(item.id);
                return true;
              },
            },
            {
              key: "Escape",
              run: () => {
                if (this.slashState) {
                  this.closeSlashMenu();
                  return true;
                }
                if (this.selectionBarOpen) {
                  this.emitSelectionBar(null);
                  return true;
                }
                return false;
              },
            },
            {
              key: "Mod-b",
              run: (v) => {
                if (v.composing) return false;
                return this.toggleFormat("bold");
              },
            },
            {
              key: "Mod-i",
              run: (v) => {
                if (v.composing) return false;
                return this.toggleFormat("italic");
              },
            },
            { key: "Mod-Enter", run: (v) => (v.composing ? false : transformLines(v, toggleTaskLine)) },
            { key: "Mod-Shift-x", run: (v) => (v.composing ? false : transformLines(v, toggleTaskFormat)) },
            { key: "Alt-1", run: setPrio("p1") },
            { key: "Alt-2", run: setPrio("p2") },
            { key: "Alt-3", run: setPrio("p3") },
            { key: "Alt-0", run: setPrio("none") },
            {
              key: "Mod-Shift-t",
              run: (v) => {
                if (v.composing) return false;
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
        this.visualComp.of(this.visualExtensions(this.opts.visualMode)),
        keymap.of(markdownKeymap),
        syntaxHighlighting(highlight),
        sharedTokenDecorations,
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        this.gutterComp.of(this.opts.lineNumbers ? lineNumbers() : []),
        this.optsComp.of(this.optionExtensions(this.opts)),
        EditorView.contentAttributes.of({ spellcheck: "false", "aria-label": "Trình soạn thảo ghi chú" }),
        EditorView.domEventHandlers({
          blur: (e) => {
            const next = e.relatedTarget as HTMLElement | null;
            if (next?.closest?.(".floating-format-bar, .slash-menu")) return false;
            if (this.selectionBarOpen) this.emitSelectionBar(null);
            if (this.slashState) this.emitSlashMenu(null);
            return false;
          },
          keydown: (e, view) => {
            // Bảo vệ bổ sung: khi IME tiếng Việt đang ghép dấu (keyCode 229 / isComposing), bỏ qua Ctrl+B / Ctrl+I.
            if ((e.isComposing || e.keyCode === 229 || view.composing) && (e.ctrlKey || e.metaKey)) {
              if (e.code === "KeyB" || e.code === "KeyI") return false;
            }
            return false;
          },
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !u.transactions.some((tr) => tr.annotation(syncAnnotation))) this.cb.onChange();
          if (u.selectionSet || u.docChanged) {
            const head = u.state.selection.main.head;
            const line = u.state.doc.lineAt(head);
            this.cb.onCursor(line.number, head - line.from + 1);
            this.handleSlashUpdate(u);
            this.refreshSelectionBar();
          } else if (u.focusChanged) {
            if (!u.view.hasFocus) {
              if (this.selectionBarOpen) this.emitSelectionBar(null);
              if (this.slashState) this.emitSlashMenu(null);
            } else {
              this.refreshSelectionBar();
            }
          }
        }),
      ],
    });
  }

  /** Mở note khác: thay toàn bộ state (reset undo history), giữ nguyên DOM. */
  setDocument(content: string, lineIndex?: number) {
    this.emitSelectionBar(null);
    this.emitSlashMenu(null);
    this.view.setState(this.createState(content));
    if (lineIndex !== undefined) {
      this.goToLine(lineIndex);
    } else if (this.opts.visualMode) {
      const start = firstEditablePos(this.view.state);
      if (start > 0) {
        const line = this.view.state.doc.lineAt(start);
        this.view.dispatch({ selection: EditorSelection.cursor(start) });
        this.cb.onCursor(line.number, 1);
      } else {
        this.cb.onCursor(1, 1);
      }
    } else {
      this.cb.onCursor(1, 1);
    }
  }

  /** Đồng bộ nội dung mới của cùng note (Task Panel / file watcher / Quick Capture vào cùng note) mà không làm nhảy con trỏ. */
  syncContent(content: string) {
    const ch = minimalChange(0, this.view.state.doc.toString(), content);
    if (ch) this.view.dispatch({ changes: ch, annotations: [syncAnnotation.of(true)] });
  }

  toggleFormat(format: InlineFormat): boolean {
    if (this.view.composing) return false;
    const sel = this.view.state.selection.main;
    const res = computeInlineFormatChanges(this.view.state.doc.toString(), sel.from, sel.to, format);
    if (!res) return true;
    this.view.dispatch({
      changes: res.changes,
      selection: EditorSelection.range(res.selection.anchor, res.selection.head),
      scrollIntoView: true,
      userEvent: "input",
    });
    this.view.focus();
    this.refreshSelectionBar();
    return true;
  }

  applySlashItem(itemId: string) {
    if (!this.slashState) return;
    const item = this.slashState.items.find((x) => x.id === itemId);
    if (!item) return;
    const { slashFrom, replaceTo } = this.slashState;
    this.emitSlashMenu(null);
    const caret = slashFrom + item.insert.length;
    this.view.dispatch({
      changes: { from: slashFrom, to: replaceTo, insert: item.insert },
      selection: EditorSelection.cursor(caret),
      scrollIntoView: true,
      userEvent: "input",
    });
    this.view.focus();
  }

  selectSlashIndex(index: number) {
    if (!this.slashState) return;
    if (index < 0 || index >= this.slashState.items.length) return;
    this.emitSlashMenu({ ...this.slashState, selectedIndex: index });
  }

  closeSlashMenu() {
    if (!this.slashState) return;
    this.emitSlashMenu(null);
    this.view.focus();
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
    this.opts = { ...this.opts, ...o };
    this.view.dispatch({
      effects: [
        this.optsComp.reconfigure(this.optionExtensions(this.opts)),
        this.gutterComp.reconfigure(this.opts.lineNumbers ? lineNumbers() : []),
        this.visualComp.reconfigure(this.visualExtensions(this.opts.visualMode)),
      ],
    });
  }

  setVisualMode(enabled: boolean) {
    if (this.opts.visualMode === enabled) return;
    this.opts.visualMode = enabled;
    this.view.dispatch({
      effects: this.visualComp.reconfigure(this.visualExtensions(enabled)),
    });
  }

  destroy() {
    for (const fn of this.cleanupListeners) fn();
    this.cleanupListeners = [];
    this.view.destroy();
  }
}
