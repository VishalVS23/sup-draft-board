// Which calendar dates each shift happens on.
//
// A draft can cover several weeks: "Supervisor Draft - Sunday 11/15 - Tuesday 12/8". The sheet shows one
// week of shifts, and each pick repeats every week until the title's last date. Exceptions:
//   - Skipped dates ("*No Games Monday, 11/23 - Sunday, 11/29"): read from a note on the sheet, and
//     editable in the Export window (Draft.skip). No shifts on those dates.
//   - A sport like "Cornhole (Only 12/4)" happens only on the date(s) it names.
// A one-week title ("Sunday 9/6 - Friday 9/11") gives every shift exactly one date, as before.
import type { Draft, OfficialSlot } from '../types';
import { dateForDay } from './time';

const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * A month/day as a Date in the draft's year. A month before the draft's first month belongs to the next
 * year (a draft from 12/27 to 1/9 ends in January of the next year).
 */
function toDate(month: number, day: number, draft: Draft, year: number): Date {
  const y = draft.start && month < draft.start.month ? year + 1 : year;
  return new Date(y, month - 1, day);
}

/**
 * The year a sheet is for, from its title's first day and date ("Sunday 1/17" → 2027, the only nearby year
 * where 1/17 is a Sunday). Sheets don't say the year, so without this a January draft made in December would
 * export with this year's dates (already past). Checks last, this and next year and picks the one closest
 * to today. Null when the weekday matches none (or the title has no date).
 */
export function guessYear(start: Draft['start'], today = new Date()): number | null {
  if (!start) return null;
  const now = today.getFullYear();
  const fits = [now - 1, now, now + 1].filter((y) => new Date(y, start.month - 1, start.day).getDay() === start.dayIndex);
  if (!fits.length) return null;
  const away = (y: number) => Math.abs(new Date(y, start.month - 1, start.day).getTime() - today.getTime());
  return fits.reduce((a, b) => (away(b) < away(a) ? b : a));
}

/** The last date in the title ("... - Tuesday 12/8"), or null if the title has only one date. */
export function titleEnd(draft: Draft, year: number): Date | null {
  const all = [...draft.title.matchAll(/(\d{1,2})\/(\d{1,2})/g)];
  if (all.length < 2) return null;
  const last = all[all.length - 1];
  return toDate(Number(last[1]), Number(last[2]), draft, year);
}

/**
 * Every date or date range in a text: "11/23 - 11/29", "Monday, 11/23 - Sunday, 11/29", "11/26, 12/3".
 * A single date is a range of one day.
 */
export function parseDateRanges(text: string, draft: Draft, year: number): { from: Date; to: Date }[] {
  const re = /(\d{1,2})\/(\d{1,2})(?:\s*(?:-|–|—|to|through|thru)\s*(?:[a-z]+\.?,?\s*)?(\d{1,2})\/(\d{1,2}))?/gi;
  return [...text.matchAll(re)].map((m) => {
    const from = toDate(Number(m[1]), Number(m[2]), draft, year);
    const to = m[3] ? toDate(Number(m[3]), Number(m[4]), draft, year) : from;
    return { from, to };
  });
}

/** The dates in "(Only 12/4)" / "only 11/6 & 11/13" inside a sport name, or [] if it says no "only". */
export function onlyDates(label: string, draft: Draft, year: number): Date[] {
  const m = label.match(/\bonly\b([^)]*)/i);
  if (!m) return [];
  return parseDateRanges(m[1], draft, year).flatMap(({ from, to }) => {
    const out: Date[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
  });
}

/**
 * All dates a shift (or official slot) on this weekday happens on, in order.
 * `label` is its sport text, checked for "(Only M/D)".
 */
export function datesForDay(draft: Draft, dayIndex: number, label: string, year: number): Date[] {
  if (!draft.start) return [];
  const only = onlyDates(label, draft, year);
  if (only.length) return only;

  const first = dateForDay(draft.start, dayIndex, year);
  const end = titleEnd(draft, year);
  const skip = parseDateRanges(draft.skip ?? '', draft, year);
  const skipped = (d: Date) => skip.some((r) => d >= r.from && d <= r.to);
  const out: Date[] = [];
  // Step one week at a time from the first date to the title's last date.
  for (let d = first; end && d <= end; d = addDays(d, 7)) if (!skipped(d)) out.push(d);
  // No end date in the title, or this weekday falls after it: keep the one date, as a one-week draft would.
  if (!out.length && !skipped(first) && (!end || first > end)) out.push(first);
  return out;
}

/**
 * Every calendar date the draft covers: the title's first date to its last (or 7 days if it has only one),
 * minus the no-games dates. Includes days with no shifts, so games on them are still noticed.
 * Returned as `Date.toDateString()` keys. Empty if the title has no dates.
 */
export function draftDateKeys(draft: Draft, year: number): Set<string> {
  const keys = new Set<string>();
  if (!draft.start) return keys;
  const first = dateForDay(draft.start, draft.start.dayIndex, year);
  const end = titleEnd(draft, year) ?? addDays(first, 6);
  const skip = parseDateRanges(draft.skip ?? '', draft, year);
  for (let d = first; d <= end; d = addDays(d, 1)) if (!skip.some((r) => d >= r.from && d <= r.to)) keys.add(d.toDateString());
  return keys;
}

/** All dates an official slot happens on: its own date if it has one, else like a sup shift. */
export function slotDates(draft: Draft, o: OfficialSlot, year: number): Date[] {
  if (o.date) return [toDate(o.date.month, o.date.day, draft, year)];
  return datesForDay(draft, o.dayIndex, o.sport, year);
}

/** How many weeks the title covers (1 for a normal one-week draft). */
export function weekCount(draft: Draft, year: number): number {
  if (!draft.start) return 1;
  const end = titleEnd(draft, year);
  const first = dateForDay(draft.start, draft.start.dayIndex, year);
  if (!end || end <= first) return 1;
  return Math.floor(Math.round((end.getTime() - first.getTime()) / DAY_MS) / 7) + 1;
}
