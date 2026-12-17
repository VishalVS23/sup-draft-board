// WhenToWork import CSV: ONE ROW PER PERSON PER SHIFT, sups and officials together.
// Empty official boxes can be exported as open (unassigned) shifts.
import type { Draft, Settings, W2WColumn, W2WField } from '../types';
import { DOUBLE_OVERLAP, assignments, fillTemplate, officialNumbers, shiftNumbers, slotRange, sortedOfficials } from './draft';
import { knownPositionList, positionFor, sportCode } from './sports';
import { DAY_NAMES, formatDate, formatTime, hoursOf, parseTimeRange, type TimeRange } from './time';
import { datesForDay, slotDates, titleEnd } from './weeks';
import { fullNameFor } from './roster';

export type W2WRow = Record<W2WField, string>;

export function effectiveYear(settings: Settings): number {
  return settings.year ?? new Date().getFullYear();
}

/**
 * Build every import row: sup rows (in shift order), then official rows (by day/time).
 * `week` = only dates in that range (WhenToWork's upload only fills the week on screen, so one file per week).
 * Back-to-back doubles are adjusted so they don't overlap (see adjustDoubles); `notes` collects what changed.
 */
export function buildW2WRows(draft: Draft, settings: Settings, week?: { from: Date; to: Date }, notes?: string[]): W2WRow[] {
  const year = effectiveYear(settings);
  const list = assignments(draft, settings);
  const rows: W2WRow[] = [];
  const ranges = new Map<W2WRow, TimeRange>(); // each row's times in minutes, for adjustDoubles
  const add = (row: W2WRow, range: TimeRange | null) => {
    rows.push(row);
    if (range) ranges.set(row, range);
  };
  const { w2w } = settings;

  /**
   * The shared columns of a shift's rows, once per date it happens on. A draft covering several weeks
   * repeats every shift weekly (see weeks.ts); no dates in the title = one row with a blank date.
   */
  const base = (
    dayIndex: number, range: TimeRange | null, item: { sport: string; sportId?: string }, facility: string, number: string,
    when: Date[],
  ) => {
    const sport = item.sport;
    const vals = { sport, sportCode: sportCode(item, settings), facility, number, day: DAY_NAMES[dayIndex] };
    const inWeek = week ? when.filter((d) => d >= week.from && d <= week.to) : when;
    const dates = draft.start ? inWeek.map((d) => formatDate(d, w2w.dateFormat)) : week ? [] : [''];
    return {
      vals,
      rows: dates.map((date) => ({
        date,
        start: range ? formatTime(range.start, w2w.timeFormat) : '',
        end: range ? formatTime(range.end, w2w.timeFormat) : '',
        sport, facility, number, day: DAY_NAMES[dayIndex],
        hours: range ? String(hoursOf(range)) : '',
        text: '',
      })),
    };
  };
  const employeeOf = (a: (typeof list)[number]) => (a.person ? fullNameFor(a.person, settings) || a.text : a.text);

  // Supervisors: 1 row per person on each shift, on each date.
  const nums = shiftNumbers(draft);
  for (const day of draft.days)
    for (const shift of day.shifts) {
      const range = parseTimeRange(shift.time, settings.assumePM);
      const { vals, rows: dated } = base(
        day.dayIndex, range, shift, shift.facility, String(nums.get(shift.id)),
        draft.start ? datesForDay(draft, day.dayIndex, shift.sport, year) : [],
      );
      for (const row of dated)
        for (const a of list.filter((x) => x.role === 'sup' && x.shiftId === shift.id))
          add({
            ...row, employee: employeeOf(a), role: 'Supervisor',
            position: positionFor('sup', shift, settings),
            description: fillTemplate(w2w.supDescription, vals),
          }, range);
    }

  // Officials: 1 row per box on each date (filled boxes = named, empty boxes = open shift if enabled).
  const onums = officialNumbers(draft, settings);
  for (const o of sortedOfficials(draft, settings)) {
    const range = slotRange(o, settings);
    const { vals, rows: dated } = base(
      o.dayIndex, range, o, o.facility, onums.get(o.id)!, draft.start ? slotDates(draft, o, year) : [],
    );
    for (const row of dated) {
      const common = {
        ...row, role: 'Official',
        position: positionFor('official', o, settings),
        description: fillTemplate(w2w.officialDescription, vals),
      };
      o.names.forEach((raw, slot) => {
        const a = list.find((x) => x.role === 'official' && x.shiftId === o.id && x.slot === slot);
        if (a) add({ ...common, employee: employeeOf(a) }, range);
        else if (!raw.trim() && settings.officials.exportOpenSlots) add({ ...common, employee: settings.officials.openEmployee }, range);
      });
    }
  }
  adjustDoubles(rows, ranges, w2w.timeFormat, notes);
  return rows;
}

/**
 * WhenToWork refuses (or asks you to override) shifts that overlap for one person. A back-to-back double
 * (BB 5:30 - 8:00 then 7:45 - 11:00, same building) overlaps only by the 15-minute handoff, so the later
 * shift starts when the earlier one ends: 8:00 - 11:00. Only that person's row changes; the other sup on
 * the 7:45 shift keeps 7:45, and the draft and Excel sheet keep 7:45 too.
 */
function adjustDoubles(rows: W2WRow[], ranges: Map<W2WRow, TimeRange>, timeFormat: string, notes?: string[]) {
  const groups = new Map<string, W2WRow[]>(); // one person on one date
  for (const r of rows) {
    if (!r.employee.trim() || !ranges.has(r)) continue;
    const key = `${r.employee.trim().toLowerCase()}|${r.date}|${r.day}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  const seen = new Set<string>();
  for (const group of groups.values()) {
    group.sort((a, b) => ranges.get(a)!.start - ranges.get(b)!.start);
    for (let i = 1; i < group.length; i++) {
      const before = ranges.get(group[i - 1])!, row = group[i], r = ranges.get(row)!;
      const overlap = before.end - r.start;
      const sameBuilding = group[i - 1].facility.trim().toLowerCase() === row.facility.trim().toLowerCase();
      if (overlap <= 0 || overlap > DOUBLE_OVERLAP || !sameBuilding || before.end >= r.end) continue;
      const moved = { start: before.end, end: r.end };
      ranges.set(row, moved);
      row.start = formatTime(moved.start, timeFormat);
      row.hours = String(hoursOf(moved));
      // A double repeats every week of a multi-week draft: one note per person and shift.
      const note = `${row.employee}: ${row.day.slice(0, 3)} ${row.role === 'Official' ? 'official ' : ''}#${row.number} starts ${formatTime(moved.start, 'h:mm A')} instead of ${formatTime(r.start, 'h:mm A')}`;
      if (notes && !seen.has(note)) {
        seen.add(note);
        notes.push(note);
      }
    }
  }
}

/** Drafted names with no WhenToWork name mapping (listed before export). */
export function missingW2WNames(draft: Draft, settings: Settings): string[] {
  const missing = new Set<string>();
  for (const a of assignments(draft, settings))
    if (!a.person || !fullNameFor(a.person, settings)) missing.add(a.person?.short ?? a.text);
  return [...missing];
}

/** Is this exactly a known WhenToWork position? (Your loaded WhenToWork file's list, else the built-in list.) */
export function positionChecker(settings: Settings): (position: string) => boolean {
  const known = new Set(knownPositionList(settings));
  return (p) => known.has(p);
}

/** Positions used in the rows that aren't known WhenToWork position names (exact match). */
export function unknownPositions(rows: W2WRow[], settings: Settings): string[] {
  const ok = positionChecker(settings);
  return [...new Set(rows.map((r) => r.position))].filter((p) => !ok(p));
}

const normName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Employee names in the rows that aren't in the loaded WhenToWork employee list. WhenToWork imports those
 * shifts as Unassigned, which looks just like an intentional open shift. [] if no WhenToWork export was loaded.
 */
export function namesNotInW2W(rows: W2WRow[], settings: Settings): string[] {
  const known = new Set((settings.w2wEmployees ?? []).map(normName));
  if (!known.size) return [];
  const open = normName(settings.officials.openEmployee);
  return [...new Set(rows.map((r) => r.employee.trim()))].filter((n) => n && normName(n) !== open && !known.has(normName(n)));
}

/** Roster sups (whether picked or not) with no WhenToWork name, or one not in the loaded employee list. */
export function rosterNotInW2W(draft: Draft, settings: Settings): string[] {
  const known = new Set((settings.w2wEmployees ?? []).map(normName));
  return draft.roster
    .filter((p) => {
      const full = fullNameFor(p, settings);
      return !full || (known.size > 0 && !known.has(normName(full)));
    })
    .map((p) => p.short);
}

/** The weeks a draft covers, Sunday to Saturday, from its first date to its last (one week if no end date). */
export function draftWeeks(draft: Draft, settings: Settings): { from: Date; to: Date }[] {
  if (!draft.start) return [];
  const year = effectiveYear(settings);
  const first = new Date(year, draft.start.month - 1, draft.start.day);
  const end = titleEnd(draft, year) ?? first;
  const out: { from: Date; to: Date }[] = [];
  for (let from = new Date(year, first.getMonth(), first.getDate() - first.getDay()); from <= end; from = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7))
    out.push({ from, to: new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6) });
  return out;
}

function csvValue(v: string, quoteAll: boolean): string {
  return quoteAll || /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const cellOf = (r: W2WRow, c: W2WColumn) => (c.field === 'text' ? c.value ?? '' : r[c.field] ?? '');

/** Turn rows into CSV text using the configured columns (names + order). */
export function toCSV(rows: W2WRow[], settings: Settings): string {
  const { columns, quoteAll } = settings.w2w;
  const lines = [columns.map((c) => csvValue(c.header, quoteAll)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvValue(cellOf(r, c), quoteAll)).join(','));
  return lines.join('\r\n') + '\r\n';
}
