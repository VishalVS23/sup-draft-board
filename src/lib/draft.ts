// Calculations on a Draft: shift numbers, who is on what, hours, warnings, Sup cell text. (Sport positions/official counts: sports.ts.)
import type { Draft, OfficialSlot, Person, Settings, Shift } from '../types';
import { DAY_NAMES, formatTime, hoursOf, overlaps, parseTimeRange, type TimeRange } from './time';
import { fullNameFor, resolvePerson } from './roster';

/** Sup shift numbers 1..N across the week (Sunday first), in the order shifts appear. */
export function shiftNumbers(draft: Draft): Map<string, number> {
  const map = new Map<string, number>();
  let n = 1;
  for (const d of draft.days) for (const s of d.shifts) map.set(s.id, n++);
  return map;
}

/** Official slots sorted by day, then start time. */
export function sortedOfficials(draft: Draft, settings: Settings): OfficialSlot[] {
  const startOf = (o: OfficialSlot) => slotRange(o, settings)?.start ?? 9999;
  // Slots for one date (built from games) sort by date within their weekday: Sun 11/15 before Sun 11/22.
  const dateOf = (o: OfficialSlot) =>
    o.date ? (o.date.month + (draft.start && o.date.month < draft.start.month ? 12 : 0)) * 100 + o.date.day : 0;
  return [...draft.officials].sort((a, b) => a.dayIndex - b.dayIndex || dateOf(a) - dateOf(b) || startOf(a) - startOf(b));
}

/**
 * Label used as "shift #" for each official slot: the sup shift's number if the slot was
 * copied from one, otherwise "O1", "O2"... for slots added by hand.
 */
export function officialNumbers(draft: Draft, settings: Settings): Map<string, string> {
  const sup = shiftNumbers(draft);
  const map = new Map<string, string>();
  let n = 1;
  for (const o of sortedOfficials(draft, settings)) {
    const linked = o.linkedShiftId ? sup.get(o.linkedShiftId) : undefined;
    map.set(o.id, linked !== undefined ? String(linked) : `O${n++}`);
  }
  return map;
}

export function slotRange(o: OfficialSlot, settings: Settings): TimeRange | null {
  return parseTimeRange(`${o.start} - ${o.end}`, settings.assumePM);
}

/** Names actually typed on a sup shift (1 or 2 of them). */
export function peopleOn(shift: Shift): string[] {
  return shift.names.map((n) => n.trim()).filter(Boolean);
}

/** Is the second name box visible for this shift? */
export function showsSecondBox(shift: Shift, supsPerShift: 1 | 2): boolean {
  return supsPerShift === 2 || shift.second || shift.names[1].trim() !== '';
}

/** Officials roster (from Settings) as Person objects. */
export function officialPeople(settings: Settings): Person[] {
  return settings.officialsRoster.map((short) => ({
    id: `o:${short.trim().toLowerCase()}`,
    sheetName: short.trim(),
    short: short.trim(),
    group: 'official' as const,
    row: null,
  }));
}

/** One person in one box (a sup shift box or an official box). */
export interface Assignment {
  role: 'sup' | 'official';
  dayIndex: number;
  /** Shift id or official slot id. */
  shiftId: string;
  slot: number;
  /** "12" for sup shift 12; official slots use their label ("12" or "O3"). */
  number: string;
  sport: string;
  facility: string;
  text: string;
  person: Person | null;
  /** Person id, or "?name" for names not on any roster. Used for counts/hours. */
  pid: string;
  /** Identifies the human across rosters (WhenToWork name if known). Used for overlaps. */
  who: string;
  range: TimeRange | null;
}

export function assignments(draft: Draft, settings: Settings): Assignment[] {
  const nums = shiftNumbers(draft);
  const onums = officialNumbers(draft, settings);
  const officials = officialPeople(settings);
  const out: Assignment[] = [];

  const make = (role: Assignment['role'], text: string, rest: Omit<Assignment, 'role' | 'text' | 'person' | 'pid' | 'who'>) => {
    // Sup boxes look in the sup roster first; official boxes in the officials roster first.
    const order = role === 'sup' ? [...draft.roster, ...officials] : [...officials, ...draft.roster];
    const person = resolvePerson(text, order, settings);
    const pid = person ? person.id : `?${text.toLowerCase()}`;
    const full = person ? fullNameFor(person, settings).toLowerCase() : '';
    out.push({ role, text, person, pid, who: full || pid, ...rest });
  };

  for (const day of draft.days)
    for (const shift of day.shifts) {
      const range = parseTimeRange(shift.time, settings.assumePM);
      shift.names.forEach((raw, slot) => {
        const text = raw.trim();
        if (text)
          make('sup', text, {
            dayIndex: day.dayIndex, shiftId: shift.id, slot, number: String(nums.get(shift.id)),
            sport: shift.sport, facility: shift.facility, range,
          });
      });
    }
  for (const o of sortedOfficials(draft, settings)) {
    const range = slotRange(o, settings);
    o.names.forEach((raw, slot) => {
      const text = raw.trim();
      if (text)
        make('official', text, {
          dayIndex: o.dayIndex, shiftId: o.id, slot, number: onums.get(o.id)!,
          sport: o.sport, facility: o.facility, range,
        });
    });
  }
  return out;
}

export interface PersonStats {
  shifts: number;
  hours: number;
}

/** Shift count and total hours per person (keyed by Assignment.pid). */
export function personStats(list: Assignment[]): Map<string, PersonStats> {
  const map = new Map<string, PersonStats>();
  for (const a of list) {
    const s = map.get(a.pid) ?? { shifts: 0, hours: 0 };
    s.shifts++;
    s.hours += a.range ? hoursOf(a.range) : 0;
    map.set(a.pid, s);
  }
  return map;
}

export interface Warning {
  kind: 'overlap' | 'unknown' | 'badTime';
  shiftId: string;
  slot?: number;
  message: string;
}

const label = (a: Assignment) => (a.role === 'sup' ? `#${a.number}` : `official slot ${a.number}`);

/**
 * Back-to-back doubles are normal: BB 5:30 - 8:00 then 7:45 - 11:00 (the next sup comes 15 minutes early,
 * and WhenToWork records real doubles exactly like that). Same building + overlap of this many minutes or
 * less = a double, not a clash.
 */
export const DOUBLE_OVERLAP = 15;
const sameBuilding = (a: { facility: string }, b: { facility: string }) => a.facility.trim().toLowerCase() === b.facility.trim().toLowerCase();
const overlapMinutes = (a: TimeRange, b: TimeRange) => Math.min(a.end, b.end) - Math.max(a.start, b.start);

/** Can one person NOT work both of these (same day)? Overlapping = yes, unless it's a back-to-back double. */
export function clashes(a: { range: TimeRange; facility: string }, b: { range: TimeRange; facility: string }): boolean {
  if (!overlaps(a.range, b.range)) return false;
  return !(sameBuilding(a, b) && overlapMinutes(a.range, b.range) <= DOUBLE_OVERLAP);
}

/** Warnings never block anything; they are just shown. */
export function findWarnings(draft: Draft, settings: Settings): Warning[] {
  const list = assignments(draft, settings);
  const out: Warning[] = [];
  for (const d of draft.days)
    for (const s of d.shifts)
      if (s.time.trim() && !parseTimeRange(s.time, settings.assumePM))
        out.push({ kind: 'badTime', shiftId: s.id, message: `${d.name}: can't read the time "${s.time}"` });
  for (const o of draft.officials)
    if ((o.start.trim() || o.end.trim()) && !slotRange(o, settings))
      out.push({ kind: 'badTime', shiftId: o.id, message: `${DAY_NAMES[o.dayIndex]} official slot: can't read "${o.start} - ${o.end}"` });

  for (const a of list)
    if (!a.person)
      out.push({ kind: 'unknown', shiftId: a.shiftId, slot: a.slot, message: `${label(a)}: "${a.text}" is not on the roster` });

  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.who !== b.who || a.dayIndex !== b.dayIndex || !a.range || !b.range) continue;
      // A back-to-back double in the same building (see clashes) is fine. The same shift twice never is.
      if (a.shiftId === b.shiftId ? !overlaps(a.range, b.range) : !clashes({ range: a.range, facility: a.facility }, { range: b.range, facility: b.facility })) continue;
      const name = a.person?.short ?? a.text;
      const msg = a.shiftId === b.shiftId
        ? `${label(a)}: ${name} is in two boxes`
        : `${name} has overlapping shifts on ${DAY_NAMES[a.dayIndex]}: ${label(a)} and ${label(b)}`;
      out.push({ kind: 'overlap', shiftId: a.shiftId, slot: a.slot, message: msg });
      out.push({ kind: 'overlap', shiftId: b.shiftId, slot: b.slot, message: msg });
    }
  return out;
}

/**
 * Text for the Sup cell: the short first name, or "Name/Name" for two people.
 * Names not on the roster are written as typed.
 */
export function supCellText(shift: Shift, roster: Person[], settings: Settings): string {
  return peopleOn(shift)
    .map((n) => resolvePerson(n, roster, settings)?.short ?? n)
    .join('/');
}

/** A new official slot copied from a sup shift (same day, sport, facility and times), with `count` empty boxes. */
export function slotFromShift(s: Shift, dayIndex: number, count: number, assumePM: boolean): Omit<OfficialSlot, 'id'> {
  const r = parseTimeRange(s.time, assumePM);
  return {
    dayIndex, sport: s.sport, facility: s.facility,
    start: r ? formatTime(r.start, 'h:mm A') : '',
    end: r ? formatTime(r.end, 'h:mm A') : '',
    names: Array(count).fill(''),
    linkedShiftId: s.id,
    ...(s.sportId ? { sportId: s.sportId } : {}),
  };
}

/** Everyone with no shift yet, in picking order (returners first). A guide only: anyone can be typed anywhere. */
export function pickQueue(draft: Draft, stats: Map<string, PersonStats>): Person[] {
  const ordered = [...draft.roster.filter((p) => p.group === 'returner'), ...draft.roster.filter((p) => p.group !== 'returner')];
  return ordered.filter((p) => !stats.has(p.id));
}

/** Who should pick next: first person in picking order with no shift yet (a guide only). */
export function upNext(draft: Draft, stats: Map<string, PersonStats>): Person | null {
  return pickQueue(draft, stats)[0] ?? null;
}

/** Every sup name box, keyed "<shiftId>:<boxIndex>", with its trimmed text ('' = empty). */
export function supBoxValues(draft: Draft): Map<string, string> {
  const map = new Map<string, string>();
  for (const d of draft.days) for (const s of d.shifts) s.names.forEach((n, i) => map.set(`${s.id}:${i}`, n.trim()));
  return map;
}

/**
 * Sup boxes that got a (different) name between two versions of the draft: the new picks.
 * Boxes that were cleared aren't picks, so they're left out.
 */
export function newPicks(before: Draft, after: Draft): { key: string; name: string }[] {
  const old = supBoxValues(before);
  return [...supBoxValues(after)]
    .filter(([key, name]) => name && name !== old.get(key))
    .map(([key, name]) => ({ key, name }));
}

/** Fill {placeholders} in a template like "{facility} - Shift {number}". */
export function fillTemplate(tpl: string, values: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}
