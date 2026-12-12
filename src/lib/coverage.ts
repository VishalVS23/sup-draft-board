// Coverage check: compare a game schedule exported from Fusion Play with the draft.
//
// It answers: "Does every game have a sup (and refs, if the sport needs them)? Is any sup shift left with
// no games?" It only READS the schedule and the draft. Nothing in the draft is changed.
//
// We have not seen a real Fusion Play export yet, so the reader is forgiving: it finds the columns by
// their header names (see COLUMN_WORDS) and accepts CSV or .xlsx. The window shows which column it used
// for what, so a wrong guess is easy to spot.
import ExcelJS from 'exceljs';
import type { Draft, Settings, Shift, SportRule } from '../types';
import { slotRange } from './draft';
import { findSport, normSport, refsFor } from './sports';
import { dateForDay, DAY_NAMES, formatTime, parseTimeRange } from './time';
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
  home: ['home', 'team 1', 'team a'],
  away: ['away', 'visitor', 'team 2', 'team b'],
};

export type Columns = Partial<Record<ColKey, number>>;

/** Find each column in a header row. A column is only used once (e.g. "Start Time" isn't also "time"). */
export function findColumns(header: string[]): Columns {
  const head = header.map((h) => h.trim().toLowerCase());
  const used = new Set<number>();
  const cols: Columns = {};
  // Order matters: "start"/"end" before "time", so "Start Time" counts as start.
  for (const key of ['date', 'start', 'end', 'time', 'sport', 'facility', 'status', 'home', 'away'] as ColKey[]) {
    for (const word of COLUMN_WORDS[key]) {
      const i = head.findIndex((h, idx) => !used.has(idx) && h.includes(word));
      if (i >= 0) { cols[key] = i; used.add(i); break; }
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
  // Written-out dates: let the browser try ("September 6, 2026"). Strip the time so it doesn't confuse it.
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
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\b/);
  if (!m || (!m[2] && !m[3])) return null; // a lone number isn't a time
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
  let headerIdx = -1;
  let cols: Columns = {};
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const c = findColumns(rows[i]);
    if (c.sport !== undefined && (c.start !== undefined || c.time !== undefined)) { headerIdx = i; cols = c; break; }
  }
  if (headerIdx < 0) {
    const first = rows[0]?.filter(Boolean).join(', ') || '(empty)';
    throw new Error(
      `Couldn't find the header row. It needs a sport/league column and a start/time column.\nFirst row of the file: ${first}`,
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
  // Only games inside the draft's week. With no dates in the title, use every game by weekday.
  const weekDates = draft.start ? draft.days.map((d) => dateForDay(draft.start!, d.dayIndex, year).toDateString()) : null;
  const games = schedule.games.filter((g) => !weekDates || weekDates.includes(g.date.toDateString()));

  // Every sup shift with its number and parsed time.
  const shifts: (ShiftRef & { dayIndex: number; range: { start: number; end: number } | null })[] = [];
  let n = 1;
  for (const d of draft.days)
    for (const s of d.shifts)
      shifts.push({ number: n++, day: d.name, shift: s, dayIndex: d.dayIndex, range: parseTimeRange(s.time, settings.assumePM) });

  const res: CoverageResult = {
    games, outsideWeek: schedule.games.length - games.length,
    noSup: [], pastShift: [], noOfficials: [], emptyShifts: [], unknownSports: [],
  };
  const unknown = new Set<string>();

  for (const g of games) {
    // Sup coverage: same day + same sport + the game starts during the shift.
    const matches = shifts.filter((s) => s.dayIndex === g.dayIndex && s.range && startsIn(g, s.range) && sameSport(g, s.shift, settings));
    const best = pickBest(g, matches.map((m) => ({ ...m, facility: m.shift.facility })));
    if (!best) res.noSup.push(g);
    else if (g.end !== null && best.range && g.end > best.range.end)
      res.pastShift.push({ game: g, shift: { number: best.number, day: best.day, shift: best.shift } });

    // Officials: only for sports that need refs (registry row, or the default count for unknown sports).
    const rule = sportRuleForGame(g.sport, settings);
    const refs = rule ? Math.max(0, Math.floor(rule.refs || 0)) : best ? refsFor(best.shift, settings) : settings.officials.defaultCount;
    if (refs > 0) {
      const hasSlot = draft.officials.some((o) => {
        const r = slotRange(o, settings);
        return o.dayIndex === g.dayIndex && r && startsIn(g, r) && sameSport(g, o, settings);
      });
      if (!hasSlot) res.noOfficials.push({ game: g, refs });
    }

    if (!rule && !shifts.some((s) => sameSport(g, s.shift, settings))) unknown.add(g.sport);
  }

  // Shifts that no game landed in. (Only meaningful if the file had games for this week.)
  if (games.length)
    res.emptyShifts = shifts
      .filter((s) => !games.some((g) => g.dayIndex === s.dayIndex && s.range && startsIn(g, s.range) && sameSport(g, s.shift, settings)))
      .map(({ number, day, shift }) => ({ number, day, shift }));
  res.unknownSports = [...unknown].sort();
  return res;
}

/** "Sun 6:30 PM" style label for a game, used in the window. */
export function gameWhen(g: Game): string {
  const end = g.end !== null ? `–${formatTime(g.end, 'h:mm A')}` : '';
  return `${DAY_NAMES[g.dayIndex].slice(0, 3)} ${g.date.getMonth() + 1}/${g.date.getDate()} ${formatTime(g.start, 'h:mm A')}${end}`;
}
