// Officials tab: referee/official game slots by day. Each slot has one name box per official.
// Empty boxes are exported to WhenToWork as open shifts (if that setting is on).
import { useState } from 'react';
import type { Draft, OfficialSlot, Person, Settings } from '../types';
import type { Action } from '../lib/reducer';
import type { Warning } from '../lib/draft';
import { DAY_NAMES } from '../lib/time';
import { refsFor } from '../lib/sports';
import { CommitInput, NameBox, SportSelect } from './inputs';
import { SportTag } from './SupGrid';

interface Props {
  draft: Draft;
  settings: Settings;
  slots: OfficialSlot[]; // already sorted by day/time
  labels: Map<string, string>;
  warnings: Warning[];
  dispatch: (a: Action) => void;
  suggest: (text: string) => Person[];
  detail: (p: Person) => string;
  normalize: (text: string) => string;
  newSlot: (dayIndex: number) => Omit<OfficialSlot, 'id'>;
  /** Sync slots with Settings → Sports; returns a report to show. */
  onSync: () => string[];
  /** Name of the Fusion Play file already loaded (Coverage window), or null. */
  scheduleName: string | null;
  /** Build slots from Fusion Play games (a new file, or the loaded one); returns a report to show. */
  onBuildFromGames: (file?: File) => Promise<string[]>;
}

export function OfficialsTab(props: Props) {
  const { draft, slots, dispatch, onSync, scheduleName, onBuildFromGames } = props;
  const [report, setReport] = useState<string[]>([]);
  const days = draft.days.length ? draft.days.map((d) => d.dayIndex) : [0, 1, 2, 3, 4, 5];
  const build = async (file?: File) => setReport(await onBuildFromGames(file));
  return (
    <>
      <div className="officials-bar">
        <label className="button primary">
          Build from Fusion Play games…
          <input type="file" accept=".csv,.xlsx" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) build(f);
          }} />
        </label>
        {scheduleName && <button onClick={() => build()}>Use loaded file ({scheduleName})</button>}
        <span className="muted">
          Recommended. Load the week's Fusion Play export. Each sup shift block gets one slot per date with
          (games at once × officials per game) empty boxes. Empty boxes go to WhenToWork as open shifts for you to assign there.
        </span>
      </div>
      <div className="officials-bar">
        <button onClick={() => setReport(onSync())}>
          {slots.length ? 'Re-sync official slots' : 'Create slots without Fusion Play'}
        </button>
        <span className="muted">
          Without a game file: one slot per sup shift that needs officials, with that sport's officials-per-game count.
          Boxes with names are never removed. Run it again any time (Ctrl+Z undoes it).
        </span>
      </div>
      {report.length > 0 && (
        <div className={`alert ${report.length > 1 ? '' : 'info'}`}>
          <button className="icon right" title="Dismiss" onClick={() => setReport([])}>×</button>
          <ul>{report.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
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

function SlotCard({ slot, settings, labels, warnings, dispatch, suggest, detail, normalize }: Props & { slot: OfficialSlot }) {
  const [editing, setEditing] = useState(!slot.sport && !slot.start);
  const label = labels.get(slot.id);
  const filled = slot.names.filter((n) => n.trim()).length;
  const need = refsFor(slot, settings);
  const set = (patch: Partial<OfficialSlot>) => dispatch({ type: 'updateSlot', id: slot.id, patch });
  const badTime = warnings.some((x) => x.shiftId === slot.id && x.kind === 'badTime');

  return (
    <div className={`card ${filled === slot.names.length && filled > 0 ? 'filled' : ''}`}>
      <div className="card-head">
        <span className="num" title={slot.linkedShiftId ? 'Copied from this sup shift' : 'Added by hand'}>#{label}</span>
        {editing ? (
          // Escape closes the editor (the field you were typing in goes back to its saved value).
          <div className="edit-fields" onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}>
            <CommitInput value={slot.sport} placeholder="Sport" autoFocus onCommit={(v) => set({ sport: v })} />
            <CommitInput value={slot.facility} placeholder="Field / facility" onCommit={(v) => set({ facility: v })} />
            <div className="row2">
              <CommitInput value={slot.start} placeholder="Start 6:15" onCommit={(v) => set({ start: v })} />
              <CommitInput value={slot.end} placeholder="End 8:45" onCommit={(v) => set({ end: v })} />
            </div>
            <SportSelect item={slot} settings={settings} onPick={(id) => set({ sportId: id })} />
          </div>
        ) : (
          <div className="info" onDoubleClick={() => setEditing(true)}>
            {slot.date && <strong title="Only on this date (built from Fusion Play games)">{slot.date.month}/{slot.date.day}</strong>}
            <span>{slot.sport || '—'} <SportTag item={slot} settings={settings} /></span>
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
        {slot.names.length === 0 && need === 0 ? (
          // Sport needs no officials: just a quiet way to add one anyway.
          <button className="link muted" tabIndex={-1} onClick={() => dispatch({ type: 'addOfficialBox', id: slot.id })}>
            no officials needed (+ add one)
          </button>
        ) : (
          <button className="link" tabIndex={-1} onClick={() => dispatch({ type: 'addOfficialBox', id: slot.id })}>
            + official ({filled}/{slot.names.length} filled
            {slot.fromGames ? `, ${need} per game` : slot.names.length !== need ? `, sport needs ${need}` : ''})
          </button>
        )}
      </div>
    </div>
  );
}
