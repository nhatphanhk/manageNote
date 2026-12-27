import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { history, undo } from "@codemirror/commands";
import { computeInlineFormatChanges, findFrontmatterEndLine, getActiveFormats, type InlineFormat } from "./markdownFormat";
import { parseTaskLine } from "./taskSyntax";

function applyFormat(doc: string, from: number, to: number, fmt: InlineFormat) {
  const res = computeInlineFormatChanges(doc, from, to, fmt);
  if (!res) return { doc, anchor: from, head: to, changed: false };
  const state = EditorState.create({ doc });
  const tr = state.update({ changes: res.changes, selection: res.selection });
  return {
    doc: tr.state.doc.toString(),
    anchor: tr.state.selection.main.anchor,
    head: tr.state.selection.main.head,
    changed: true,
  };
}

describe("markdownFormat — đơn dòng & tiếng Việt", () => {
  it("bật/tắt in đậm và in nghiêng trên cụm từ tiếng Việt, cắt khoảng trắng hai đầu", () => {
    const src = "Thảo luận kế hoạch quý tới";
    const from = src.indexOf(" kế hoạch ");
    const to = from + " kế hoạch ".length;

    const bold = applyFormat(src, from, to, "bold");
    expect(bold.doc).toBe("Thảo luận **kế hoạch** quý tới");
    expect(getActiveFormats(bold.doc, bold.anchor, bold.head)).toMatchObject({ bold: true, italic: false });

    // Bấm nghiêng tiếp -> thành ***kế hoạch***
    const both = applyFormat(bold.doc, bold.anchor, bold.head, "italic");
    expect(both.doc).toBe("Thảo luận ***kế hoạch*** quý tới");
    expect(getActiveFormats(both.doc, both.anchor, both.head)).toMatchObject({ bold: true, italic: true });

    // Bỏ đậm trên ***...*** -> còn *kế hoạch*
    const onlyItalic = applyFormat(both.doc, both.anchor, both.head, "bold");
    expect(onlyItalic.doc).toBe("Thảo luận *kế hoạch* quý tới");
    expect(getActiveFormats(onlyItalic.doc, onlyItalic.anchor, onlyItalic.head)).toMatchObject({ bold: false, italic: true });

    // Bỏ nghiêng -> về nguyên bản
    const plain = applyFormat(onlyItalic.doc, onlyItalic.anchor, onlyItalic.head, "italic");
    expect(plain.doc).toBe(src);
  });

  it("tách span khi gỡ định dạng ở giữa một cụm đang in đậm", () => {
    const src = "**Họp dự án sáng nay**";
    const from = src.indexOf("dự án");
    const to = from + "dự án".length;
    const res = applyFormat(src, from, to, "bold");
    expect(res.doc).toBe("**Họp** dự án **sáng nay**");
  });

  it("toggle từ hiện tại khi vùng chọn rỗng (con trỏ trong từ tiếng Việt)", () => {
    const src = "Ghi chú nhanh";
    const caret = src.indexOf("chú") + 1;
    const r1 = applyFormat(src, caret, caret, "bold");
    expect(r1.doc).toBe("Ghi **chú** nhanh");
    const r2 = applyFormat(r1.doc, r1.anchor, r1.head, "bold");
    expect(r2.doc).toBe(src);
  });

  it("hỗ trợ gạch ngang và mã nội dòng", () => {
    const src = "Chạy npm test";
    const from = src.indexOf("npm test");
    const to = src.length;
    const code = applyFormat(src, from, to, "code");
    expect(code.doc).toBe("Chạy `npm test`");
    const strike = applyFormat(src, 0, 4, "strike");
    expect(strike.doc).toBe("~~Chạy~~ npm test");
  });
});

describe("markdownFormat — nhiều dòng, bảo toàn frontmatter & metadata task", () => {
  it("định dạng nhiều dòng giữ nguyên frontmatter, tiêu đề, danh sách đánh số và metadata công việc", () => {
    const doc = [
      "---",
      "date: 2026-12-27",
      "---",
      "# Họp dự án",
      "1. Chốt phạm vi bản mới",
      "",
      "- [ ] Gửi biên bản plan:2026-12-27 @2026-12-29 !p1 #dự_án",
      "- [x] Chuẩn bị tài liệu !p2",
    ].join("\n");

    expect(findFrontmatterEndLine(doc)).toBe(3);

    // Chọn từ đầu tệp tới hết dòng 7 (bao gồm frontmatter, heading, ordered list, dòng trống, task có metadata)
    const endOfTask1 = doc.indexOf("#dự_án") + "#dự_án".length;
    const r = applyFormat(doc, 0, endOfTask1, "bold");
    const lines = r.doc.split("\n");

    // Frontmatter không bị đụng tới
    expect(lines.slice(0, 3)).toEqual(["---", "date: 2026-12-27", "---"]);
    // Heading và danh sách đánh số giữ nguyên tiền tố
    expect(lines[3]).toBe("# **Họp dự án**");
    expect(lines[4]).toBe("1. **Chốt phạm vi bản mới**");
    expect(lines[5]).toBe("");
    // Task giữ nguyên - [ ] và toàn bộ metadata phía sau
    expect(lines[6]).toBe("- [ ] **Gửi biên bản** plan:2026-12-27 @2026-12-29 !p1 #dự_án");
    expect(parseTaskLine(lines[6], 6)).toMatchObject({
      status: "pending",
      plannedDate: "2026-12-27",
      dueDate: "2026-12-29",
      priority: "p1",
      tags: ["dự_án"],
    });
    // Dòng ngoài vùng chọn giữ nguyên tuyệt đối
    expect(lines[7]).toBe("- [x] Chuẩn bị tài liệu !p2");

    // Bấm lại lần 2 -> gỡ đậm sạch trên tất cả các dòng
    const reverted = applyFormat(r.doc, r.anchor, r.head, "bold");
    expect(reverted.doc).toBe(doc);
  });

  it("gộp mọi thay đổi nhiều dòng vào 1 bước để hoàn tác (Ctrl+Z) trọn vẹn", () => {
    const doc = "Đoạn một\nĐoạn hai\nĐoạn ba";
    let state = EditorState.create({ doc, extensions: [history()] });
    const res = computeInlineFormatChanges(doc, 0, doc.length, "italic")!;
    state = state.update({ changes: res.changes, selection: res.selection, userEvent: "input" }).state;
    expect(state.doc.toString()).toBe("*Đoạn một*\n*Đoạn hai*\n*Đoạn ba*");

    // Mô phỏng 1 lần gọi undo
    let afterUndo = state;
    undo({
      state: afterUndo,
      dispatch: (tr) => {
        afterUndo = tr.state;
      },
    });
    expect(afterUndo.doc.toString()).toBe(doc);
  });
});
