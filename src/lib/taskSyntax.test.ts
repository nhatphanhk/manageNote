import { describe, expect, it } from "vitest";
import {
  extractCarryOver, fold, insertUnderHeading, parseContent, parseTaskLine, setPriorityLine, toggleTaskFormat, toggleTaskLine,
} from "./taskSyntax";
import { parseDateQuery, monthCells, dateFromKey } from "./dates";
import { renderMarkdown } from "./markdown";
import { fuzzyScore } from "./fuzzy";

describe("parseTaskLine", () => {
  it("bóc priority, due, tag", () => {
    const t = parseTaskLine("- [ ] Hoàn thiện tài liệu !p1 @2026-12-06 #docs #ui", 3)!;
    expect(t).toMatchObject({ lineIndex: 3, status: "pending", priority: "p1", dueDate: "2026-12-06", tags: ["docs", "ui"], text: "Hoàn thiện tài liệu" });
  });
  it("trạng thái & dòng không hợp lệ", () => {
    expect(parseTaskLine("- [x] a", 0)!.status).toBe("done");
    expect(parseTaskLine("- [>] a", 0)!.status).toBe("migrated");
    expect(parseTaskLine("    - [ ] con", 0)!.indent).toBe(4);
    expect(parseTaskLine("- [ ]abc", 0)).toBeNull();
    expect(parseTaskLine("- ghi chú", 0)).toBeNull();
  });
});

describe("sửa dòng", () => {
  it("toggle", () => {
    expect(toggleTaskLine("- [ ] a !p1")).toBe("- [x] a !p1");
    expect(toggleTaskLine("  - [X] a")).toBe("  - [ ] a");
    expect(toggleTaskLine("- [>] a")).toBe("- [>] a");
    expect(toggleTaskLine("- ghi chú")).toBe("- [ ] ghi chú");
    expect(toggleTaskLine("viết test")).toBe("- [ ] viết test");
    expect(toggleTaskLine("")).toBe("- [ ] ");
  });
  it("toggle format", () => {
    expect(toggleTaskFormat("  - [x] abc")).toBe("  abc");
    expect(toggleTaskFormat("abc")).toBe("- [ ] abc");
  });
  it("priority giống Rust", () => {
    expect(setPriorityLine("- [ ] Viết test #dev", "p1")).toBe("- [ ] Viết test #dev !p1");
    expect(setPriorityLine("- [ ] Viết !p1 test", "p2")).toBe("- [ ] Viết test !p2");
    expect(setPriorityLine("  - [x] A !P3", "none")).toBe("  - [x] A");
    expect(setPriorityLine("- [ ] !p1", "none")).toBe("- [ ]");
    expect(setPriorityLine("- [ ]", "p3")).toBe("- [ ] !p3");
    expect(setPriorityLine("ghi chú", "p1")).toBe("ghi chú !p1");
  });
});

describe("insertUnderHeading & carry-over (khớp tests Rust)", () => {
  it("chèn dưới mục", () => {
    const c = "# D\n\n## Trọng tâm hôm nay\n- [ ] a\n\n## Ghi chú nhanh\n";
    expect(insertUnderHeading(c, "## Trọng tâm hôm nay", ["- [ ] b"], false)).toBe("# D\n\n## Trọng tâm hôm nay\n- [ ] a\n- [ ] b\n\n## Ghi chú nhanh\n");
    expect(insertUnderHeading("## Trọng tâm hôm nay\n## Ghi chú nhanh\n", "## Trọng tâm hôm nay", ["- [ ] x"], false)).toBe("## Trọng tâm hôm nay\n- [ ] x\n\n## Ghi chú nhanh\n");
    expect(insertUnderHeading("# D\n", "## Ghi chú nhanh", ["- 09:00 a"], true)).toBe("# D\n\n## Ghi chú nhanh\n- 09:00 a\n");
  });
  it("carry-over", () => {
    const c = "# D\n- [ ] Viết test parser !p1\n  - ghi chú con\n- [x] Xong\n- [ ] Cũ hơn (↪ 2026-12-01)\n- [>] Đã chuyển\n";
    const [u, carried] = extractCarryOver(c, "2026-12-05");
    expect(u).toBe("# D\n- [>] Viết test parser !p1\n  - ghi chú con\n- [x] Xong\n- [>] Cũ hơn (↪ 2026-12-01)\n- [>] Đã chuyển\n");
    expect(carried).toEqual(["- [ ] Viết test parser !p1 (↪ 2026-12-05)", "  - ghi chú con", "- [ ] Cũ hơn (↪ 2026-12-01)"]);
    expect(extractCarryOver(u, "2026-12-05")[1]).toEqual([]);
  });
});

describe("parseContent", () => {
  it("thống kê ngày", () => {
    const p = parseContent("---\ndate: 2026-12-06\n---\n# 2026-12-06 — Chủ nhật\n\n## Trọng tâm hôm nay\n- [ ] A !p1 #docs\n- [x] B !p3 #setup\n- [>] C\n\n## Ghi chú nhanh\n- 09:30 Daily note được tích hợp #ui\n- 14:20 Thử nghiệm atomic write\n");
    expect(p.tasks.length).toBe(3);
    expect(p.tasks[0].lineIndex).toBe(6);
    expect(p.noteLineCount).toBe(2);
    expect(p.snippet).toBe("09:30 Daily note được tích hợp #ui");
    expect(p.tags).toEqual(["docs", "setup", "ui"]);
    expect(p.wordCount).toBe(15);
  });
  it("fold", () => {
    expect(fold("Trọng Tâm HÔM NAY Đã")).toBe("trong tam hom nay da");
  });
});

describe("dates", () => {
  it("parseDateQuery", () => {
    expect(parseDateQuery("hôm qua", "2026-12-06")).toBe("2026-12-05");
    expect(parseDateQuery("-7", "2026-12-06")).toBe("2026-11-29");
    expect(parseDateQuery("+1", "2026-12-31")).toBe("2027-01-01");
    expect(parseDateQuery("12-05", "2026-12-06")).toBe("2026-12-05");
    expect(parseDateQuery("5/12", "2026-12-06")).toBe("2026-12-05");
    expect(parseDateQuery("2026-02-30", "2026-12-06")).toBeNull();
    expect(parseDateQuery("abc")).toBeNull();
  });
  it("monthCells bắt đầu từ Thứ hai", () => {
    const cells = monthCells(2026, 12); // 2026-12-01 là Thứ ba
    expect(cells[0]).toBeNull();
    expect(cells[1]).toBe("2026-12-01");
    expect(cells.filter(Boolean).length).toBe(31);
  });
  it("dateFromKey", () => {
    expect(dateFromKey("daily/2026/2026-12-06.md")).toBe("2026-12-06");
    expect(dateFromKey("daily/2025/2026-12-06.md")).toBeNull();
    expect(dateFromKey("notes/2026-12-06.md")).toBeNull();
  });
});

describe("markdown & fuzzy", () => {
  it("escape HTML và render task", () => {
    const html = renderMarkdown("# T\n- [x] <b>done</b> !p1\n<script>alert(1)</script>");
    expect(html).toContain("<h1>T</h1>");
    expect(html).toContain("&lt;b&gt;done&lt;/b&gt;");
    expect(html).toContain('class="badge p1"');
    expect(html).not.toContain("<script>");
  });
  it("fuzzy không dấu", () => {
    expect(fuzzyScore("hom nay", "Về Daily Note hôm nay")).not.toBeNull();
    expect(fuzzyScore("cvo", "Chuyển tiếp việc (Carry-over)")).not.toBeNull();
    expect(fuzzyScore("zzz", "abc")).toBeNull();
  });
});
