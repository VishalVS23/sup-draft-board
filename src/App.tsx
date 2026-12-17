// Sup Draft Board: the main screen. Holds the draft (with undo/redo) and settings, both autosaved.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Draft, Person, Settings } from './types';
import { reducer } from './lib/reducer';
import { newId, parseWorkbookBuffer } from './lib/parseWorkbook';
import { readSchedule, readScheduleFile, slotsFromGames } from './lib/coverage';
import {
  assignments, findWarnings, officialNumbers, officialPeople,
  personStats, shiftNumbers, showsSecondBox, slotFromShift, sortedOfficials, upNext,
} from './lib/draft';
import { carryOverSups, fullNameFor, knownSups, matchOrder, parseOrderList, peopleFromNames, resolvePerson, suggest } from './lib/roster';
import { buildSkeleton } from './lib/skeleton';
import { autoPick } from './lib/autopick';
import { skeletonWorkbook } from './lib/skeletonSheet';
import { refsFor, resyncSlots } from './lib/sports';
import { download, loadDraft, loadOriginal, loadSettings, saveDraft, saveOriginal, saveSettings } from './lib/storage';
import { draftFileName, makeDraftFile, readDraftFile } from './lib/draftFile';
import { effectiveYear } from './lib/w2w';
import { guessYear } from './lib/weeks';
import { DAY_NAMES } from './lib/time';
import { NavContext, groupLabel, type NavApi } from './components/inputs';
import { SupGrid } from './components/SupGrid';
import { OfficialsTab } from './components/OfficialsTab';
import { Sidebar } from './components/Sidebar';
import { PreviewModal } from './components/PreviewModal';
import { ExportModal } from './components/ExportModal';
import { SettingsModal } from './components/SettingsModal';
import { useTheme } from './components/useTheme';
import { CoverageModal, type LoadedSchedule } from './components/CoverageModal';
import { FusionStartModal } from './components/FusionStartModal';
import { PickingOrderModal } from './components/PickingOrderModal';

type Pending = { draft: Draft; notes: string[]; buffer: ArrayBuffer };

export default function App() {
  const [hist, dispatch] = useReducer(reducer, null, () => ({ past: [], present: loadDraft(), future: [] }));
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const [pending, setPending] = useState<Pending | null>(null);
  const [tab, setTab] = useState<'sups' | 'officials'>('sups');
  const [modal, setModal] = useState<'settings' | 'export' | 'coverage' | 'order' | null>(null);
  // The start screen while a draft is open ("New week"), and its "Start from Fusion Play" window.
  const [showStart, setShowStart] = useState(false);
  const [fusionOpen, setFusionOpen] = useState(false);
  // Fusion Play schedule loaded in the Coverage window. Kept in memory only (not autosaved).
  const [schedule, setSchedule] = useState<LoadedSchedule | null>(null);
  const [jump, setJump] = useState('');
  const draft = hist.present;

  const setSettings = (s: Settings) => {
    setSettingsState(s);
    saveSettings(s);
  };

  // Autosave the draft after every change, and apply the text size.
  useEffect(() => saveDraft(draft), [draft]);
  useEffect(() => void (document.documentElement.style.fontSize = `${settings.fontSize}px`), [settings.fontSize]);

  // ---- Light / dark mode ("system" follows the computer's setting) ----
  const dark = useTheme(settings.theme);

  // ---- Derived data (recomputed when the draft or settings change) ----
  const officialsRoster = useMemo(() => officialPeople(settings), [settings]);
  const numbers = useMemo(() => (draft ? shiftNumbers(draft) : new Map<string, number>()), [draft]);
  const slots = useMemo(() => (draft ? sortedOfficials(draft, settings) : []), [draft, settings]);
  const slotLabels = useMemo(() => (draft ? officialNumbers(draft, settings) : new Map<string, string>()), [draft, settings]);
  const all = useMemo(() => (draft ? assignments(draft, settings) : []), [draft, settings]);
  const warnings = useMemo(() => (draft ? findWarnings(draft, settings) : []), [draft, settings]);
  const supStats = useMemo(() => personStats(all.filter((a) => a.role === 'sup')), [all]);
  const offStats = useMemo(() => personStats(all.filter((a) => a.role === 'official')), [all]);

  const unknownFor = (role: 'sup' | 'official', stats: Map<string, { shifts: number; hours: number }>) =>
    [...stats.entries()]
      .filter(([k]) => k.startsWith('?'))
      .map(([k, st]) => ({ name: all.find((a) => a.role === role && a.pid === k)?.text ?? k.slice(1), st }));

  // ---- Keyboard navigation between name boxes ----
  const boxes = useRef(new Map<string, HTMLInputElement>());
  const draftRef = useRef(draft); // latest draft, for the drop handler below
  draftRef.current = draft;
  const order = useRef<string[]>([]);
  order.current = !draft
    ? []
    : tab === 'sups'
      ? draft.days.flatMap((d) => d.shifts.flatMap((s) => (showsSecondBox(s, draft.supsPerShift) ? [`${s.id}:0`, `${s.id}:1`] : [`${s.id}:0`])))
      : slots.flatMap((o) => o.names.map((_, i) => `${o.id}:${i}`));
  const nav = useMemo<NavApi>(() => ({
    register: (key, el) => (el ? boxes.current.set(key, el) : boxes.current.delete(key)),
    move: (from, dir) => {
      const next = order.current[order.current.indexOf(from) + dir];
      const el = next && boxes.current.get(next);
      if (el) {
        el.focus();
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else boxes.current.get(from)?.blur();
    },
    // Drag-and-drop: put the name in the target box. If it came from another box, that box gets
    // whatever the target had (a swap; or a plain move when the target was empty). One undo step.
    dropName: (toKey, data) => {
      const changes = [{ key: toKey, value: data.name }];
      if (data.fromKey) changes.push({ key: data.fromKey, value: boxValue(draftRef.current, toKey) });
      dispatch({ type: 'setBoxes', changes });
    },
  }), []);

  const jumpTo = () => {
    const n = Number(jump);
    const id = [...numbers.entries()].find(([, v]) => v === n)?.[0];
    const el = id && boxes.current.get(`${id}:0`);
    if (el) {
      setTab('sups');
      el.focus();
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setJump('');
    }
  };

  // Latest saveDraftFile for the key handler below (which is only set up once per modal change).
  const saveRef = useRef(() => {});
  useEffect(() => void (saveRef.current = saveDraftFile));

  // Ctrl+S saves a draft file. Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z). Inside a box you're still typing in, the browser's own undo wins.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's') {
        // Ctrl+S = save a draft file (instead of the browser's "save page"). Works with a window open too.
        e.preventDefault();
        saveRef.current();
        return;
      }
      if (modal) return;
      if (k !== 'z' && k !== 'y') return;
      if ((e.target as HTMLElement).dataset?.dirty === 'true') return;
      e.preventDefault();
      dispatch({ type: k === 'y' || e.shiftKey ? 'redo' : 'undo' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal]);

  // ---- Import ----
  // One "open" for both kinds of file: a blank director .xlsx, or a saved draft (.json).
  const onFile = async (file: File) => {
    if (/\.json$/i.test(file.name)) return openDraftFile(file);
    // A .csv here is almost always the Fusion Play game export, which has its own button.
    if (/\.csv$/i.test(file.name)) {
      alert(`"${file.name}" is a CSV, not a director's .xlsx sheet or a saved draft.\n\n` +
        'If it\'s the Fusion Play game export, use New week → "Start from Fusion Play games…" and choose it there.');
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const res = await parseWorkbookBuffer(buffer.slice(0), file.name);
      // Sheets don't say the year: take it from the title's weekday + date (see guessYear).
      let next = settings;
      const year = guessYear(res.draft.start, new Date());
      if (year && year !== effectiveYear(settings)) {
        next = { ...settings, year };
        res.notes.push(`Year set to ${year} (${res.draft.start!.month}/${res.draft.start!.day} is a ${DAY_NAMES[res.draft.start!.dayIndex]} in ${year}). Change it in Settings if that's wrong.`);
      }
      setSettings(carryOver(res.draft, res.notes, next));
      setPending({ ...res, buffer });
    } catch (e) {
      const msg = (e as Error).message;
      // An .xlsx is a zip file inside. This error from the Excel library means the file isn't a real .xlsx.
      if (/central directory|zip/i.test(msg)) {
        alert(`Couldn't open "${file.name}": it isn't an Excel .xlsx file. Choose the director's .xlsx sheet or a saved draft (.json).`);
      } else {
        alert(`Couldn't read that file: ${msg}`);
      }
    }
  };
  /**
   * Supervisors added in Settings in earlier weeks (not on the sheet) carry over to a new draft.
   * Returns the settings to save (people the sheet now lists are no longer added from Settings).
   */
  const carryOver = (d: Draft, notes: string[], s: Settings): Settings => {
    const carried = carryOverSups(d, s.extraSups);
    if (carried.added.length) notes.push(`Added from Settings (not on the sheet): ${carried.added.join(', ')}`);
    if (!carried.onSheet.length) return s;
    notes.push(`Now on the sheet, so no longer added from Settings: ${carried.onSheet.join(', ')}`);
    return { ...s, extraSups: s.extraSups.filter((n) => !carried.onSheet.includes(n.trim())) };
  };

  /**
   * "Start from Fusion Play games": games → sup shifts (skeleton.ts) → an Excel sheet in the director's
   * layout (skeletonSheet.ts) → read back like any director sheet, plus ref slots from the same games.
   * Shows the "Check the import" screen. Returns an error message, or null.
   */
  const buildFromFusion = async (file: File, orderText: string): Promise<string | null> => {
    try {
      const rows = await readScheduleFile(file);
      const sched = readSchedule(rows, effectiveYear(settings), settings.assumePM);
      const skel = buildSkeleton(sched.games, settings);
      // The games' year is the draft's year (dates in the title have no year).
      const gameYear = sched.games[0].date.getFullYear();
      let next: Settings = gameYear === effectiveYear(settings) ? settings : { ...settings, year: gameYear };

      const { names, isNew } = matchOrder(parseOrderList(orderText), knownSups(draft, settings), settings);
      const buffer = await skeletonWorkbook(skel, names);
      const res = await parseWorkbookBuffer(buffer.slice(0), skel.fileName);
      const notes = [...skel.notes];
      if (!names.length) notes.push('No picking order yet. Use "Paste order" next to the picking order when Matt sends it.');
      if (isNew.length) notes.push(`New names (add their WhenToWork names in Settings → Roster & names): ${isNew.join(', ')}`);
      next = carryOver(res.draft, notes, next);
      if (names.length) next = { ...next, pickingOrder: names };

      // Ref shifts from the same games: per sup-shift block and date, games at once × refs per game.
      const { slots: made, report } = slotsFromGames(sched, res.draft, next, effectiveYear(next));
      res.draft.officials = made.map((sl) => ({ ...sl, id: newId() }));
      notes.push(`Officials: ${report.join(' ')}`);
      if (sched.unreadable.length) notes.push(`${sched.unreadable.length} row(s) of the Fusion Play file couldn't be read (rows ${sched.unreadable.slice(0, 10).join(', ')}).`);
      if (sched.cancelled) notes.push(`${sched.cancelled} cancelled game(s) left out.`);

      setSettings(next);
      setSchedule({ fileName: file.name, rows }); // also used by Coverage and "Build from Fusion Play games"
      setPending({ draft: res.draft, notes: [...notes, ...res.notes], buffer });
      setFusionOpen(false);
      return null;
    } catch (e) {
      return `Couldn't build the week from that file: ${(e as Error).message}`;
    }
  };

  /** "Paste order": this week's picking order from Matt. People added by hand who aren't in it stay at the end. */
  const pasteOrder = (text: string): string[] => {
    if (!draft) return [];
    const { names, isNew } = matchOrder(parseOrderList(text), knownSups(draft, settings), settings);
    const roster = peopleFromNames(names);
    for (const p of draft.roster) if (p.group === 'extra' && !roster.some((x) => x.id === p.id)) roster.push(p);
    dispatch({ type: 'setRoster', roster });
    if (names.length) setSettings({ ...settings, pickingOrder: names });
    const notes: string[] = [];
    if (isNew.length) notes.push(`New names (add their WhenToWork names in Settings → Roster & names): ${isNew.join(', ')}`);
    const dropped = draft.roster.filter((p) => p.group !== 'extra' && !roster.some((x) => x.id === p.id)).map((p) => p.short);
    if (dropped.length) notes.push(`Not in the new order (removed from the list): ${dropped.join(', ')}`);
    return notes;
  };

  // ---- Saved draft files (whole draft + original .xlsx + settings in one .json) ----
  const saveDraftFile = () => {
    if (!draft) return;
    download(draftFileName(draft), makeDraftFile(draft, loadOriginal(), settings), 'application/json');
  };
  const openDraftFile = async (file: File) => {
    let opened;
    try {
      opened = readDraftFile(await file.text());
    } catch (e) {
      return alert(`Couldn't open that file: ${(e as Error).message}`);
    }
    if (draft && !confirm('Replace the current draft with this saved draft? (Save the current one first if you need it.)')) return;
    if (opened.settings && confirm(
      'Also use the settings saved in this file (WhenToWork names, sports & positions, CSV columns)?\n\n' +
      "OK = use the file's settings.  Cancel = keep this browser's settings.",
    )) setSettings({ ...opened.settings, fontSize: settings.fontSize, theme: settings.theme });
    saveOriginal(opened.original);
    dispatch({ type: 'load', draft: opened.draft });
    setPending(null);
    setShowStart(false);
    setTab('sups');
    if (!opened.original) alert('This saved draft has no original Excel file, so "Completed Excel" export won\'t work until you import the .xlsx again. The WhenToWork CSV still works.');
  };

  // ---- Auto-pick (lib/autopick.ts): fill every empty sup box down the picking order. One undo step. ----
  const runAutoPick = () => {
    if (!draft) return;
    const { changes, left } = autoPick(draft, settings);
    if (!changes.length) {
      alert(left ? 'Nobody on the picking order can take the open shifts (they would clash).' : 'Every sup shift already has a name.');
      return;
    }
    if (!confirm(`Auto-pick fills ${changes.length} empty sup box${changes.length === 1 ? '' : 'es'}, going down the picking order one round at a time ` +
      `(random shift each pick, no clashes; back-to-back doubles allowed).\n\nCtrl+Z (Undo) takes it all back.`)) return;
    dispatch({ type: 'setBoxes', changes });
    if (left) alert(`${left} box${left === 1 ? '' : 'es'} left empty: nobody left could take ${left === 1 ? 'it' : 'them'} without a clash.`);
  };

  // ---- Presenter window (share it on Zoom; it follows this window's autosave) ----
  const openPresenter = () => {
    // Same page with "?present". The name 'supPresenter' reuses the window if it's already open.
    const url = `${location.pathname}?present`;
    const w = window.open(url, 'supPresenter', 'popup,width=1280,height=800');
    if (!w) alert('The browser blocked the presenter window. Allow pop-ups for this site, or open this address in a new tab:\n' + location.href.split('?')[0] + '?present');
    else w.focus();
  };

  const startDraft = () => {
    if (!pending) return;
    if (draft && !confirm('Replace the current draft with this file? (Export it first if you need it.)')) return;
    saveOriginal(pending.buffer);
    dispatch({ type: 'load', draft: pending.draft });
    setPending(null);
    setShowStart(false);
    setTab('sups');
  };

  // ---- Names: autocomplete + normalizing ("ced" -> "Cedrick") ----
  const supSuggest = (t: string, prefer?: Person['group']) => (draft ? suggest(t, [...draft.roster, ...officialsRoster], settings, prefer) : []);
  const offSuggest = (t: string) => (draft ? suggest(t, [...officialsRoster, ...draft.roster], settings, 'official') : []);
  // Suggestion hint: group + WhenToWork name, e.g. "sup · Cedrick Johnson".
  const detail = (p: Person) => [groupLabel(p.group, settings.rosterGroups), fullNameFor(p, settings)].filter(Boolean).join(' · ');
  const normalizeWith = (people: Person[]) => (t: string) => resolvePerson(t, people, settings)?.short ?? t.trim();

  // ---- Official slots ----
  /** "Sync official slots": add/remove empty boxes to match Settings → Sports, add missing slots. One undo step. */
  const syncSlots = (): string[] => {
    if (!draft) return [];
    const res = resyncSlots(draft, settings);
    if (res.changed) dispatch({ type: 'setOfficials', officials: res.officials });
    return res.report;
  };

  /**
   * "Build from Fusion Play games": replace the official slots with ones sized from the games (one undo step).
   * `file` = a newly chosen file (it also becomes the Coverage window's file); none = use the loaded one.
   */
  const buildSlotsFromGames = async (file?: File): Promise<string[]> => {
    if (!draft) return [];
    try {
      const loaded = file ? { fileName: file.name, rows: await readScheduleFile(file) } : schedule;
      if (!loaded) return ['Choose the Fusion Play file first.'];
      if (file) setSchedule(loaded);
      const year = effectiveYear(settings);
      const { slots: made, report } = slotsFromGames(readSchedule(loaded.rows, year, settings.assumePM), draft, settings, year);
      const named = draft.officials.reduce((n, o) => n + o.names.filter((x) => x.trim()).length, 0);
      const ask = draft.officials.length
        ? `Replace the ${draft.officials.length} official slot${draft.officials.length === 1 ? '' : 's'} on the Officials tab` +
          `${named ? ` (${named} name${named === 1 ? '' : 's'} typed in them will be removed)` : ''}? Ctrl+Z undoes it.`
        : '';
      if (ask && !confirm(ask)) return ['Nothing changed.'];
      dispatch({ type: 'setOfficials', officials: made.map((s) => ({ ...s, id: newId() })) });
      return [`From ${loaded.fileName}: ${report[0]}`, ...report.slice(1)];
    } catch (e) {
      return [`Couldn't build slots: ${(e as Error).message}`];
    }
  };

  if (!draft || pending || showStart) {
    const orderNow = (draft?.roster.map((p) => p.sheetName) ?? settings.pickingOrder ?? []).join('\n');
    return (
      <>
        <ImportScreen onFile={onFile} onFusion={() => setFusionOpen(true)} hasDraft={!!draft}
          onBack={() => { setPending(null); setShowStart(false); }} />
        {fusionOpen && !pending && (
          <FusionStartModal defaultOrder={orderNow} onBuild={buildFromFusion} onCancel={() => setFusionOpen(false)} />
        )}
        {pending && (
          <PreviewModal
            draft={pending.draft}
            notes={pending.notes}
            year={effectiveYear(settings)}
            split={settings.rosterGroups}
            onYear={(y) => setSettings({ ...settings, year: y })}
            onCancel={() => setPending(null)}
            onStart={startDraft}
          />
        )}
      </>
    );
  }

  const totalShifts = draft.days.reduce((n, d) => n + d.shifts.length, 0);
  const unfilled = draft.days.reduce((n, d) => n + d.shifts.filter((s) => !s.names.some((x) => x.trim())).length, 0);
  const openOfficials = draft.officials.reduce((n, o) => n + o.names.filter((x) => !x.trim()).length, 0);
  const uniqueWarnings = [...new Set(warnings.map((w) => w.message))];

  return (
    <NavContext.Provider value={nav}>
      <header className="topbar">
        <div className="title">
          <strong>Sup Draft Board</strong>
          <span className="muted">{draft.title}</span>
        </div>
        <nav className="tabs">
          <button className={tab === 'sups' ? 'active' : ''} onClick={() => setTab('sups')}>Sup draft</button>
          <button className={tab === 'officials' ? 'active' : ''} onClick={() => setTab('officials')}>Officials</button>
        </nav>
        {tab === 'sups' ? (
          <>
            <input className="jump" placeholder="Jump to #" value={jump} inputMode="numeric"
              onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && jumpTo()} />
            <span className={`counter ${unfilled === 0 ? 'done' : ''}`}>{unfilled} of {totalShifts} unfilled</span>
          </>
        ) : (
          <span className={`counter ${openOfficials === 0 ? 'done' : ''}`}>{openOfficials} open official spots</span>
        )}
        <div className="actions">
          <button disabled={!hist.past.length} onClick={() => dispatch({ type: 'undo' })} title="Ctrl+Z">↶ Undo</button>
          <button disabled={!hist.future.length} onClick={() => dispatch({ type: 'redo' })} title="Ctrl+Y">↷ Redo</button>
          <button onClick={() => setSettings({ ...settings, fontSize: Math.max(12, settings.fontSize - 2) })} title="Smaller text">A−</button>
          <button onClick={() => setSettings({ ...settings, fontSize: Math.min(28, settings.fontSize + 2) })} title="Bigger text">A+</button>
          <button onClick={() => setSettings({ ...settings, theme: dark ? 'light' : 'dark' })} title={dark ? 'Light mode' : 'Dark mode'}>{dark ? '☀' : '☾'}</button>
          <button onClick={runAutoPick} title="Fill every empty sup shift automatically, down the picking order (for a demo or test run). Undo takes it back.">Auto-pick</button>
          <button onClick={openPresenter} title="Open a big, clean board in its own window to share on Zoom. It updates live as you type here.">Present</button>
          <button onClick={() => setModal('coverage')} title="Check the draft against the Fusion Play game schedule">Coverage</button>
          <button onClick={() => setModal('settings')}>Settings</button>
          <button onClick={saveDraftFile} title="Download the whole draft as one file (Ctrl+S). Open it later or on another computer.">Save draft</button>
          <button onClick={() => setShowStart(true)} title="Start next week's draft: from Fusion Play games or a director's sheet">New week</button>
          <label className="button" title="Open a saved draft (.json), or start over with a blank draft .xlsx">
            Open…
            <input type="file" accept=".xlsx,.json" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ''; // so choosing the same file again still works
              if (f) onFile(f);
            }} />
          </label>
          <button className="primary" onClick={() => setModal('export')}>Export</button>
        </div>
      </header>

      {uniqueWarnings.length > 0 && (
        <details className="warnings">
          <summary>⚠ {uniqueWarnings.length} warning{uniqueWarnings.length === 1 ? '' : 's'} (nothing is blocked)</summary>
          <ul>{uniqueWarnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}

      <main className="layout">
        <div className="board">
          {tab === 'sups' ? (
            <SupGrid
              draft={draft} settings={settings} numbers={numbers} warnings={warnings} dispatch={dispatch}
              suggest={supSuggest} detail={detail} normalize={normalizeWith([...draft.roster, ...officialsRoster])}
              onCopyToOfficials={(s, di) => {
                // Copied by hand: at least 1 box, even for a sport that normally gets no officials.
                dispatch({ type: 'addSlot', slot: slotFromShift(s, di, Math.max(1, refsFor(s, settings)), settings.assumePM) });
                setTab('officials');
              }}
            />
          ) : (
            <OfficialsTab
              draft={draft} settings={settings} slots={slots} labels={slotLabels} warnings={warnings} dispatch={dispatch}
              suggest={offSuggest} detail={detail} normalize={normalizeWith([...officialsRoster, ...draft.roster])}
              newSlot={(di) => ({ dayIndex: di, sport: '', facility: '', start: '', end: '', names: Array(settings.officials.defaultCount).fill(''), linkedShiftId: null })}
              onSync={syncSlots}
              scheduleName={schedule?.fileName ?? null}
              onBuildFromGames={buildSlotsFromGames}
            />
          )}
        </div>
        {tab === 'sups' ? (
          <Sidebar
            title="Picking order"
            groups={settings.rosterGroups ? [
              { label: 'Returners', people: draft.roster.filter((p) => p.group === 'returner') },
              { label: 'New kids', people: draft.roster.filter((p) => p.group === 'new') },
              { label: 'Added', people: draft.roster.filter((p) => p.group === 'extra') },
            ] : [
              // One list (Settings → General): everyone in sheet order, people added in Settings at the end.
              { label: 'Supervisors', people: draft.roster },
            ]}
            stats={supStats}
            next={upNext(draft, supStats)}
            onEditOrder={() => setModal('order')}
            unknown={unknownFor('sup', supStats)}
          />
        ) : (
          <Sidebar
            title="Officials"
            groups={[{ label: officialsRoster.length ? 'Roster' : 'Add officials in Settings → Roster', people: officialsRoster }]}
            stats={offStats}
            unknown={unknownFor('official', offStats)}
          />
        )}
      </main>

      {modal === 'settings' && (
        <SettingsModal draft={draft} settings={settings} onSettings={setSettings} dispatch={dispatch} onClose={() => setModal(null)} />
      )}
      {modal === 'order' && (
        <PickingOrderModal
          initial={draft.roster.map((p) => p.sheetName).join('\n')}
          onSave={pasteOrder}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'coverage' && (
        <CoverageModal draft={draft} settings={settings} loaded={schedule} onLoaded={setSchedule}
          onOpenSettings={() => setModal('settings')} onClose={() => setModal(null)} />
      )}
      {modal === 'export' && (
        <ExportModal
          draft={draft}
          settings={settings}
          onSettings={setSettings}
          onSkip={(value) => dispatch({ type: 'setSkip', value })}
          onOpenSettings={() => setModal('settings')}
          onClose={() => setModal(null)}
        />
      )}
    </NavContext.Provider>
  );
}

/** Current text of a name box, from its key "<shift or slot id>:<box index>". */
function boxValue(draft: Draft | null, key: string): string {
  if (!draft) return '';
  const i = key.lastIndexOf(':');
  const id = key.slice(0, i), idx = Number(key.slice(i + 1));
  for (const d of draft.days) {
    const s = d.shifts.find((x) => x.id === id);
    if (s) return s.names[idx] ?? '';
  }
  return draft.officials.find((o) => o.id === id)?.names[idx] ?? '';
}

function ImportScreen({ onFile, onFusion, hasDraft, onBack }: { onFile: (f: File) => void; onFusion: () => void; hasDraft: boolean; onBack: () => void }) {
  const [over, setOver] = useState(false);
  return (
    <div className="import">
      <h1>Sup Draft Board</h1>
      <label
        className={`drop ${over ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
      >
        <strong>Drop the blank draft .xlsx here</strong>
        <span>or a saved draft file (.json) to pick up where you left off</span>
        <span className="muted">or click to choose a file</span>
        <input type="file" accept=".xlsx,.json" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }} />
      </label>
      <div className="start-fusion">
        <button className="primary" onClick={onFusion}>Start from Fusion Play games…</button>
        <span className="muted">No director's sheet? Build the week's sup and ref shifts from the Fusion Play game export.</span>
      </div>
      <p className="muted">
        Everything stays in this browser and is saved automatically. Nothing is uploaded.
        Use <strong>Save draft</strong> to keep a copy as a file (browser data can be cleared).
      </p>
      {hasDraft && <button onClick={onBack}>← Back to the current draft</button>}
    </div>
  );
}
