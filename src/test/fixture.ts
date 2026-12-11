// Builds a small workbook laid out like the director's blank draft file, for tests.
import ExcelJS from 'exceljs';
import { withDefaults } from '../lib/storage';
import type { Settings } from '../types';

const black: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000000' } };

function shiftRow(ws: ExcelJS.Worksheet, row: number, col: number, values: (string | number)[]) {
  values.forEach((v, i) => {
    const c = ws.getCell(row, col + i);
    c.value = v;
    c.border = { top: { style: 'thin' }, bottom: { style: 'thin' } };
  });
}
function blackRow(ws: ExcelJS.Worksheet, row: number, col: number) {
  for (let i = 0; i < 5; i++) ws.getCell(row, col + i).fill = black;
}

export async function buildFixture(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');

  ws.mergeCells('B2:P3');
  ws.getCell('B2').value = 'Supervisor Draft - Sunday 9/6 - Friday 9/11';
  ws.getCell('B2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00FFFF' } };

  // Top row of blocks: header row 4
  ['Sunday', 'Sport', 'Facility', 'Time', 'Sup'].forEach((v, i) => (ws.getCell(4, 2 + i).value = v));
  ws.getCell(4, 7).value = 'Monday'; // Sport/Facility/Time left blank on purpose
  ws.getCell(4, 11).value = 'Sup';
  ws.getCell(4, 12).value = 'Tuesday';

  shiftRow(ws, 5, 2, [1, 'Flag Football', 'Field 1', '6:30 - 10:00', '']);
  shiftRow(ws, 6, 2, [2, 'Soccer', 'Field 2', '6:00- 8:30', '']);
  shiftRow(ws, 7, 2, [3, 'Basketball', 'Gym', '6:15 - 8:45', '']);
  blackRow(ws, 8, 2);
  blackRow(ws, 9, 2);

  shiftRow(ws, 5, 7, [4, 'Flag Football', 'Field 1', '6:30 -10:00', '']);
  shiftRow(ws, 6, 7, [5, 'Volleyball', 'Rec Center', '7:00 - 9:00', '']);
  blackRow(ws, 7, 7);

  shiftRow(ws, 5, 12, [6, 'Soccer', 'Field 3', '6:00 - 8:00', '']);
  blackRow(ws, 6, 12);
  blackRow(ws, 7, 12);

  // Bottom row of blocks: header row 21
  ws.getCell(21, 2).value = 'Wednesday';
  ws.getCell(21, 7).value = 'Thursday';
  ws.getCell(21, 12).value = 'Friday';
  shiftRow(ws, 22, 2, [7, 'Flag Football', 'Field 1', '6:30 - 10:00', '']);
  shiftRow(ws, 23, 2, [8, 'Basketball', 'Gym', '8:00 - 10:30', '']);
  shiftRow(ws, 22, 7, [9, 'Soccer', 'Field 2', '6:00-8:30', '']);
  blackRow(ws, 22, 12); // Friday: no shifts
  blackRow(ws, 23, 12);

  // Roster in column R, "p" marks go in column Q
  const roster = ['Picking Order', 'Cedrick', 'Maya Lopez', 'Jordan', 'New Kids', 'Priya', 'Sam'];
  roster.forEach((v, i) => (ws.getCell(2 + i, 18).value = v));

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Settings used by tests: a fixed year and a couple of name mappings. */
export function testSettings(): Settings {
  const s = withDefaults(null);
  s.year = 2026;
  s.people = {
    cedrick: { fullName: 'Cedrick Johnson', aliases: ['Ced'] },
    jordan: { fullName: 'Jordan Smith', aliases: [] },
    priya: { fullName: 'Priya Patel', aliases: [] },
    sam: { fullName: 'Sam Lee', aliases: [] },
    'o:tom': { fullName: 'Tom Brady', aliases: [] },
  };
  s.officialsRoster = ['Tom'];
  return s;
}
