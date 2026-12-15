// Write a skeleton (skeleton.ts) as an Excel sheet laid out like the director's blank draft:
//   B2:P3 title, day blocks of 5 columns [#, Sport, Facility, Time, Sup] at columns B, G, L (three days
//   side by side, Sunday first), black rows under each day's shifts, "Picking Order" in column R, and a
//   "*No Games ..." note under the blocks.
// The app then opens this sheet exactly like one from the director (parseWorkbook.ts), so the draft,
// the Completed Excel export and the WhenToWork CSV all work the same way. It is also the file to send Matt.
import ExcelJS from 'exceljs';
import type { Skeleton } from './skeleton';
import { shiftTimeText } from './skeleton';
import { BLOCK_COLS } from './parseWorkbook';
import { DAY_NAMES } from './time';

/** Black rows left under each day's shifts, so shifts can be added during the meeting. */
const SPARE_ROWS = 3;

export async function skeletonWorkbook(skel: Skeleton, pickingOrder: string[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  const thin: Partial<ExcelJS.Border> = { style: 'thin' };
  const border: Partial<ExcelJS.Borders> = { top: thin, bottom: thin, left: thin, right: thin };
  const black: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000000' } };

  ws.mergeCells('B2:P3');
  const title = ws.getCell('B2');
  title.value = skel.title;
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00FFFF' } };
  title.font = { bold: true, size: 16 };
  title.alignment = { horizontal: 'center', vertical: 'middle' };

  // Day blocks, three per band (B, G, L), Sunday first.
  const dayList = [...skel.days.keys()].sort((a, b) => a - b);
  let headerRow = 5;
  let n = 1;
  for (let i = 0; i < dayList.length; i += BLOCK_COLS.length) {
    const band = dayList.slice(i, i + BLOCK_COLS.length);
    const rows = Math.max(...band.map((d) => skel.days.get(d)!.length)) + SPARE_ROWS;
    band.forEach((dayIndex, j) => {
      const col = BLOCK_COLS[j];
      [DAY_NAMES[dayIndex], 'Sport', 'Facility', 'Time', 'Sup'].forEach((text, o) => {
        const c = ws.getCell(headerRow, col + o);
        c.value = text;
        c.font = { bold: true };
        c.border = border;
      });
      const shifts = skel.days.get(dayIndex)!;
      for (let r = 0; r < rows; r++) {
        const s = shifts[r];
        const values = s ? [n++, s.sport, s.facility, shiftTimeText(s.start, s.end), null] : [null, null, null, null, null];
        values.forEach((v, o) => {
          const c = ws.getCell(headerRow + 1 + r, col + o);
          c.value = v;
          c.border = border;
          if (!s) c.fill = black;
        });
      }
    });
    headerRow += rows + 3; // header + rows, then two empty rows before the next band
  }
  if (skel.skip) ws.getCell(headerRow - 1, 2).value = `*No Games ${skel.skip}`;

  // Picking order in column R (the "p" marks go in column Q).
  ws.getCell('R2').value = 'Picking Order';
  ws.getCell('R2').font = { bold: true };
  pickingOrder.forEach((name, i) => {
    const c = ws.getCell(3 + i, 18);
    c.value = name;
    if (/^new\s*kids?$/i.test(name.trim())) c.font = { bold: true };
  });

  ws.getColumn(2).width = 11;
  for (const c of [3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 16]) ws.getColumn(c).width = 13;
  ws.getColumn(18).width = 20;
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
