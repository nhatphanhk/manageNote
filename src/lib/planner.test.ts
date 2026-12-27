import { describe, expect, it } from "vitest";
import { capture, changeLine, draftFor, dueCounts, editBody, renameHeading, taskGroups } from "./planner";
import { parseTaskLine, toggleTaskLine } from "./taskSyntax";
import type { TaskEntry } from "./types";

const day = "2026-12-26";
const due = "2026-12-28";
const id = "notes/project.md";
function entry(raw = "- [ ] Thiết kế plan:2026-12-26 @2026-12-28 !p1 #công_việc", fileDate: string | null = null): TaskEntry {
  return { ...parseTaskLine(raw,1)!, fileDate, raw, fileKey:id, id:id+"::1", isOldUnfinished:false };
}
function view(t:TaskEntry, date:string|null = day, today=day) {
  return taskGroups([t], "context",id,date,today,"").map(([name])=> name);
}
describe("Lịch và ghi chú gốc",()=>{
  it("cho làm trước hạn, không nhân đôi hay tự thay đổi hạn",()=>{
    const t = entry();
    expect(view(t,null)).toEqual(["Trong ghi chú"]);
    expect(view(t)).toEqual(["Việc trong ngày"]);
    expect(view(t,due)).toEqual(["Đến hạn trong ngày"]);
    expect(view(t,"2026-12-29")).toEqual([]);
    expect(view(t,"2026-12-29","2026-12-29")).toEqual(["Quá hạn"]);
    expect(view({...t,plannedDate:due},due)).toEqual(["Đến hạn trong ngày"]);
    expect(view({...t,status:"done"},due)).toEqual([]);
    expect(dueCounts([t,{...t,status:"done"}])).toEqual(new Map([[due,1]]));
  });
  it("chuyển ngày không mất hạn, ưu tiên hoặc thẻ tiếng Việt",()=>{
    const t = entry();
    const raw = editBody(t.raw,{...draftFor(t),plan:"2026-12-27"});
    expect(parseTaskLine(raw,1)).toMatchObject({text:"Thiết kế",tags:["công_việc"],priority:"p1",dueDate:due,plannedDate:"2026-12-27"});
  });
  it("dùng ngày của ghi chú cũ, không coi việc chưa đặt hạn là quá hạn",()=>{
    const t = entry("- [ ] Gọi khách",day);
    expect(view(t)).toEqual(["Việc trong ngày"]);
    expect(view(t,due,due)).toEqual([]);
    expect(view({...t,plannedDate:due})).toEqual([]);
    expect(taskGroups([t,entry()],"old",id,day,day,"")[0][1]).toEqual([t]);
    expect(taskGroups([t],"all",id,day,day,"work")).toEqual([]);
  });
  it("giữ nguyên dòng khác và từ chối sửa nhầm dòng",()=>{
    const t=entry();
    const source = "# A\r\n"+t.raw+"\r\nKhác";
    expect(changeLine(source,t,toggleTaskLine)).toBe(source.replace("[ ]","[x]"));
    expect(()=>changeLine(source.replace("# A","# A\n- [ ] Việc khác"),t,toggleTaskLine)).toThrow();
  });
  it("ghi nhanh vào đúng mục và giữ nguyên phần đầu tệp",()=>{
    const source="---\ndate: 2026-12-26\n---\n# A\n\n1. Mục một\n2. Mục hai\n\n## Ghi chú nhanh\n";
    const next = capture(source,"Viết tài liệu",true,false);
    expect(next).toContain("## Công việc\n- [ ] Viết tài liệu");
    expect(next).toContain("---\ndate: 2026-12-26\n---");
    expect(next).toContain("1. Mục một\n2. Mục hai");
    expect(renameHeading(next,"B")).toBe(next.replace("# A","# B"));
    expect(capture(source,"Mai mua cà phê",false,true)).toMatch(/Ghi chú nhanh\n- \d\d:\d\d Mai mua cà phê/);
  });
});
