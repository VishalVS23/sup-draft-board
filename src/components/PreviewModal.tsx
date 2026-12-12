// Shown right after importing: check that every shift and name was read before starting.
import type { Draft } from '../types';
import { dateForDay, formatDate } from '../lib/time';

interface Props {
  draft: Draft;
  notes: string[];
  year: number;
  onYear: (y: number) => void;
  /** Settings → General: show Returners and New kids separately. */
  split: boolean;
  onCancel: () => void;
  onStart: () => void;
}

export function PreviewModal({ draft, notes, year, onYear, split, onCancel, onStart }: Props) {
  const total = draft.days.reduce((n, d) => n + d.shifts.length, 0);
  let num = 1;
  return (
    <div className="modal-bg">
      <div className="modal wide">
        <h2>Check the import</h2>
        <p>
          <strong>{draft.title || '(no title found)'}</strong> — {total} shifts, {draft.roster.length} people.{' '}
          Year:{' '}
          <input type="number" className="year" value={year} onChange={(e) => onYear(Number(e.target.value))} />
        </p>
        {notes.length > 0 && (
          <ul className="notes">{notes.map((n) => <li key={n}>⚠ {n}</li>)}</ul>
        )}
        <div className="preview-days">
          {draft.days.map((d) => (
            <div key={d.dayIndex}>
              <h3>
                {d.name} {draft.start && formatDate(dateForDay(draft.start, d.dayIndex, year), 'M/D/YYYY')}{' '}
                <span className="muted">({d.shifts.length})</span>
              </h3>
              <table>
                <tbody>
                  {d.shifts.map((s) => (
                    <tr key={s.id}>
                      <td>#{num++}</td><td>{s.sport}</td><td>{s.facility}</td><td>{s.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
        <h3>Picking order</h3>
        {split ? (
          <p>
            <strong>Returners:</strong> {draft.roster.filter((p) => p.group === 'returner').map((p) => p.short).join(', ') || '—'}
            <br />
            <strong>New kids:</strong> {draft.roster.filter((p) => p.group === 'new').map((p) => p.short).join(', ') || '—'}
          </p>
        ) : (
          <p><strong>Supervisors ({draft.roster.length}):</strong> {draft.roster.map((p) => p.short).join(', ') || '—'}</p>
        )}
        <div className="modal-actions">
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" onClick={onStart}>Looks right — start drafting</button>
        </div>
      </div>
    </div>
  );
}
