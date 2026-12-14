// Reads the director's blank draft workbook into a Draft.
//
// Layout (see README):
//   B2:P3  merged title "Supervisor Draft - Sunday 9/6 - Friday 9/11"
//   Day blocks are 5 columns: [shift #, Sport, Facility, Time, Sup]
//   Block start columns: B (2), G (7), L (12). Header rows are found by looking for a day name.
//   Column R: "Picking Order", returners, "New Kids", new staff. Column Q = "p" marks.
// Nothing about row counts is hard-coded: each block is scanned until its shifts end.
import ExcelJS from 'exceljs';
import type { Day, Draft, Person, Shift } from '../types';
import { DAY_NAMES, parseTitleStart } from './time';
import { makeShortNames } from './roster';

/** Columns where a day block can start (B, G, L). */
export const BLOCK_COLS = [2, 7, 12];

let idCounter = 0;
export const newId = () => `s${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/** Plain text of a cell, whatever kind of value it holds (rich text, formula, number...). */
export function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value as unknown;
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  const o = v as { richText?: { text: string }[]; result?: unknown; text?: string };
  if (o.richText) return o.richText.map((r) => r.text).join('').trim();
  if (o.result !== undefined) return String(o.result).trim();
  if (o.text !== undefined) return String(o.text).trim();
  return '';
}

/** Is the cell filled black? (Black = "no shift in this row".) */
export function isBlackFill(cell: ExcelJS.Cell): boolean {
  const f = cell.fill as ExcelJS.FillPattern | undefined;
  if (!f || f.type !== 'pattern' || f.pattern === 'none') return false;
  const c = f.fgColor as { argb?: string; theme?: number; tint?: number } | undefined;
  if (!c) return false;
  if (c.argb) return c.argb.toUpperCase().endsWith('000000');
  // Theme color 1 = "Text 1" = black in the default theme.
  return c.theme === 1 && !c.tint;
}

function dayIndexOf(text: string): number {
  const m = text.trim().toLowerCase().match(/^(sun|mon|tue|wed|thu|fri|sat)/);
  return m ? DAY_NAMES.findIndex((d) => d.toLowerCase().startsWith(m[1])) : -1;
}

/** Split an existing Sup cell like "Ced/Maya" into two names. */
export function splitSup(text: string): [string, string] {
  const [a = '', b = ''] = text.split('/').map((s) => s.trim());
  return [a, b];
}

export interface ParseResult {
  draft: Draft;
  /** Things worth showing on the preview screen. */
  notes: string[];
}

export function parseWorksheet(ws: ExcelJS.Worksheet, fileName: string): ParseResult {
  const notes: string[] = [];
  const lastRow = Math.max(ws.rowCount, ws.actualRowCount);

  // --- Title and dates ---
  let title = cellText(ws.getCell('B2'));
  if (!title) {
    for (let r = 1; r <= 3 && !title; r++)
      for (let c = 1; c <= 20 && !title; c++) {
        const t = cellText(ws.getCell(r, c));
        if (/\d{1,2}\/\d{1,2}/.test(t)) title = t;
      }
  }
  const start = parseTitleStart(title);
  if (!start) notes.push(`Couldn't find dates in the title "${title}". Exports will be missing dates.`);

  // --- Find header cells (a day name in a block's first column) ---
  const headers: { row: number; col: number; dayIndex: number; name: string }[] = [];
  for (let r = 1; r <= lastRow; r++) {
    for (const c of BLOCK_COLS) {
      const t = cellText(ws.getCell(r, c));
      const di = dayIndexOf(t);
      if (di >= 0 && t.length <= 20) headers.push({ row: r, col: c, dayIndex: di, name: DAY_NAMES[di] });
    }
  }
  if (headers.length === 0) notes.push('No day headers (Sunday, Monday...) were found in columns B, G or L.');

  // --- Scan each block until its shifts end ---
  const days: Day[] = headers.map((h) => {
    const nextHeader = headers
      .filter((o) => o.col === h.col && o.row > h.row)
      .reduce((min, o) => Math.min(min, o.row), Infinity);
    const regionEnd = Number.isFinite(nextHeader) ? nextHeader - 1 : lastRow;
    const shifts: Shift[] = [];
    let used = h.row;
    let emptyRun = 0;
    for (let r = h.row + 1; r <= regionEnd; r++) {
      const numText = cellText(ws.getCell(r, h.col));
      const black = [0, 1, 2, 3, 4].some((o) => isBlackFill(ws.getCell(r, h.col + o)));
      if (/^\d+$/.test(numText) && !black) {
        shifts.push({
          id: newId(),
          sport: cellText(ws.getCell(r, h.col + 1)),
          facility: cellText(ws.getCell(r, h.col + 2)),
          time: cellText(ws.getCell(r, h.col + 3)),
          names: splitSup(cellText(ws.getCell(r, h.col + 4))),
          second: false,
          isNew: false,
          changed: {},
          origRow: r,
        });
        used = r;
        emptyRun = 0;
      } else if (black) {
        used = r;
        emptyRun = 0;
      } else if (++emptyRun >= 3) {
        break; // three plain empty rows in a row: the block is over
      }
    }
    for (const s of shifts) if (s.names[1]) s.second = true;
    return {
      dayIndex: h.dayIndex,
      name: h.name,
      headerRow: h.row,
      col: h.col,
      lastRow: used,
      maxRow: Number.isFinite(nextHeader) ? nextHeader - 1 : null,
      structureChanged: false,
      shifts,
    };
  });
  days.sort((a, b) => a.dayIndex - b.dayIndex);

  // Check that the shift numbers in the file were 1..N in order (the app renumbers 1..N).
  let expected = 1;
  for (const d of days)
    for (const s of d.shifts) {
      const n = Number(cellText(ws.getCell(s.origRow!, d.col)));
      if (n !== expected) notes.push(`${d.name}: shift in row ${s.origRow} is numbered ${n}; the app will call it #${expected}.`);
      expected++;
    }

  // --- Roster in picking order ---
  const { roster, col: rosterCol } = parseRoster(ws, lastRow, notes);

  // --- "No Games" notes (e.g. "*No Games Monday, 11/23 - Sunday, 11/29" under the blocks) ---
  // Picks in a multi-week draft don't repeat on these dates (see weeks.ts).
  const skipNotes: string[] = [];
  for (let r = 1; r <= lastRow; r++)
    for (let c = 1; c <= 20; c++) {
      const t = cellText(ws.getCell(r, c));
      if (/no\s+games?/i.test(t) && /\d{1,2}\/\d{1,2}/.test(t)) skipNotes.push(t.replace(/^\*+\s*/, ''));
    }

  return {
    draft: {
      version: 2,
      fileName,
      sheetName: ws.name,
      title,
      start,
      days,
      roster,
      rosterCol,
      supsPerShift: 1,
      officials: [],
      skip: [...new Set(skipNotes)].join('; '),
    },
    notes,
  };
}

function parseRoster(
  ws: ExcelJS.Worksheet,
  lastRow: number,
  notes: string[],
): { roster: Person[]; col: number | null } {
  let at: { row: number; col: number } | null = null;
  for (let r = 1; r <= lastRow && !at; r++)
    for (let c = 1; c <= 40 && !at; c++)
      if (/^picking\s*order/i.test(cellText(ws.getCell(r, c)))) at = { row: r, col: c };
  if (!at) {
    notes.push('No "Picking Order" header found, so the roster is empty. You can add people in Settings.');
    return { roster: [], col: null };
  }
  const raw: { name: string; group: 'returner' | 'new'; row: number }[] = [];
  let group: 'returner' | 'new' = 'returner';
  let blanks = 0;
  for (let r = at.row + 1; r <= lastRow + 1; r++) {
    const t = cellText(ws.getCell(r, at.col));
    if (!t) {
      if (++blanks >= 3) break;
      continue;
    }
    blanks = 0;
    if (/^new\s*kids?/i.test(t)) {
      group = 'new';
      continue;
    }
    raw.push({ name: t, group, row: r });
  }
  const shorts = makeShortNames(raw.map((x) => x.name));
  const roster = raw.map((x, i) => ({
    id: x.name.trim().toLowerCase(),
    sheetName: x.name.trim(),
    short: shorts[i],
    group: x.group,
    row: x.row,
  }));
  return { roster, col: at.col };
}

/** Load an .xlsx file (as bytes) and parse its first sheet. */
export async function parseWorkbookBuffer(buffer: ArrayBuffer, fileName: string): Promise<ParseResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('This workbook has no sheets.');
  return parseWorksheet(ws, fileName);
}
