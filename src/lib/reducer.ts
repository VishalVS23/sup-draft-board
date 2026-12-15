// All changes to the draft go through this reducer, which also keeps undo/redo history.
import type { Draft, OfficialSlot, Person, Shift } from '../types';
import { newId } from './parseWorkbook';
import { newPicks } from './draft';

export interface History {
  past: Draft[];
  present: Draft | null;
  future: Draft[];
}

export type Action =
  | { type: 'load'; draft: Draft | null }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'setName'; shiftId: string; slot: 0 | 1; value: string }
  | { type: 'setSecond'; shiftId: string; on: boolean }
  | { type: 'editField'; shiftId: string; field: 'sport' | 'facility' | 'time'; value: string }
  | { type: 'addShift'; dayIndex: number; afterShiftId?: string }
  | { type: 'deleteShift'; shiftId: string }
  /** Pick a sport registry row for a shift (undefined = match its sport label automatically). */
  | { type: 'setShiftSport'; shiftId: string; sportId: string | undefined }
  /** Set several name boxes at once (drag-and-drop move/swap = one undo step). Key = "<shift or slot id>:<box index>". */
  | { type: 'setBoxes'; changes: { key: string; value: string }[] }
  | { type: 'setMode'; supsPerShift: 1 | 2 }
  /** No-games dates for a multi-week draft (Draft.skip). */
  | { type: 'setSkip'; value: string }
  | { type: 'addPerson'; name: string }
  /** Replace the picking order ("Paste order"). Names already typed in boxes stay. */
  | { type: 'setRoster'; roster: Person[] }
  /** Remove a person who was added by hand (group "extra"). Names already typed in boxes stay. */
  | { type: 'removePerson'; id: string }
  // Officials tab
  | { type: 'addSlot'; slot: Omit<OfficialSlot, 'id'> }
  | { type: 'addSlots'; slots: Omit<OfficialSlot, 'id'>[] }
  | { type: 'updateSlot'; id: string; patch: Partial<Omit<OfficialSlot, 'id'>> }
  | { type: 'deleteSlot'; id: string }
  | { type: 'setOfficialName'; id: string; index: number; value: string }
  | { type: 'addOfficialBox'; id: string }
  | { type: 'removeOfficialBox'; id: string; index: number }
  /** Replace every official slot at once ("Sync official slots" = one undo step). */
  | { type: 'setOfficials'; officials: OfficialSlot[] };

const MAX_HISTORY = 300;

/** Apply a change to a copy of the draft and push the old one onto the undo stack. */
function commit(h: History, change: (d: Draft) => void): History {
  if (!h.present) return h;
  const next = structuredClone(h.present);
  change(next);
  if (JSON.stringify(next) === JSON.stringify(h.present)) return h; // nothing changed
  // Remember the last pick (1 new name, or 2 for a drag-and-drop swap) so a presenter window opened
  // later can show it. Bigger changes (pasting, re-syncing) aren't picks.
  const picks = newPicks(h.present, next);
  if (picks.length === 1 || picks.length === 2) next.lastPicks = picks;
  return { past: [...h.past, h.present].slice(-MAX_HISTORY), present: next, future: [] };
}

function findShift(d: Draft, id: string): { shift: Shift; dayIdx: number; idx: number } | null {
  for (let dayIdx = 0; dayIdx < d.days.length; dayIdx++) {
    const idx = d.days[dayIdx].shifts.findIndex((s) => s.id === id);
    if (idx >= 0) return { shift: d.days[dayIdx].shifts[idx], dayIdx, idx };
  }
  return null;
}

export function reducer(h: History, a: Action): History {
  switch (a.type) {
    case 'load':
      return { past: [], present: a.draft, future: [] };
    case 'undo':
      if (!h.past.length || !h.present) return h;
      return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
    case 'redo':
      if (!h.future.length || !h.present) return h;
      return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };

    case 'setName':
      return commit(h, (d) => {
        const f = findShift(d, a.shiftId);
        if (f) f.shift.names[a.slot] = a.value;
      });
    case 'setSecond':
      return commit(h, (d) => {
        const f = findShift(d, a.shiftId);
        if (!f) return;
        f.shift.second = a.on;
        if (!a.on) f.shift.names[1] = '';
      });
    case 'editField':
      return commit(h, (d) => {
        const f = findShift(d, a.shiftId);
        if (!f || f.shift[a.field] === a.value) return;
        f.shift[a.field] = a.value;
        if (!f.shift.isNew) f.shift.changed[a.field] = true;
      });
    case 'addShift':
      return commit(h, (d) => {
        const day = d.days.find((x) => x.dayIndex === a.dayIndex);
        if (!day) return;
        const s: Shift = {
          id: newId(), sport: '', facility: '', time: '', names: ['', ''],
          second: false, isNew: true, changed: {}, origRow: null,
        };
        const at = a.afterShiftId ? day.shifts.findIndex((x) => x.id === a.afterShiftId) + 1 : day.shifts.length;
        day.shifts.splice(at, 0, s);
        day.structureChanged = true;
      });
    case 'deleteShift':
      return commit(h, (d) => {
        const f = findShift(d, a.shiftId);
        if (!f) return;
        d.days[f.dayIdx].shifts.splice(f.idx, 1);
        d.days[f.dayIdx].structureChanged = true;
      });
    case 'setShiftSport':
      return commit(h, (d) => {
        const f = findShift(d, a.shiftId);
        if (!f) return;
        if (a.sportId) f.shift.sportId = a.sportId;
        else delete f.shift.sportId;
      });
    case 'setBoxes':
      return commit(h, (d) => {
        for (const { key, value } of a.changes) {
          const [id, idx] = [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))];
          const f = findShift(d, id);
          if (f && (idx === 0 || idx === 1)) {
            f.shift.names[idx] = value;
            if (idx === 1 && value) f.shift.second = true;
            continue;
          }
          const o = d.officials.find((x) => x.id === id);
          if (o && idx < o.names.length) o.names[idx] = value;
        }
      });
    case 'setMode':
      return commit(h, (d) => void (d.supsPerShift = a.supsPerShift));
    case 'setSkip':
      return commit(h, (d) => void (d.skip = a.value));
    case 'setRoster':
      return commit(h, (d) => {
        d.roster = a.roster;
        d.rosterRewrite = true; // the Excel export writes the list in this new order
      });
    case 'addPerson':
      return commit(h, (d) => {
        const name = a.name.trim();
        if (!name || d.roster.some((p) => p.id === name.toLowerCase())) return;
        d.roster.push({ id: name.toLowerCase(), sheetName: name, short: name.split(/\s+/)[0], group: 'extra', row: null });
      });

    case 'removePerson':
      return commit(h, (d) => void (d.roster = d.roster.filter((p) => !(p.id === a.id && p.group === 'extra'))));

    case 'addSlot':
      return commit(h, (d) => void d.officials.push({ ...a.slot, id: newId() }));
    case 'addSlots':
      return commit(h, (d) => void d.officials.push(...a.slots.map((s) => ({ ...s, id: newId() }))));
    case 'updateSlot':
      return commit(h, (d) => {
        const o = d.officials.find((x) => x.id === a.id);
        if (o) Object.assign(o, a.patch);
      });
    case 'deleteSlot':
      return commit(h, (d) => void (d.officials = d.officials.filter((x) => x.id !== a.id)));
    case 'setOfficialName':
      return commit(h, (d) => {
        const o = d.officials.find((x) => x.id === a.id);
        if (o) o.names[a.index] = a.value;
      });
    case 'addOfficialBox':
      return commit(h, (d) => void d.officials.find((x) => x.id === a.id)?.names.push(''));
    case 'removeOfficialBox':
      return commit(h, (d) => void d.officials.find((x) => x.id === a.id)?.names.splice(a.index, 1));
    case 'setOfficials':
      return commit(h, (d) => void (d.officials = structuredClone(a.officials)));
  }
}
