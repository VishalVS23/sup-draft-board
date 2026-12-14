// Export: (1) completed Excel, (2) WhenToWork CSV (sups + officials), (3) who-works-when summary.
import { useMemo, useState } from 'react';
import type { Draft, Settings } from '../types';
import { buildW2WRows, effectiveYear, missingW2WNames, positionChecker, toCSV, unknownPositions } from '../lib/w2w';
import { titleEnd, weekCount } from '../lib/weeks';
import { dateForDay, formatDate } from '../lib/time';
import { unmatchedSports } from '../lib/sports';
import { completedFileName, exportCompletedWorkbook } from '../lib/exportExcel';
import { whoWorksWhen } from '../lib/summary';
import { download, loadOriginal } from '../lib/storage';

interface Props {
  draft: Draft;
  settings: Settings;
  onSettings: (s: Settings) => void;
  /** Change the draft's no-games dates (Draft.skip). */
  onSkip: (value: string) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const baseName = (f: string) => f.replace(/\.xlsx$/i, '');

export function ExportModal({ draft, settings, onSettings, onSkip, onOpenSettings, onClose }: Props) {
  const [excelMsg, setExcelMsg] = useState<string[]>([]);
  const year = effectiveYear(settings);
  const weeks = weekCount(draft, year);
  const end = titleEnd(draft, year);
  const rows = useMemo(() => buildW2WRows(draft, settings), [draft, settings]);
  const missing = useMemo(() => missingW2WNames(draft, settings), [draft, settings]);
  const badPositions = useMemo(() => unknownPositions(rows, settings), [rows, settings]);
  const noSport = useMemo(() => unmatchedSports(draft, settings), [draft, settings]);
  const isKnown = positionChecker(settings);
  const listName = settings.knownPositions.length ? 'your WhenToWork file' : 'the built-in WhenToWork position list';
  // Rows per position, e.g. "Indoor Soccer Official: 4", to sanity-check official counts at a glance.
  const byPosition = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => m.set(r.position, (m.get(r.position) ?? 0) + 1));
    return [...m.entries()];
  }, [rows]);
  const summary = useMemo(() => whoWorksWhen(draft, settings), [draft, settings]);
  const sups = rows.filter((r) => r.role === 'Supervisor').length;
  const named = rows.filter((r) => r.role === 'Official' && r.employee !== settings.officials.openEmployee).length;
  const open = rows.length - sups - named;

  const exportExcel = async () => {
    const original = loadOriginal();
    if (!original) return setExcelMsg(['The original workbook is missing. Import the file again.']);
    try {
      const { buffer, warnings } = await exportCompletedWorkbook(original, draft, settings);
      download(completedFileName(draft.fileName), buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      setExcelMsg(['Downloaded ✓', ...warnings]);
    } catch (e) {
      setExcelMsg([`Export failed: ${(e as Error).message}`]);
    }
  };

  const exportCSV = () => {
    const problems = [
      missing.length && `These names have no WhenToWork match and will be exported as typed:\n  ${missing.join(', ')}`,
      badPositions.length && `These positions aren't in ${listName}:\n  ${badPositions.join(', ')}`,
      noSport.length && `These sports aren't in Settings → Sports & positions (default positions used):\n  ${noSport.join(', ')}`,
    ].filter(Boolean);
    if (problems.length && !confirm(`${problems.join('\n\n')}\n\nExport anyway?`)) return;
    download(`${baseName(draft.fileName)} - WhenToWork.csv`, toCSV(rows, settings), 'text/csv');
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Export</h2>

        <section className="export-sec">
          <h3>1. Completed Excel sheet</h3>
          <p className="muted">Fills the Sup column ("Name" or "Name/Name"), marks "p" for everyone picked, and highlights changes yellow.</p>
          <button className="primary" onClick={exportExcel}>Download "{completedFileName(draft.fileName)}"</button>
          {excelMsg.map((m) => <p key={m}>{m}</p>)}
        </section>

        <section className="export-sec">
          <h3>2. WhenToWork import (CSV)</h3>
          {weeks > 1 && draft.start && end && (
            <div className="alert info">
              This draft covers <strong>{weeks} weeks</strong> ({formatDate(dateForDay(draft.start, draft.start.dayIndex, year), 'ddd M/D')} to{' '}
              {formatDate(end, 'ddd M/D')}), so every pick repeats each week. A sport like "Cornhole (Only 12/4)" only gets the date it names.
              <div className="skip-row">
                <label htmlFor="skip-dates">No games on (skipped):</label>{' '}
                <input
                  id="skip-dates"
                  type="text"
                  value={draft.skip ?? ''}
                  placeholder="e.g. 11/23 - 11/29, 12/1"
                  onChange={(e) => onSkip(e.target.value)}
                  style={{ width: '22em' }}
                />
              </div>
            </div>
          )}
          <p>
            {rows.length} rows: {sups} supervisor, {named} official, {open} open official shift{open === 1 ? '' : 's'}.{' '}
            <label>
              <input
                type="checkbox"
                checked={settings.officials.exportOpenSlots}
                onChange={(e) => onSettings({ ...settings, officials: { ...settings.officials, exportOpenSlots: e.target.checked } })}
              />{' '}
              include empty official boxes as open shifts
            </label>
          </p>
          {missing.length > 0 && (
            <div className="alert">
              <strong>No WhenToWork name for:</strong> {missing.join(', ')}{' '}
              <button className="link" onClick={onOpenSettings}>Fix in Settings → Roster</button>
            </div>
          )}
          {badPositions.length > 0 && (
            <div className="alert">
              <strong>Positions not in {listName}</strong> (rows highlighted below): {badPositions.join(', ')}{' '}
              <button className="link" onClick={onOpenSettings}>Fix in Settings → Sports &amp; positions</button>
            </div>
          )}
          {noSport.length > 0 && (
            <div className="alert">
              <strong>Sports with no row in Settings → Sports &amp; positions</strong> (default positions and official count used):{' '}
              {noSport.join(', ')}{' '}
              <button className="link" onClick={onOpenSettings}>Add them</button>{' '}
              or pick a sport in the shift's ✎ editor.
            </div>
          )}
          {missing.length + badPositions.length + noSport.length === 0 && rows.length > 0 && (
            <div className="alert info">✓ Every name and position checks out.</div>
          )}
          <p className="muted">
            Rows by position: {byPosition.map(([p, n]) => `${p || '(blank)'} × ${n}`).join(' · ') || 'none'}
          </p>
          <div className="preview-wrap">
            <table className="preview-table">
              <thead><tr>{settings.w2w.columns.map((c, i) => <th key={i}>{c.header}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const bad = !isKnown(r.position);
                  return (
                    <tr key={i} className={bad ? 'flag' : ''}>
                      {settings.w2w.columns.map((c, j) => (
                        <td key={j} className={c.field === 'position' && bad ? 'bad-pos' : ''} title={c.field === 'position' && bad ? `Not in ${listName}` : undefined}>
                          {c.field === 'text' ? c.value ?? '' : r[c.field] || (c.field === 'employee' && r.role === 'Official' ? '(open)' : '')}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="modal-actions left">
            <button className="primary" onClick={exportCSV}>Download WhenToWork CSV</button>
          </div>
        </section>

        <section className="export-sec">
          <h3>3. Who works when</h3>
          <textarea readOnly value={summary} rows={10} />
          <div className="modal-actions left">
            <button onClick={() => navigator.clipboard.writeText(summary)}>Copy</button>
            <button onClick={() => download(`${baseName(draft.fileName)} - Who works when.txt`, summary, 'text/plain')}>Download .txt</button>
          </div>
        </section>

        <div className="modal-actions">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
