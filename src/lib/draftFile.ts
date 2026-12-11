// Saved draft files: the whole draft in one .json file you can keep, email, or open on another computer.
// It holds the draft itself, the original director .xlsx (so "Completed Excel" export still works),
// and your settings (WhenToWork names, sports, CSV columns), which are optional to load.
import type { Draft, Settings } from '../types';
import { fromBase64, normalizeDraft, toBase64, withDefaults } from './storage';

/** Marks a file as ours, so opening some other .json gives a clear error. */
const APP = 'sup-draft-board';
const FILE_VERSION = 1;

interface DraftFileJSON {
  app: typeof APP;
  fileVersion: number;
  savedAt: string;
  draft: Draft;
  /** The original director workbook, base64. Null if it wasn't available when saving. */
  originalXlsx: string | null;
  settings: Settings;
}

export interface OpenedDraftFile {
  draft: Draft;
  original: ArrayBuffer | null;
  settings: Settings | null;
  savedAt: string;
}

/** Build the text of a saved draft file. */
export function makeDraftFile(draft: Draft, original: ArrayBuffer | null, settings: Settings, now = new Date()): string {
  const file: DraftFileJSON = {
    app: APP,
    fileVersion: FILE_VERSION,
    savedAt: now.toISOString(),
    draft,
    originalXlsx: original ? toBase64(original) : null,
    settings,
  };
  return JSON.stringify(file);
}

/** Read a saved draft file. Throws an Error with a plain-English message if it isn't one. */
export function readDraftFile(text: string): OpenedDraftFile {
  let data: Partial<DraftFileJSON>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("it isn't a saved draft file (not valid JSON).");
  }
  if (!data || data.app !== APP || !data.draft) throw new Error("it isn't a Sup Draft Board saved draft file.");
  if ((data.fileVersion ?? 0) > FILE_VERSION)
    throw new Error('it was saved by a newer version of the app. Refresh the page to get the latest version.');
  const d = data.draft;
  if (!Array.isArray(d.days) || !Array.isArray(d.roster)) throw new Error('the draft inside it is damaged.');
  return {
    draft: normalizeDraft(d),
    original: data.originalXlsx ? fromBase64(data.originalXlsx) : null,
    settings: data.settings ? withDefaults(data.settings) : null,
    savedAt: data.savedAt ?? '',
  };
}

/** File name for a saved draft, e.g. "Draft 1 - saved draft.json". */
export function draftFileName(draft: Draft): string {
  return `${draft.fileName.replace(/\.xlsx$/i, '') || 'Draft'} - saved draft.json`;
}
