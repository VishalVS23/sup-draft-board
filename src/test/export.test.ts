import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { parseWorkbookBuffer } from '../lib/parseWorkbook';
import { reducer, type History } from '../lib/reducer';
import { buildW2WRows, missingW2WNames, toCSV } from '../lib/w2w';
import { exportCompletedWorkbook, completedFileName } from '../lib/exportExcel';
import { applyW2WExport, readW2WExport } from '../lib/w2wImport';
import { buildFixture, testSettings } from './fixture';

async function drafted() {
  const original = await buildFixture();
  const { draft } = await parseWorkbookBuffer(original, 'Draft 1.xlsx');
  let h: History = { past: [], present: draft, future: [] };
  const id = (d: number, i: number) => h.present!.days[d].shifts[i].id;
  h = reducer(h, { type: 'setName', shiftId: id(0, 0), slot: 0, value: 'Cedrick' }); // 1 person
  h = reducer(h, { type: 'setName', shiftId: id(0, 1), slot: 0, value: 'Jordan' }); // 2 people
  h = reducer(h, { type: 'setName', shiftId: id(0, 1), slot: 1, value: 'Priya' });
  h = reducer(h, { type: 'setName', shiftId: id(3, 0), slot: 0, value: 'Sam' }); // 1 person
  return { original, h };
}

describe('WhenToWork CSV', async () => {
  const settings = testSettings();
  const { h } = await drafted();

  it('has one row per person per shift (sups only, no official slots yet)', () => {
    const rows = buildW2WRows(h.present!, settings);
    expect(rows).toHaveLength(4); // 1 + 2 + 1 people assigned
    expect(rows[0]).toMatchObject({
      employee: 'Cedrick Johnson', date: '09/06/2026', start: '6:30 PM', end: '10:00 PM',
      position: 'Intramural Supervisor', description: 'Field 1 - Shift 1',
    });
    expect(rows[3]).toMatchObject({ employee: 'Sam Lee', date: '09/09/2026' });
  });

  it('uses the exact headers and quotes every value', () => {
    const csv = toCSV(buildW2WRows(h.present!, settings), settings).trim().split('\r\n');
    expect(csv[0]).toBe('"employee name","date","start time","end time","position name","shift description"');
    expect(csv[1]).toBe('"Cedrick Johnson","09/06/2026","6:30 PM","10:00 PM","Intramural Supervisor","Field 1 - Shift 1"');
    expect(csv).toHaveLength(1 + 4);
  });

  it('adds official rows: named boxes plus open boxes', () => {
    let h2 = reducer(h, {
      type: 'addSlot',
      slot: { dayIndex: 0, sport: 'Basketball', facility: 'Gym', start: '6:15', end: '8:45', names: ['Tom', '', ''], linkedShiftId: h.present!.days[0].shifts[2].id },
    });
    const rows = buildW2WRows(h2.present!, settings).filter((r) => r.role === 'Official');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ employee: 'Tom Brady', position: '5on5 Basketball Official', description: 'Gym - Shift 3', start: '6:15 PM' });
    expect(rows[1].employee).toBe('');
    settings.officials.exportOpenSlots = false;
    expect(buildW2WRows(h2.present!, settings).filter((r) => r.role === 'Official')).toHaveLength(1);
    settings.officials.exportOpenSlots = true;
  });

  it('lists names with no WhenToWork match', () => {
    expect(missingW2WNames(h.present!, testSettings())).toEqual([]);
    const s = testSettings();
    delete s.people.jordan;
    expect(missingW2WNames(h.present!, s)).toEqual(['Jordan']);
  });
});

describe('completed Excel export', async () => {
  const settings = testSettings();
  const { original, h: base } = await drafted();

  it('writes Sup cells and p marks, keeps other cells', async () => {
    const { buffer } = await exportCompletedWorkbook(original, base.present!, settings);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    expect(ws.getCell('F5').value).toBe('Cedrick');
    expect(ws.getCell('F6').value).toBe('Jordan/Priya');
    expect(ws.getCell('F22').value).toBe('Sam');
    expect(ws.getCell('Q3').value).toBe('p'); // Cedrick
    expect(ws.getCell('Q4').value).toBeNull(); // Maya: no shift
    expect(ws.getCell('B2').value).toBe('Supervisor Draft - Sunday 9/6 - Friday 9/11');
  });

  it('rewrites a changed day, renumbers, and highlights yellow', async () => {
    let h = base;
    const sun = h.present!.days[0];
    h = reducer(h, { type: 'editField', shiftId: sun.shifts[0].id, field: 'time', value: '7:00 - 10:00' });
    h = reducer(h, { type: 'addShift', dayIndex: 0 });
    const added = h.present!.days[0].shifts[3].id;
    h = reducer(h, { type: 'editField', shiftId: added, field: 'sport', value: 'Dodgeball' });
    const { buffer } = await exportCompletedWorkbook(original, h.present!, settings);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    const fillOf = (a: string) => (ws.getCell(a).fill as ExcelJS.FillPattern)?.fgColor?.argb;
    expect(ws.getCell('E5').value).toBe('7:00 - 10:00');
    expect(fillOf('E5')).toBe('FFFFFF00');
    expect(fillOf('C5')).not.toBe('FFFFFF00');
    expect(ws.getCell('B8').value).toBe(4); // new shift in a former black row
    expect(ws.getCell('C8').value).toBe('Dodgeball');
    expect(fillOf('C8')).toBe('FFFFFF00');
    expect(fillOf('B9')).toBe('FF000000'); // still black
    expect(ws.getCell('G5').value).toBe(5); // Monday renumbered (was 4)
  });

  it('writes added sups under the Picking Order list, in yellow, with their p', async () => {
    let h = reducer(base, { type: 'addPerson', name: 'Alex' });
    h = reducer(h, { type: 'addPerson', name: 'Tasha' });
    h = reducer(h, { type: 'setName', shiftId: h.present!.days[1].shifts[0].id, slot: 0, value: 'Alex' });
    const { buffer } = await exportCompletedWorkbook(original, h.present!, settings);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    // Fixture list: R3..R8 (last name Sam in R8), so added people go in R9 and R10.
    expect(ws.getCell('R9').value).toBe('Alex');
    expect(ws.getCell('Q9').value).toBe('p');
    expect((ws.getCell('R9').fill as ExcelJS.FillPattern)?.fgColor?.argb).toBe('FFFFFF00');
    expect(ws.getCell('R10').value).toBe('Tasha');
    expect(ws.getCell('Q10').value).toBeNull(); // no shift
  });

  it('names the file', () => expect(completedFileName('Draft 1 - Fall 26.xlsx')).toBe('Draft 1 - Fall 26 - Completed.xlsx'));
});

describe('reading a WhenToWork schedule export', async () => {
  const { h } = await drafted();
  const csv = [
    'Employee Name,Date,Start Time,End Time,Position Name',
    '"Johnson, Cedrick",09/01/2026,6:30 PM,10:00 PM,IM Supervisor',
    'Maya Lopez,09/01/2026,6:30 PM,10:00 PM,IM Supervisor',
    'Tom Brady,09/01/2026,6:30 PM,10:00 PM,FFB Official',
    'Tina Fey,09/01/2026,6:30 PM,10:00 PM,BB Official',
  ].join('\n');

  it('fills sup names and adds officials', () => {
    const s = testSettings();
    s.people = {};
    s.officialsRoster = [];
    const { settings } = applyW2WExport(readW2WExport(csv), h.present!, s);
    expect(settings.people['cedrick'].fullName).toBe('Johnson, Cedrick');
    expect(settings.people['maya lopez'].fullName).toBe('Maya Lopez');
    expect(settings.officialsRoster).toEqual(['Tom', 'Tina']);
    expect(settings.knownPositions).toEqual(['BB Official', 'FFB Official', 'IM Supervisor']);
  });

  it('a second WhenToWork file adds to the known names instead of replacing them', () => {
    const s = { ...testSettings(), w2wEmployees: ['Piper Kingsley'] };
    const { settings } = applyW2WExport(readW2WExport(csv), h.present!, s);
    expect(settings.w2wEmployees).toContain('Piper Kingsley');
    expect(settings.w2wEmployees).toContain('Maya Lopez');
  });

  it('reads the real export layout: Employee Name / Position Name, not the ID columns', () => {
    // Header copied from a real WhenToWork export; names made up.
    const real = [
      '"Shift ID","Schedule ID","Employee Number","Position ID","Position Name","Category","Shift Description","Date","Start Time","End Time","Duration","Day Of Week","Employee Name"',
      '1,2,,752724400,"5on5 Basketball Supervisor",,,11/15/2026,05:30 PM,08:00 PM,   2.5,0,"Maya Lopez"',
      '3,2,,752610166,"5on5 Basketball Official",,,11/15/2026,05:45 PM,08:00 PM,   2.25,0,"Tom Brady"',
    ].join('\n');
    const data = readW2WExport(real);
    expect([...data.employees.keys()]).toEqual(['Maya Lopez', 'Tom Brady']);
    expect(data.positions).toEqual(['5on5 Basketball Official', '5on5 Basketball Supervisor']);
  });
});
