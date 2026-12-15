// Building a week from Fusion Play games: sup shifts (skeleton.ts), the Excel sheet (skeletonSheet.ts),
// pasted picking orders (roster.ts) and rewriting the order in the Completed Excel (exportExcel.ts).
// Game times copy the real week of 11/15 (team names made up); the expected shifts are the real Draft 8's.
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { readSchedule, slotsFromGames } from '../lib/coverage';
import { buildW2WRows, draftWeeks, namesNotInW2W, rosterNotInW2W } from '../lib/w2w';
import { parseCSV } from '../lib/w2wImport';
import { buildSkeleton, shiftTimeText, splitNight } from '../lib/skeleton';
import { skeletonWorkbook } from '../lib/skeletonSheet';
import { parseWorkbookBuffer } from '../lib/parseWorkbook';
import { matchOrder, parseOrderList, peopleFromNames } from '../lib/roster';
import { reducer, type History } from '../lib/reducer';
import { exportCompletedWorkbook } from '../lib/exportExcel';
import { withDefaults } from '../lib/storage';
import { testSettings } from './fixture';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A Fusion Play "Game Reports" CSV. games: [league, "M/D", "7:30 PM"]. */
function fusionCSV(games: [string, string, string][]): string {
  const head = 'Status,Team One,Team One Score,Team One Sportsmanship,Team Two,Team Two Score,Team Two Sportsmanship,Schedule,Ejections,Season,Activity,League,Division,Game Date';
  const rows = games.map(([league, md, time], i) => {
    const [m, d] = md.split('/').map(Number);
    const date = new Date(2026, m - 1, d);
    const when = `${DAYS[date.getDay()]}, ${MONTHS[m - 1]} ${d}, 2026 at ${time}`;
    return `Scheduled,Team ${i}A,,,Team ${i}B,,,Regular Season,0,Fall 26,X,${league},Div,"${when}"`;
  });
  return [head, ...rows].join('\n');
}

const BB = '5v5 Basketball - Men\'s Fall 26';
const IWP = 'Innertube Water Polo - Open Fall 26';
const DB = 'Dodgeball - Open Fall 26';
const at = (league: string, md: string, times: string[]): [string, string, string][] => times.map((t) => [league, md, t]);

// Sunday 11/15 and Monday 11/16 of the real week.
const WEEK = [
  ...at(BB, '11/15', ['6:00 PM', '6:00 PM', '7:00 PM', '7:00 PM', '8:00 PM', '8:00 PM', '9:00 PM', '10:00 PM']),
  ...at(IWP, '11/15', ['7:30 PM', '7:30 PM', '8:15 PM', '9:00 PM']),
  ...at(DB, '11/16', ['7:00 PM', '7:30 PM', '8:00 PM', '8:30 PM', '9:30 PM']),
];
const gamesOf = (csv: string) => readSchedule(parseCSV(csv), 2026, true).games;
const rows = (shifts: { sport: string; facility: string; start: number; end: number }[]) =>
  shifts.map((s) => `${s.sport} | ${s.facility} | ${shiftTimeText(s.start, s.end)}`);

describe('sup shifts from Fusion Play games', () => {
  const settings = testSettings();

  it('matches the real Draft 8: BB split in two with 2 sups each, IWP and DB one shift', () => {
    const skel = buildSkeleton(gamesOf(fusionCSV(WEEK)), settings);
    expect(rows(skel.days.get(0)!)).toEqual([
      'BB | AFC | 5:30 - 8:00', 'BB | AFC | 5:30 - 8:00',
      'BB | AFC | 7:45 - 11:00', 'BB | AFC | 7:45 - 11:00',
      'IWP | AFC | 6:45 - 9:45',
    ]);
    expect(rows(skel.days.get(1)!)).toEqual(['DB | SRC | 6:30 - 10:00']);
    expect(skel.title).toBe('Supervisor Draft - Sunday 11/15 - Monday 11/16');
    expect(skel.skip).toBe('');
  });

  it('splits where the two shifts come out most even, and not at all without a limit', () => {
    const h = (n: number) => n * 60;
    // BB 6..10: 5:30 - 8:00 (2.5 h) + 7:45 - 11:00 (3.25 h) beats 5:30 - 9:00 + 8:45 - 11:00.
    expect(splitNight([h(18), h(19), h(20), h(21), h(22)], 30, 60, 240)).toEqual([[h(18), h(19)], [h(20), h(21), h(22)]]);
    expect(splitNight([h(18), h(22)], 30, 60, null)).toEqual([[h(18), h(22)]]);
    expect(splitNight([h(18)], 30, 60, 60)).toEqual([[h(18)]]); // one start time can't be split
  });

  it('a sport not in the registry uses the default times and is reported', () => {
    const games = [...at('Spikeball - Open', '11/17', ['7:00 PM']), ...at('Spikeball - CoRec', '11/17', ['8:00 PM'])];
    const skel = buildSkeleton(gamesOf(fusionCSV(games)), settings);
    expect(rows(skel.days.get(2)!)).toEqual(['Spikeball |  | 6:30 - 9:00']); // both leagues share one shift
    expect(skel.notes.join(' ')).toContain('Spikeball - Open');
  });

  it('over several weeks: a break becomes the No Games dates, a one-off night gets "(Only ...)"', () => {
    const games = [
      ...at(DB, '11/15', ['7:00 PM']), ...at(DB, '11/16', ['7:00 PM']),
      // 11/22 and 11/23 have games; the week of 11/29 has none (break); 12/6 is the last Sunday.
      ...at(DB, '11/22', ['7:00 PM']), ...at(DB, '11/23', ['7:00 PM']),
      ...at(DB, '12/6', ['7:00 PM']),
      ...at('Cornhole - Open', '12/4', ['5:15 PM', '6:30 PM']),
    ];
    const skel = buildSkeleton(gamesOf(fusionCSV(games)), settings);
    expect(skel.skip).toBe('11/29 - 11/30');
    expect(rows(skel.days.get(5)!)).toEqual(['Cornhole (Only 12/4) |  | 4:45 - 7:30']);
    expect(skel.title).toBe('Supervisor Draft - Sunday 11/15 - Sunday 12/6');
  });
});

describe('the skeleton as an Excel sheet', () => {
  const settings = testSettings();

  it('opens like a director sheet: same shifts, picking order and No Games note', async () => {
    // Mondays 11/16 and 11/30 have games, Monday 11/23 doesn't: a break.
    const games = [...WEEK, ...at(DB, '11/30', ['7:00 PM'])];
    const skel = buildSkeleton(gamesOf(fusionCSV(games)), settings);
    const buffer = await skeletonWorkbook(skel, ['Cedrick Johnson', 'Maya Lopez', 'New Kids', 'Priya']);
    const { draft, notes } = await parseWorkbookBuffer(buffer, skel.fileName);
    expect(notes).toEqual([]);
    expect(draft.title).toBe(skel.title);
    expect(draft.start).toEqual({ month: 11, day: 15, dayIndex: 0 });
    expect(draft.days.map((d) => d.name)).toEqual(['Sunday', 'Monday']);
    expect(draft.days[0].shifts.map((s) => `${s.sport} | ${s.facility} | ${s.time}`)).toEqual(rows(skel.days.get(0)!));
    expect(draft.roster.map((p) => `${p.short}:${p.group}`)).toEqual(['Cedrick:returner', 'Maya:returner', 'Priya:new']);
    expect(skel.skip).toBe('11/23');
    expect(draft.skip).toBe('No Games 11/23');
  });
});

describe('pasted picking order', () => {
  const settings = testSettings();
  const known = peopleFromNames(['Cedrick Johnson', 'Maya Lopez', 'Jordan']);

  it('cleans up numbering, bullets and repeats', () => {
    expect(parseOrderList('1. Maya Lopez\n2) Ced\n\n- Jordan\n• maya lopez\n  New Kids \n3 Sam')).toEqual(
      ['Maya Lopez', 'Ced', 'Jordan', 'New Kids', 'Sam'],
    );
    expect(parseOrderList('Maya, Ced, Jordan')).toEqual(['Maya', 'Ced', 'Jordan']);
  });

  it('keeps known people by their saved name (nicknames too) and lists new ones', () => {
    // "Ced" is Cedrick's nickname in the test settings (people["cedrick johnson"] isn't set, but short/first name match).
    const { names, isNew } = matchOrder(['Maya', 'Cedrick', 'Sam Lee'], known, settings);
    expect(names).toEqual(['Maya Lopez', 'Cedrick Johnson', 'Sam Lee']);
    expect(isNew).toEqual(['Sam Lee']);
  });

  it('the Completed Excel writes the pasted order, with p marks', async () => {
    const skel = buildSkeleton(gamesOf(fusionCSV(WEEK)), settings);
    const buffer = await skeletonWorkbook(skel, ['Cedrick Johnson', 'Maya Lopez', 'Jordan']);
    const { draft } = await parseWorkbookBuffer(buffer.slice(0), skel.fileName);
    let h: History = { past: [], present: draft, future: [] };
    h = reducer(h, { type: 'setRoster', roster: peopleFromNames(['Jordan', 'Cedrick Johnson', 'New Kids', 'Sam Lee']) });
    h = reducer(h, { type: 'setName', shiftId: h.present!.days[0].shifts[0].id, slot: 0, value: 'Sam' });
    const out = await exportCompletedWorkbook(buffer, h.present!, settings);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.buffer);
    const ws = wb.worksheets[0];
    const col = (c: string) => [3, 4, 5, 6, 7].map((r) => ws.getCell(`${c}${r}`).value ?? '');
    expect(col('R')).toEqual(['Jordan', 'Cedrick Johnson', 'New Kids', 'Sam Lee', '']);
    expect(col('Q')).toEqual(['', '', '', 'p', '']);
  });
});

describe('settings upgrade', () => {
  it('a saved BB row from before these fields existed gets the built-in shift rules', () => {
    const old = withDefaults(null);
    const bb = old.sports.find((r) => r.id === 'bb')!;
    for (const k of ['facility', 'supCount', 'supLead', 'supStay', 'splitOver'] as const) delete bb[k];
    const s = withDefaults(JSON.parse(JSON.stringify(old)));
    expect(s.sports.find((r) => r.id === 'bb')).toMatchObject({ facility: 'AFC', supCount: 2, supLead: 30, supStay: 60, splitOver: 4 });
  });

  it('IN SOC / FFB rows saved before "refs start" existed get 15 once; a blank set later stays blank', () => {
    const old = withDefaults(null) as Partial<ReturnType<typeof withDefaults>>;
    delete old.refLeadSeen;
    for (const r of old.sports!) if (r.id === 'in-soc' || r.id === 'ffb-7on7') delete r.refLead;
    const s = withDefaults(JSON.parse(JSON.stringify(old)));
    expect(s.sports.find((r) => r.id === 'in-soc')?.refLead).toBe(15);
    expect(s.sports.find((r) => r.id === 'ffb-7on7')?.refLead).toBe(15);
    expect(s.sports.find((r) => r.id === 'iwp')?.refLead).toBeUndefined(); // IWP stays "with the sups"
    // Later the user clears IN SOC on purpose: it stays blank.
    delete s.sports.find((r) => r.id === 'in-soc')!.refLead;
    expect(withDefaults(JSON.parse(JSON.stringify(s))).sports.find((r) => r.id === 'in-soc')?.refLead).toBeUndefined();
  });
});

describe('fixes from the WhenToWork test run', async () => {
  const settings = testSettings();
  // A 3-week director sheet, but a Fusion Play file with only the first week's games.
  const skel = buildSkeleton(gamesOf(fusionCSV(WEEK)), settings);
  const buffer = await skeletonWorkbook(skel, ['Cedrick Johnson', 'Ben']);
  const { draft } = await parseWorkbookBuffer(buffer, skel.fileName);
  draft.title = 'Supervisor Draft - Sunday 11/15 - Monday 11/30';
  const sched = readSchedule(parseCSV(fusionCSV(WEEK)), 2026, true);

  it('ref shifts repeat in weeks the Fusion Play file does not cover', () => {
    const { slots, report } = slotsFromGames(sched, draft, settings, 2026);
    const bbEarly = slots.filter((s) => s.sport === 'BB' && s.start === '5:45 PM').map((s) => `${s.date!.month}/${s.date!.day}:${s.names.length}`);
    expect(bbEarly).toEqual(['11/15:6', '11/22:6', '11/29:6']); // 2 games at once × 3 refs, every Sunday
    expect(report.join(' ')).toContain('copied the ref counts');
  });

  it('one CSV per week, and names WhenToWork does not know are caught', () => {
    let h: History = { past: [], present: draft, future: [] };
    h = reducer(h, { type: 'setName', shiftId: draft.days[1].shifts[0].id, slot: 0, value: 'Ben' }); // Monday DB
    const s = { ...settings, w2wEmployees: ['Cedrick Johnson', 'Maya Lopez'] };
    const weeks = draftWeeks(h.present!, s);
    expect(weeks.map((w) => `${w.from.getMonth() + 1}/${w.from.getDate()}`)).toEqual(['11/15', '11/22', '11/29']);
    expect(weeks.map((w) => buildW2WRows(h.present!, s, w).filter((r) => r.role === 'Supervisor').length)).toEqual([1, 1, 1]);
    expect(namesNotInW2W(buildW2WRows(h.present!, s), s)).toEqual(['Ben']);
    expect(rosterNotInW2W(h.present!, s)).toEqual(['Ben']);
    expect(namesNotInW2W(buildW2WRows(h.present!, settings), settings)).toEqual([]); // no list loaded: nothing to check
  });
});
