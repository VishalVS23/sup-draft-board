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
    ['Monday, November 16, 2026 at 7:00 PM', '2026-11-16'],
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

  it('reads a Fusion Play "Game Reports" export (date and time in one cell, Team One/Two)', () => {
    // Header copied from a real export; team names made up.
    const csv = [
      '﻿Status,Team One,Team One Score,Team One Sportsmanship,Team Two,Team Two Score,Team Two Sportsmanship,Schedule,Ejections,Season,Activity,League,Division,Game Date',
      'Complete,Hawks,1,4,Owls,2,4,Single Elimination,0,Fall 26,Dodgeball,Dodgeball - Open Fall 26,"Mondays 9/9:30 p.m., Sundays 7/7:30 p.m.","Monday, November 16, 2026 at 7:00 PM"',
      "Forfeit,Bears,0,0,Lions,1,4,Single Elimination,0,Fall 26,Basketball,5v5 Basketball - Men's Fall 26,Sundays 9:00 p.m.,\"Sunday, November 15, 2026 at 10:00 PM\"",
    ].join('\n');
    const rows = parseCSV(csv);
    expect(findColumns(rows[0])).toMatchObject({ status: 0, home: 1, away: 4, sport: 11, date: 13 }); // not "Sportsmanship"
    const s = readSchedule(rows, 2026, true);
    expect(s.unreadable).toEqual([]);
    expect(s.games.map((g) => [g.date.getDate(), g.start, g.sport, g.teams])).toEqual([
      [16, 19 * 60, 'Dodgeball - Open Fall 26', 'Hawks vs Owls'],
      [15, 22 * 60, "5v5 Basketball - Men's Fall 26", 'Bears vs Lions'],
    ]);
  });

  it('a time inside a written-out date', () => {
    expect(parseClock('Monday, November 16, 2026 at 7:00 PM', true)).toBe(19 * 60);
    expect(parseClock('Monday, November 16, 2026', true)).toBeNull();
  });

  it('explains a missing header', () => {
    expect(() => readSchedule([['Name', 'Email']], 2026, true)).toThrow(/header row/);
  });
});

describe('matching Fusion Play sport names to the registry', () => {
  const settings = testSettings();
  it('longer names still match an alias', () => expect(sportRuleForGame('Indoor Soccer - CoRec', settings)?.id).toBe('in-soc'));
  it('format in the name picks the right row', () => expect(sportRuleForGame("7on7 Flag Football Men's", settings)?.id).toBe('ffb-7on7'));
  it('no match', () => expect(sportRuleForGame('Spikeball', settings)).toBeNull());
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
    '9/7/2026,7:30 PM,8:30 PM,Spikeball,Gym,C,D,Scheduled', // no sup shift, unknown sport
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
  it('finds the game with no sup', () => expect(res.noSup.map((g) => g.sport)).toEqual(['Spikeball']));
  it('finds the game that runs past its shift', () => {
    expect(res.pastShift).toHaveLength(1);
    expect(res.pastShift[0].shift.number).toBe(2);
  });
  it('lists unknown sports', () => expect(res.unknownSports).toEqual(['Spikeball']));
  it('lists shifts with no games', () => expect(res.emptyShifts.map((s) => s.number)).toEqual([3, 4, 5, 6, 7, 8, 9]));
  it('games needing refs without an official slot', () =>
    expect(res.noOfficials.map((x) => x.game.sport)).toEqual(["Flag Football - Men's", 'Soccer', 'Spikeball']));

  it('an official slot at that time clears the ref warning', () => {
    const withSlot = {
      ...draft,
      officials: [{ id: 'o1', dayIndex: 0, sport: 'Flag Football', facility: 'Field 1', start: '6:30', end: '10:00', names: ['', ''], linkedShiftId: null }],
    };
    const r = checkCoverage(schedule, withSlot, settings, 2026);
    expect(r.noOfficials.map((x) => x.game.sport)).toEqual(['Soccer', 'Spikeball']);
  });
});
