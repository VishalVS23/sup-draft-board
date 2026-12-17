// Export: (1) completed Excel, (2) WhenToWork CSV (sups + officials), (3) who-works-when summary.
import { useMemo, useState } from 'react';
import type { Draft, Settings } from '../types';
import {
  buildW2WRows, draftWeeks, effectiveYear, missingW2WNames, namesNotInW2W, positionChecker, rosterNotInW2W, toCSV, unknownPositions,
} from '../lib/w2w';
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
  // `doubles` = back-to-back doubles whose later shift starts when the first ends in the CSV (see adjustDoubles).
  const { rows, doubles } = useMemo(() => {
    const notes: string[] = [];
    return { rows: buildW2WRows(draft, settings, undefined, notes), doubles: notes };
  }, [draft, settings]);
  const missing = useMemo(() => missingW2WNames(draft, settings), [draft, settings]);
  const badPositions = useMemo(() => unknownPositions(rows, settings), [rows, settings]);
  const noSport = useMemo(() => unmatchedSports(draft, settings), [draft, settings]);
  // Names WhenToWork won't recognize: their shifts would import as Unassigned (looks like an open shift).
  const notInW2W = useMemo(() => namesNotInW2W(rows, settings), [rows, settings]);
  const rosterMissing = useMemo(() => rosterNotInW2W(draft, settings), [draft, settings]);
  const haveW2WList = (settings.w2wEmployees ?? []).length > 0;
  // One CSV per week: WhenToWork's upload only fills the week you're looking at and skips the rest.
  const weekFiles = useMemo(
    () => draftWeeks(draft, settings).map((w) => ({ ...w, rows: buildW2WRows(draft, settings, w) })),
    [draft, settings],
  );
  const isKnown = positionChecker(settings);
  const listName = settings.knownPositions.length ? 'WhenToWork (built-in list + your WhenToWork files)' : 'the built-in WhenToWork position list';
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

  /** The sheet as opened (or as built from Fusion Play), with no picks. */
  const exportBlank = () => {
    const original = loadOriginal();
    if (!original) return setExcelMsg(['The original workbook is missing. Import the file again.']);
    download(draft.fileName, original, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };

  const exportCSV = (week?: (typeof weekFiles)[number]) => {
    const problems = [
      notInW2W.length && `WhenToWork won't recognize these names, so their shifts will import as UNASSIGNED (they look like open shifts):\n  ${notInW2W.join(', ')}`,
      missing.length && `These names have no WhenToWork match and will be exported as typed:\n  ${missing.join(', ')}`,
      badPositions.length && `These positions aren't in ${listName}:\n  ${badPositions.join(', ')}`,
      noSport.length && `These sports aren't in Settings → Sports & positions (default positions used):\n  ${noSport.join(', ')}`,
    ].filter(Boolean);
    if (problems.length && !confirm(`${problems.join('\n\n')}\n\nExport anyway?`)) return;
    if (!week) return download(`${baseName(draft.fileName)} - WhenToWork.csv`, toCSV(rows, settings), 'text/csv');
    download(`${baseName(draft.fileName)} - WhenToWork - week of ${formatDate(week.from, 'M-D')}.csv`, toCSV(week.rows, settings), 'text/csv');
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Export</h2>

        <section className="export-sec">
          <h3>1. Completed Excel sheet</h3>
          <p className="muted">Fills the Sup column ("Name" or "Name/Name"), marks "p" for everyone picked, and highlights changes yellow.</p>
          <button className="primary" onClick={exportExcel}>Download "{completedFileName(draft.fileName)}"</button>{' '}
          <button onClick={exportBlank} title="The sheet as it was opened or built from Fusion Play, with no picks: the one to send Matt before the draft">
            Download blank sheet
          </button>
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
          {notInW2W.length > 0 && (
            <div className="alert danger">
              <strong>WhenToWork won't recognize:</strong> {notInW2W.join(', ')}. Their shifts would import as <strong>Unassigned</strong>,
              which looks just like an open shift. Fix their WhenToWork names first.{' '}
              <button className="link" onClick={onOpenSettings}>Settings → Roster &amp; names</button>
            </div>
          )}
          {!haveW2WList && (
            <div className="alert">
              <strong>Spelling not checked:</strong> the app doesn't have WhenToWork's employee list in this browser yet, so a
              misspelled name (which WhenToWork would import as Unassigned) gets no warning. Load any WhenToWork schedule export once in{' '}
              <button className="link" onClick={onOpenSettings}>Settings → Roster &amp; names</button>; the app remembers the list.
            </div>
          )}
          {doubles.length > 0 && (
            <div className="alert info">
              <strong>Doubles adjusted</strong> (WhenToWork won't accept overlapping shifts for one person, so the later shift
              starts when the first ends; the draft and Excel keep the real times):
              <ul className="notes">{doubles.map((d) => <li key={d}>{d}</li>)}</ul>
            </div>
          )}
          {rosterMissing.length > 0 && (
            <div className="alert info">
              {rosterMissing.length} of {draft.roster.length} sups on the roster have no WhenToWork match yet (only a problem if they pick a
              shift): {rosterMissing.join(', ')}.{' '}
              <button className="link" onClick={onOpenSettings}>Fix in Settings → Roster</button>
            </div>
          )}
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
          {haveW2WList && notInW2W.length + missing.length + badPositions.length + noSport.length === 0 && rows.length > 0 && (
            <div className="alert info">✓ Every picked name is a WhenToWork employee and every position checks out.</div>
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
                          {c.field === 'text' ? c.value ?? '' : r[c.field] || (c.field === 'employee' && r.role === 'Official' ? '(open: left blank in the file)' : '')}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {weekFiles.length > 1 ? (
            <>
              <p>
                <strong>One file per week:</strong> WhenToWork's upload only fills the week you're looking at and skips every other
                row. Go to each week in WhenToWork and upload that week's file.
              </p>
              <div className="modal-actions left">
                {weekFiles.map((w) => (
                  <button key={w.from.getTime()} className="primary" disabled={!w.rows.length} onClick={() => exportCSV(w)}>
                    Week of {formatDate(w.from, 'M/D')} ({w.rows.length} rows)
                  </button>
                ))}
                <button onClick={() => exportCSV()} title="Every week in one file (WhenToWork would only take the week on screen)">All weeks in one file</button>
              </div>
            </>
          ) : (
            <div className="modal-actions left">
              <button className="primary" onClick={() => exportCSV()}>Download WhenToWork CSV</button>
            </div>
          )}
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
