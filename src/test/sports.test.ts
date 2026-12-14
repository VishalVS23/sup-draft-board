// Sport registry: matching, settings upgrade, official slot re-sync, and export position names.
import { describe, expect, it } from 'vitest';
import type { Day, Draft, Shift } from '../types';
import { findSport, matchSportText, positionFor, refsFor, resyncSlots, unmatchedSports, W2W_POSITIONS } from '../lib/sports';
import { withDefaults } from '../lib/storage';
import { buildW2WRows, unknownPositions } from '../lib/w2w';
import { reducer, type History } from '../lib/reducer';
import { testSettings } from './fixture';

let n = 0;
const shift = (sport: string, time = '6:30 - 10:00', name = ''): Shift => ({
  id: `s${++n}`, sport, facility: 'Gym', time, names: [name, ''], second: false, isNew: false, changed: {}, origRow: null,
});
const day = (dayIndex: number, shifts: Shift[]): Day => ({
  dayIndex, name: 'Day', headerRow: 1, col: 2, lastRow: 10, maxRow: null, structureChanged: false, shifts,
});
/** This week's draft: 3v3, BVB, IN SOC and FFB shifts. */
function weekDraft(): Draft {
  return {
    version: 2, fileName: 'x.xlsx', sheetName: 'S', title: 'Sunday 9/6', start: { month: 9, day: 6, dayIndex: 0 },
    days: [
      day(0, [shift('3v3', '6:00 - 8:00', 'Cedrick'), shift('IN SOC', '7:00 - 9:00', 'Jordan')]),
      day(1, [shift('BVB', '5:00 - 7:00', 'Priya'), shift('FFB', '6:00 - 9:00', 'Sam'), shift('ffb', '9:00 - 10:30', 'Cedrick')]),
    ],
    roster: [], rosterCol: null, supsPerShift: 1, officials: [],
  };
}

describe('sport matching', () => {
  const s = testSettings();
  it('matches labels exactly, ignoring case and extra spaces', () => {
    expect(matchSportText('IN SOC', s)?.id).toBe('in-soc');
    expect(matchSportText('  in   soc ', s)?.id).toBe('in-soc');
    expect(matchSportText('ffb', s)?.id).toBe('ffb-7on7');
  });
  it('matches aliases', () => {
    expect(matchSportText('Indoor Soccer', s)?.id).toBe('in-soc');
    expect(matchSportText('Beach Volleyball', s)?.id).toBe('bvb');
  });
  it('never matches part of a label', () => {
    expect(matchSportText('SOC', s)).toBeNull();
    expect(matchSportText('3v3 league', s)).toBeNull();
  });
  it('the upper row wins when two rows share a name', () => {
    const t = withDefaults({ ...s, sports: [...s.sports, { id: 'dup', label: 'IN SOC', aliases: [], supPosition: 'X', officialPosition: 'Y', refs: 9 }] });
    expect(matchSportText('IN SOC', t)?.id).toBe('in-soc');
  });
  it('a picked registry row beats the label', () => {
    const t = s; // has the built-in "4on4 FFB" row (2 refs per game)
    const sh = { sport: 'FFB', sportId: 'ffb-4on4' };
    expect(findSport(sh, t)?.id).toBe('ffb-4on4');
    expect(positionFor('official', sh, t)).toBe('4on4 Flag Football Official');
    expect(refsFor(sh, t)).toBe(2);
    expect(refsFor({ sport: 'FFB' }, t)).toBe(3); // the label alone still means 7on7
    // A picked row that was deleted falls back to label matching.
    expect(findSport({ sport: 'FFB', sportId: 'gone' }, t)?.id).toBe('ffb-7on7');
  });
  it('unknown sports use the default positions and count', () => {
    expect(positionFor('sup', { sport: 'Spikeball' }, s)).toBe('Intramural Supervisor');
    expect(positionFor('official', { sport: 'Spikeball' }, s)).toBe('Intramural Official');
    expect(refsFor({ sport: 'Spikeball' }, s)).toBe(s.officials.defaultCount);
  });
  it('the built-in rows and defaults only use real WhenToWork positions', () => {
    const used = [...s.sports.flatMap((r) => [r.supPosition, r.officialPosition]).filter(Boolean), s.positions.sup, s.positions.official];
    for (const p of used) expect(W2W_POSITIONS).toContain(p);
  });
});

describe('upgrading old settings', () => {
  it('folds the old 4 tables into the registry and fixes the old defaults', () => {
    const old = {
      sportCodes: { Soccer: 'SOC' },
      positions: {
        sup: { default: 'IM Supervisor', bySport: { 'OUT SOC': 'Outdoor Soccer Supervisor' } },
        official: { default: '{sportCode} Official', bySport: { 'IN SOC': 'Indoor Soccer Official', 'OUT SOC': 'Outdoor Soccer Official' } },
      },
      officials: { countBySport: { Basketball: 6, 'IN SOC': 4, 'OUT SOC': 3 }, defaultCount: 2, exportOpenSlots: false, openEmployee: '' },
    };
    const s = withDefaults(old as never);
    expect(s.positions).toEqual({ sup: 'Intramural Supervisor', official: 'Intramural Official' });
    expect(matchSportText('IN SOC', s)?.refs).toBe(4); // existing row updated
    const out = matchSportText('OUT SOC', s)!; // new row
    expect(out).toMatchObject({ supPosition: 'Outdoor Soccer Supervisor', officialPosition: 'Outdoor Soccer Official', refs: 3 });
    expect(matchSportText('Basketball', s)?.refs).toBe(3); // old placeholder guess (6) dropped; built-in BB row kept
    expect(s.officials.exportOpenSlots).toBe(false); // other settings kept
    expect('sportCodes' in s).toBe(false);
    expect('countBySport' in s.officials).toBe(false);
  });
  it('keeps a custom default position', () => {
    const s = withDefaults({ positions: { sup: { default: 'Summer Orientation', bySport: {} }, official: { default: 'Intramural Official', bySport: {} } } } as never);
    expect(s.positions.sup).toBe('Summer Orientation');
  });
  it('adds newer built-in sports once, and keeps a deleted one deleted', () => {
    // Settings saved before BB/IWP/DB/OSOC/Cornhole existed: only the first 4 rows, no sportsSeen.
    const old = JSON.parse(JSON.stringify(testSettings()));
    old.sports = old.sports.filter((r: { id: string }) => ['3v3', 'bvb', 'in-soc', 'ffb-7on7'].includes(r.id));
    delete old.sportsSeen;
    const s = withDefaults(old);
    expect(s.sports.map((r) => r.id)).toEqual(['3v3', 'bvb', 'in-soc', 'ffb-7on7', 'bb', 'iwp', 'db', 'osoc', 'cornhole', 'ffb-4on4', 'softball', 'kickball', 'ultimate', 'pickleball', 'vb', 'tennis']);
    // Delete BB, save, load again: it stays deleted.
    const saved = JSON.parse(JSON.stringify({ ...s, sports: s.sports.filter((r) => r.id !== 'bb') }));
    expect(withDefaults(saved).sports.some((r) => r.id === 'bb')).toBe(false);
  });
  it('a sheet label with a note in brackets finds its row', () => {
    expect(matchSportText('Cornhole (Only 12/4)', testSettings())?.id).toBe('cornhole');
  });
  it('loads new-style settings unchanged', () => {
    const s = testSettings();
    expect(withDefaults(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe('official slot re-sync', () => {
  const s = testSettings();
  it('creates slots only for sports that need officials, with the right box count', () => {
    const { officials } = resyncSlots(weekDraft(), s);
    expect(officials.map((o) => [o.sport, o.names.length])).toEqual([['IN SOC', 2], ['FFB', 3], ['ffb', 3]]);
  });
  it('running it twice changes nothing', () => {
    const d = weekDraft();
    d.officials = resyncSlots(d, s).officials;
    expect(resyncSlots(d, s).changed).toBe(false);
  });
  it('adds and removes empty boxes but never a box with a name', () => {
    const d = weekDraft();
    d.officials = resyncSlots(d, s).officials; // IN SOC 2, FFB 3, ffb 3
    d.officials[0].names = ['Tom', '', '', '']; // IN SOC: 4 boxes, needs 2
    d.officials[1].names = ['A', 'B', 'C', 'D']; // FFB: 4 named, needs 3
    d.officials[2].names = ['']; // ffb: 1 box, needs 3
    const res = resyncSlots(d, s);
    expect(res.officials.map((o) => o.names)).toEqual([['Tom', ''], ['A', 'B', 'C', 'D'], ['', '', '']]);
    expect(res.report.some((r) => r.includes('FFB') && r.includes('kept'))).toBe(true);
  });
  it('follows refs changes and removes slots whose sport now needs none (if empty)', () => {
    const d = weekDraft();
    d.officials = resyncSlots(d, s).officials;
    d.officials[1].names[0] = 'Tom'; // FFB slot has a name
    const t = withDefaults({ ...s, sports: s.sports.map((r) => (r.id === 'ffb-7on7' ? { ...r, refs: 0 } : r.id === 'in-soc' ? { ...r, refs: 3 } : r)) });
    const res = resyncSlots(d, t);
    expect(res.officials.map((o) => [o.sport, o.names])).toEqual([['IN SOC', ['', '', '']], ['FFB', ['Tom']]]);
  });
  it('linked slots pick up the sup shift\'s new sport', () => {
    const d = weekDraft();
    d.officials = resyncSlots(d, s).officials;
    d.days[0].shifts[1].sport = 'BVB'; // IN SOC shift became BVB (0 refs)
    expect(resyncSlots(d, s).officials.map((o) => o.sport)).toEqual(['FFB', 'ffb']);
  });
  it('is one undo step', () => {
    let h: History = { past: [], present: weekDraft(), future: [] };
    h = reducer(h, { type: 'setOfficials', officials: resyncSlots(h.present!, s).officials });
    expect(h.present!.officials).toHaveLength(3);
    h = reducer(h, { type: 'undo' });
    expect(h.present!.officials).toHaveLength(0);
  });
});

describe('export positions for this week (3v3, BVB, IN SOC, FFB)', () => {
  const s = testSettings();
  const d = weekDraft();
  d.officials = resyncSlots(d, s).officials;
  const rows = buildW2WRows(d, s);

  it('every position is an exact WhenToWork name', () => {
    for (const r of rows) expect(W2W_POSITIONS).toContain(r.position);
    expect(unknownPositions(rows, s)).toEqual([]);
    expect(unmatchedSports(d, s)).toEqual([]);
  });
  it('supervisors get their sport\'s position', () => {
    expect(rows.filter((r) => r.role === 'Supervisor').map((r) => [r.sport, r.position])).toEqual([
      ['3v3', '3on3 Basketball Supervisor'],
      ['IN SOC', 'Indoor Soccer Supervisor'],
      ['BVB', 'Beach Volleyball Supervisor'],
      ['FFB', '7on7 Flag Football Supervisor'],
      ['ffb', '7on7 Flag Football Supervisor'],
    ]);
  });
  it('officials: 2 per IN SOC shift, 3 per FFB shift, none for 3v3/BVB', () => {
    const off = rows.filter((r) => r.role === 'Official');
    expect(off.filter((r) => r.position === 'Indoor Soccer Official')).toHaveLength(2);
    expect(off.filter((r) => r.position === '7on7 Flag Football Official')).toHaveLength(6);
    expect(off).toHaveLength(8);
    expect(off.some((r) => r.sport === '3v3' || r.sport === 'BVB')).toBe(false);
  });
  it('flags a misspelled position', () => {
    const t = withDefaults({ ...s, sports: s.sports.map((r) => (r.id === 'bvb' ? { ...r, supPosition: 'BVB Supervisor' } : r)) });
    expect(unknownPositions(buildW2WRows(d, t), t)).toEqual(['BVB Supervisor']);
  });
});
