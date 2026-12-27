import { describe, expect, it } from "vitest";
import { detectSlashTrigger, filterSlashItems, isBlockedSlashLine, SLASH_ITEMS } from "./slashCommands";
import { commandForCombo } from "./commands";

describe("slashCommands — kích hoạt menu `/`", () => {
  it("kích hoạt khi gõ `/` ở đầu dòng trống hoặc sau thụt lề", () => {
    expect(detectSlashTrigger("/", 1)).toEqual({ slashOffset: 0, query: "" });
    expect(detectSlashTrigger("  /", 3)).toEqual({ slashOffset: 2, query: "" });
    expect(detectSlashTrigger("/viec", 5)).toEqual({ slashOffset: 0, query: "viec" });
  });

  it("không kích hoạt với ngày 21/12, địa chỉ web hoặc văn bản đã có chữ trước `/`", () => {
    expect(detectSlashTrigger("21/12", 3)).toBeNull();
    expect(detectSlashTrigger("21/", 3)).toBeNull();
    expect(detectSlashTrigger("https://example.com", 8)).toBeNull();
    expect(detectSlashTrigger("Họp ngày 21/", 12)).toBeNull();
    expect(detectSlashTrigger("/ còn chữ sau", 1)).toBeNull();
  });

  it("tự đóng (trả về null hoặc rỗng) khi người dùng tiếp tục gõ đường dẫn", () => {
    expect(detectSlashTrigger("/etc/hosts", 10)).toBeNull();
    expect(detectSlashTrigger("/docs/", 6)).toBeNull();
    expect(filterSlashItems("etc")).toEqual([]);
    expect(filterSlashItems("khong-khop")).toEqual([]);
  });

  it("lọc đúng các mục chèn bằng tiếng Việt không dấu và từ khóa ngắn", () => {
    expect(filterSlashItems("")).toEqual(SLASH_ITEMS);
    expect(filterSlashItems("h2").map((x) => x.id)).toEqual(["h2"]);
    expect(filterSlashItems("viec").map((x) => x.id)).toEqual(["task"]);
    expect(filterSlashItems("tieu de").map((x) => x.id)).toEqual(["h1", "h2", "h3"]);
    expect(filterSlashItems("danh sach so").map((x) => x.id)).toEqual(["ordered"]);
  });

  it("chặn menu `/` bên trong YAML frontmatter và khối mã fenced", () => {
    const doc = [
      "---",
      "date: 2026-12-27",
      "---",
      "# Ghi chú",
      "```ts",
      "/",
      "```",
      "/",
    ].join("\n");

    expect(isBlockedSlashLine(doc, 2)).toBe(true);
    expect(isBlockedSlashLine(doc, 4)).toBe(false);
    expect(isBlockedSlashLine(doc, 6)).toBe(true);
    expect(isBlockedSlashLine(doc, 8)).toBe(false);
  });
});

describe("phím tắt toàn cục sau tinh gọn", () => {
  it("Ctrl+B không còn bật bảng việc; Ctrl+J mở bảng việc; Ctrl+K mở bảng lệnh", () => {
    expect(commandForCombo("Ctrl+B")).toBeUndefined();
    expect(commandForCombo("Ctrl+I")).toBeUndefined();
    expect(commandForCombo("Ctrl+J")?.id).toBe("side");
    expect(commandForCombo("Ctrl+K")?.id).toBe("palette");
  });
});
