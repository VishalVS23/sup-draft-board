// "Auto-pick": fill the empty sup boxes automatically, like a draft would go. Handy for a demo or a test run.
//
// Round by round, down the picking order (same order as "On the clock"): each person takes one open shift
// per round, chosen at random among the shifts they can work: not a shift they're already on, and nothing
// that clashes with their other shifts that day (back-to-back doubles are fine, see clashes in draft.ts).
// Rounds continue until every box is filled or nobody can take any of the open shifts left.
import type { Draft, Settings } from '../types';
import { assignments, clashes, showsSecondBox } from './draft';
import { parseTimeRange, type TimeRange } from './time';

interface OpenBox {
  key: string; // "<shiftId>:<boxIndex>", as the setBoxes action wants
  shiftId: string;
  dayIndex: number;
  range: TimeRange;
  facility: string;
}

/** The boxes to fill, as setBoxes changes, plus how many boxes stayed empty. `random` is for tests. */
export function autoPick(draft: Draft, settings: Settings, random = Math.random): { changes: { key: string; value: string }[]; left: number } {
  // Open boxes: the first box of every shift, and the second box where it's shown.
  const open: OpenBox[] = [];
  for (const d of draft.days)
    for (const s of d.shifts) {
      const range = parseTimeRange(s.time, settings.assumePM);
      if (!range) continue; // can't check clashes without a time
      const boxes = showsSecondBox(s, draft.supsPerShift) ? [0, 1] : [0];
      for (const i of boxes)
        if (!s.names[i].trim()) open.push({ key: `${s.id}:${i}`, shiftId: s.id, dayIndex: d.dayIndex, range, facility: s.facility });
    }

  // Picking order: returners first, then everyone else (like "On the clock").
  const order = [...draft.roster.filter((p) => p.group === 'returner'), ...draft.roster.filter((p) => p.group !== 'returner')];
  // Each person's shifts so far (already typed in + picked here).
  const taken = new Map<string, { shiftId: string; dayIndex: number; range: TimeRange; facility: string }[]>();
  for (const a of assignments(draft, settings))
    if (a.role === 'sup' && a.person && a.range)
      taken.set(a.person.id, [...(taken.get(a.person.id) ?? []), { shiftId: a.shiftId, dayIndex: a.dayIndex, range: a.range, facility: a.facility }]);

  const canWork = (personId: string, box: OpenBox) =>
    (taken.get(personId) ?? []).every((t) => t.shiftId !== box.shiftId && (t.dayIndex !== box.dayIndex || !clashes(t, box)));

  const changes: { key: string; value: string }[] = [];
  let pickedThisRound = true;
  while (open.length && pickedThisRound && order.length) {
    pickedThisRound = false;
    for (const p of order) {
      const options = open.filter((b) => canWork(p.id, b));
      if (!options.length) continue;
      const box = options[Math.floor(random() * options.length)];
      open.splice(open.indexOf(box), 1);
      taken.set(p.id, [...(taken.get(p.id) ?? []), box]);
      changes.push({ key: box.key, value: p.short });
      pickedThisRound = true;
      if (!open.length) break;
    }
  }
  return { changes, left: open.length };
}
