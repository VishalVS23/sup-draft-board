// Small reusable inputs.
//  - NameBox: a name field with roster autocomplete. Enter/Tab accepts the highlighted suggestion and
//    jumps to the next box (Shift+Tab goes back). Esc closes the list so you can keep a name as typed.
//  - CommitInput: a text field that only saves when you leave it or press Enter (one undo step per edit).
import { createContext, useContext, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { Person, Settings, SportRule } from '../types';
import { matchSportText } from '../lib/sports';

/** What is being dragged: a name, and the box it came from (none when dragged from the sidebar). */
export interface DragName {
  name: string;
  fromKey?: string;
}
/** Custom drag type, so dropping random text or files onto a box is ignored. */
export const DRAG_TYPE = 'application/x-sup-draft-name';

export function startNameDrag(e: DragEvent, data: DragName) {
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(data));
  e.dataTransfer.effectAllowed = 'move';
}

/**
 * Lets name boxes register themselves so Enter/Tab and "jump to shift #" can move focus,
 * and handles a name dropped onto a box.
 */
export interface NavApi {
  register: (key: string, el: HTMLInputElement | null) => void;
  move: (fromKey: string, dir: 1 | -1) => void;
  dropName: (toKey: string, data: DragName) => void;
}
export const NavContext = createContext<NavApi>({ register: () => {}, move: () => {}, dropName: () => {} });

interface NameBoxProps {
  boxKey: string;
  value: string;
  placeholder: string;
  /** Returns roster matches for what's typed, best first. */
  suggest: (text: string) => Person[];
  /** Full WhenToWork name for a suggestion (shown small). */
  /** Small grey text next to a suggestion, e.g. "sup · Cedrick Johnson". */
  detail?: (p: Person) => string;
  warn?: { level: 'error' | 'warn'; text: string };
  onCommit: (text: string) => void;
}

export function NameBox({ boxKey, value, placeholder, suggest, detail, warn, onCommit }: NameBoxProps) {
  const nav = useContext(NavContext);
  const [text, setTextState] = useState(value);
  // Mirror of `text` that is always current. Moving focus (Enter/Tab) fires blur *during* the key
  // handler, before React re-renders, so blur must read the ref, not the stale `text` variable.
  const textRef = useRef(value);
  const setText = (t: string) => {
    textRef.current = t;
    setTextState(t);
  };
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => setText(value), [value]);

  const matches = open ? suggest(text).slice(0, 8) : [];
  const dirty = text !== value;

  const accept = (t: string) => {
    setOpen(false);
    setText(t);
    if (t !== value) onCommit(t);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      const n = Math.max(matches.length, 1);
      setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      accept(open && matches[hi] ? matches[hi].short : text.trim());
      nav.move(boxKey, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div
      className={`namebox ${warn ? `warn-${warn.level}` : ''} ${dragOver ? 'drag-over' : ''}`}
      title={warn?.text}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault(); // allows dropping here
        e.dataTransfer.dropEffect = 'move';
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        setDragOver(false);
        const raw = e.dataTransfer.getData(DRAG_TYPE);
        if (!raw) return;
        e.preventDefault();
        const data = JSON.parse(raw) as DragName;
        if (data.fromKey !== boxKey) nav.dropName(boxKey, data);
      }}
    >
      {value && (
        <span
          className="drag-handle"
          draggable
          title="Drag to move this name to another box"
          onDragStart={(e) => startNameDrag(e, { name: value, fromKey: boxKey })}
        >
          ⠿
        </span>
      )}
      <input
        ref={(el) => nav.register(boxKey, el)}
        value={text}
        placeholder={placeholder}
        data-dirty={dirty ? 'true' : undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={onKeyDown}
        onFocus={(e) => e.target.select()}
        onBlur={() => accept(textRef.current.trim())}
      />
      {matches.length > 0 && (
        <ul className="suggestions">
          {matches.map((p, i) => (
            <li
              key={p.id}
              className={i === hi ? 'hi' : ''}
              // mousedown (not click) so the input doesn't blur first
              onMouseDown={(e) => {
                e.preventDefault();
                accept(p.short);
                nav.move(boxKey, 1);
              }}
            >
              <span>{p.short}</span>
              <small>{detail?.(p)}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Small label for a person's group. With `split` off (one supervisors list), returners and new kids are just "sup". */
export const groupLabel = (g: Person['group'], split = true) =>
  !split && (g === 'returner' || g === 'new') ? 'sup' : ({ returner: 'returner', new: 'new kid', extra: 'added', official: 'official' })[g];

interface CommitInputProps {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}

export function CommitInput({ value, onCommit, placeholder, className, autoFocus }: CommitInputProps) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  // Set when Escape is pressed, so the blur that follows (e.g. the editor closing) doesn't save the discarded text.
  const cancelled = useRef(false);
  useEffect(() => setText(value), [value]);
  const commit = () => text !== value && onCommit(text.trim());
  return (
    <input
      ref={ref}
      className={className}
      value={text}
      placeholder={placeholder}
      autoFocus={autoFocus}
      data-dirty={text !== value ? 'true' : undefined}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (cancelled.current) cancelled.current = false;
        else commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit();
          ref.current?.blur();
        }
        if (e.key === 'Escape') {
          cancelled.current = true;
          setText(value);
        }
      }}
    />
  );
}

/**
 * Dropdown to pick which sport registry row a shift/slot uses (Settings → Sports & positions).
 * "Auto" = match the sport label (shows what it currently matches). Picking a row is how you tell
 * 4on4 from 7on7 or Indoor from Outdoor when the label alone doesn't say.
 */
export function SportSelect({ item, settings, onPick }: {
  item: { sport: string; sportId?: string };
  settings: Settings;
  onPick: (sportId: string | undefined) => void;
}) {
  const auto = matchSportText(item.sport, settings);
  const picked = item.sportId && settings.sports.some((r) => r.id === item.sportId) ? item.sportId : '';
  return (
    <select value={picked} title="Sport / format: decides the WhenToWork position and number of officials"
      onChange={(e) => onPick(e.target.value || undefined)}>
      <option value="">Auto: {auto ? sportOptionText(auto) : 'no match (default positions)'}</option>
      {settings.sports.map((r) => <option key={r.id} value={r.id}>{sportOptionText(r)}</option>)}
    </select>
  );
}

export const sportOptionText = (r: SportRule) =>
  `${r.label || '(no label)'}${r.supPosition ? ` (${r.supPosition.replace(/ Supervisor$/, '')})` : ''}, ${r.refs} ref${r.refs === 1 ? '' : 's'}`;
