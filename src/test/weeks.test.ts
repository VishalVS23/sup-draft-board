// Multi-week drafts: every pick repeats weekly until the title's last date, minus "No Games" dates.
// Shapes copied from a real director sheet ("Sunday 11/15- Tuesday 12/8", "*No Games Monday, 11/23 - Sunday, 11/29").
import { describe, expect, it } from 'vitest';
import type { Draft, Shift } from '../types';
import { datesForDay, guessYear, onlyDates, weekCount } from '../lib/weeks';
import { buildW2WRows } from '../lib/w2w';
import { whoWorksWhen } from '../lib/summary';
import { formatDate, parseTitleStart } from '../lib/time';
import { readSchedule, slotsFromGames } from '../lib/coverage';
import { parseCSV } from '../lib/w2wImport';
import { resyncSlots } from '../lib/sports';
import { testSettings } from './fixture';

const shift = (id: string, sport: string, facility: string, time: string, name = ''): Shift => ({
  id, sport, facility, time, names: [name, ''], second: false, isNew: false, changed: {}, origRow: null,
});

function draftOf(title: string, skip = ''): Draft {
  return {
    version: 2, fileName: 'Draft 8.xlsx', sheetName: 'Sheet1', title, start: parseTitleStart(title), skip,
    days: [
      { dayIndex: 0, name: 'Sunday', headerRow: 4, col: 2, lastRow: 5, maxRow: null, structureChanged: false,
        shifts: [shift('s1', 'BB', 'AFC', '5:30 - 8:00', 'Sam')] },
      { dayIndex: 3, name: 'Wednesday', headerRow: 21, col: 2, lastRow: 22, maxRow: null, structureChanged: false,
        shifts: [shift('s2', 'IWP', 'AFC', '6:45 - 9:45', 'Sam')] },
      { dayIndex: 5, name: 'Friday', headerRow: 21, col: 12, lastRow: 22, maxRow: null, structureChanged: false,
        shifts: [shift('s3', 'Cornhole (Only 12/4)', 'AFC', '4:45 - 7:30', 'Sam')] },
    ],
    roster: [{ id: 'sam', sheetName: 'Sam', short: 'Sam', group: 'returner', row: 3 }],
    rosterCol: 18, supsPerShift: 1, officials: [],
  };
}

const md = (dates: Date[]) => dates.map((d) => formatDate(d, 'M/D'));
const TITLE = 'Supervisor Draft - Sunday 11/15- Tuesday 12/8';

describe('dates for a multi-week draft', () => {
  const d = draftOf(TITLE, 'No Games Monday, 11/23 - Sunday, 11/29');

  it('repeats every week up to the last date, skipping the no-games week', () => {
    expect(md(datesForDay(d, 0, 'BB', 2026))).toEqual(['11/15', '11/22', '12/6']); // 11/29 skipped
    expect(md(datesForDay(d, 3, 'IWP', 2026))).toEqual(['11/18', '12/2']); // 11/25 skipped, 12/9 after the end
  });
  it('"(Only 12/4)" means only that date', () => {
    expect(md(datesForDay(d, 5, 'Cornhole (Only 12/4)', 2026))).toEqual(['12/4']);
    expect(md(onlyDates('Cornhole (only 11/6 & 11/13)', d, 2026))).toEqual(['11/6', '11/13']);
  });
  it('counts weeks', () => {
    expect(weekCount(d, 2026)).toBe(4);
    expect(weekCount(draftOf('Supervisor Draft - Sunday 9/6 - Friday 9/11'), 2026)).toBe(1);
  });
  it('a one-week title gives one date per shift, as before', () => {
    const one = draftOf('Supervisor Draft - Sunday 9/6 - Friday 9/11');
    expect(md(datesForDay(one, 3, 'IWP', 2026))).toEqual(['9/9']);
  });
  it('a draft over New Year ends in the next year', () => {
    const ny = draftOf('Supervisor Draft - Sunday 12/27 - Saturday 1/9');
    expect(datesForDay(ny, 0, 'BB', 2026).map((x) => formatDate(x, 'M/D/YYYY'))).toEqual(['12/27/2026', '1/3/2027']);
  });
  it('the WhenToWork CSV has a row for every date', () => {
    const rows = buildW2WRows(d, testSettings());
    expect(rows.map((r) => r.date)).toEqual(['11/15/2026', '11/22/2026', '12/06/2026', '11/18/2026', '12/02/2026', '12/04/2026']);
    expect(rows[0].position).toBe('5on5 Basketball Supervisor');
    expect(rows[5].position).toBe('Cornhole Supervisor');
  });
  it('changing the skipped dates changes the rows', () => {
    expect(buildW2WRows(draftOf(TITLE, ''), testSettings())).toHaveLength(4 + 3 + 1);
  });
  it('"who works when" lists every date', () => {
    expect(whoWorksWhen(d, testSettings())).toContain('Sun 11/15, 11/22, 12/6');
  });
});

describe('building official slots from Fusion Play games', () => {
  // Two BB sup shifts at 5:30 on Sunday (a block), one IWP shift on Wednesday. Games made up, format real.
  const d = draftOf(TITLE, 'No Games Monday, 11/23 - Sunday, 11/29');
  d.days[0].shifts.push(shift('s1b', 'BB', 'AFC', '5:30 - 8:00'));
  const game = (date: string, time: string, league: string) =>
    `Complete,A,1,4,B,0,4,Single Elimination,0,Fall 26,X,${league},x,"${date}, 2026 at ${time}"`;
  const csv = [
    'Status,Team One,Team One Score,Team One Sportsmanship,Team Two,Team Two Score,Team Two Sportsmanship,Schedule,Ejections,Season,Activity,League,Division,Game Date',
    game('Sunday, November 15', '6:00 PM', "5v5 Basketball - Men's Fall 26"),
    game('Sunday, November 15', '6:00 PM', "5v5 Basketball - Women's Fall 26"),
    game('Sunday, November 15', '7:00 PM', "5v5 Basketball - Men's Fall 26"),
    game('Sunday, November 22', '7:00 PM', "5v5 Basketball - Men's Fall 26"),
    game('Wednesday, November 18', '7:30 PM', 'Innertube Water Polo - Open Fall 26'),
    game('Wednesday, November 18', '7:30 PM', 'Innertube Water Polo - Open Fall 26'),
    game('Wednesday, November 18', '8:15 PM', 'Innertube Water Polo - Open Fall 26'),
    game('Thursday, November 19', '6:00 PM', 'Softball - Open Fall 26'), // no sup shift
  ].join('\n');
  const settings = testSettings();
  const { slots, report } = slotsFromGames(readSchedule(parseCSV(csv), 2026, true), d, settings, 2026);

  // The file's games run 11/15 to 11/22, so 12/2 and 12/6 copy the counts from the same night in the file.
  it('one slot per block and date, sized games-at-once × refs per game', () => {
    // BB refs start 15 min before the first game (5:45, 6:45); IWP refs start with the sups (6:45).
    expect(slots.map((s) => [`${s.date!.month}/${s.date!.day}`, s.sport, s.start, s.end, s.names.length])).toEqual([
      ['11/15', 'BB', '5:45 PM', '8:00 PM', 6], // 2 games at 6:00 × 3
      ['11/22', 'BB', '6:45 PM', '8:00 PM', 3], // 1 game at 7:00 × 3
      ['12/6', 'BB', '5:45 PM', '8:00 PM', 6], // after the file's last game: copied from 11/15
      ['11/18', 'IWP', '6:45 PM', '9:45 PM', 2], // 2 games at 7:30 × 1
      ['12/2', 'IWP', '6:45 PM', '9:45 PM', 2], // copied from 11/18
    ]);
    expect(slots.every((s) => s.fromGames && s.linkedShiftId)).toBe(true);
  });
  it('reports games with no sup shift', () => {
    expect(report[0]).toBe('5 official slots made, 19 official shifts in all.');
    expect(report[1]).toMatch(/only has games from 11\/15 to 11\/22, so 2 nights in other weeks copied/);
    expect(report[2]).toMatch(/1 game had no matching sup shift.*Softball/);
  });
  it('the WhenToWork CSV gets one open shift per box, on that date only', () => {
    const withSlots = { ...d, officials: slots.map((s, i) => ({ ...s, id: `o${i}` })) };
    const refs = buildW2WRows(withSlots, settings).filter((r) => r.role === 'Official');
    expect(refs).toHaveLength(19);
    expect(refs.filter((r) => r.date === '11/15/2026')).toHaveLength(6);
    expect(refs.every((r) => r.employee === '')).toBe(true);
    expect(refs[0].position).toBe('5on5 Basketball Official');
  });
  it('re-sync leaves those slots alone', () => {
    const withSlots = { ...d, officials: slots.map((s, i) => ({ ...s, id: `o${i}` })) };
    const res = resyncSlots(withSlots, settings);
    expect(res.officials.map((o) => o.names.length)).toEqual([6, 3, 6, 2, 2]);
  });
});

describe('year from the title (sheets have no year)', () => {
  const dec = new Date(2026, 11, 17); // a January draft opened in December
  it('Sunday 1/17 opened in Dec 2026 → 2027', () => expect(guessYear({ month: 1, day: 17, dayIndex: 0 }, dec)).toBe(2027));
  it('Sunday 11/15 opened in Dec 2026 → 2026', () => expect(guessYear({ month: 11, day: 15, dayIndex: 0 }, dec)).toBe(2026));
  it('a weekday that fits no nearby year → null', () => expect(guessYear({ month: 1, day: 17, dayIndex: 3 }, dec)).toBeNull());
});
