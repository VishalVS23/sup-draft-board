// Officials tab: referee/official game slots by day. Each slot has one name box per official.
// Empty boxes are exported to WhenToWork as open shifts (if that setting is on).
import { useState } from 'react';
import type { Draft, OfficialSlot, Person } from '../types';
import type { Action } from '../lib/reducer';
import type { Warning } from '../lib/draft';
import { DAY_NAMES } from '../lib/time';
import { CommitInput, NameBox } from './inputs';

interface Props {
  draft: Draft;
  slots: OfficialSlot[]; // already sorted by day/time
  labels: Map<string, string>;
  warnings: Warning[];
  dispatch: (a: Action) => void;
  suggest: (text: string) => Person[];
  detail: (p: Person) => string;
  normalize: (text: string) => string;
  newSlot: (dayIndex: number) => Omit<OfficialSlot, 'id'>;
  onCreateFromSups: () => void;
  unlinkedSupCount: number;
}

export function OfficialsTab(props: Props) {
  const { draft, slots, dispatch, unlinkedSupCount, onCreateFromSups } = props;
  const days = draft.days.length ? draft.days.map((d) => d.dayIndex) : [0, 1, 2, 3, 4, 5];
  return (
    <>
      <div className="officials-bar">
        <button className="primary" disabled={unlinkedSupCount === 0} onClick={onCreateFromSups}>
          Create official slots for {unlinkedSupCount} sup shift{unlinkedSupCount === 1 ? '' : 's'}
        </button>
        <span className="muted">
          Copies each sup shift's time slot (one box per official, count from Settings → Officials). Or add slots by hand below.
        </span>
      </div>
      <div className="grid">
        {days.map((di) => (
          <section className="day" key={di}>
            <h2>{DAY_NAMES[di]}</h2>
            {slots.filter((o) => o.dayIndex === di).map((o) => (
              <SlotCard key={o.id} slot={o} {...props} />
            ))}
            <button className="add" onClick={() => dispatch({ type: 'addSlot', slot: props.newSlot(di) })}>
              + Add game slot
            </button>
          </section>
        ))}
      </div>
    </>
  );
}

function SlotCard({ slot, labels, warnings, dispatch, suggest, detail, normalize }: Props & { slot: OfficialSlot }) {
  const [editing, setEditing] = useState(!slot.sport && !slot.start);
  const label = labels.get(slot.id);
  const filled = slot.names.filter((n) => n.trim()).length;
  const set = (patch: Partial<OfficialSlot>) => dispatch({ type: 'updateSlot', id: slot.id, patch });
  const badTime = warnings.some((x) => x.shiftId === slot.id && x.kind === 'badTime');

  return (
    <div className={`card ${filled === slot.names.length && filled > 0 ? 'filled' : ''}`}>
      <div className="card-head">
        <span className="num" title={slot.linkedShiftId ? 'Copied from this sup shift' : 'Added by hand'}>#{label}</span>
        {editing ? (
          <div className="edit-fields">
            <CommitInput value={slot.sport} placeholder="Sport" autoFocus onCommit={(v) => set({ sport: v })} />
            <CommitInput value={slot.facility} placeholder="Field / facility" onCommit={(v) => set({ facility: v })} />
            <div className="row2">
              <CommitInput value={slot.start} placeholder="Start 6:15" onCommit={(v) => set({ start: v })} />
              <CommitInput value={slot.end} placeholder="End 8:45" onCommit={(v) => set({ end: v })} />
            </div>
          </div>
        ) : (
          <div className="info" onDoubleClick={() => setEditing(true)}>
            <span>{slot.sport || '—'}</span>
            <span className="muted">{slot.facility}</span>
            <span className={`time ${badTime ? 'bad' : ''}`}>{slot.start} - {slot.end}</span>
          </div>
        )}
        <button className="icon" title="Edit slot" onClick={() => setEditing(!editing)}>{editing ? '✓' : '✎'}</button>
      </div>
      {editing && (
        <div className="edit-actions">
          <button className="danger" onClick={() => confirm('Delete this game slot?') && dispatch({ type: 'deleteSlot', id: slot.id })}>Delete slot</button>
        </div>
      )}
      <div className="names">
        {slot.names.map((n, i) => {
          const w = warnings.filter((x) => x.shiftId === slot.id && x.slot === i);
          return (
            <div className="second" key={i}>
              <NameBox
                boxKey={`${slot.id}:${i}`}
                value={n}
                placeholder={`Official ${i + 1} (open)`}
                suggest={suggest}
                detail={detail}
                warn={w.length ? { level: w.some((x) => x.kind === 'overlap') ? 'error' : 'warn', text: w.map((x) => x.message).join('\n') } : undefined}
                onCommit={(v) => dispatch({ type: 'setOfficialName', id: slot.id, index: i, value: normalize(v) })}
              />
              <button className="icon" tabIndex={-1} title="Remove this box" onClick={() => dispatch({ type: 'removeOfficialBox', id: slot.id, index: i })}>×</button>
            </div>
          );
        })}
        <button className="link" tabIndex={-1} onClick={() => dispatch({ type: 'addOfficialBox', id: slot.id })}>
          + official ({filled}/{slot.names.length} filled)
        </button>
      </div>
    </div>
  );
}
