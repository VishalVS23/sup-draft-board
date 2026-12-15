// "Paste order": replace the picking order with Matt's list for this week (one undo step).
import { useState } from 'react';

interface Props {
  /** The current order, one name per line. */
  initial: string;
  /** Apply the pasted order. Returns notes to show (e.g. names never seen before). */
  onSave: (text: string) => string[];
  onClose: () => void;
}

export function PickingOrderModal({ initial, onSave, onClose }: Props) {
  const [text, setText] = useState(initial);
  const [report, setReport] = useState<string[] | null>(null);

  const save = () => {
    const notes = onSave(text);
    if (notes.length) setReport(notes);
    else onClose();
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Picking order</h2>
        {report ? (
          <>
            <p>Picking order updated ✓ (Ctrl+Z undoes it)</p>
            <ul className="notes">{report.map((r) => <li key={r}>{r}</li>)}</ul>
            <div className="modal-actions"><button className="primary" onClick={onClose}>Done</button></div>
          </>
        ) : (
          <>
            <p className="muted">
              Paste this week's order from Matt: one name per line, first pick at the top. Numbers like "1." are removed.
              A line "New Kids" starts the new-staff group. Names already typed in shifts stay where they are, and the
              Completed Excel writes the list in this order.
            </p>
            <textarea rows={16} value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%' }} autoFocus />
            <div className="modal-actions">
              <button onClick={onClose}>Cancel</button>
              <button className="primary" onClick={save}>Use this order</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
