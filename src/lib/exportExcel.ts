// Export 1: re-open the ORIGINAL workbook and fill it in the way the director does by hand.
//  - Sup cell = "Name" or "Name/Name" (short first names)
//  - "p" in the column left of the Picking Order names for everyone with a shift
//  - People added in the app are written under the Picking Order list (yellow), with their "p"
//  - Days where shifts were added/deleted are rewritten (renumbered, black fill on unused rows)
//  - Anything changed or added is filled yellow (FFFF00)
// Everything else in the workbook is left alone.
import ExcelJS from 'exceljs';
import type { Day, Draft, Settings } from '../types';
import { assignments, personStats, shiftNumbers, supCellText } from './draft';
import { cellText, isBlackFill } from './parseWorkbook';

const YELLOW: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
const BLACK: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000000' } };

type Style = Partial<ExcelJS.Style>;
/** Deep copy so cells never share (and accidentally co-edit) one style object. */
const copy = (s: Style | undefined): Style => JSON.parse(JSON.stringify(s ?? {}));

export interface ExcelExportResult {
  buffer: ArrayBuffer;
  warnings: string[];
}

export async function exportCompletedWorkbook(
  original: ArrayBuffer,
  draft: Draft,
  settings: Settings,
): Promise<ExcelExportResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(original);
  const ws = wb.getWorksheet(draft.sheetName) ?? wb.worksheets[0];
  const warnings: string[] = [];
  const nums = shiftNumbers(draft);

  // Capture "normal" and "black" row styles from the original file BEFORE we write anything.
  const templates = new Map<Day, { normal?: Style[]; black?: Style[] }>();
  for (const day of draft.days) {
    const t: { normal?: Style[]; black?: Style[] } = {};
    for (let r = day.headerRow + 1; r <= day.lastRow; r++) {
      const cells = [0, 1, 2, 3, 4].map((o) => ws.getCell(r, day.col + o));
      const black = cells.some(isBlackFill);
      if (!black && !t.normal && /^\d+$/.test(cellText(cells[0]))) t.normal = cells.map((c) => copy(c.style));
      if (black && !t.black) t.black = cells.map((c) => copy(c.style));
    }
    templates.set(day, t);
  }
  const anyNormal = [...templates.values()].find((t) => t.normal)?.normal ?? [{}, {}, {}, {}, {}];

  const setCell = (r: number, c: number, value: ExcelJS.CellValue, style: Style, yellow: boolean) => {
    const cell = ws.getCell(r, c);
    cell.style = yellow ? { ...copy(style), fill: YELLOW } : copy(style);
    cell.value = value;
  };

  for (const day of draft.days) {
    const t = templates.get(day)!;
    const normal = t.normal ?? anyNormal;
    const blackStyle = t.black ?? normal.map((s) => ({ ...copy(s), fill: BLACK }));

    if (!day.structureChanged) {
      // Same rows as the original: update in place.
      for (const s of day.shifts) {
        const r = s.origRow!;
        const num = ws.getCell(r, day.col);
        if (cellText(num) !== String(nums.get(s.id))) num.value = nums.get(s.id)!;
        const fields: ['sport' | 'facility' | 'time', number][] = [['sport', 1], ['facility', 2], ['time', 3]];
        for (const [f, o] of fields)
          if (s.changed[f]) setCell(r, day.col + o, s[f], ws.getCell(r, day.col + o).style, true);
        ws.getCell(r, day.col + 4).value = supCellText(s, draft.roster, settings) || null;
      }
      continue;
    }

    // Shifts were added/deleted: rewrite the whole block top to bottom.
    const first = day.headerRow + 1;
    let end = Math.max(day.lastRow, day.headerRow + day.shifts.length);
    if (day.maxRow !== null && end > day.maxRow) {
      const dropped = day.shifts.length - (day.maxRow - day.headerRow);
      warnings.push(`${day.name} has more shifts than fit above the next block; the last ${dropped} were left out of the Excel file (they are still in the WhenToWork CSV).`);
      end = day.maxRow;
    }
    for (let r = first, i = 0; r <= end; r++, i++) {
      const s = day.shifts[i];
      if (!s) {
        for (let o = 0; o < 5; o++) setCell(r, day.col + o, null, blackStyle[o], false);
        continue;
      }
      const values: ExcelJS.CellValue[] = [nums.get(s.id)!, s.sport, s.facility, s.time, supCellText(s, draft.roster, settings) || null];
      const yellow = [s.isNew, s.isNew || !!s.changed.sport, s.isNew || !!s.changed.facility, s.isNew || !!s.changed.time, s.isNew];
      for (let o = 0; o < 5; o++) setCell(r, day.col + o, values[o], normal[o], yellow[o]);
    }
  }

  // The picking order was pasted in the app: write the whole list again in the new order.
  if (draft.rosterRewrite && draft.rosterCol && draft.rosterCol > 1) {
    rewritePickingOrder(ws, draft, settings, draft.rosterCol, setCell);
  }
  // Otherwise: "p" next to everyone who got a sup shift.
  else if (draft.rosterCol && draft.rosterCol > 1) {
    const stats = personStats(assignments(draft, settings).filter((a) => a.role === 'sup'));
    for (const p of draft.roster)
      if (p.row && stats.has(p.id)) ws.getCell(p.row, draft.rosterCol - 1).value = 'p';

    // People added in the app (not on the sheet) go under the last name in the list, in yellow, with their "p".
    // Only empty rows are used, so nothing already in the sheet is overwritten.
    const extras = draft.roster.filter((p) => p.group === 'extra');
    const sheetRows = draft.roster.map((p) => p.row ?? 0);
    if (extras.length && Math.max(...sheetRows) > 0) {
      const col = draft.rosterCol;
      const lastRow = Math.max(...sheetRows);
      const nameStyle = ws.getCell(lastRow, col).style;
      let r = lastRow + 1;
      for (const p of extras) {
        while (r < lastRow + 200 && (cellText(ws.getCell(r, col)) || cellText(ws.getCell(r, col - 1)))) r++;
        setCell(r, col, p.sheetName, nameStyle, true);
        if (stats.has(p.id)) ws.getCell(r, col - 1).value = 'p';
        r++;
      }
    }
  }

  return { buffer: (await wb.xlsx.writeBuffer()) as ArrayBuffer, warnings };
}

/**
 * Clear the old Picking Order list and write draft.roster under the header instead: returners, then a
 * "New Kids" line and the new staff (if any), then people added in the app (yellow). "p" next to everyone
 * with a sup shift.
 */
function rewritePickingOrder(
  ws: ExcelJS.Worksheet, draft: Draft, settings: Settings, col: number,
  setCell: (r: number, c: number, value: ExcelJS.CellValue, style: Style, yellow: boolean) => void,
) {
  let header = 0;
  for (let r = 1; r <= 300 && !header; r++) if (/^picking\s*order/i.test(cellText(ws.getCell(r, col)))) header = r;
  if (!header) return;
  const nameStyle = copy(ws.getCell(header + 1, col).style);
  // Clear the old list (and its "p" marks) until three empty rows in a row.
  for (let r = header + 1, blanks = 0; blanks < 3 && r < header + 400; r++) {
    const used = cellText(ws.getCell(r, col)) || cellText(ws.getCell(r, col - 1));
    blanks = used ? 0 : blanks + 1;
    ws.getCell(r, col).value = null;
    ws.getCell(r, col - 1).value = null;
  }
  const stats = personStats(assignments(draft, settings).filter((a) => a.role === 'sup'));
  let r = header + 1;
  const write = (p: Draft['roster'][number]) => {
    setCell(r, col, p.sheetName, nameStyle, p.group === 'extra');
    if (stats.has(p.id)) ws.getCell(r, col - 1).value = 'p';
    r++;
  };
  draft.roster.filter((p) => p.group === 'returner').forEach(write);
  const newKids = draft.roster.filter((p) => p.group === 'new');
  if (newKids.length) {
    setCell(r, col, 'New Kids', { ...nameStyle, font: { ...nameStyle.font, bold: true } }, false);
    r++;
    newKids.forEach(write);
  }
  draft.roster.filter((p) => p.group === 'extra').forEach(write);
}

/** "Draft 1 - Fall 26.xlsx" -> "Draft 1 - Fall 26 - Completed.xlsx" */
export function completedFileName(original: string): string {
  return `${original.replace(/\.xlsx$/i, '')} - Completed.xlsx`;
}
