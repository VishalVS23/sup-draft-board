import { describe, expect, it } from 'vitest';
import { parseWorkbookBuffer } from '../lib/parseWorkbook';
import { findWarnings, personStats, assignments, supCellText, pickQueue, newPicks } from '../lib/draft';
import { reducer, type History } from '../lib/reducer';
import { buildFixture, testSettings } from './fixture';
import { carryOverSups } from '../lib/roster';
import { buildW2WRows } from '../lib/w2w';

async function fresh(): Promise<History> {
  const { draft } = await parseWorkbookBuffer(await buildFixture(), 'x.xlsx');
  return { past: [], present: draft, future: [] };
}
const shiftId = (h: History, day: number, i: number) => h.present!.days[day].shifts[i].id;

describe('Sup cell formatting', async () => {
  const settings = testSettings();
  const h = await fresh();
  const roster = h.present!.roster;
  const shift = (names: [string, string]) => ({ ...h.present!.days[0].shifts[0], names });

  it('single name', () => expect(supCellText(shift(['Cedrick', '']), roster, settings)).toBe('Cedrick'));
  it('two names as A/B', () => expect(supCellText(shift(['Cedrick', 'Priya']), roster, settings)).toBe('Cedrick/Priya'));
  it('uses the short first name for aliases and full names', () =>
    expect(supCellText(shift(['ced', 'Maya Lopez']), roster, settings)).toBe('Cedrick/Maya'));
  it('only the second box filled', () => expect(supCellText(shift(['', 'Sam']), roster, settings)).toBe('Sam'));
  it('keeps unknown names as typed', () => expect(supCellText(shift(['Bob', '']), roster, settings)).toBe('Bob'));
});

describe('warnings, hours and picks', async () => {
  const settings = testSettings();
  let h = await fresh();
  // Sunday #2 Soccer 6:00-8:30 and #3 Basketball 6:15-8:45 overlap.
  h = reducer(h, { type: 'setName', shiftId: shiftId(h, 0, 1), slot: 0, value: 'Cedrick' });
  h = reducer(h, { type: 'setName', shiftId: shiftId(h, 0, 2), slot: 0, value: 'Ced' });
  h = reducer(h, { type: 'setName', shiftId: shiftId(h, 0, 2), slot: 1, value: 'Bob' });

  it('remembers the last pick for a presenter window opened later', () =>
    expect(h.present!.lastPicks).toEqual([{ key: `${shiftId(h, 0, 2)}:1`, name: 'Bob' }]));

  it('flags the overlap and the unknown name', () => {
    const w = findWarnings(h.present!, settings);
    expect(w.filter((x) => x.kind === 'overlap')).toHaveLength(2);
    expect(w.filter((x) => x.kind === 'unknown').map((x) => x.message)).toEqual(['#3: "Bob" is not on the roster']);
  });

  it('counts shifts and hours for everyone on a shift', () => {
    const stats = personStats(assignments(h.present!, settings));
    expect(stats.get('cedrick')).toEqual({ shifts: 2, hours: 5 });
    expect(stats.get('?bob')).toEqual({ shifts: 1, hours: 2.5 });
  });

  it('undo and redo', () => {
    const undone = reducer(h, { type: 'undo' });
    expect(undone.present!.days[0].shifts[2].names[1]).toBe('');
    expect(reducer(undone, { type: 'redo' }).present!.days[0].shifts[2].names[1]).toBe('Bob');
  });
});

describe('drag-and-drop box changes', async () => {
  let h = await fresh();
  const a = shiftId(h, 0, 0), b = shiftId(h, 0, 1);
  h = reducer(h, { type: 'setName', shiftId: a, slot: 0, value: 'Cedrick' });
  h = reducer(h, { type: 'setName', shiftId: b, slot: 0, value: 'Maya' });

  it('swaps two names in one undo step', () => {
    const s = reducer(h, { type: 'setBoxes', changes: [{ key: `${b}:0`, value: 'Cedrick' }, { key: `${a}:0`, value: 'Maya' }] });
    expect(s.present!.days[0].shifts.slice(0, 2).map((x) => x.names[0])).toEqual(['Maya', 'Cedrick']);
    expect(reducer(s, { type: 'undo' }).present!.days[0].shifts[0].names[0]).toBe('Cedrick');
  });

  it('dropping into a hidden 2nd box opens it', () => {
    const s = reducer(h, { type: 'setBoxes', changes: [{ key: `${a}:1`, value: 'Priya' }] });
    expect(s.present!.days[0].shifts[0]).toMatchObject({ names: ['Cedrick', 'Priya'], second: true });
  });

  it('works on official slot boxes', () => {
    let s = reducer(h, { type: 'addSlot', slot: { dayIndex: 0, sport: 'Soccer', facility: 'F', start: '6', end: '8', names: ['', ''], linkedShiftId: null } });
    const id = s.present!.officials[0].id;
    s = reducer(s, { type: 'setBoxes', changes: [{ key: `${id}:1`, value: 'Tom' }] });
    expect(s.present!.officials[0].names).toEqual(['', 'Tom']);
  });
});



describe('presenter helpers: pick queue and new picks', async () => {
  const settings = testSettings();
  const h0 = await fresh();
  const a = shiftId(h0, 0, 0), b = shiftId(h0, 0, 1);
  const h1 = reducer(h0, { type: 'setName', shiftId: a, slot: 0, value: 'Cedrick' });
  const queue = (h: History) => pickQueue(h.present!, personStats(assignments(h.present!, settings))).map((p) => p.short);

  it('queue is picking order (returners first) minus people with a shift', () => {
    expect(queue(h0)).toEqual(['Cedrick', 'Maya', 'Jordan', 'Priya', 'Sam']);
    expect(queue(h1)).toEqual(['Maya', 'Jordan', 'Priya', 'Sam']);
  });

  it('a typed name is a new pick', () => expect(newPicks(h0.present!, h1.present!)).toEqual([{ key: `${a}:0`, name: 'Cedrick' }]));

  it('a swap is two picks; clearing a box is none', () => {
    const h2 = reducer(h1, { type: 'setName', shiftId: b, slot: 0, value: 'Maya' });
    const swapped = reducer(h2, { type: 'setBoxes', changes: [{ key: `${b}:0`, value: 'Cedrick' }, { key: `${a}:0`, value: 'Maya' }] });
    expect(newPicks(h2.present!, swapped.present!)).toHaveLength(2);
    expect(newPicks(h1.present!, reducer(h1, { type: 'undo' }).present!)).toEqual([]);
  });
});

describe('supervisors added in Settings carry over to the next import', async () => {
  it('adds names not on the sheet and reports ones the sheet now lists', async () => {
    const draft = (await fresh()).present!;
    // Fixture roster: Cedrick, Maya Lopez, Jordan, Priya, Sam.
    const res = carryOverSups(draft, ['Alex', 'maya', 'Maya Lopez', ' ']);
    expect(res).toEqual({ added: ['Alex'], onSheet: ['maya', 'Maya Lopez'] });
    expect(draft.roster.at(-1)).toMatchObject({ id: 'alex', short: 'Alex', group: 'extra', row: null });
  });

  it('removePerson only removes hand-added people', async () => {
    let h = reducer(await fresh(), { type: 'addPerson', name: 'Alex' });
    h = reducer(h, { type: 'removePerson', id: 'alex' });
    h = reducer(h, { type: 'removePerson', id: 'cedrick' }); // from the sheet: kept
    expect(h.present!.roster.map((p) => p.short)).toEqual(['Cedrick', 'Maya', 'Jordan', 'Priya', 'Sam']);
  });
});

describe('back-to-back doubles', async () => {
  const settings = testSettings();
  const base = await fresh();
  // Two Monday shifts for the same person, like BB 5:30 - 8:00 then 7:45 - 11:00.
  const setUp = (t2: string, fac2: string) => {
    let h = base;
    const a = shiftId(h, 1, 0), b = shiftId(h, 1, 1);
    for (const [id, time, fac] of [[a, '5:30 - 8:00', 'AFC'], [b, t2, fac2]] as const) {
      h = reducer(h, { type: 'editField', shiftId: id, field: 'time', value: time });
      h = reducer(h, { type: 'editField', shiftId: id, field: 'facility', value: fac });
      h = reducer(h, { type: 'setName', shiftId: id, slot: 0, value: 'Cedrick' });
    }
    return findWarnings(h.present!, settings).filter((w) => w.kind === 'overlap');
  };
  it('15-minute handoff in the same building is a double, not a clash', () => expect(setUp('7:45 - 11:00', 'AFC')).toHaveLength(0));
  it('the same 15 minutes in another building is a clash', () => expect(setUp('7:45 - 11:00', 'SRC')).toHaveLength(2));
  it('a bigger overlap is a clash', () => expect(setUp('6:45 - 9:45', 'AFC')).toHaveLength(2));

  // The WhenToWork CSV: the double's later shift starts when the first ends; others on that shift keep 7:45.
  const csvFor = (t2: string, fac2: string, partner = '') => {
    let h = base;
    const a = shiftId(h, 1, 0), b = shiftId(h, 1, 1);
    for (const [id, time, fac] of [[a, '5:30 - 8:00', 'AFC'], [b, t2, fac2]] as const) {
      h = reducer(h, { type: 'editField', shiftId: id, field: 'time', value: time });
      h = reducer(h, { type: 'editField', shiftId: id, field: 'facility', value: fac });
      h = reducer(h, { type: 'setName', shiftId: id, slot: 0, value: 'Cedrick' });
    }
    if (partner) {
      h = reducer(h, { type: 'setSecond', shiftId: b, on: true });
      h = reducer(h, { type: 'setName', shiftId: b, slot: 1, value: partner });
    }
    const notes: string[] = [];
    const rows = buildW2WRows(h.present!, { ...settings, officials: { ...settings.officials, exportOpenSlots: false } }, undefined, notes);
    const times = (who: RegExp) => rows.filter((r) => who.test(r.employee) && r.day === 'Monday').map((r) => `${r.start}-${r.end}`);
    return { ced: times(/ced/i), partner: partner ? times(new RegExp(partner, 'i')) : [], notes };
  };
  it('CSV: the double starts at 8:00, its partner keeps 7:45', () => {
    const r = csvFor('7:45 - 11:00', 'AFC', 'Priya');
    expect(r.ced).toEqual(['5:30 PM-8:00 PM', '8:00 PM-11:00 PM']);
    expect(r.partner).toEqual(['7:45 PM-11:00 PM']);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatch(/Mon #\d+ starts 8:00 PM instead of 7:45 PM/);
  });
  it('CSV: a real clash (other building) is left alone', () => {
    const r = csvFor('7:45 - 11:00', 'SRC');
    expect(r.ced).toEqual(['5:30 PM-8:00 PM', '7:45 PM-11:00 PM']);
    expect(r.notes).toEqual([]);
  });
});
