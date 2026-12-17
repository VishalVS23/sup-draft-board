// Settings: draft options, roster → WhenToWork names, officials & positions, CSV columns, config file.
import { useEffect, useRef, useState } from 'react';
import type { Draft, Person, Settings, SportRule, W2WColumn, W2WField } from '../types';
import type { Action } from '../lib/reducer';
import { fullNameFor, onRoster } from '../lib/roster';
import { officialPeople } from '../lib/draft';
import { DEFAULT_SETTINGS, download, withDefaults } from '../lib/storage';
import { applyW2WExport, readW2WExport } from '../lib/w2wImport';
import { duplicateSportNames, knownPositionList, newSportId } from '../lib/sports';
import { groupLabel } from './inputs';
import { DEFAULT_SUP_LEAD, DEFAULT_SUP_STAY } from '../lib/skeleton';

interface Props {
  draft: Draft | null;
  settings: Settings;
  onSettings: (s: Settings) => void;
  dispatch: (a: Action) => void;
  onClose: () => void;
}

type Tab = 'general' | 'roster' | 'positions' | 'columns' | 'config';

const FIELDS: { value: W2WField; label: string }[] = [
  { value: 'employee', label: 'Employee (WhenToWork name)' },
  { value: 'date', label: 'Date' },
  { value: 'start', label: 'Start time' },
  { value: 'end', label: 'End time' },
  { value: 'position', label: 'Position' },
  { value: 'description', label: 'Description' },
  { value: 'sport', label: 'Sport' },
  { value: 'facility', label: 'Facility' },
  { value: 'number', label: 'Shift #' },
  { value: 'day', label: 'Day name' },
  { value: 'hours', label: 'Hours' },
  { value: 'role', label: 'Role (Supervisor/Official)' },
  { value: 'text', label: 'Fixed text…' },
];

export function SettingsModal({ draft, settings, onSettings, dispatch, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('general');
  // The body scrolls on its own (header and buttons stay put); a new tab starts at the top.
  const body = useRef<HTMLDivElement>(null);
  // Braces matter: newer browsers make scrollTo() return a Promise, and an effect that returns
  // anything but a cleanup function crashes React (blank page).
  useEffect(() => { body.current?.scrollTo(0, 0); }, [tab]);
  const set = (patch: Partial<Settings>) => onSettings({ ...settings, ...patch });
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide settings" onClick={(e) => e.stopPropagation()}>
        <h2>Settings <small className="muted saved-note">Changes save automatically as you type</small></h2>
        <nav className="tabs small">
          {(['general', 'roster', 'positions', 'columns', 'config'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {{ general: 'General', roster: 'Roster & names', positions: 'Sports & positions', columns: 'CSV columns', config: 'Config file' }[t]}
            </button>
          ))}
        </nav>
        <div className="modal-body" ref={body}>
        {tab === 'general' && <General {...{ draft, settings, set, dispatch }} />}
        {tab === 'roster' && <Roster {...{ draft, settings, onSettings, dispatch }} />}
        {tab === 'positions' && <Sports {...{ settings, set }} />}
        {tab === 'columns' && <Columns {...{ settings, set }} />}
        {tab === 'config' && <ConfigFile {...{ settings, onSettings }} />}
        </div>
        <div className="modal-actions">
          <span className="muted">Everything is already saved.</span>
          <button className="primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function General({ draft, settings, set, dispatch }: { draft: Draft | null; settings: Settings; set: (p: Partial<Settings>) => void; dispatch: (a: Action) => void }) {
  return (
    <div className="form">
      {/* A <div>, not a <label>: clicking anywhere in a label "clicks" the first button inside it. */}
      <div className="field">
        Supervisors per shift
        <span className="seg">
          {([1, 2] as const).map((n) => (
            <button key={n} disabled={!draft} className={draft?.supsPerShift === n ? 'active' : ''} onClick={() => dispatch({ type: 'setMode', supsPerShift: n })}>
              {n}
            </button>
          ))}
        </span>
        <small>1 = one box per shift (any roster name, "+ add 2nd person" for extras). 2 = two boxes on every shift ("Returner" + "New kid" when split below). Saved with this draft.</small>
      </div>
      <label className="check">
        <input type="checkbox" checked={settings.rosterGroups} onChange={(e) => set({ rosterGroups: e.target.checked })} />
        Split supervisors into Returners and New kids (start of semester)
      </label>
      <label>
        Year for dates
        <input type="number" value={settings.year ?? new Date().getFullYear()} onChange={(e) => set({ year: Number(e.target.value) || null })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.assumePM} onChange={(e) => set({ assumePM: e.target.checked })} /> Times without AM/PM are PM
      </label>
      <label>
        Theme
        <select value={settings.theme} onChange={(e) => set({ theme: e.target.value as Settings['theme'] })}>
          <option value="system">Same as my computer</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
      <label>
        Text size: {settings.fontSize}px
        <input type="range" min={12} max={28} value={settings.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} />
      </label>
    </div>
  );
}

function Roster({ draft, settings, onSettings, dispatch }: { draft: Draft | null; settings: Settings; onSettings: (s: Settings) => void; dispatch: (a: Action) => void }) {
  const [report, setReport] = useState<string[]>([]);
  const [newSup, setNewSup] = useState('');
  const [newOfficial, setNewOfficial] = useState('');

  // Sups not on the sheet: added to this draft AND remembered in settings, so next week's import gets them too.
  const addSup = (raw: string) => {
    const name = raw.trim();
    if (!name || (draft && onRoster(name, draft.roster))) return;
    dispatch({ type: 'addPerson', name });
    if (!settings.extraSups.some((n) => n.trim().toLowerCase() === name.toLowerCase()))
      onSettings({ ...settings, extraSups: [...settings.extraSups, name] });
  };
  const removeSup = (p: Person) => {
    dispatch({ type: 'removePerson', id: p.id });
    onSettings({ ...settings, extraSups: settings.extraSups.filter((n) => n.trim().toLowerCase() !== p.id) });
  };

  const updatePerson = (p: Person, patch: Partial<{ fullName: string; aliases: string[] }>) => {
    const cur = settings.people[p.id] ?? { fullName: fullNameFor(p, settings), aliases: [] };
    onSettings({ ...settings, people: { ...settings.people, [p.id]: { ...cur, ...patch } } });
  };

  const importW2W = async (file: File) => {
    try {
      const res = applyW2WExport(readW2WExport(await file.text()), draft, settings);
      onSettings(res.settings);
      setReport(res.report);
    } catch (e) {
      setReport([`Couldn't read that file: ${(e as Error).message}`]);
    }
  };

  const row = (p: Person, remove?: () => void) => (
    <tr key={p.id}>
      <td>{p.short}</td>
      <td className="muted">{groupLabel(p.group, settings.rosterGroups)}</td>
      <td>
        <input value={settings.people[p.id]?.fullName ?? fullNameFor(p, settings)} placeholder="Exact WhenToWork name"
          className={fullNameFor(p, settings) ? '' : 'missing'}
          onChange={(e) => updatePerson(p, { fullName: e.target.value })} />
      </td>
      <td>
        <input value={(settings.people[p.id]?.aliases ?? []).join(', ')} placeholder="e.g. Ced, CJ"
          onChange={(e) => updatePerson(p, { aliases: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
      </td>
      <td>{remove && <button className="icon" onClick={remove}>×</button>}</td>
    </tr>
  );

  return (
    <div>
      <div className="alert info">
        <strong>Auto-fill from WhenToWork:</strong> export a schedule from WhenToWork as CSV and load it here. It fills in
        exact WhenToWork names (by first name), adds anyone who worked an Official/Ref position to the officials roster,
        and remembers your position names.{' '}
        <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && importW2W(e.target.files[0])} />
        {report.length > 0 && <ul>{report.map((r) => <li key={r}>{r}</li>)}</ul>}
      </div>

      <h3>Supervisors {draft ? '(from the draft sheet)' : ''}</h3>
      <table className="roster-table">
        <thead><tr><th>Name</th><th></th><th>WhenToWork name</th><th>Nicknames</th><th></th></tr></thead>
        <tbody>{(draft?.roster ?? []).map((p) => row(p, p.group === 'extra' ? () => removeSup(p) : undefined))}</tbody>
      </table>
      {draft && (
        <form className="inline" onSubmit={(e) => { e.preventDefault(); addSup(newSup); setNewSup(''); }}>
          <input value={newSup} onChange={(e) => setNewSup(e.target.value)} placeholder="Add a sup not on the sheet" />
          <button>Add</button>
        </form>
      )}
      <small className="muted">
        Sups added here are kept for every week's draft (until the director's sheet lists them), and the Completed Excel
        adds them to the bottom of the Picking Order list in yellow.
      </small>

      <h3>Officials</h3>
      <table className="roster-table">
        <thead><tr><th>Name</th><th></th><th>WhenToWork name</th><th>Nicknames</th><th></th></tr></thead>
        <tbody>
          {officialPeople(settings).map((p, i) =>
            row(p, () => onSettings({ ...settings, officialsRoster: settings.officialsRoster.filter((_, j) => j !== i) })),
          )}
        </tbody>
      </table>
      <form className="inline" onSubmit={(e) => {
        e.preventDefault();
        const n = newOfficial.trim();
        if (n && !settings.officialsRoster.some((x) => x.toLowerCase() === n.toLowerCase()))
          onSettings({ ...settings, officialsRoster: [...settings.officialsRoster, n] });
        setNewOfficial('');
      }}>
        <input value={newOfficial} onChange={(e) => setNewOfficial(e.target.value)} placeholder="Add an official (first name)" />
        <button>Add</button>
      </form>
    </div>
  );
}

/**
 * The sport registry: one row per sport/format. A shift uses the row picked in its ✎ editor, else the
 * first row (top to bottom) whose label or alias equals its sport text (case and extra spaces ignored).
 */
function Sports({ settings, set }: { settings: Settings; set: (p: Partial<Settings>) => void }) {
  const { sports, positions, officials } = settings;
  const lastLabel = useRef<HTMLInputElement>(null);
  const [focusNew, setFocusNew] = useState(false);
  useEffect(() => {
    if (focusNew) { lastLabel.current?.focus(); setFocusNew(false); }
  }, [focusNew]);

  const setRow = (i: number, patch: Partial<SportRule>) => set({ sports: sports.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const move = (i: number, d: -1 | 1) => {
    if (i + d < 0 || i + d >= sports.length) return;
    const next = [...sports];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set({ sports: next });
  };
  const addRow = () => {
    // Several blank rows are allowed; the new one gets focus so it's obvious where it went.
    set({ sports: [...sports, { id: newSportId('sport', sports), label: '', aliases: [], supPosition: '', officialPosition: '', refs: officials.defaultCount }] });
    setFocusNew(true);
  };
  const known = knownPositionList(settings);
  const ok = new Set(known);
  const posClass = (p: string) => (p.trim() && !ok.has(p.trim()) ? 'missing' : '');
  const dups = duplicateSportNames(sports);

  return (
    <div className="form">
      <datalist id="known-positions">{known.map((p) => <option key={p} value={p} />)}</datalist>
      <p className="muted">
        One row per sport <em>and format</em> (Indoor and Outdoor Soccer are separate rows, so are 4on4 and 7on7 Flag Football).
        A shift uses the row picked in its ✎ editor; otherwise the first row whose label or alias equals its sport text
        exactly (upper/lower case and extra spaces ignored, so "SOC" does not match "IN SOC").
        Positions must match WhenToWork exactly: names not in{' '}
        {settings.knownPositions.length ? 'the built-in WhenToWork list or your loaded WhenToWork files' : 'the built-in WhenToWork list'} are outlined orange.
        A blank position uses the default below.
      </p>
      {dups.length > 0 && (
        <div className="alert">Used by more than one row (the upper row wins): {dups.join(', ')}</div>
      )}
      <table className="kv sports">
        <thead>
          <tr><th>Label</th><th>Aliases (comma-separated)</th><th>Supervisor position</th><th>Official position</th><th title="Officials needed for each game being played at once">Refs per game</th><th title="For slots built from Fusion Play games: refs start this many minutes before their first game, never before the sups. Blank = same time as the sups.">Refs start (min before 1st game)</th><th></th></tr>
        </thead>
        <tbody>
          {sports.map((r, i) => (
            <tr key={r.id}>
              <td><input ref={i === sports.length - 1 ? lastLabel : undefined} value={r.label} placeholder="e.g. OUT SOC" onChange={(e) => setRow(i, { label: e.target.value })} /></td>
              <td><AliasInput value={r.aliases} onChange={(aliases) => setRow(i, { aliases })} /></td>
              <td><input list="known-positions" className={posClass(r.supPosition)} value={r.supPosition} placeholder={positions.sup} onChange={(e) => setRow(i, { supPosition: e.target.value })} /></td>
              <td><input list="known-positions" className={posClass(r.officialPosition)} value={r.officialPosition} placeholder={positions.official} onChange={(e) => setRow(i, { officialPosition: e.target.value })} /></td>
              <td><input type="number" min={0} className="num-input" value={r.refs} onChange={(e) => setRow(i, { refs: Math.max(0, Number(e.target.value) || 0) })} /></td>
              <td>
                <input type="number" min={0} className="num-input" value={r.refLead ?? ''} placeholder="with sups"
                  onChange={(e) => setRow(i, { refLead: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })} />
              </td>
              <td className="nowrap">
                <button className="icon" title="Move up (higher rows win)" onClick={() => move(i, -1)}>↑</button>
                <button className="icon" title="Move down" onClick={() => move(i, 1)}>↓</button>
                <button className="icon" title="Delete row" onClick={() => set({ sports: sports.filter((_, j) => j !== i) })}>×</button>
              </td>
            </tr>
          ))}
          <tr><td colSpan={6}><button className="link" onClick={addRow}>+ add sport</button></td></tr>
        </tbody>
      </table>

      <h3>Building sup shifts from Fusion Play games</h3>
      <p className="muted">
        Used by <strong>Start from Fusion Play games</strong>. Each night, a sport's shift starts <strong>Arrive</strong> minutes
        before the first game and ends <strong>Stay</strong> minutes after the last game starts.
        <strong> Split:</strong> if that shift would be longer than this many hours, it becomes two shifts back to back. The games
        are shared between them, and the second sup arrives 15 minutes before their own first game. Example: BB with split 4 and
        games 6:00–10:00 → 5:30–8:00 and 7:45–11:00.
        Grey text in an empty box is the value used when you leave it blank (arrive {DEFAULT_SUP_LEAD}, stay {DEFAULT_SUP_STAY},
        1 sup, never split).
      </p>
      <table className="kv sports">
        <thead>
          <tr><th>Sport</th><th>Building</th><th title="Sup shifts (rows) per time block">Sups at once</th><th>Arrive (min before 1st game)</th><th>Stay (min after last game starts)</th><th title="Blank = never split">Split into 2 shifts if longer than (hours)</th></tr>
        </thead>
        <tbody>
          {sports.map((r, i) => {
            const num = (k: 'supCount' | 'supLead' | 'supStay' | 'splitOver', placeholder: string) => (
              <input type="number" min={0} step={k === 'splitOver' ? 0.5 : 1} className="num-input" value={r[k] ?? ''} placeholder={placeholder}
                onChange={(e) => setRow(i, { [k]: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })} />
            );
            return (
              <tr key={r.id}>
                <td>{r.label || <span className="muted">(no label)</span>}</td>
                <td><input value={r.facility ?? ''} placeholder="(blank)" onChange={(e) => setRow(i, { facility: e.target.value })} /></td>
                <td>{num('supCount', '1')}</td>
                <td>{num('supLead', String(DEFAULT_SUP_LEAD))}</td>
                <td>{num('supStay', String(DEFAULT_SUP_STAY))}</td>
                <td>{num('splitOver', 'never')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3>Sports not in the table</h3>
      <label>Supervisor position
        <input list="known-positions" className={posClass(positions.sup)} value={positions.sup} onChange={(e) => set({ positions: { ...positions, sup: e.target.value } })} />
      </label>
      <label>Official position
        <input list="known-positions" className={posClass(positions.official)} value={positions.official} onChange={(e) => set({ positions: { ...positions, official: e.target.value } })} />
      </label>
      <label>Officials per game (sports with no row)
        <input type="number" min={0} value={officials.defaultCount} onChange={(e) => set({ officials: { ...officials, defaultCount: Math.max(0, Number(e.target.value) || 0) } })} />
      </label>

      <h3>Open shifts</h3>
      <label className="check">
        <input type="checkbox" checked={officials.exportOpenSlots} onChange={(e) => set({ officials: { ...officials, exportOpenSlots: e.target.checked } })} /> Export empty official boxes as open shifts
      </label>
      <label>Employee value for open shifts (blank = unassigned)
        <input value={officials.openEmployee} onChange={(e) => set({ officials: { ...officials, openEmployee: e.target.value } })} />
      </label>
    </div>
  );
}

/** Comma-separated list input. Keeps your raw typing (so a trailing comma doesn't vanish) and saves the list. */
function AliasInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => {
    const parsed = (t: string) => t.split(',').map((x) => x.trim()).filter(Boolean).join('|');
    if (parsed(text) !== value.join('|')) setText(value.join(', '));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input value={text} placeholder="e.g. Indoor Soccer" onChange={(e) => {
      setText(e.target.value);
      onChange(e.target.value.split(',').map((x) => x.trim()).filter(Boolean));
    }} />
  );
}

function Columns({ settings, set }: { settings: Settings; set: (p: Partial<Settings>) => void }) {
  const { w2w } = settings;
  const cols = w2w.columns;
  const setCols = (c: W2WColumn[]) => set({ w2w: { ...w2w, columns: c } });
  const move = (i: number, d: -1 | 1) => {
    const c = [...cols];
    if (i + d < 0 || i + d >= c.length) return;
    [c[i], c[i + d]] = [c[i + d], c[i]];
    setCols(c);
  };
  return (
    <div className="form">
      <table className="kv">
        <thead><tr><th>Header (exact text)</th><th>Value</th><th></th></tr></thead>
        <tbody>
          {cols.map((c, i) => (
            <tr key={i}>
              <td><input value={c.header} onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, header: e.target.value } : x)))} /></td>
              <td>
                <select value={c.field} onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, field: e.target.value as W2WField } : x)))}>
                  {FIELDS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
                {c.field === 'text' && (
                  <input value={c.value ?? ''} placeholder="fixed value" onChange={(e) => setCols(cols.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                )}
              </td>
              <td className="nowrap">
                <button className="icon" onClick={() => move(i, -1)}>↑</button>
                <button className="icon" onClick={() => move(i, 1)}>↓</button>
                <button className="icon" onClick={() => setCols(cols.filter((_, j) => j !== i))}>×</button>
              </td>
            </tr>
          ))}
          <tr><td colSpan={3}><button className="link" onClick={() => setCols([...cols, { header: 'new column', field: 'text', value: '' }])}>+ add column</button></td></tr>
        </tbody>
      </table>
      <label>Date format <small>YYYY, MM, M, DD, D</small>
        <input value={w2w.dateFormat} onChange={(e) => set({ w2w: { ...w2w, dateFormat: e.target.value } })} />
      </label>
      <label>Time format <small>h, hh, H, HH, mm, A (AM/PM), a (am/pm)</small>
        <input value={w2w.timeFormat} onChange={(e) => set({ w2w: { ...w2w, timeFormat: e.target.value } })} />
      </label>
      <label>Supervisor shift description <small>{'{facility} {number} {sport} {sportCode} {day}'}</small>
        <input value={w2w.supDescription} onChange={(e) => set({ w2w: { ...w2w, supDescription: e.target.value } })} />
      </label>
      <label>Official shift description
        <input value={w2w.officialDescription} onChange={(e) => set({ w2w: { ...w2w, officialDescription: e.target.value } })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={w2w.quoteAll} onChange={(e) => set({ w2w: { ...w2w, quoteAll: e.target.checked } })} /> Wrap every value in double quotes
      </label>
    </div>
  );
}

function ConfigFile({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [msg, setMsg] = useState('');
  return (
    <div className="form">
      <p>All settings (CSV columns, formats, positions, roster names) can be saved as a <code>config.json</code> file, for example to share with whoever runs next semester's draft.</p>
      <div className="modal-actions left">
        <button onClick={() => download('config.json', JSON.stringify(settings, null, 2), 'application/json')}>Download config.json</button>
        <label className="button">
          Load config.json
          <input type="file" accept=".json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              onSettings(withDefaults(JSON.parse(await f.text())));
              setMsg('Loaded ✓');
            } catch {
              setMsg("That file isn't valid JSON.");
            }
          }} />
        </label>
        <button className="danger" onClick={() => confirm('Reset all settings (including WhenToWork names) to the defaults?') && onSettings(structuredClone(DEFAULT_SETTINGS))}>
          Reset to defaults
        </button>
      </div>
      {msg && <p>{msg}</p>}
    </div>
  );
}
