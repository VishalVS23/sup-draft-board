// The sport registry: which WhenToWork positions and how many officials each sport gets.
//
// How a shift finds its sport row (first rule that applies wins):
//   1. The row picked in the shift's ✎ editor (shift.sportId), if that row still exists.
//   2. The first row, top to bottom, whose label or an alias equals the shift's sport text.
//      Matching ignores upper/lower case and extra spaces, and it is a whole-text match:
//      "SOC" does NOT match "IN SOC". (Spaces matter: "INSOC" and "IN SOC" are different, so add aliases.)
//   3. No match: the default positions (Intramural Supervisor / Official) and the default official count.
import type { Draft, OfficialSlot, Settings, Shift, SportRule } from '../types';
import { fillTemplate, officialNumbers, slotFromShift } from './draft';
import { DAY_NAMES } from './time';
import { newId } from './parseWorkbook';

/** Real WhenToWork position names. Used to check spelling when no WhenToWork CSV has been loaded. */
export const W2W_POSITIONS: string[] = [
  '3on3 Basketball Supervisor',
  '4on4 Flag Football Official', '4on4 Flag Football Supervisor',
  '5on5 Basketball Official', '5on5 Basketball Supervisor',
  '7on7 Flag Football Official', '7on7 Flag Football Supervisor',
  'Beach Volleyball Supervisor', 'Cornhole Supervisor',
  'Dodgeball Official', 'Dodgeball Supervisor',
  'Indoor Soccer Official', 'Indoor Soccer Supervisor',
  'Inner Tube Water Polo Official', 'Inner Tube Water Polo Supervisor',
  'Intramural Official', 'Intramural Supervisor', 'Kickball Supervisor',
  'Outdoor Soccer Official', 'Outdoor Soccer Supervisor',
  'Softball Official', 'Softball Supervisor', 'Ultimate Frisbee Supervisor',
  'Volleyball Official', 'Volleyball Supervisor', 'Summer Orientation',
];

/**
 * Position names to check against: the built-in list plus any from loaded WhenToWork files. (A WhenToWork
 * export only lists positions someone worked that week, so e.g. "Cornhole Supervisor" can be missing from it.)
 */
export function knownPositionList(settings: Settings): string[] {
  return [...new Set([...W2W_POSITIONS, ...settings.knownPositions])];
}

/** "  in  soc " -> "in soc" (case and extra spaces don't matter). */
export const normSport = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** The registry row for a sport label (rule 2 above), or null. */
export function matchSportText(text: string, settings: Settings): SportRule | null {
  const find = (t: string) => (t ? settings.sports.find((r) => [r.label, ...r.aliases].some((n) => normSport(n) === t)) : undefined);
  // "Cornhole (Only 12/4)" also matches the "Cornhole" row: a note in brackets is ignored if needed.
  return find(normSport(text)) ?? find(normSport(text.replace(/\([^)]*\)/g, ''))) ?? null;
}

/** The registry row for a shift or official slot (rules 1 and 2 above), or null. */
export function findSport(item: { sport: string; sportId?: string }, settings: Settings): SportRule | null {
  if (item.sportId) {
    const picked = settings.sports.find((r) => r.id === item.sportId);
    if (picked) return picked;
  }
  return matchSportText(item.sport, settings);
}

/** WhenToWork position for a role. Registry row first, else the default (which may use {sport}/{sportCode}). */
export function positionFor(role: 'sup' | 'official', item: { sport: string; sportId?: string }, settings: Settings): string {
  const row = findSport(item, settings);
  const fromRow = (role === 'sup' ? row?.supPosition : row?.officialPosition)?.trim();
  if (fromRow) return fromRow;
  return fillTemplate(settings.positions[role], { sport: item.sport.trim(), sportCode: sportCode(item, settings) });
}

/** Officials needed per game slot for this sport. */
export function refsFor(item: { sport: string; sportId?: string }, settings: Settings): number {
  const row = findSport(item, settings);
  return row ? Math.max(0, Math.floor(row.refs || 0)) : settings.officials.defaultCount;
}

/** {sportCode} in templates: the registry row's label, else the sport as typed. */
export function sportCode(item: { sport: string; sportId?: string }, settings: Settings): string {
  return findSport(item, settings)?.label.trim() || item.sport.trim();
}

/** Sup shifts and official slots whose sport has no registry row (listed before export). */
export function unmatchedSports(draft: Draft, settings: Settings): string[] {
  const out = new Set<string>();
  const check = (item: { sport: string; sportId?: string }) => {
    if (!findSport(item, settings)) out.add(item.sport.trim() || '(blank sport)');
  };
  draft.days.forEach((d) => d.shifts.forEach(check));
  draft.officials.forEach(check);
  return [...out];
}

/** Two registry rows claiming the same label/alias (the upper row wins). Shown in Settings. */
export function duplicateSportNames(sports: SportRule[]): string[] {
  const seen = new Map<string, string>();
  const dups = new Set<string>();
  for (const r of sports)
    for (const n of new Set([r.label, ...r.aliases].map(normSport).filter(Boolean))) {
      if (seen.has(n)) dups.add(n);
      else seen.set(n, r.id);
    }
  return [...dups];
}

/** A fresh, unique registry id from a label. */
export function newSportId(label: string, sports: SportRule[]): string {
  const base = normSport(label).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sport';
  let id = base;
  for (let i = 2; sports.some((r) => r.id === id); i++) id = `${base}-${i}`;
  return id;
}

/**
 * "Sync official slots": bring the Officials tab in line with the current registry.
 *  - Slots copied from a sup shift take that shift's current sport (and picked registry row).
 *  - Each slot gets the box count for its sport: empty boxes are added or removed.
 *    A box with a name in it is NEVER removed. If that stops a slot from shrinking, it's reported.
 *  - A slot that ends up with 0 boxes (a 0-ref sport) is removed.
 *  - Sup shifts that need officials but have no slot yet get one.
 * Returns the new officials list plus a plain-English report. Nothing changes until it is dispatched.
 */
export function resyncSlots(draft: Draft, settings: Settings): { officials: OfficialSlot[]; report: string[]; changed: boolean } {
  const report: string[] = [];
  const labels = officialNumbers(draft, settings);
  const shifts = new Map<string, Shift>();
  draft.days.forEach((d) => d.shifts.forEach((s) => shifts.set(s.id, s)));
  let added = 0, removedBoxes = 0, addedBoxes = 0, removedSlots = 0;

  const officials: OfficialSlot[] = [];
  for (const old of draft.officials) {
    const o: OfficialSlot = { ...old, names: [...old.names] };
    const sup = o.linkedShiftId ? shifts.get(o.linkedShiftId) : undefined;
    if (sup) {
      o.sport = sup.sport;
      if (sup.sportId) o.sportId = sup.sportId;
      else delete o.sportId;
    }
    // Slots built from Fusion Play games keep their count (games at once × officials per game).
    if (o.fromGames) { officials.push(o); continue; }
    const need = refsFor(o, settings);
    while (o.names.length < need) { o.names.push(''); addedBoxes++; }
    // Remove empty boxes, last one first, until the count is right.
    for (let i = o.names.length - 1; i >= 0 && o.names.length > need; i--)
      if (!o.names[i].trim()) { o.names.splice(i, 1); removedBoxes++; }
    const where = `#${labels.get(o.id)} ${o.sport || '(no sport)'} (${DAY_NAMES[o.dayIndex]})`;
    if (o.names.length > need)
      report.push(`${where}: needs ${need} official${need === 1 ? '' : 's'} but ${o.names.length} boxes have names, so they were kept. Remove names by hand if needed.`);
    if (o.names.length === 0) { removedSlots++; continue; }
    officials.push(o);
  }

  // New slots for sup shifts that need officials and don't have a slot yet.
  // Not when the slots were built from Fusion Play games: a shift with no slot there had no games.
  const linked = new Set(draft.officials.map((o) => o.linkedShiftId).filter(Boolean));
  const fromGames = draft.officials.some((o) => o.fromGames);
  if (fromGames) report.push('Slots built from Fusion Play games keep their box counts. Build them again to update them.');
  for (const d of fromGames ? [] : draft.days)
    for (const s of d.shifts) {
      if (linked.has(s.id) || refsFor(s, settings) === 0) continue;
      officials.push({ ...slotFromShift(s, d.dayIndex, refsFor(s, settings), settings.assumePM), id: newId() });
      added++;
    }

  const summary = [
    added && `${added} slot${added === 1 ? '' : 's'} added`,
    addedBoxes && `${addedBoxes} empty box${addedBoxes === 1 ? '' : 'es'} added`,
    removedBoxes && `${removedBoxes} empty box${removedBoxes === 1 ? '' : 'es'} removed`,
    removedSlots && `${removedSlots} slot${removedSlots === 1 ? '' : 's'} with no officials needed removed`,
  ].filter(Boolean);
  const changed = JSON.stringify(officials) !== JSON.stringify(draft.officials);
  report.unshift(changed ? `${summary.join(', ') || 'Slot sports updated'}.` : 'Already in sync. Nothing to change.');
  return { officials, report, changed };
}
