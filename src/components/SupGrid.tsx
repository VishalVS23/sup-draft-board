// The weekly sup draft grid: one column per day, one card per shift.
import { useState } from 'react';
import type { Draft, Person, Settings, Shift } from '../types';
import type { Action } from '../lib/reducer';
import type { Warning } from '../lib/draft';
import { showsSecondBox } from '../lib/draft';
import { findSport } from '../lib/sports';
import { CommitInput, NameBox, SportSelect } from './inputs';

interface Props {
  draft: Draft;
  settings: Settings;
  numbers: Map<string, number>;
  warnings: Warning[];
  dispatch: (a: Action) => void;
  suggest: (text: string, prefer?: Person['group']) => Person[];
  detail: (p: Person) => string;
  /** Normalize a typed name (alias -> short name). */
  normalize: (text: string) => string;
  onCopyToOfficials: (shift: Shift, dayIndex: number) => void;
}

export function SupGrid(props: Props) {
  return (
    <div className="grid">
      {props.draft.days.map((day) => (
        <section className="day" key={day.dayIndex}>
          <h2>{day.name}</h2>
          {day.shifts.length === 0 && <p className="muted">No shifts</p>}
          {day.shifts.map((s) => (
            <ShiftCard key={s.id} shift={s} dayIndex={day.dayIndex} {...props} />
          ))}
          <button className="add" onClick={() => props.dispatch({ type: 'addShift', dayIndex: day.dayIndex })}>
            + Add shift
          </button>
        </section>
      ))}
    </div>
  );
}

function ShiftCard({ shift, dayIndex, draft, settings, numbers, warnings, dispatch, suggest, detail, normalize, onCopyToOfficials }: Props & { shift: Shift; dayIndex: number }) {
  const [editing, setEditing] = useState(shift.isNew && !shift.sport);
  const two = draft.supsPerShift === 2;
  const split = two && settings.rosterGroups; // 2 boxes labelled Returner / New kid
  const showSecond = showsSecondBox(shift, draft.supsPerShift);
  const num = numbers.get(shift.id);
  const filled = shift.names.some((n) => n.trim());

  const warnFor = (slot: 0 | 1) => {
    const w = warnings.filter((x) => x.shiftId === shift.id && x.slot === slot);
    if (!w.length) return undefined;
    return { level: w.some((x) => x.kind === 'overlap') ? ('error' as const) : ('warn' as const), text: w.map((x) => x.message).join('\n') };
  };
  const badTime = warnings.some((x) => x.shiftId === shift.id && x.kind === 'badTime');
  const ch = (f: 'sport' | 'facility' | 'time') => (shift.isNew || shift.changed[f] ? 'changed' : '');

  const box = (slot: 0 | 1) => (
    <NameBox
      boxKey={`${shift.id}:${slot}`}
      value={shift.names[slot]}
      placeholder={split ? (slot === 0 ? 'Returner' : 'New kid') : slot === 0 ? 'Sup' : two ? 'Sup' : '2nd person'}
      suggest={(t) => suggest(t, split ? (slot === 0 ? 'returner' : 'new') : undefined)}
      detail={detail}
      warn={warnFor(slot)}
      onCommit={(v) => dispatch({ type: 'setName', shiftId: shift.id, slot, value: normalize(v) })}
    />
  );

  return (
    <div className={`card ${shift.isNew ? 'new' : ''} ${filled ? 'filled' : ''}`} id={`shift-${num}`}>
      <div className="card-head">
        <span className="num">#{num}</span>
        {editing ? (
          // Escape closes the editor (the field you were typing in goes back to its saved value).
          <div className="edit-fields" onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}>
            <CommitInput className={ch('sport')} value={shift.sport} placeholder="Sport" autoFocus
              onCommit={(v) => dispatch({ type: 'editField', shiftId: shift.id, field: 'sport', value: v })} />
            <CommitInput className={ch('facility')} value={shift.facility} placeholder="Facility"
              onCommit={(v) => dispatch({ type: 'editField', shiftId: shift.id, field: 'facility', value: v })} />
            <CommitInput className={ch('time')} value={shift.time} placeholder="6:30 - 10:00"
              onCommit={(v) => dispatch({ type: 'editField', shiftId: shift.id, field: 'time', value: v })} />
            <SportSelect item={shift} settings={settings} onPick={(id) => dispatch({ type: 'setShiftSport', shiftId: shift.id, sportId: id })} />
          </div>
        ) : (
          <div className="info" onDoubleClick={() => setEditing(true)}>
            <span className={ch('sport')}>{shift.sport || '—'} <SportTag item={shift} settings={settings} /></span>
            <span className={`muted ${ch('facility')}`}>{shift.facility}</span>
            <span className={`time ${ch('time')} ${badTime ? 'bad' : ''}`}>{shift.time}</span>
          </div>
        )}
        <button className="icon" title="Edit shift" onClick={() => setEditing(!editing)}>{editing ? '✓' : '✎'}</button>
      </div>

      {editing && (
        <div className="edit-actions">
          <button onClick={() => dispatch({ type: 'addShift', dayIndex, afterShiftId: shift.id })}>Insert below</button>
          <button onClick={() => onCopyToOfficials(shift, dayIndex)}>→ Officials</button>
          <button className="danger" onClick={() => confirm(`Delete shift #${num}?`) && dispatch({ type: 'deleteShift', shiftId: shift.id })}>Delete</button>
        </div>
      )}

      <div className="names">
        {box(0)}
        {showSecond ? (
          <div className="second">
            {box(1)}
            {!two && (
              <button className="icon" title="Remove 2nd person" onClick={() => dispatch({ type: 'setSecond', shiftId: shift.id, on: false })}>×</button>
            )}
          </div>
        ) : (
          <button className="link" tabIndex={-1} onClick={() => dispatch({ type: 'setSecond', shiftId: shift.id, on: true })}>
            + add 2nd person
          </button>
        )}
      </div>
    </div>
  );
}

/** Small note after the sport: the picked registry row, or "?" when the sport isn't in Settings → Sports. */
export function SportTag({ item, settings }: { item: { sport: string; sportId?: string }; settings: Settings }) {
  const row = findSport(item, settings);
  if (!row) return <span className="sport-tag warn" title="Not in Settings → Sports & positions: the default positions will be used">?</span>;
  if (item.sportId) return <span className="sport-tag" title="Picked in the ✎ editor">→ {row.label}</span>;
  return null;
}
