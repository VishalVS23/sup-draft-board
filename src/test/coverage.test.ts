import { describe, expect, it } from 'vitest';
import { parseWorkbookBuffer } from '../lib/parseWorkbook';
import { checkCoverage, findColumns, parseClock, parseGameDate, readSchedule, sportRuleForGame } from '../lib/coverage';
import { parseCSV } from '../lib/w2wImport';
import { buildFixture, testSettings } from './fixture';

describe('reading Fusion Play cells', () => {
  it.each([
    ['6:30 PM', 18 * 60 + 30],
    ['6:30pm', 18 * 60 + 30],
    ['7 pm', 19 * 60],
    ['18:30', 18 * 60 + 30],
    ['6:30', 18 * 60 + 30], // no AM/PM: evening assumed
    ['11:00 AM', 11 * 60],
    ['9/6/2026 6:30 PM', 18 * 60 + 30],
    ['2026-09-06 18:30', 18 * 60 + 30],
  ])('time %s', (text, minutes) => expect(parseClock(text, true)).toBe(minutes));

  it('a lone number or junk is not a time', () => {
    expect(parseClock('7', true)).toBeNull();
    expect(parseClock('TBD', true)).toBeNull();
  });

  it.each([
    ['9/6/2026', '2026-9-6'],
    ['9/6/26', '2026-9-6'],
    ['9/6', '2026-9-6'],
    ['2026-09-06', '2026-9-6'],
    ['Sunday, September 6, 2026', '2026-9-6'],
    ['9/6/2026 6:30 PM', '2026-9-6'],
  ])('date %s', (text, ymd) => {
    const d = parseGameDate(text, 2026)!;
    expect(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`).toBe(ymd);
  });

  it('finds columns by header words, start/end before time', () => {
    const c = findColumns(['Game Date', 'Start Time', 'End Time', 'League', 'Location', 'Home Team', 'Away Team', 'Status']);
    expect(c).toEqual({ date: 0, start: 1, end: 2, sport: 3, facility: 4, home: 5, away: 6, status: 7 });
  });

  it('reads a single "Time" range column and a header that is not on row 1', () => {
    const rows = [['Fusion Play export'], ['Date', 'Time', 'Sport', 'Court'], ['9/6/2026', '6:30 PM - 7:30 PM', 'Basketball', 'Gym']];
    const s = readSchedule(rows, 2026, true);
    expect(s.games).toHaveLength(1);
    expect(s.games[0]).toMatchObject({ start: 18 * 60 + 30, end: 19 * 60 + 30, facility: 'Gym', dayIndex: 0 });
  });

  it('explains a missing header', () => {
    expect(() => readSchedule([['Name', 'Email']], 2026, true)).toThrow(/header row/);
  });
});

describe('matching Fusion Play sport names to the registry', () => {
  const settings = testSettings();
  it('longer names still match an alias', () => expect(sportRuleForGame('Indoor Soccer - CoRec', settings)?.id).toBe('in-soc'));
  it('format in the name picks the right row', () => expect(sportRuleForGame("7on7 Flag Football Men's", settings)?.id).toBe('ffb-7on7'));
  it('no match', () => expect(sportRuleForGame('Dodgeball', settings)).toBeNull());
  it('whole words only', () => expect(sportRuleForGame('BVBX', settings)).toBeNull());
});

describe('coverage check against the fixture draft (week of Sunday 9/6/2026)', async () => {
  const settings = testSettings();
  const { draft } = await parseWorkbookBuffer(await buildFixture(), 'x.xlsx');
  // Fixture: Sun #1 Flag Football Field 1 6:30-10:00, #2 Soccer Field 2 6:00-8:30, #3 Basketball Gym 6:15-8:45 ...
  const csv = [
    'Game Date,Start Time,End Time,League,Location,Home Team,Away Team,Status',
    "9/6/2026,7:00 PM,8:00 PM,Flag Football - Men's,Field 1,Eagles,Hawks,Scheduled", // covered by #1
    '9/6/2026,8:00 PM,9:00 PM,Soccer,Field 2,A,B,Scheduled', // #2 ends 8:30: runs past
    '9/7/2026,7:30 PM,8:30 PM,Dodgeball,Gym,C,D,Scheduled', // no sup shift, unknown sport
    '9/8/2026,6:00 PM,7:00 PM,Soccer,Field 3,E,F,Cancelled', // ignored
    '9/20/2026,6:00 PM,7:00 PM,Soccer,Field 3,G,H,Scheduled', // another week
    'TBD,TBD,,Soccer,Field 3,I,J,Scheduled', // unreadable
  ].join('\n');
  const schedule = readSchedule(parseCSV(csv), 2026, true);
  const res = checkCoverage(schedule, draft, settings, 2026);

  it('reads and filters the rows', () => {
    expect(schedule.cancelled).toBe(1);
    expect(schedule.unreadable).toEqual([7]);
    expect(res.games).toHaveLength(3);
    expect(res.outsideWeek).toBe(1);
  });
  it('finds the game with no sup', () => expect(res.noSup.map((g) => g.sport)).toEqual(['Dodgeball']));
  it('finds the game that runs past its shift', () => {
    expect(res.pastShift).toHaveLength(1);
    expect(res.pastShift[0].shift.number).toBe(2);
  });
  it('lists unknown sports', () => expect(res.unknownSports).toEqual(['Dodgeball']));
  it('lists shifts with no games', () => expect(res.emptyShifts.map((s) => s.number)).toEqual([3, 4, 5, 6, 7, 8, 9]));
  it('games needing refs without an official slot', () =>
    expect(res.noOfficials.map((x) => x.game.sport)).toEqual(["Flag Football - Men's", 'Soccer', 'Dodgeball']));

  it('an official slot at that time clears the ref warning', () => {
    const withSlot = {
      ...draft,
      officials: [{ id: 'o1', dayIndex: 0, sport: 'Flag Football', facility: 'Field 1', start: '6:30', end: '10:00', names: ['', ''], linkedShiftId: null }],
    };
    const r = checkCoverage(schedule, withSlot, settings, 2026);
    expect(r.noOfficials.map((x) => x.game.sport)).toEqual(['Soccer', 'Dodgeball']);
  });
});
