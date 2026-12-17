// Auto-pick: fills empty sup boxes down the picking order with no clashes (doubles allowed).
import { describe, expect, it } from 'vitest';
import { parseWorkbookBuffer } from '../lib/parseWorkbook';
import { autoPick } from '../lib/autopick';
import { findWarnings } from '../lib/draft';
import { reducer, type History } from '../lib/reducer';
import { buildFixture, testSettings } from './fixture';

describe('auto-pick', async () => {
  const settings = testSettings();
  const { draft } = await parseWorkbookBuffer(await buildFixture(), 'x.xlsx');
  const empty = draft.days.reduce((n, d) => n + d.shifts.filter((s) => !s.names[0].trim()).length, 0);
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // repeatable "random"
  const { changes, left } = autoPick(draft, settings, random);
  let h: History = { past: [], present: draft, future: [] };
  h = reducer(h, { type: 'setBoxes', changes });

  it('fills every empty box it can, one undo step', () => {
    expect(changes.length + left).toBe(empty);
    expect(h.past).toHaveLength(1);
  });
  it('the first picks follow the picking order', () => {
    const order = draft.roster.filter((p) => p.group === 'returner').map((p) => p.short);
    expect(changes.slice(0, order.length).map((c) => c.value)).toEqual(order.slice(0, changes.length));
  });
  it('makes no clashes', () => {
    expect(findWarnings(h.present!, settings).filter((w) => w.kind === 'overlap')).toEqual([]);
  });
  it('does nothing when every box has a name', () => {
    // Run again on the result: everything that could be filled already was.
    expect(autoPick(h.present!, settings, random).changes).toEqual([]);
  });
});
