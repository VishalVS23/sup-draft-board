// Time and date helpers. Times are stored as "minutes after midnight" of the shift's day.
// An end time past midnight is > 1440 (e.g. 12:30 AM the next day = 1470).

export interface TimeRange {
  start: number;
  end: number;
}

// Matches things like "6:30 - 10:00", "6:00- 8:30", "6:30-10", "6 pm to 9:15pm".
const RANGE_RE =
  /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/;

function toMinutes(h: number, m: number, meridiem: string | undefined, assumePM: boolean): number {
  if (meridiem) {
    const pm = meridiem.startsWith('p');
    return ((h % 12) + (pm ? 12 : 0)) * 60 + m;
  }
  // No AM/PM written. Intramurals run in the evening, so 1-11 means PM; 12 stays 12 (noon).
  if (assumePM && h >= 1 && h <= 11) return (h + 12) * 60 + m;
  return h * 60 + m;
}

/** Parse a messy time range. Returns null if it can't be understood. */
export function parseTimeRange(raw: string, assumePM = true): TimeRange | null {
  const s = raw.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  const m = s.match(RANGE_RE);
  if (!m) return null;
  const [, h1, m1, mer1, h2, m2, mer2] = m;
  const start = toMinutes(Number(h1), Number(m1 ?? 0), mer1, assumePM);
  let end = toMinutes(Number(h2), Number(m2 ?? 0), mer2, assumePM);
  // An end before the start means it rolls over: "10:00 - 12:00" ends at midnight.
  while (end <= start) end += 12 * 60;
  return { start, end };
}

/** Do two ranges overlap? Touching (one ends 8:30, next starts 8:30) does NOT count. */
export function overlaps(a: TimeRange, b: TimeRange): boolean {
  return a.start < b.end && b.start < a.end;
}

export function hoursOf(r: TimeRange): number {
  return (r.end - r.start) / 60;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Format minutes with a pattern. Tokens: h hh (12-hour), H HH (24-hour), mm, A (AM/PM), a (am/pm).
 * Example: formatTime(1110, 'h:mm A') -> "6:30 PM".
 */
export function formatTime(minutes: number, pattern: string): string {
  const total = ((minutes % 1440) + 1440) % 1440;
  const H = Math.floor(total / 60);
  const mm = total % 60;
  const h12 = H % 12 === 0 ? 12 : H % 12;
  return pattern.replace(/HH|H|hh|h|mm|A|a/g, (t) => {
    switch (t) {
      case 'HH': return pad(H);
      case 'H': return String(H);
      case 'hh': return pad(h12);
      case 'h': return String(h12);
      case 'mm': return pad(mm);
      case 'A': return H < 12 ? 'AM' : 'PM';
      default: return H < 12 ? 'am' : 'pm';
    }
  });
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Format a date. Tokens: YYYY YY MM M DD D dddd (Sunday) ddd (Sun). */
export function formatDate(d: Date, pattern: string): string {
  return pattern.replace(/YYYY|YY|MM|M|DD|D|dddd|ddd/g, (t) => {
    switch (t) {
      case 'YYYY': return String(d.getFullYear());
      case 'YY': return String(d.getFullYear()).slice(-2);
      case 'MM': return pad(d.getMonth() + 1);
      case 'M': return String(d.getMonth() + 1);
      case 'DD': return pad(d.getDate());
      case 'D': return String(d.getDate());
      case 'dddd': return DAY_NAMES[d.getDay()];
      default: return DAY_NAMES[d.getDay()].slice(0, 3);
    }
  });
}

/** Read the first "Dayname M/D" out of a title like "Supervisor Draft - Sunday 9/6 - Friday 9/11". */
export function parseTitleStart(title: string): { month: number; day: number; dayIndex: number } | null {
  const m = title.match(/(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?\s+(\d{1,2})\/(\d{1,2})/i);
  if (m) {
    const dayIndex = DAY_NAMES.findIndex((d) => d.toLowerCase().startsWith(m[1].toLowerCase()));
    return { month: Number(m[2]), day: Number(m[3]), dayIndex };
  }
  // No day name: assume the first date is a Sunday.
  const d = title.match(/(\d{1,2})\/(\d{1,2})/);
  return d ? { month: Number(d[1]), day: Number(d[2]), dayIndex: 0 } : null;
}

/** Calendar date of a weekday, counted from the title's first date. Handles Dec -> Jan rollover. */
export function dateForDay(
  start: { month: number; day: number; dayIndex: number },
  dayIndex: number,
  year: number,
): Date {
  return new Date(year, start.month - 1, start.day + (dayIndex - start.dayIndex));
}
