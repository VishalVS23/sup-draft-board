// Export: (1) completed Excel, (2) WhenToWork CSV (sups + officials), (3) who-works-when summary.
import { useMemo, useState } from 'react';
import type { Draft, Settings } from '../types';
import { buildW2WRows, missingW2WNames, toCSV, unknownPositions } from '../lib/w2w';
import { completedFileName, exportCompletedWorkbook } from '../lib/exportExcel';
import { whoWorksWhen } from '../lib/summary';
import { download, loadOriginal } from '../lib/storage';

interface Props {
  draft: Draft;
  settings: Settings;
  onSettings: (s: Settings) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const baseName = (f: string) => f.replace(/\.xlsx$/i, '');

export function ExportModal({ draft, settings, onSettings, onOpenSettings, onClose }: Props) {
  const [excelMsg, setExcelMsg] = useState<string[]>([]);
  const rows = useMemo(() => buildW2WRows(draft, settings), [draft, settings]);
  const missing = useMemo(() => missingW2WNames(draft, settings), [draft, settings]);
  const badPositions = useMemo(() => unknownPositions(rows, settings), [rows, settings]);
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
      badPositions.length && `These positions weren't in your WhenToWork file:\n  ${badPositions.join(', ')}`,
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
              <strong>Positions not found in your WhenToWork file:</strong> {badPositions.join(', ')}{' '}
              <button className="link" onClick={onOpenSettings}>Fix in Settings → Positions</button>
            </div>
          )}
          <button className="primary" onClick={exportCSV}>Download WhenToWork CSV</button>
          <details>
            <summary>Preview first rows</summary>
            <pre className="csv">{toCSV(rows.slice(0, 15), settings)}</pre>
          </details>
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
