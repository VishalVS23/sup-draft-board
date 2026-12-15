// Presenter window: a big, read-only board to share on Zoom while you type in the main window.
// Opened by the "Present" button (same page with "?present" in the address).
//
// It never changes the draft. It re-reads the autosave whenever the main window saves (see watchSaved),
// and spots new picks by comparing the previous draft with the new one.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Draft, Settings, Shift } from '../types';
import { assignments, newPicks, officialPeople, personStats, pickQueue, shiftNumbers, showsSecondBox } from '../lib/draft';
import { resolvePerson } from '../lib/roster';
import { loadDraft, loadSettings, watchSaved } from '../lib/storage';
import { dateForDay, formatDate, formatTime, parseTimeRange } from '../lib/time';
import { effectiveYear } from '../lib/w2w';
import { useTheme } from './useTheme';

/** A pick seen in this window: which box ("<shiftId>:<boxIndex>") got which name. */
interface SeenPick {
  key: string;
  name: string;
  /** Counts up, so the same box picked twice still re-plays the highlight. */
  n: number;
}

/** How many people to show after "On the clock". */
const QUEUE_SHOWN = 4;

export function PresenterView() {
  const [draft, setDraft] = useState<Draft | null>(loadDraft);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  // Start with the draft's last pick, so a window opened mid-draft shows "Latest pick" right away.
  const [picks, setPicks] = useState<SeenPick[]>(() => (loadDraft()?.lastPicks ?? []).map((p, i) => ({ ...p, n: -1 - i })));
  const counter = useRef(0);
  const prev = useRef(draft);

  useTheme(settings.theme);
  useEffect(() => void (document.documentElement.style.fontSize = `${settings.fontSize}px`), [settings.fontSize]);
  useEffect(() => void (document.title = 'Sup Draft Board (presenter)'), []);

  // Follow the main window's autosave.
  useEffect(() => watchSaved((what) => (what === 'draft' ? setDraft(loadDraft()) : setSettings(loadSettings()))), []);

  // New picks = boxes that got a name since the last version. A big jump (opening another draft,
  // undoing a lot at once) isn't a pick, so more than 2 changes at once is ignored. (A drag-and-drop swap = 2.)
  useEffect(() => {
    const before = prev.current;
    prev.current = draft;
    if (!before || !draft) return;
    const found = newPicks(before, draft);
    if (found.length === 0 || found.length > 2) return;
    setPicks((old) => [...found.map((p) => ({ ...p, n: ++counter.current })), ...old].slice(0, 8));
  }, [draft]);

  const data = useMemo(() => {
    if (!draft) return null;
    const stats = personStats(assignments(draft, settings).filter((a) => a.role === 'sup'));
    const people = [...draft.roster, ...officialPeople(settings)];
    const nums = shiftNumbers(draft);
    const shiftById = new Map<string, { shift: Shift; day: string }>();
    draft.days.forEach((d) => d.shifts.forEach((s) => shiftById.set(s.id, { shift: s, day: d.name })));
    const boxes = draft.days.flatMap((d) => d.shifts.flatMap((s) => (showsSecondBox(s, draft.supsPerShift) ? s.names : [s.names[0]])));
    return {
      queue: pickQueue(draft, stats),
      shortName: (n: string) => resolvePerson(n, people, settings)?.short ?? n.trim(),
      nums, shiftById,
      filled: boxes.filter((n) => n.trim()).length,
      total: boxes.length,
    };
  }, [draft, settings]);

  if (!draft || !data) {
    return (
      <div className="presenter empty">
        <h1>Sup Draft Board</h1>
        <p>No draft is open yet. Import the draft in the main window and this screen will fill in.</p>
      </div>
    );
  }

  // Only picks still on the board (an undone pick disappears from "latest").
  const live = picks.filter((p) => {
    const [id, i] = splitKey(p.key);
    return data.shiftById.get(id)?.shift.names[i]?.trim() === p.name;
  });
  const latest = live[0];
  const latestInfo = latest && data.shiftById.get(splitKey(latest.key)[0]);
  const year = effectiveYear(settings);
  const [onClock, ...after] = data.queue;
  const pct = data.total ? Math.round((data.filled / data.total) * 100) : 0;

  return (
    <div className="presenter">
      <header className="pres-head">
        <h1>{draft.title || 'Supervisor Draft'}</h1>
        <div className="pres-progress" title={`${pct}%`}>
          <span><strong>{data.filled}</strong> of {data.total} spots picked</span>
          <div className="bar"><div style={{ width: `${pct}%` }} /></div>
        </div>
      </header>

      <section className="pres-hero">
        <div className="pres-clock">
          <div className="label">On the clock</div>
          <div className="big">{onClock ? onClock.short : 'Everyone has a shift'}</div>
          {after.length > 0 && (
            <div className="then">
              Then: {after.slice(0, QUEUE_SHOWN).map((p) => p.short).join(', ')}
              {after.length > QUEUE_SHOWN && ` +${after.length - QUEUE_SHOWN} more`}
            </div>
          )}
        </div>
        <div className="pres-latest">
          <div className="label">Latest pick</div>
          {latest && latestInfo ? (
            // key = pick counter, so each new pick replays the pop-in animation
            <div key={latest.n} className="pop">
              <div className="big">{data.shortName(latest.name)}</div>
              <div className="then">
                #{data.nums.get(latestInfo.shift.id)} {latestInfo.shift.sport} · {latestInfo.shift.facility} · {latestInfo.day.slice(0, 3)}{' '}
                {timeText(latestInfo.shift.time, settings.assumePM)}
              </div>
            </div>
          ) : (
            <div className="then">Picks show up here as they're typed.</div>
          )}
        </div>
      </section>

      <main className="pres-board">
        {draft.days.filter((d) => d.shifts.length).map((d) => (
          <div key={d.dayIndex} className="pres-day">
            <h2>
              {d.name}{' '}
              {draft.start && <span className="date">{formatDate(dateForDay(draft.start, d.dayIndex, year), 'M/D')}</span>}
            </h2>
            {d.shifts.map((s) => {
              const shown = showsSecondBox(s, draft.supsPerShift) ? s.names : [s.names[0]];
              const open = shown.some((n) => !n.trim());
              const fresh = latest && splitKey(latest.key)[0] === s.id;
              return (
                <div key={fresh ? `${s.id}-${latest.n}` : s.id} className={`pres-shift ${open ? 'open' : 'taken'} ${fresh ? 'fresh' : ''}`}>
                  <div className="top">
                    <span className="num">#{data.nums.get(s.id)}</span>
                    <span className="sport">{s.sport}</span>
                    <span className="time">{timeText(s.time, settings.assumePM)}</span>
                  </div>
                  <div className="fac">{s.facility}</div>
                  <div className="who">
                    {shown.map((n, i) => (
                      <span key={i} className={n.trim() ? 'name' : 'slot'}>{n.trim() ? data.shortName(n) : 'Open'}</span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </main>
    </div>
  );
}

/** "<shiftId>:<boxIndex>" -> [shiftId, boxIndex]. (Ids have no ":" in them, but split on the last one anyway.) */
function splitKey(key: string): [string, number] {
  const i = key.lastIndexOf(':');
  return [key.slice(0, i), Number(key.slice(i + 1))];
}

/** "6:30 - 10:00" -> "6:30–10:00 PM". Left as typed if it can't be read. */
function timeText(raw: string, assumePM: boolean): string {
  const r = parseTimeRange(raw, assumePM);
  if (!r) return raw;
  return `${formatTime(r.start, 'h:mm')}–${formatTime(r.end, 'h:mm A')}`;
}
