// Coverage check: compare a game schedule exported from Fusion Play with the draft.
//
// It answers: "Does every game have a sup (and refs, if the sport needs them)? Is any sup shift left with
// no games?" It only READS the schedule and the draft. Nothing in the draft is changed.
//
// We have not seen a real Fusion Play export yet, so the reader is forgiving: it finds the columns by
// their header names (see COLUMN_WORDS) and accepts CSV or .xlsx. The window shows which column it used
// for what, so a wrong guess is easy to spot.
import ExcelJS from 'exceljs';
import type { Draft, OfficialSlot, Settings, Shift, SportRule } from '../types';
import { slotRange } from './draft';
import { findSport, normSport, refsFor } from './sports';
import { DAY_NAMES, formatTime, parseTimeRange } from './time';
import { datesForDay, draftDateKeys, slotDates } from './weeks';
import { parseCSV } from './w2wImport';

// ---------------------------------------------------------------------------------------------
// 1. Reading the file into rows of text
// ---------------------------------------------------------------------------------------------

/** Text of one .xlsx cell. Excel dates/times become "M/D/YYYY", "18:30" or "M/D/YYYY 18:30". */
function xlsxCellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    // ExcelJS gives dates in UTC. A time-only cell is a date in 1899.
    const time = `${v.getUTCHours()}:${String(v.getUTCMinutes()).padStart(2, '0')}`;
    const hasTime = v.getUTCHours() !== 0 || v.getUTCMinutes() !== 0;
    if (v.getUTCFullYear() < 1900) return time;
    const date = `${v.getUTCMonth() + 1}/${v.getUTCDate()}/${v.getUTCFullYear()}`;
    return hasTime ? `${date} ${time}` : date;
  }
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; result?: unknown; text?: string };
    if (o.richText) return o.richText.map((r) => r.text).join('');
    if (o.result !== undefined) return xlsxCellText(o.result);
    if (o.text !== undefined) return String(o.text);
    return '';
  }
  return String(v);
}

/** Read a .csv or .xlsx file (first sheet) into rows of text. */
export async function readScheduleFile(file: File): Promise<string[][]> {
  if (/\.csv$/i.test(file.name)) return parseCSV((await file.text()).replace(/^﻿/, ''));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('That workbook has no sheets.');
  const rows: string[][] = [];
  ws.eachRow((row) => {
    const cells: string[] = [];
    for (let c = 1; c <= row.cellCount; c++) cells.push(xlsxCellText(row.getCell(c).value).trim());
    if (cells.some(Boolean)) rows.push(cells);
  });
  return rows;
}

// ---------------------------------------------------------------------------------------------
// 2. Finding the columns and reading each game
// ---------------------------------------------------------------------------------------------

type ColKey = 'date' | 'start' | 'end' | 'time' | 'sport' | 'facility' | 'status' | 'home' | 'away';

/** Words to look for in the header row, best first. The first header containing a word wins. */
const COLUMN_WORDS: Record<ColKey, string[]> = {
  date: ['game date', 'date'],
  start: ['start'],
  end: ['end'],
  time: ['time'],
  sport: ['sport', 'league', 'activity', 'program'],
  facility: ['facility', 'location', 'venue', 'court', 'field', 'site'],
  status: ['status'],
  // Fusion Play's game report calls them "Team One" / "Team Two".
  home: ['home', 'team one', 'team 1', 'team a'],
  away: ['away', 'visitor', 'team two', 'team 2', 'team b'],
};

export type Columns = Partial<Record<ColKey, number>>;

/** Does the header contain the word(s) as whole words? ("sport" is not in "Team One Sportsmanship".) */
const hasHeaderWord = (h: string, word: string) =>
  new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(h);

/**
 * Find each column in a header row. A column is only used once (e.g. "Start Time" isn't also "time").
 * Whole words first; only if no header has any of a column's words as a whole word, a header that merely
 * contains one (e.g. "StartTime") is used.
 */
export function findColumns(header: string[]): Columns {
  const head = header.map((h) => h.replace(/^﻿/, '').trim().toLowerCase());
  const used = new Set<number>();
  const cols: Columns = {};
  // Order matters: "start"/"end" before "time", so "Start Time" counts as start.
  for (const key of ['date', 'start', 'end', 'time', 'sport', 'facility', 'status', 'home', 'away'] as ColKey[]) {
    for (const match of [hasHeaderWord, (h: string, w: string) => h.includes(w)]) {
      for (const word of COLUMN_WORDS[key]) {
        const i = head.findIndex((h, idx) => !used.has(idx) && match(h, word));
        if (i >= 0) { cols[key] = i; used.add(i); break; }
      }
      if (cols[key] !== undefined) break;
    }
  }
  return cols;
}

/** One game from the schedule. Times are minutes after midnight (see time.ts). */
export interface Game {
  /** Row number in the file (1 = first row), to find it again. */
  row: number;
  date: Date;
  dayIndex: number;
  start: number;
  /** null when the file has no end time. */
  end: number | null;
  sport: string;
  facility: string;
  /** "Team A vs Team B" if the file has team columns, else ''. */
  teams: string;
}

export interface Schedule {
  games: Game[];
  /** Which header was used for what, e.g. ["Date: Game Date", "Sport: League"]. */
  columnsUsed: string[];
  /** Rows that were skipped, and why (counted, not listed one by one). */
  cancelled: number;
  unreadable: number[];
}

/**
 * A date like "9/6/2026", "9/6/26", "9/6" (uses `year`), "2026-09-06", or "Sunday, September 6, 2026".
 * Returns null if it can't be understood.
 */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseGameDate(text: string, year: number): Date | null {
  const t = text.trim();
  const iso = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const us = t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (us) {
    let y = us[3] ? Number(us[3]) : year;
    if (y < 100) y += 2000;
    return new Date(y, Number(us[1]) - 1, Number(us[2]));
  }
  // Month names: "Monday, November 16, 2026 at 7:00 PM" (Fusion Play), "Sep 6 2026", "November 16".
  const named = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b(?:,?\s+(\d{4}))?/i);
  if (named) {
    const month = MONTHS.indexOf(named[1].toLowerCase());
    return new Date(named[3] ? Number(named[3]) : year, month, Number(named[2]));
  }
  // Anything else: let the browser try. Strip the time so it doesn't confuse it.
  const parsed = new Date(t.replace(/\d{1,2}:\d{2}.*$/, '').trim());
  return isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/**
 * The time of day in a cell like "6:30 PM", "18:30", "7pm" or "9/6/2026 6:30 PM".
 * No AM/PM and an hour of 1-11 means PM when assumePM is on (same rule as the draft sheet).
 */
export function parseClock(text: string, assumePM: boolean): number | null {
  // Drop a date in front ("9/6/2026 6:30 PM", "2026-09-06 18:30") so its numbers aren't read as a time.
  const t = text.toLowerCase().replace(/\d{1,4}[/-]\d{1,2}([/-]\d{1,4})?/g, ' ').replace(/\./g, '');
  // The first number with minutes or am/pm. A lone number isn't a time, so in
  // "Monday, November 16, 2026 at 7:00 PM" the 16 and 2026 are passed over.
  const m = [...t.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\b/g)].find((x) => x[2] || x[3]);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return null;
  if (m[3]) return ((h % 12) + (m[3].startsWith('p') ? 12 : 0)) * 60 + min;
  if (assumePM && h >= 1 && h <= 11) return (h + 12) * 60 + min;
  return h * 60 + min;
}

/** Statuses that mean "this game is not happening". */
const CANCELLED_RE = /cancel|postpon|rain|weather/i;

/** Turn the file's rows into games. Throws a readable error if the needed columns aren't there. */
export function readSchedule(rows: string[][], year: number, assumePM: boolean): Schedule {
  // The header row is the first row (of the first 15) that has a sport column and some kind of time.
  // A date column counts as a time column too: Fusion Play's "Game Date" holds both
  // ("Monday, November 16, 2026 at 7:00 PM"). Rows whose date has no time end up unreadable.
  let headerIdx = -1;
  let cols: Columns = {};
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const c = findColumns(rows[i]);
    if (c.sport !== undefined && (c.start !== undefined || c.time !== undefined || c.date !== undefined)) {
      headerIdx = i;
      cols = c;
      break;
    }
  }
  if (headerIdx < 0) {
    const first = rows[0]?.filter(Boolean).join(', ') || '(empty)';
    throw new Error(
      `Couldn't find the header row. It needs a sport/league column and a date or start/time column.\nFirst row of the file: ${first}`,
    );
  }

  const header = rows[headerIdx];
  const labels: Record<ColKey, string> = {
    date: 'Date', start: 'Start', end: 'End', time: 'Time', sport: 'Sport', facility: 'Facility',
    status: 'Status', home: 'Team 1', away: 'Team 2',
  };
  const columnsUsed = (Object.keys(labels) as ColKey[])
    .filter((k) => cols[k] !== undefined)
    .map((k) => `${labels[k]}: "${header[cols[k]!]}"`);

  const cell = (r: string[], k: ColKey) => (cols[k] !== undefined ? (r[cols[k]!] ?? '').trim() : '');
  const out: Schedule = { games: [], columnsUsed, cancelled: 0, unreadable: [] };

  rows.slice(headerIdx + 1).forEach((r, i) => {
    const rowNum = headerIdx + i + 2;
    if (CANCELLED_RE.test(cell(r, 'status'))) return void out.cancelled++;

    // The date may be in its own column, or in front of the start time ("9/6/2026 6:30 PM").
    const date = parseGameDate(cell(r, 'date') || cell(r, 'start') || cell(r, 'time'), year);

    // Times: separate start/end columns, or one "Time" column that may hold a range ("6:30 PM - 7:30 PM").
    let start = parseClock(cell(r, 'start'), assumePM);
    let end = parseClock(cell(r, 'end'), assumePM);
    const timeText = cell(r, 'time');
    if (start === null && timeText) {
      const range = parseTimeRange(timeText, assumePM);
      if (range) ({ start, end } = range);
      else start = parseClock(timeText, assumePM);
    }
    // No time column: the time may be inside the date ("Monday, November 16, 2026 at 7:00 PM").
    if (start === null) start = parseClock(cell(r, 'date'), assumePM);
    if (start !== null && end !== null && end <= start) end += 24 * 60; // ends after midnight

    if (!date || start === null || !cell(r, 'sport')) return void out.unreadable.push(rowNum);
    const home = cell(r, 'home'), away = cell(r, 'away');
    out.games.push({
      row: rowNum, date, dayIndex: date.getDay(), start, end,
      sport: cell(r, 'sport'), facility: cell(r, 'facility'),
      teams: home && away ? `${home} vs ${away}` : home || away,
    });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// 3. Comparing the games with the draft
// ---------------------------------------------------------------------------------------------

/** Lower-case words, for loose name matching ("Indoor Soccer - Men's" -> "indoor soccer men s"). */
const words = (s: string) => ` ${normSport(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;
/** Does `big` contain `small` as whole words? */
const hasWords = (big: string, small: string) => words(small).trim() !== '' && words(big).includes(words(small));

/**
 * The sport registry row for a Fusion Play sport/league name. Fusion Play names are often longer than
 * the sheet's ("Indoor Soccer - CoRec"), so a row matches when its label or any alias appears in the name
 * as whole words. The longest match wins ("7on7 Flag Football" beats "Flag Football").
 */
export function sportRuleForGame(name: string, settings: Settings): SportRule | null {
  let best: SportRule | null = null;
  let bestLen = 0;
  for (const rule of settings.sports)
    for (const n of [rule.label, ...rule.aliases])
      if (hasWords(name, n) && normSport(n).length > bestLen) { best = rule; bestLen = normSport(n).length; }
  return best;
}

/** Is this game the same sport as this shift/slot? Registry rows first, else loose text matching. */
function sameSport(game: Game, item: { sport: string; sportId?: string }, settings: Settings): boolean {
  const g = sportRuleForGame(game.sport, settings);
  const s = findSport(item, settings);
  if (g && s) return g.id === s.id;
  return hasWords(game.sport, item.sport) || hasWords(item.sport, game.sport);
}

/** Loose facility match: one name contains the other ("Field 2" and "North Grounds Field 2"). */
function sameFacility(a: string, b: string): boolean {
  return hasWords(a, b) || hasWords(b, a);
}

/** Does the game start inside this time range? */
const startsIn = (g: Game, r: { start: number; end: number }) => g.start >= r.start && g.start < r.end;

/** Pick the best of several matching shifts/slots: one at the same facility if there is one. */
function pickBest<T extends { facility: string }>(game: Game, list: T[]): T | undefined {
  return list.find((x) => sameFacility(game.facility, x.facility)) ?? list[0];
}

export interface ShiftRef {
  number: number;
  day: string;
  shift: Shift;
}

export interface CoverageResult {
  /** Games in the draft's week. */
  games: Game[];
  /** Games that are in the file but not in this draft's week (e.g. the export covered two weeks). */
  outsideWeek: number;
  /** Games with no sup shift of the same sport at that time. */
  noSup: Game[];
  /** Games whose sup shift ends before the game does. */
  pastShift: { game: Game; shift: ShiftRef }[];
  /** Games of a sport that needs refs, with no official slot at that time. */
  noOfficials: { game: Game; refs: number }[];
  /** Sup shifts that no game falls inside (maybe cancelled, or the sport name doesn't match). */
  emptyShifts: ShiftRef[];
  /** Fusion Play sport names that match no registry row and no shift. */
  unknownSports: string[];
}

/** Compare a schedule with the draft. `year` is the draft's year (settings → effectiveYear). */
export function checkCoverage(schedule: Schedule, draft: Draft, settings: Settings, year: number): CoverageResult {
  // The dates each shift/slot happens on. A draft can cover several weeks (see weeks.ts).
  // With no dates in the title, `dates` is null and games match by weekday alone.
  const datesOf = (dayIndex: number, sport: string) =>
    draft.start ? new Set(datesForDay(draft, dayIndex, sport, year).map((d) => d.toDateString())) : null;
  const onDate = (g: Game, item: { dayIndex: number; dates: Set<string> | null }) =>
    item.dayIndex === g.dayIndex && (!item.dates || item.dates.has(g.date.toDateString()));

  // Every sup shift with its number, parsed time and dates.
  const shifts: (ShiftRef & { dayIndex: number; dates: Set<string> | null; range: { start: number; end: number } | null })[] = [];
  let n = 1;
  for (const d of draft.days)
    for (const s of d.shifts)
      shifts.push({
        number: n++, day: d.name, shift: s, dayIndex: d.dayIndex,
        dates: datesOf(d.dayIndex, s.sport), range: parseTimeRange(s.time, settings.assumePM),
      });
  const slots = draft.officials.map((o) => ({
    o, dayIndex: o.dayIndex, range: slotRange(o, settings),
    dates: draft.start ? new Set(slotDates(draft, o, year).map((d) => d.toDateString())) : null,
  }));

  // Only games on the draft's dates (every week it covers, minus skipped dates). With no dates in the
  // title, use every game by weekday.
  let draftDates: Set<string> | null = null;
  if (draft.start) {
    draftDates = draftDateKeys(draft, year); // every day in the title's range, minus no-games dates
    for (const s of shifts) for (const date of s.dates!) draftDates.add(date); // "(Only 12/4)" dates
  }
  const games = schedule.games.filter((g) => !draftDates || draftDates.has(g.date.toDateString()));

  const res: CoverageResult = {
    games, outsideWeek: schedule.games.length - games.length,
    noSup: [], pastShift: [], noOfficials: [], emptyShifts: [], unknownSports: [],
  };
  const unknown = new Set<string>();

  for (const g of games) {
    // Sup coverage: same day + same sport + the game starts during the shift.
    const matches = shifts.filter((s) => onDate(g, s) && s.range && startsIn(g, s.range) && sameSport(g, s.shift, settings));
    const best = pickBest(g, matches.map((m) => ({ ...m, facility: m.shift.facility })));
    if (!best) res.noSup.push(g);
    else if (g.end !== null && best.range && g.end > best.range.end)
      res.pastShift.push({ game: g, shift: { number: best.number, day: best.day, shift: best.shift } });

    // Officials: only for sports that need refs (registry row, or the default count for unknown sports).
    const rule = sportRuleForGame(g.sport, settings);
    const refs = rule ? Math.max(0, Math.floor(rule.refs || 0)) : best ? refsFor(best.shift, settings) : settings.officials.defaultCount;
    if (refs > 0) {
      const hasSlot = slots.some((s) => onDate(g, s) && s.range && startsIn(g, s.range) && sameSport(g, s.o, settings));
      if (!hasSlot) res.noOfficials.push({ game: g, refs });
    }

    if (!rule && !shifts.some((s) => sameSport(g, s.shift, settings))) unknown.add(g.sport);
  }

  // Shifts that no game landed in. (Only meaningful if the file had games for this week.)
  if (games.length)
    res.emptyShifts = shifts
      .filter((s) => !games.some((g) => onDate(g, s) && s.range && startsIn(g, s.range) && sameSport(g, s.shift, settings)))
      .map(({ number, day, shift }) => ({ number, day, shift }));
  res.unknownSports = [...unknown].sort();
  return res;
}

// ---------------------------------------------------------------------------------------------
// 4. Building official (ref) slots from the games
// ---------------------------------------------------------------------------------------------

/**
 * Make the week's official slots from the Fusion Play games, so WhenToWork gets one open shift for
 * every official actually needed (you then assign them in WhenToWork).
 *
 * Sup shifts of the same sport, day and time form one "block" (e.g. the two BB 5:30 - 8:00 shifts).
 * For each block and each date it happens on:
 *   officials = (most games starting at the same time in that block) × (officials per game for the sport)
 * e.g. BB 5:30 - 8:00 with two games at 6:00 → 2 × 3 = 6 boxes. Matches how 2026 was staffed.
 * The slot has the block's time and that one date. A block with no games that date gets no slot.
 * Games no sup shift covers get no slot either; they're listed in the report.
 */
export function slotsFromGames(
  schedule: Schedule, draft: Draft, settings: Settings, year: number,
): { slots: Omit<OfficialSlot, 'id'>[]; report: string[] } {
  const slots: Omit<OfficialSlot, 'id'>[] = [];
  const report: string[] = [];

  // Group sup shifts into blocks: same day, same sport, same time.
  const blocks = new Map<string, { dayIndex: number; shifts: Shift[]; range: { start: number; end: number } }>();
  for (const d of draft.days)
    for (const s of d.shifts) {
      const range = parseTimeRange(s.time, settings.assumePM);
      if (!range) continue;
      const sportKey = findSport(s, settings)?.id ?? normSport(s.sport);
      const key = `${d.dayIndex}|${sportKey}|${range.start}-${range.end}`;
      if (!blocks.has(key)) blocks.set(key, { dayIndex: d.dayIndex, shifts: [], range });
      blocks.get(key)!.shifts.push(s);
    }

  // Dates the file covers (first to last game). A draft date outside them (the file has only one week of a
  // multi-week draft) copies that block's slot from the first covered date, so every week gets refs.
  const times = schedule.games.map((g) => new Date(g.date.getFullYear(), g.date.getMonth(), g.date.getDate()).getTime());
  const coveredFrom = times.length ? Math.min(...times) : 0;
  const coveredTo = times.length ? Math.max(...times) : -1;
  const covered = (d: Date) => d.getTime() >= coveredFrom && d.getTime() <= coveredTo;
  let copied = 0;

  const used = new Set<Game>(); // games that landed in a block
  for (const b of blocks.values()) {
    const first = b.shifts[0];
    const perGame = refsFor(first, settings);
    const dates = draft.start ? datesForDay(draft, b.dayIndex, first.sport, year) : [];
    const gamesOn = (date: Date) => schedule.games.filter(
      (g) => g.date.toDateString() === date.toDateString() && startsIn(g, b.range) && sameSport(g, first, settings),
    );
    const template = dates.find(covered); // this block's first date that the file covers
    for (const date of dates) {
      const inFile = covered(date);
      if (!inFile && !template) continue;
      const games = gamesOn(inFile ? date : template!);
      if (inFile) games.forEach((g) => used.add(g));
      if (!games.length || perGame === 0) continue;
      if (!inFile) copied++;
      // Games at once: the most games that start at the same time.
      const byStart = new Map<number, number>();
      for (const g of games) byStart.set(g.start, (byStart.get(g.start) ?? 0) + 1);
      const atOnce = Math.max(...byStart.values());
      // Refs start `refLead` minutes before the first game, never before the sups (null = with the sups).
      const lead = findSport(first, settings)?.refLead;
      const firstGame = Math.min(...games.map((g) => g.start));
      const start = lead === null || lead === undefined ? b.range.start : Math.max(b.range.start, firstGame - lead);
      slots.push({
        dayIndex: b.dayIndex,
        date: { month: date.getMonth() + 1, day: date.getDate() },
        sport: first.sport,
        facility: first.facility,
        start: formatTime(start, 'h:mm A'),
        end: formatTime(b.range.end, 'h:mm A'),
        names: Array(atOnce * perGame).fill(''),
        linkedShiftId: first.id,
        fromGames: true,
        ...(first.sportId ? { sportId: first.sportId } : {}),
      });
    }
  }

  const boxes = slots.reduce((n, s) => n + s.names.length, 0);
  report.push(`${slots.length} official slot${slots.length === 1 ? '' : 's'} made, ${boxes} official shift${boxes === 1 ? '' : 's'} in all.`);
  if (copied)
    report.push(
      `The file only has games from ${new Date(coveredFrom).getMonth() + 1}/${new Date(coveredFrom).getDate()} to ` +
        `${new Date(coveredTo).getMonth() + 1}/${new Date(coveredTo).getDate()}, so ${copied} night${copied === 1 ? '' : 's'} in other weeks ` +
        `copied the ref counts from the same night in that week. Load a file with every week's games for exact counts.`,
    );
  // Games in the draft's dates that no sup shift covers: no slot was made for them.
  const draftDays = draftDateKeys(draft, year);
  const needsRefs = (g: Game) => (sportRuleForGame(g.sport, settings)?.refs ?? settings.officials.defaultCount) > 0;
  const missed = schedule.games.filter((g) => !used.has(g) && draftDays.has(g.date.toDateString()) && needsRefs(g));
  if (missed.length)
    report.push(
      `${missed.length} game${missed.length === 1 ? '' : 's'} had no matching sup shift, so no official slot was made for ` +
        `${missed.length === 1 ? 'it' : 'them'}: ${missed.slice(0, 8).map((g) => `${gameWhen(g)} ${g.sport}`).join('; ')}` +
        `${missed.length > 8 ? '…' : ''}. Add a slot by hand if they need refs.`,
    );
  return { slots, report };
}

/** "Sun 6:30 PM" style label for a game, used in the window. */
export function gameWhen(g: Game): string {
  const end = g.end !== null ? `–${formatTime(g.end, 'h:mm A')}` : '';
  return `${DAY_NAMES[g.dayIndex].slice(0, 3)} ${g.date.getMonth() + 1}/${g.date.getDate()} ${formatTime(g.start, 'h:mm A')}${end}`;
}
