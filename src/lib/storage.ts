// Autosave: everything lives in this browser's localStorage. Nothing is sent anywhere.
import type { Draft, Settings } from '../types';
import defaultConfig from '../config.json';

const KEYS = {
  draft: 'supDraft.draft',
  original: 'supDraft.originalXlsx', // the uploaded workbook, base64
  settings: 'supDraft.settings',
};

export const DEFAULT_SETTINGS = defaultConfig as unknown as Settings;

/** Fill in any settings missing from an older save / a partial config.json. */
export function withDefaults(s: Partial<Settings> | null | undefined): Settings {
  const d = structuredClone(DEFAULT_SETTINGS);
  if (!s) return d;
  return {
    ...d,
    ...s,
    positions: { ...d.positions, ...s.positions },
    officials: { ...d.officials, ...s.officials },
    w2w: { ...d.w2w, ...s.w2w },
  };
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
    if (!d) return null;
    d.officials ??= []; // drafts saved before the Officials tab existed
    d.version = 2;
    return d as Draft;
  } catch {
    return null;
  }
}
export function saveDraft(d: Draft | null) {
  if (d) localStorage.setItem(KEYS.draft, JSON.stringify(d));
  else localStorage.removeItem(KEYS.draft);
}

export function saveOriginal(buf: ArrayBuffer | null) {
  if (!buf) return localStorage.removeItem(KEYS.original);
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  localStorage.setItem(KEYS.original, btoa(bin));
}
export function loadOriginal(): ArrayBuffer | null {
  const b64 = localStorage.getItem(KEYS.original);
  if (!b64) return null;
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
