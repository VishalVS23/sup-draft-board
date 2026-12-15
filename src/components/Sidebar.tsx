// Roster sidebar: picking order with shift count, hours and the "p" (picked) mark.
import type { Person } from '../types';
import type { PersonStats } from '../lib/draft';
import { startNameDrag } from './inputs';

interface Props {
  title: string;
  groups: { label: string; people: Person[] }[];
  stats: Map<string, PersonStats>;
  /** Who picks next (sup tab only). */
  next?: Person | null;
  /** Names typed that aren't on any roster. */
  unknown: { name: string; st: PersonStats }[];
  /** "Paste order" button (sup tab only): replace the picking order with this week's list. */
  onEditOrder?: () => void;
}

export function Sidebar({ title, groups, stats, next, unknown, onEditOrder }: Props) {
  return (
    <aside className="sidebar">
      <h2>
        {title}
        {onEditOrder && <button className="link right" onClick={onEditOrder} title="Paste this week's picking order from Matt">Paste order</button>}
      </h2>
      {next !== undefined && (
        <div className="upnext">
          Up next: <strong>{next ? next.short : 'everyone has a shift'}</strong>
          <small>(guide only)</small>
        </div>
      )}
      {groups.filter((g) => g.people.length).map((g) => (
        <div key={g.label}>
          <h3>{g.label}</h3>
          <ol>
            {g.people.map((p) => {
              const st = stats.get(p.id);
              return (
                <li
                  key={p.id}
                  className={`${st ? 'picked' : ''} ${next?.id === p.id ? 'next' : ''}`}
                  draggable
                  title="Drag onto a shift box"
                  onDragStart={(e) => startNameDrag(e, { name: p.short })}
                >
                  <span className="p">{st ? 'p' : ''}</span>
                  <span className="who" title={p.sheetName}>{p.short}</span>
                  <span className="count">{st ? `${st.shifts} · ${st.hours}h` : ''}</span>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      {unknown.length > 0 && (
        <div>
          <h3>Not on roster</h3>
          <ol>
            {unknown.map((u) => (
              <li key={u.name} className="unknown" draggable onDragStart={(e) => startNameDrag(e, { name: u.name })}>
                <span className="p">?</span>
                <span className="who">{u.name}</span>
                <span className="count">{u.st.shifts} · {u.st.hours}h</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </aside>
  );
}
