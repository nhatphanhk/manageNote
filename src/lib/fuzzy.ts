import { fold } from "./taskSyntax";

/** Điểm khớp mờ (cao hơn = tốt hơn), null nếu không khớp. Không phân biệt dấu tiếng Việt. */
export function fuzzyScore(query: string, text: string): number | null {
  const q = fold(query.trim());
  if (!q) return 0;
  const t = fold(text);
  const idx = t.indexOf(q);
  if (idx >= 0) return 1000 - idx * 2 - t.length * 0.01;
  let score = 0;
  let from = 0;
  let last = -2;
  for (const ch of q) {
    if (ch === " ") continue;
    const k = t.indexOf(ch, from);
    if (k < 0) return null;
    score += k === last + 1 ? 6 : 1;
    if (k === 0 || /[\s/\-_.:]/.test(t[k - 1])) score += 3;
    last = k;
    from = k + 1;
  }
  return score;
}
