// Trình render Markdown -> HTML siêu nhẹ cho chế độ Xem trước (không thêm thư viện).
// Mọi văn bản đều được escape; chỉ cho phép link http(s)/mailto.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PH = "\x00";

function inline(src: string): string {
  const codes: string[] = [];
  let s = src.replace(/\x60([^\x60]+)\x60/g, (_, c: string) => {
    codes.push("<code>" + esc(c) + "</code>");
    return PH + (codes.length - 1) + PH;
  });
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, (_, text: string, url: string) => '<a href="' + url + '" target="_blank" rel="noreferrer">' + text + "</a>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/(^|\s)![pP]([123])(?=\s|$)/g, (_, pre: string, n: string) => pre + '<span class="badge p' + n + '">P' + n + "</span>");
  s = s.replace(/(^|\s)#([A-Za-z0-9_-]+)/g, '$1<span class="tag">#$2</span>');
  s = s.replace(/(^|\s)@(\d{4}-\d{2}-\d{2})(?=\s|$)/g, '$1<span class="due">⏰ $2</span>');
  return s.replace(/\x00(\d+)\x00/g, (_, i: string) => codes[+i]);
}

export function renderMarkdown(md: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) i = end + 1;
  }
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push("<p>" + para.map(inline).join("<br>") + "</p>");
    para = [];
  };
  for (; i < lines.length; i++) {
    const line = lines[i];
    const tr = line.trim();
    if (/^\x60\x60\x60/.test(tr)) {
      flush();
      const buf: string[] = [];
      for (i++; i < lines.length && !/^\x60\x60\x60/.test(lines[i].trim()); i++) buf.push(lines[i]);
      out.push("<pre><code>" + esc(buf.join("\n")) + "</code></pre>");
      continue;
    }
    if (!tr) { flush(); continue; }
    let m = /^(#{1,6})\s+(.*)$/.exec(tr);
    if (m) { flush(); out.push("<h" + m[1].length + ">" + inline(m[2]) + "</h" + m[1].length + ">"); continue; }
    if (/^(-{3,}|\*{3,})$/.test(tr)) { flush(); out.push("<hr>"); continue; }
    const indent = Math.floor((line.length - line.trimStart().length) / 2);
    const pad = ' style="margin-left:' + indent * 1.25 + 'em"';
    m = /^- \[( |x|X|>)\]\s*(.*)$/.exec(tr);
    if (m) {
      flush();
      const st = m[1] === " " ? "pending" : m[1] === ">" ? "migrated" : "done";
      const box = st === "done" ? "☑" : st === "migrated" ? "↪" : "☐";
      out.push('<div class="pv-task ' + st + '"' + pad + '><span class="box">' + box + "</span> " + inline(m[2]) + "</div>");
      continue;
    }
    m = /^(?:[-*+]|\d+\.)\s+(.*)$/.exec(tr);
    if (m) { flush(); out.push('<div class="pv-li"' + pad + ">• " + inline(m[1]) + "</div>"); continue; }
    m = /^>\s?(.*)$/.exec(tr);
    if (m) { flush(); out.push("<blockquote>" + inline(m[1]) + "</blockquote>"); continue; }
    para.push(tr);
  }
  flush();
  return out.join("\n");
}
