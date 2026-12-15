// Autosave: everything lives in this browser's localStorage. Nothing is sent anywhere.
import type { Draft, Settings, SportRule } from '../types';
import defaultConfig from '../config.json';
import { matchSportText, newSportId } from './sports';

const KEYS = {
  draft: 'supDraft.draft',
  original: 'supDraft.originalXlsx', // the uploaded workbook, base64
  settings: 'supDraft.settings',
};

export const DEFAULT_SETTINGS = defaultConfig as unknown as Settings;

/** Fill in any settings missing from an older save / a partial config.json, and upgrade old shapes. */
export function withDefaults(s: Partial<Settings> | null | undefined): Settings {
  const d = structuredClone(DEFAULT_SETTINGS);
  if (!s) return { ...d, sportsSeen: d.sports.map((r) => r.id), refLeadSeen: true };
  const out: Settings = {
    ...d,
    ...s,
    officials: { ...d.officials, ...s.officials },
    w2w: { ...d.w2w, ...s.w2w },
    ...migrateSports(s, d),
  };
  // Old fields replaced by the sport registry.
  delete (out as unknown as Record<string, unknown>).sportCodes;
  delete (out.officials as unknown as Record<string, unknown>).countBySport;
  return out;
}

// The placeholder officials-per-sport guesses that older versions shipped with. They are dropped
// during the upgrade (they never matched real labels like "3v3"), unless you had changed them.
const OLD_PLACEHOLDER_COUNTS: Record<string, number> = { Basketball: 6, 'Flag Football': 4, Soccer: 3, Volleyball: 2 };

/**
 * Older settings kept sport info in 4 tables: sup position by sport, official position by sport,
 * sport codes, and officials needed by sport. Newer ones keep one `sports` registry.
 * This turns old settings into the new shape. Your per-sport entries are kept: an entry whose name
 * matches a built-in row (label or alias) updates that row, any other entry becomes a new row.
 */
/** The built-in sport rows the first registry version shipped with. */
const FIRST_BUILTIN_SPORTS = ['3v3', 'bvb', 'in-soc', 'ffb-7on7'];

function migrateSports(s: Partial<Settings>, d: Settings): Pick<Settings, 'sports' | 'positions' | 'sportsSeen' | 'refLeadSeen'> {
  // Old: positions = { sup: { default, bySport }, official: { default, bySport } }
  type OldRule = { default?: string; bySport?: Record<string, string> };
  const oldPos = s.positions as unknown as { sup?: OldRule | string; official?: OldRule | string } | undefined;
  const ruleOf = (r: OldRule | string | undefined): OldRule => (typeof r === 'object' && r ? r : {});
  const supRule = ruleOf(oldPos?.sup);
  const offRule = ruleOf(oldPos?.official);

  // Fallback positions. Old shipped defaults weren't real WhenToWork names, so they are replaced.
  const supDefault = typeof oldPos?.sup === 'string' ? oldPos.sup : supRule.default;
  const offDefault = typeof oldPos?.official === 'string' ? oldPos.official : offRule.default;
  const positions = {
    sup: supDefault && supDefault !== 'IM Supervisor' ? supDefault : d.positions.sup,
    official: offDefault && offDefault !== '{sportCode} Official' ? offDefault : d.positions.official,
  };

  if (Array.isArray(s.sports)) {
    // Already the new shape: just make sure every row has every field.
    // Rows saved before "refs start" existed have no refLead. A built-in row then gets the built-in value,
    // once (refLeadSeen). After that, a blank refLead is your choice ("with the sups") and stays blank.
    const fillLead = (r: Partial<SportRule>) =>
      !s.refLeadSeen && (r.refLead === null || r.refLead === undefined) ? { ...r, refLead: d.sports.find((b) => b.id === r.id)?.refLead } : r;
    const sports = s.sports.map(fillLead).map((r, i) => ({
      id: String(r.id || `sport-${i + 1}`),
      label: String(r.label ?? ''),
      aliases: Array.isArray(r.aliases) ? r.aliases.map(String) : [],
      supPosition: String(r.supPosition ?? ''),
      officialPosition: String(r.officialPosition ?? ''),
      refs: Number(r.refs) || 0,
      // Kept only when set (blank = refs start with the sups).
      ...(r.refLead === null || r.refLead === undefined || String(r.refLead) === '' ? {} : { refLead: Number(r.refLead) || 0 }),
      ...shiftFields(r, d.sports.find((b) => b.id === r.id)),
    })) as SportRule[];
    // Built-in rows added in a newer version (BB, IWP, DB...) are added once, unless you already have a
    // row with that id or label. Settings saved before `sportsSeen` existed had seen the first 4 rows.
    const seen = new Set(s.sportsSeen ?? FIRST_BUILTIN_SPORTS);
    for (const row of d.sports)
      if (!seen.has(row.id) && !sports.some((r) => r.id === row.id) && !matchSportText(row.label, { ...d, sports }))
        sports.push(structuredClone(row));
    return { sports, positions, sportsSeen: d.sports.map((r) => r.id), refLeadSeen: true };
  }

  // Old shape (or none): start from the built-in rows and fold the old per-sport tables in.
  const sports = structuredClone(d.sports);
  const oldCounts = (s.officials as unknown as { countBySport?: Record<string, number> } | undefined)?.countBySport ?? {};
  const counts = Object.fromEntries(Object.entries(oldCounts).filter(([k, v]) => OLD_PLACEHOLDER_COUNTS[k] !== v));
  const keys = new Set([...Object.keys(supRule.bySport ?? {}), ...Object.keys(offRule.bySport ?? {}), ...Object.keys(counts)]);
  for (const key of keys) {
    if (!key.trim()) continue;
    let row = matchSportText(key, { ...d, sports });
    if (!row) {
      row = { id: newSportId(key, sports), label: key.trim(), aliases: [], supPosition: '', officialPosition: '', refs: d.officials.defaultCount };
      sports.push(row);
    }
    if (supRule.bySport?.[key]?.trim()) row.supPosition = supRule.bySport[key].trim();
    if (offRule.bySport?.[key]?.trim()) row.officialPosition = offRule.bySport[key].trim();
    if (key in counts) row.refs = Number(counts[key]) || 0;
  }
  return { sports, positions, sportsSeen: d.sports.map((r) => r.id), refLeadSeen: true };
}

/** The fields used to build sup shifts from Fusion Play games (see skeleton.ts). */
const SHIFT_FIELDS = ['facility', 'supCount', 'supLead', 'supStay', 'splitOver'] as const;

/**
 * A saved sport row's shift-building fields. Rows saved before these fields existed have none of them:
 * a built-in row (BB, IWP, DB...) then gets the built-in values, so existing browsers get them too.
 * Blank values are left out (blank = the default in skeleton.ts).
 */
function shiftFields(r: Partial<SportRule>, builtIn: SportRule | undefined): Partial<SportRule> {
  const src = SHIFT_FIELDS.some((k) => k in r) ? r : (builtIn ?? {});
  const out: Partial<SportRule> = {};
  if (typeof src.facility === 'string' && src.facility.trim()) out.facility = src.facility;
  for (const k of ['supCount', 'supLead', 'supStay', 'splitOver'] as const) {
    const v = src[k];
    if (v !== null && v !== undefined && String(v) !== '' && Number.isFinite(Number(v))) out[k] = Number(v);
  }
  return out;
}

export function loadSettings(): Settings {
  try {
    return withDefaults(JSON.parse(localStorage.getItem(KEYS.settings) ?? 'null'));
  } catch {
    return withDefaults(null);
  }
}
export const saveSettings = (s: Settings) => localStorage.setItem(KEYS.settings, JSON.stringify(s));

export function loadDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEYS.draft) ?? 'null');
    return d ? normalizeDraft(d) : null;
  } catch {
    return null;
  }
}

/** Bring a draft saved by an older version up to date (used for autosave and saved draft files). */
export function normalizeDraft(d: Draft): Draft {
  d.officials ??= []; // drafts saved before the Officials tab existed
  // (Shift.sportId / OfficialSlot.sportId are optional, so older drafts need nothing else.)
  d.version = 2;
  return d;
}
export function saveDraft(d: Draft | null) {
  if (d) localStorage.setItem(KEYS.draft, JSON.stringify(d));
  else localStorage.removeItem(KEYS.draft);
}

/**
 * Call `onChange` when ANOTHER window of this app saves the draft or settings (used by the presenter
 * window). The browser fires a "storage" event in every other tab of the same site when localStorage
 * changes, so the main window needs to do nothing extra. Returns a function that stops listening.
 */
export function watchSaved(onChange: (what: 'draft' | 'settings') => void): () => void {
  const listener = (e: StorageEvent) => {
    // e.key is null when all storage was cleared: reload both.
    if (e.key === null || e.key === KEYS.draft) onChange('draft');
    if (e.key === null || e.key === KEYS.settings) onChange('settings');
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

export function saveOriginal(buf: ArrayBuffer | null) {
  if (!buf) return localStorage.removeItem(KEYS.original);
  localStorage.setItem(KEYS.original, toBase64(buf));
}
export function loadOriginal(): ArrayBuffer | null {
  const b64 = localStorage.getItem(KEYS.original);
  return b64 ? fromBase64(b64) : null;
}

/** File bytes -> base64 text (so the .xlsx can live in localStorage or a JSON file). */
export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/** Trigger a file download in the browser. */
export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
