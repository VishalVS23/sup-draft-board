// "Start from Fusion Play games": choose the week's Fusion Play export and (optionally) paste the picking
// order. The app builds the sup shifts + open ref shifts from the games (see skeleton.ts), then shows the
// usual "Check the import" screen.
import { useState } from 'react';

interface Props {
  /** Picking order to start the box with (the current draft's, else the last one used), one per line. */
  defaultOrder: string;
  /** Build the week. Resolves to an error message, or null when it worked. */
  onBuild: (file: File, orderText: string) => Promise<string | null>;
  onCancel: () => void;
}

export function FusionStartModal({ defaultOrder, onBuild, onCancel }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [order, setOrder] = useState(defaultOrder);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const build = async () => {
    if (!file) return;
    setBusy(true);
    setError((await onBuild(file, order)) ?? '');
    setBusy(false);
  };

  return (
    <div className="modal-bg">
      <div className="modal">
        <h2>Start from Fusion Play games</h2>
        <p>
          Export the week's games from Fusion Play (<strong>Game Reports</strong>, as CSV) and choose the file. The app builds
          the sup shifts from the game times (rules in Settings → Sports &amp; positions) and the open ref shifts, as an
          Excel sheet in the director's layout that you can send Matt.
        </p>
        <div className="modal-actions left">
          <label className="button primary">
            {file ? 'Choose a different file…' : 'Choose Fusion Play file…'}
            <input type="file" accept=".csv,.xlsx" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) { setFile(f); setError(''); }
            }} />
          </label>
          {file && <span><strong>{file.name}</strong></span>}
        </div>

        <h3>Picking order</h3>
        <p className="muted">
          One name per line, first pick at the top (numbers like "1." are fine). Names you've used before keep their
          WhenToWork names. Don't have Matt's order yet? Leave last week's here and use <strong>Paste order</strong> next
          to the picking order later.
        </p>
        <textarea rows={10} value={order} onChange={(e) => setOrder(e.target.value)} placeholder={'Cedrick\nMaya Lopez\nJordan'} style={{ width: '100%' }} />

        {error && <div className="alert">{error}</div>}
        <div className="modal-actions">
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={!file || busy} onClick={build}>{busy ? 'Building…' : 'Build the week'}</button>
        </div>
      </div>
    </div>
  );
}
