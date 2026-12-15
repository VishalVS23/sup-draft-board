// Shared data types for the whole app.
// A "Draft" is everything about one week's draft. It is what gets autosaved and undone/redone.
// "Settings" are your preferences (export format, roster mapping...). They carry over from week to week.

export type Group = 'returner' | 'new' | 'extra' | 'official';

/** One person: a sup from the "Picking Order" list in column R, or an official from Settings. */
export interface Person {
  /** Stable id. Sups: the column-R name lower-cased. Officials: "o:" + short name lower-cased. */
  id: string;
  /** Name as written in column R (or the official's short name). */
  sheetName: string;
  /** Short first name written into the Sup cell, e.g. "Cedrick". */
  short: string;
  group: Group;
  /** Excel row of the name in column R (null for people not from the sheet). */
  row: number | null;
}

/** Which editable fields of a shift were changed during the meeting (highlighted yellow on export). */
export interface ChangedFields {
  sport?: boolean;
  facility?: boolean;
  time?: boolean;
}

/** A supervisor shift from the director's sheet. */
export interface Shift {
  id: string;
  sport: string;
  facility: string;
  /** Time exactly as typed, e.g. "6:30 - 10:00". Parsed when needed. */
  time: string;
  /** names[0] = first box, names[1] = second box ('' when empty). */
  names: [string, string];
  /** In 1-person mode: has the "+ add 2nd person" box been opened for this shift? */
  second: boolean;
  /** True if this shift was added during the meeting. */
  isNew: boolean;
  changed: ChangedFields;
  /** Excel row this shift came from (null if added). */
  origRow: number | null;
  /** Sport registry entry picked in the ✎ editor (SportRule.id). Unset = match the sport label automatically. */
  sportId?: string;
}

/** A referee/official game slot (Officials tab). One name box per official needed. */
export interface OfficialSlot {
  id: string;
  dayIndex: number;
  sport: string;
  facility: string;
  /** e.g. "6:15" and "8:45" (PM assumed unless AM/PM typed). */
  start: string;
  end: string;
  /** One entry per official box; '' = still open. */
  names: string[];
  /** The sup shift this slot was copied from (its # is used in the description). */
  linkedShiftId: string | null;
  /** Sport registry entry picked in the ✎ editor (SportRule.id). Unset = match the sport label automatically. */
  sportId?: string;
  /**
   * Only on this date (slots built from Fusion Play games, where each week's game count differs).
   * Unset = every week of the draft, like the sup shifts.
   */
  date?: { month: number; day: number };
  /**
   * Built from Fusion Play games: its box count is games at once × officials per game, so
   * "Re-sync official slots" leaves the count alone.
   */
  fromGames?: boolean;
}

export interface Day {
  /** 0 = Sunday ... 6 = Saturday. */
  dayIndex: number;
  name: string;
  /** Where the block lives in the sheet. */
  headerRow: number;
  /** First column of the 5-column block (2 = column B). */
  col: number;
  /** Last row that belonged to this block (a shift or a black-filled row). */
  lastRow: number;
  /** Furthest row we may write to (row before the next header), or null if unlimited. */
  maxRow: number | null;
  /** True once a shift was added to or deleted from this day: the block gets rewritten on export. */
  structureChanged: boolean;
  shifts: Shift[];
}

export interface Draft {
  version: 2;
  fileName: string;
  sheetName: string;
  title: string;
  /** First date in the title, e.g. "Sunday 9/6": month 9, day 6, dayIndex 0. */
  start: { month: number; day: number; dayIndex: number } | null;
  days: Day[];
  roster: Person[];
  /** Column of the "Picking Order" names (R = 18); the "p" marks go one column left. */
  rosterCol: number | null;
  /** 1 (default) or 2 supervisors per shift. */
  supsPerShift: 1 | 2;
  officials: OfficialSlot[];
  /**
   * Dates with no games, e.g. "No Games Monday, 11/23 - Sunday, 11/29" (read from a note on the sheet,
   * editable in the Export window). In a draft that covers several weeks, picks don't repeat on these
   * dates. Any "M/D" or "M/D - M/D" in the text counts. Missing in drafts saved by older versions.
   */
  skip?: string;
  /**
   * True once the picking order was pasted in the app ("Paste order"). The Excel export then rewrites the
   * whole Picking Order list in this order, instead of only adding "p" marks next to the names already there.
   */
  rosterRewrite?: boolean;
  /**
   * The last pick made (1 box, or 2 for a drag-and-drop swap), set by the reducer. Lets a presenter window
   * opened mid-draft show "Latest pick" right away. Missing in drafts saved by older versions.
   */
  lastPicks?: { key: string; name: string }[];
}

export type W2WField =
  | 'employee' | 'date' | 'start' | 'end' | 'position' | 'description'
  | 'sport' | 'facility' | 'number' | 'day' | 'hours' | 'role' | 'text';

export interface W2WColumn {
  header: string;
  field: W2WField;
  /** Only used when field = 'text': a fixed value written in every row. */
  value?: string;
}

export interface PersonSettings {
  /** Full name exactly as it appears in WhenToWork. */
  fullName: string;
  /** Nicknames, e.g. ["Ced"]. */
  aliases: string[];
}

/**
 * One row of the sport registry (Settings → Sports & positions). A shift finds its row by
 * (1) the row picked in its ✎ editor, else (2) its sport label matching this row's label or an alias.
 */
export interface SportRule {
  /** Stable id, so a shift's picked row survives renaming the label. */
  id: string;
  /** Short label as typed on the sheet, e.g. "IN SOC". */
  label: string;
  /** Other spellings that mean this row, e.g. ["Indoor Soccer"]. */
  aliases: string[];
  /** Exact WhenToWork position names. Blank = use the default position. */
  supPosition: string;
  officialPosition: string;
  /** Officials needed per game being played at once (0 = no official slots for this sport). */
  refs: number;
  /**
   * When refs start, for slots built from Fusion Play games: this many minutes before the block's first game,
   * but never before the sup shift (BB: 15 → 5:45 for a 6:00 game). Unset/null = same time as the sups (IWP).
   */
  refLead?: number | null;
  // ---- Building sup shifts from Fusion Play games (skeleton.ts). Unset = the defaults written there. ----
  /** Building written in the Facility column, e.g. "AFC" (Fusion Play doesn't say). */
  facility?: string;
  /** Sup shifts (rows) per time block, e.g. 2 for BB (two sups on at once). Default 1. */
  supCount?: number;
  /** Sups start this many minutes before the first game. Default 30. */
  supLead?: number;
  /** Sups stay this many minutes after the last game starts. Default 60. */
  supStay?: number;
  /** A night longer than this many hours is split into shifts that overlap 15 minutes. Unset = never split. */
  splitOver?: number | null;
}

export interface Settings {
  /** Year used for dates. null = current year. */
  year: number | null;
  /**
   * Show supervisors as "Returners" and "New kids" (from the sheet's "New Kids" header), as at the start of a
   * semester. Off = one "Supervisors" list, in sheet order.
   */
  rosterGroups: boolean;
  /** Times without AM/PM are treated as PM. */
  assumePM: boolean;
  fontSize: number;
  /** Color theme. "system" follows the computer's light/dark setting. */
  theme: 'system' | 'light' | 'dark';
  /** WhenToWork names + nicknames, keyed by Person.id (sups and officials). */
  people: Record<string, PersonSettings>;
  /**
   * Supervisors added in Settings → Roster who aren't on the director's sheet. Kept across weeks:
   * every imported sheet gets them added to its roster (unless the sheet already lists them).
   */
  extraSups: string[];
  /**
   * The last picking order pasted or used (sup names, top = picks first). Fills the "picking order" box when
   * a new week is built from Fusion Play and no draft is open.
   */
  pickingOrder?: string[];
  /** Officials roster: short names (their full names/aliases live in `people` under "o:<name>"). */
  officialsRoster: string[];
  /** The sport registry: one row per sport/format (Indoor vs Outdoor Soccer are separate rows). */
  sports: SportRule[];
  /**
   * Ids of the built-in sport rows (config.json) this browser has already been given. A built-in row added
   * in a later version is added to your list once; deleting it afterwards keeps it deleted.
   */
  sportsSeen?: string[];
  /**
   * True once saved sport rows were given the built-in "refs start" minutes. Rows saved before that field
   * existed (IN SOC, FFB) had none, which means "with the sups". Filled in once; a blank you set later stays.
   */
  refLeadSeen?: boolean;
  /** Fallback WhenToWork positions for shifts whose sport isn't in the registry. */
  positions: { sup: string; official: string };
  /**
   * Employee names from the last WhenToWork export loaded in Settings → Roster. Exported names are checked
   * against it: a name WhenToWork doesn't know imports as an Unassigned shift (looks like an open shift).
   */
  w2wEmployees?: string[];
  /** Position names seen in a WhenToWork export (used to check spelling). */
  knownPositions: string[];
  officials: {
    /** Officials per slot for sports not in the registry. */
    defaultCount: number;
    /** Export empty official boxes as open (unassigned) shifts. */
    exportOpenSlots: boolean;
    /** Employee value for open shifts (blank = unassigned in WhenToWork). */
    openEmployee: string;
  };
  w2w: {
    columns: W2WColumn[];
    dateFormat: string;
    timeFormat: string;
    /** Wrap every CSV value in double quotes. */
    quoteAll: boolean;
    supDescription: string;
    officialDescription: string;
  };
}
