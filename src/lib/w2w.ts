// WhenToWork import CSV: ONE ROW PER PERSON PER SHIFT, sups and officials together.
// Empty official boxes can be exported as open (unassigned) shifts.
import type { Draft, Settings, W2WColumn, W2WField } from '../types';
import { assignments, fillTemplate, officialNumbers, shiftNumbers, slotRange, sortedOfficials } from './draft';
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
 */
export function buildW2WRows(draft: Draft, settings: Settings, week?: { from: Date; to: Date }): W2WRow[] {
  const year = effectiveYear(settings);
  const list = assignments(draft, settings);
  const rows: W2WRow[] = [];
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
      const { vals, rows: dated } = base(
        day.dayIndex, parseTimeRange(shift.time, settings.assumePM), shift, shift.facility, String(nums.get(shift.id)),
        draft.start ? datesForDay(draft, day.dayIndex, shift.sport, year) : [],
      );
      for (const row of dated)
        for (const a of list.filter((x) => x.role === 'sup' && x.shiftId === shift.id))
          rows.push({
            ...row, employee: employeeOf(a), role: 'Supervisor',
            position: positionFor('sup', shift, settings),
            description: fillTemplate(w2w.supDescription, vals),
          });
    }

  // Officials: 1 row per box on each date (filled boxes = named, empty boxes = open shift if enabled).
  const onums = officialNumbers(draft, settings);
  for (const o of sortedOfficials(draft, settings)) {
    const { vals, rows: dated } = base(
      o.dayIndex, slotRange(o, settings), o, o.facility, onums.get(o.id)!, draft.start ? slotDates(draft, o, year) : [],
    );
    for (const row of dated) {
      const common = {
        ...row, role: 'Official',
        position: positionFor('official', o, settings),
        description: fillTemplate(w2w.officialDescription, vals),
      };
      o.names.forEach((raw, slot) => {
        const a = list.find((x) => x.role === 'official' && x.shiftId === o.id && x.slot === slot);
        if (a) rows.push({ ...common, employee: employeeOf(a) });
        else if (!raw.trim() && settings.officials.exportOpenSlots) rows.push({ ...common, employee: settings.officials.openEmployee });
      });
    }
  }
  return rows;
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
