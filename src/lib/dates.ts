// Tiện ích ngày theo giờ địa phương, định dạng YYYY-MM-DD.

const pad = (n: number) => String(n).padStart(2, "0");

export function formatISO(d: Date): string {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

export function todayStr(): string {
  return formatISO(new Date());
}

export function parseISO(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}

export function addDays(s: string, n: number): string {
  const d = parseISO(s) ?? new Date();
  d.setDate(d.getDate() + n);
  return formatISO(d);
}

const WEEKDAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

export function weekdayVi(s: string): string {
  const d = parseISO(s);
  return d ? WEEKDAYS[d.getDay()] : "";
}

export function timeHHmm(d = new Date()): string {
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
}

export function dailyKey(date: string, folder = "daily"): string {
  return folder + "/" + date.slice(0, 4) + "/" + date + ".md";
}

/** "daily/2026/2026-12-06.md" -> "2026-12-06" */
export function dateFromKey(key: string, folder = "daily"): string | null {
  const m = new RegExp("^" + folder + "/(\\d{4})/(\\d{4}-\\d{2}-\\d{2})\\.md$").exec(key);
  return m && m[2].startsWith(m[1]) && parseISO(m[2]) ? m[2] : null;
}

/** Ô lịch bắt đầu từ Thứ hai: null cho ô trống đầu tháng. */
export function monthCells(year: number, month: number): (string | null)[] {
  const first = new Date(year, month - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month, 0).getDate();
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(year + "-" + pad(month) + "-" + pad(d));
  return cells;
}

/**
 * Hiểu ngày người dùng gõ: "2026-12-05", "12-05", "5/12", "5/12/2026", "hôm nay", "hôm qua",
 * "ngày mai", "-3", "+2". Trả về YYYY-MM-DD hoặc null.
 */
export function parseDateQuery(q: string, base = todayStr()): string | null {
  const s = q.trim().toLowerCase();
  if (!s) return null;
  const words: Record<string, number> = {
    "hôm nay": 0, "hom nay": 0, today: 0, "hôm qua": -1, "hom qua": -1, yesterday: -1,
    "ngày mai": 1, "ngay mai": 1, mai: 1, tomorrow: 1, "hôm kia": -2, "hom kia": -2,
  };
  if (s in words) return addDays(base, words[s]);
  let m = /^([+-])(\d{1,4})$/.exec(s);
  if (m) return addDays(base, (m[1] === "-" ? -1 : 1) * +m[2]);
  if (parseISO(s)) return s;
  const year = +base.slice(0, 4);
  m = /^(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) {
    const r = year + "-" + pad(+m[1]) + "-" + pad(+m[2]);
    return parseISO(r) ? r : null;
  }
  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(s);
  if (m) {
    const r = (m[3] ? +m[3] : year) + "-" + pad(+m[2]) + "-" + pad(+m[1]);
    return parseISO(r) ? r : null;
  }
  return null;
}

export function shortDate(iso: string, year = false) {
  return iso.slice(8) + "/" + iso.slice(5,7) + (year ? "/" + iso.slice(0,4) : "");
}
