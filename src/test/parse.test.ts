import { describe, expect, it } from 'vitest';
import { parseWorkbookBuffer } from '../lib/parseWorkbook';
import { shiftNumbers } from '../lib/draft';
import { buildFixture } from './fixture';

describe('parsing the blank draft workbook', async () => {
  const { draft, notes } = await parseWorkbookBuffer(await buildFixture(), 'Draft 1 - Fall 26.xlsx');

  it('reads the title and first date', () => {
    expect(draft.title).toBe('Supervisor Draft - Sunday 9/6 - Friday 9/11');
    expect(draft.start).toEqual({ month: 9, day: 6, dayIndex: 0 });
  });

  it('finds all six days in week order, going by column position', () => {
    expect(draft.days.map((d) => d.name)).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
    expect(draft.days.map((d) => d.shifts.length)).toEqual([3, 2, 1, 2, 1, 0]);
  });

  it('reads shift fields and skips black rows', () => {
    const sun = draft.days[0];
    expect(sun.shifts[1]).toMatchObject({ sport: 'Soccer', facility: 'Field 2', time: '6:00- 8:30', origRow: 6 });
    expect(sun.lastRow).toBe(9); // the black rows still belong to the block
    expect(draft.days[1].shifts[1].facility).toBe('Rec Center'); // Monday header has blank Sport/Facility
  });

  it('numbers shifts 1..N across the week', () => {
    const nums = shiftNumbers(draft);
    const all = draft.days.flatMap((d) => d.shifts.map((s) => nums.get(s.id)));
    expect(all).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(notes.filter((n) => n.includes('numbered'))).toEqual([]);
  });

  it('reads the roster in picking order with groups', () => {
    expect(draft.roster.map((p) => `${p.short}:${p.group}`)).toEqual([
      'Cedrick:returner', 'Maya:returner', 'Jordan:returner', 'Priya:new', 'Sam:new',
    ]);
    expect(draft.rosterCol).toBe(18);
    expect(draft.roster[1].row).toBe(4);
  });

  it('defaults to 1 supervisor per shift', () => {
    expect(draft.supsPerShift).toBe(1);
  });
});
