// Settings: draft options, roster → WhenToWork names, officials & positions, CSV columns, config file.
import { useState } from 'react';
import type { Draft, Person, Settings, W2WColumn, W2WField } from '../types';
import type { Action } from '../lib/reducer';
import { fullNameFor } from '../lib/roster';
import { officialPeople } from '../lib/draft';
import { DEFAULT_SETTINGS, download, withDefaults } from '../lib/storage';
import { applyW2WExport, readW2WExport } from '../lib/w2wImport';
import { groupLabel } from './inputs';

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
  const set = (patch: Partial<Settings>) => onSettings({ ...settings, ...patch });
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide settings" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>
        <nav className="tabs small">
          {(['general', 'roster', 'positions', 'columns', 'config'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {{ general: 'General', roster: 'Roster & names', positions: 'Officials & positions', columns: 'CSV columns', config: 'Config file' }[t]}
            </button>
          ))}
        </nav>
        {tab === 'general' && <General {...{ draft, settings, set, dispatch }} />}
        {tab === 'roster' && <Roster {...{ draft, settings, onSettings, dispatch }} />}
        {tab === 'positions' && <Positions {...{ settings, set }} />}
        {tab === 'columns' && <Columns {...{ settings, set }} />}
        {tab === 'config' && <ConfigFile {...{ settings, onSettings }} />}
        <div className="modal-actions">
          <button className="primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

function General({ draft, settings, set, dispatch }: { draft: Draft | null; settings: Settings; set: (p: Partial<Settings>) => void; dispatch: (a: Action) => void }) {
  return (
    <div className="form">
      <label>
        Supervisors per shift
        <span className="seg">
          {([1, 2] as const).map((n) => (
            <button key={n} disabled={!draft} className={draft?.supsPerShift === n ? 'active' : ''} onClick={() => dispatch({ type: 'setMode', supsPerShift: n })}>
              {n}
            </button>
          ))}
        </span>
        <small>1 = one box per shift (any roster name, "+ add 2nd person" for extras). 2 = "Returner" + "New kid" boxes. Saved with this draft.</small>
      </label>
      <label>
        Year for dates
        <input type="number" value={settings.year ?? new Date().getFullYear()} onChange={(e) => set({ year: Number(e.target.value) || null })} />
      </label>
      <label>
        <span><input type="checkbox" checked={settings.assumePM} onChange={(e) => set({ assumePM: e.target.checked })} /> Times without AM/PM are PM</span>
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
      <td className="muted">{groupLabel(p.group)}</td>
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
        <tbody>{(draft?.roster ?? []).map((p) => row(p))}</tbody>
      </table>
      {draft && (
        <form className="inline" onSubmit={(e) => { e.preventDefault(); dispatch({ type: 'addPerson', name: newSup }); setNewSup(''); }}>
          <input value={newSup} onChange={(e) => setNewSup(e.target.value)} placeholder="Add a sup not on the sheet" />
          <button>Add</button>
        </form>
      )}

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

/** Editor for a { key: value } table (sport → position, sport → count...). */
function KeyValue<V extends string | number>({ value, onChange, keyLabel, valueLabel, numeric, listId }: {
  value: Record<string, V>; onChange: (v: Record<string, V>) => void; keyLabel: string; valueLabel: string; numeric?: boolean; listId?: string;
}) {
  const entries = Object.entries(value);
  const rebuild = (list: [string, V][]) => onChange(Object.fromEntries(list) as Record<string, V>);
  return (
    <table className="kv">
      <thead><tr><th>{keyLabel}</th><th>{valueLabel}</th><th></th></tr></thead>
      <tbody>
        {entries.map(([k, v], i) => (
          <tr key={i}>
            <td><input value={k} onChange={(e) => rebuild(entries.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} /></td>
            <td>
              <input type={numeric ? 'number' : 'text'} value={v} list={listId}
                onChange={(e) => rebuild(entries.map((x, j) => (j === i ? [x[0], (numeric ? Number(e.target.value) : e.target.value) as V] : x)))} />
            </td>
            <td><button className="icon" onClick={() => rebuild(entries.filter((_, j) => j !== i))}>×</button></td>
          </tr>
        ))}
        <tr><td colSpan={3}><button className="link" onClick={() => rebuild([...entries, ['', (numeric ? 0 : '') as V]])}>+ add row</button></td></tr>
      </tbody>
    </table>
  );
}

function Positions({ settings, set }: { settings: Settings; set: (p: Partial<Settings>) => void }) {
  const { positions, officials } = settings;
  return (
    <div className="form">
      <datalist id="known-positions">{settings.knownPositions.map((p) => <option key={p} value={p} />)}</datalist>
      <p className="muted">
        Position names must match WhenToWork exactly.{' '}
        {settings.knownPositions.length ? `Known from your WhenToWork file: ${settings.knownPositions.join(', ')}` : 'Load a WhenToWork CSV (Roster tab) to check spelling.'}
        {' '}Defaults may use {'{sport}'} or {'{sportCode}'}.
      </p>
      <label>Supervisor position (default)
        <input list="known-positions" value={positions.sup.default} onChange={(e) => set({ positions: { ...positions, sup: { ...positions.sup, default: e.target.value } } })} />
      </label>
      <KeyValue keyLabel="Sport" valueLabel="Supervisor position" listId="known-positions" value={positions.sup.bySport}
        onChange={(v) => set({ positions: { ...positions, sup: { ...positions.sup, bySport: v } } })} />
      <label>Official position (default)
        <input list="known-positions" value={positions.official.default} onChange={(e) => set({ positions: { ...positions, official: { ...positions.official, default: e.target.value } } })} />
      </label>
      <KeyValue keyLabel="Sport" valueLabel="Official position" listId="known-positions" value={positions.official.bySport}
        onChange={(v) => set({ positions: { ...positions, official: { ...positions.official, bySport: v } } })} />
      <h3>Sport codes (for {'{sportCode}'})</h3>
      <KeyValue keyLabel="Sport" valueLabel="Code" value={settings.sportCodes} onChange={(v) => set({ sportCodes: v })} />
      <h3>Officials needed per game slot</h3>
      <KeyValue numeric keyLabel="Sport (contains)" valueLabel="Officials" value={officials.countBySport}
        onChange={(v) => set({ officials: { ...officials, countBySport: v } })} />
      <label>Any other sport
        <input type="number" value={officials.defaultCount} onChange={(e) => set({ officials: { ...officials, defaultCount: Number(e.target.value) } })} />
      </label>
      <label>
        <span><input type="checkbox" checked={officials.exportOpenSlots} onChange={(e) => set({ officials: { ...officials, exportOpenSlots: e.target.checked } })} /> Export empty official boxes as open shifts</span>
      </label>
      <label>Employee value for open shifts (blank = unassigned)
        <input value={officials.openEmployee} onChange={(e) => set({ officials: { ...officials, openEmployee: e.target.value } })} />
      </label>
    </div>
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
      <label>
        <span><input type="checkbox" checked={w2w.quoteAll} onChange={(e) => set({ w2w: { ...w2w, quoteAll: e.target.checked } })} /> Wrap every value in double quotes</span>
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
