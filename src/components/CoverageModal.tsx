// Coverage check window: load a Fusion Play game schedule and see which games have no sup or refs,
// and which sup shifts have no games. Read-only: nothing in the draft is changed.
// The loaded file is kept by App (not saved), so closing and reopening this window keeps it,
// and the lists update live as you edit the draft.
import { useMemo, useState } from 'react';
import type { Draft, Settings } from '../types';
import { checkCoverage, gameWhen, readSchedule, readScheduleFile, type Game } from '../lib/coverage';
import { effectiveYear } from '../lib/w2w';
import { formatTime, parseTimeRange } from '../lib/time';

/** The schedule file as plain rows of text, plus its name. */
export interface LoadedSchedule {
  fileName: string;
  rows: string[][];
}

interface Props {
  draft: Draft;
  settings: Settings;
  loaded: LoadedSchedule | null;
  onLoaded: (s: LoadedSchedule | null) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export function CoverageModal({ draft, settings, loaded, onLoaded, onOpenSettings, onClose }: Props) {
  const [loadError, setLoadError] = useState('');
  const year = effectiveYear(settings);

  // Read the games, then compare. Either step can fail with a message for the user.
  const { schedule, result, error } = useMemo(() => {
    if (!loaded) return { schedule: null, result: null, error: '' };
    try {
      const schedule = readSchedule(loaded.rows, year, settings.assumePM);
      return { schedule, result: checkCoverage(schedule, draft, settings, year), error: '' };
    } catch (e) {
      return { schedule: null, result: null, error: (e as Error).message };
    }
  }, [loaded, draft, settings, year]);

  const onFile = async (file: File) => {
    setLoadError('');
    try {
      onLoaded({ fileName: file.name, rows: await readScheduleFile(file) });
    } catch (e) {
      setLoadError(`Couldn't read that file: ${(e as Error).message}`);
    }
  };

  const problems = result
    ? result.noSup.length + result.pastShift.length + result.noOfficials.length + result.emptyShifts.length
    : 0;

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Coverage check</h2>
        <p className="muted">
          Load the week's game schedule exported from Fusion Play (.csv or .xlsx). This checks that every game has a sup
          shift (and an official slot, for sports that need refs). It only reads the file. Nothing in the draft changes.
        </p>
        <div className="modal-actions left">
          <label className="button primary">
            {loaded ? 'Load a different file…' : 'Choose schedule file…'}
            <input type="file" accept=".csv,.xlsx" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onFile(f);
            }} />
          </label>
          {loaded && <button onClick={() => onLoaded(null)}>Clear</button>}
        </div>
        {loadError && <div className="alert">{loadError}</div>}
        {error && <div className="alert" style={{ whiteSpace: 'pre-line' }}>{error}</div>}

        {schedule && result && (
          <>
            <section className="export-sec">
              <p>
                <strong>{loaded!.fileName}</strong>: {result.games.length} game{result.games.length === 1 ? '' : 's'} this week.
                {result.outsideWeek > 0 && ` ${result.outsideWeek} outside this draft's dates (ignored).`}
                {schedule.cancelled > 0 && ` ${schedule.cancelled} cancelled/postponed (ignored).`}
                {schedule.unreadable.length > 0 && ` Couldn't read rows ${schedule.unreadable.slice(0, 10).join(', ')}${schedule.unreadable.length > 10 ? '…' : ''}.`}
              </p>
              <p className="muted">Columns used: {schedule.columnsUsed.join(' · ')}</p>
              {result.games.length === 0 && (
                <div className="alert">
                  No games fall in this draft's week ({draft.title || 'no dates in the title'}). Check the year in Settings → General.
                </div>
              )}
              {result.games.length > 0 && problems === 0 && (
                <div className="alert info">✓ Every game has a sup shift and every sup shift has games.</div>
              )}
            </section>

            {result.unknownSports.length > 0 && (
              <div className="alert">
                <strong>Sports not recognized:</strong> {result.unknownSports.join(', ')}. Add the Fusion Play name as an alias in{' '}
                <button className="link" onClick={onOpenSettings}>Settings → Sports &amp; positions</button>, so its games match the right shifts.
              </div>
            )}

            <GameList title="Games with no sup shift" note="No shift of that sport on that day covers the game's start time." games={result.noSup} />
            <GameList
              title="Games that run past their sup shift"
              games={result.pastShift.map((p) => p.game)}
              extra={result.pastShift.map((p) => {
                const r = parseTimeRange(p.shift.shift.time, settings.assumePM);
                return `#${p.shift.number} ends ${r ? formatTime(r.end, 'h:mm A') : '?'}`;
              })}
            />
            {/* Before any official slots exist, every game would be listed: show one line instead. */}
            {draft.officials.length === 0 && result.noOfficials.length > 0 ? (
              <div className="alert">
                {result.noOfficials.length} game{result.noOfficials.length === 1 ? ' needs' : 's need'} refs, and there are no official slots yet.
                Make them on the Officials tab (Build from Fusion Play games), then come back to check.
              </div>
            ) : <GameList
              title="Games that need refs but have no official slot"
              note="Make the slots on the Officials tab (Build from Fusion Play games)."
              games={result.noOfficials.map((x) => x.game)}
              extra={result.noOfficials.map((x) => `${x.refs} ref${x.refs === 1 ? '' : 's'}`)}
            />}

            {result.emptyShifts.length > 0 && (
              <section className="export-sec">
                <h3>Sup shifts with no games ({result.emptyShifts.length})</h3>
                <p className="muted">Maybe the games were cancelled or moved, or the sport name doesn't match (add an alias).</p>
                <div className="preview-wrap">
                  <table className="preview-table">
                    <thead><tr><th>#</th><th>Day</th><th>Sport</th><th>Facility</th><th>Time</th></tr></thead>
                    <tbody>
                      {result.emptyShifts.map((s) => (
                        <tr key={s.shift.id}>
                          <td>{s.number}</td><td>{s.day}</td><td>{s.shift.sport}</td><td>{s.shift.facility}</td><td>{s.shift.time}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}

        <div className="modal-actions">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/** A titled table of games. Hidden when there are none. `extra` adds one more column per game. */
function GameList({ title, note, games, extra }: { title: string; note?: string; games: Game[]; extra?: string[] }) {
  if (!games.length) return null;
  return (
    <section className="export-sec">
      <h3>{title} ({games.length})</h3>
      {note && <p className="muted">{note}</p>}
      <div className="preview-wrap">
        <table className="preview-table">
          <thead><tr><th>When</th><th>Sport</th><th>Facility</th><th>Teams</th>{extra && <th />}<th>File row</th></tr></thead>
          <tbody>
            {games.map((g, i) => (
              <tr key={g.row} className="flag">
                <td>{gameWhen(g)}</td><td>{g.sport}</td><td>{g.facility}</td><td>{g.teams}</td>
                {extra && <td>{extra[i]}</td>}<td>{g.row}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
