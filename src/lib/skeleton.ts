// Build a week's sup shifts (the "skeleton") from a Fusion Play game export, the way the director does by hand.
//
// For each weekday and sport, look at every game start time on that weekday (all weeks in the file):
//   shift start = first game − "sups arrive" minutes (default 30)
//   shift end   = last game start + "sups stay" minutes (default 60)
//   e.g. BB games 6:00 to 10:00 → 5:30 - 11:00. Water polo 7:30 to 9:00, arrive 45 / stay 45 → 6:45 - 9:45.
// A night longer than the sport's "split" hours becomes two shifts. The games are divided where the two
// shifts come out closest in length, and the second sup comes 15 minutes before their first game:
//   BB 5:30 - 11:00 (split over 4 h) → 5:30 - 8:00 (games 6, 7) and 7:45 - 11:00 (games 8, 9, 10).
// Each time block gets "sups per shift" rows (BB: 2). These rules matched the real Draft 8 for 11/15.
// The settings live in Settings → Sports & positions; sports with no row use the defaults below.
//
// Sports with games on only some weeks of a multi-week file get "(Only 12/4)" in their name (see weeks.ts),
// and dates with no games at all (a break) become the "No Games" note.
import type { Settings } from '../types';
import { sportRuleForGame, type Game } from './coverage';
import { DAY_NAMES, formatTime } from './time';

export const DEFAULT_SUP_LEAD = 30;
export const DEFAULT_SUP_STAY = 60;
/** When a night is split, the second sup arrives this many minutes before their first game. */
export const HANDOFF = 15;

/** One sup shift row, before it is written to the sheet. Times are minutes after midnight. */
export interface SkeletonShift {
  sport: string;
  facility: string;
  start: number;
  end: number;
}

export interface Skeleton {
  /** "Supervisor Draft - Sunday 11/15 - Tuesday 12/8" */
  title: string;
  /** File name for the sheet, e.g. "Supervisor Draft - Sunday 11-15 - Tuesday 12-8.xlsx" */
  fileName: string;
  /** Shifts per weekday (0 = Sunday), in the order they go on the sheet. Weekdays with no games are missing. */
  days: Map<number, SkeletonShift[]>;
  /** No-games text for the sheet's note, e.g. "11/23 - 11/26", or '' */
  skip: string;
  /** Plain-English notes for the preview screen. */
  notes: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayKey = (d: Date) => d.toDateString();
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;

/** "5:30 - 8:00" like the director writes it. Morning times get "AM" so they aren't read as evening. */
export function shiftTimeText(start: number, end: number): string {
  const t = (m: number) => formatTime(m, m % 1440 < 12 * 60 ? 'h:mm A' : 'h:mm');
  return `${t(start)} - ${t(end)}`;
}

/**
 * Split one night's game start times (sorted, no repeats) into shifts no longer than `maxMinutes`.
 * Returns the start times of each shift's games. Splits in two where the lengths come out most even,
 * and splits again if a part is still too long. One start time can't be split further.
 */
export function splitNight(starts: number[], lead: number, stay: number, maxMinutes: number | null): number[][] {
  const length = (part: number[], first: boolean) => part[part.length - 1] + stay - (part[0] - (first ? lead : HANDOFF));
  const go = (part: number[], first: boolean): number[][] => {
    if (!maxMinutes || part.length < 2 || length(part, first) <= maxMinutes) return [part];
    let best = 1, bestDiff = Infinity;
    for (let k = 1; k < part.length; k++) {
      const diff = Math.abs(length(part.slice(0, k), first) - length(part.slice(k), false));
      if (diff < bestDiff) { best = k; bestDiff = diff; }
    }
    return [...go(part.slice(0, best), first), ...go(part.slice(best), false)];
  };
  return go(starts, true);
}

/** Merge dates into "11/23 - 11/26, 11/29" text. `gapOk(d)` = a day between two dates that doesn't break a run. */
function datesText(dates: Date[], gapOk: (d: Date) => boolean): string {
  const runs: [Date, Date][] = [];
  for (const d of [...dates].sort((a, b) => a.getTime() - b.getTime())) {
    const last = runs[runs.length - 1];
    if (last) {
      let joined = true;
      for (let g = addDays(last[1], 1); g < d; g = addDays(g, 1)) if (!gapOk(g)) joined = false;
      if (joined) { last[1] = d; continue; }
    }
    runs.push([d, d]);
  }
  return runs.map(([a, b]) => (a.getTime() === b.getTime() ? md(a) : `${md(a)} - ${md(b)}`)).join(', ');
}

/** Build the skeleton from the games in a Fusion Play export. Throws if there are no games. */
export function buildSkeleton(games: Game[], settings: Settings): Skeleton {
  if (!games.length) throw new Error('No games were found in that file.');
  const notes: string[] = [];
  const first = new Date(Math.min(...games.map((g) => g.date.getTime())));
  const last = new Date(Math.max(...games.map((g) => g.date.getTime())));
  const gameDays = new Set(games.map((g) => dayKey(g.date)));

  // Group games by weekday + sport (the sport's registry row, else the Fusion Play name as written).
  type Group = { dayIndex: number; order: number; label: string; rule: ReturnType<typeof sportRuleForGame>; games: Game[] };
  const groups = new Map<string, Group>();
  const unknown = new Set<string>();
  for (const g of games) {
    const rule = sportRuleForGame(g.sport, settings);
    if (!rule) unknown.add(g.sport);
    // A sport with no row: its name before " - " ("Flag Football - Men's" → "Flag Football"), so its leagues share shifts.
    const label = rule?.label || g.sport.split(' - ')[0].trim() || g.sport.trim();
    const key = `${g.dayIndex}|${rule?.id ?? label.toLowerCase()}`;
    if (!groups.has(key)) {
      const order = rule ? settings.sports.indexOf(rule) : settings.sports.length;
      groups.set(key, { dayIndex: g.dayIndex, order, label, rule, games: [] });
    }
    groups.get(key)!.games.push(g);
  }

  // Dates with no games at all, on a weekday that normally has games: a break ("No Games ...").
  // "Normally" = games on 2 or more of that weekday's dates, so a one-off night (Cornhole on one Friday)
  // doesn't turn every other Friday into a no-games date. A one-week file: every weekday with games.
  const datesPerWeekday = new Map<number, Set<string>>();
  for (const g of games) datesPerWeekday.set(g.dayIndex, (datesPerWeekday.get(g.dayIndex) ?? new Set()).add(dayKey(g.date)));
  const oneWeek = last.getTime() - first.getTime() < 7 * DAY_MS;
  const weekdays = new Set([...datesPerWeekday].filter(([, dates]) => oneWeek || dates.size >= 2).map(([d]) => d));
  const skipped: Date[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) if (weekdays.has(d.getDay()) && !gameDays.has(dayKey(d))) skipped.push(d);
  const skipText = datesText(skipped, (d) => !weekdays.has(d.getDay()));
  const isSkipped = (d: Date) => skipped.some((s) => dayKey(s) === dayKey(d));

  const days = new Map<number, SkeletonShift[]>();
  const sorted = [...groups.values()].sort((a, b) => a.dayIndex - b.dayIndex || a.order - b.order || a.label.localeCompare(b.label));
  for (const grp of sorted) {
    const rule = grp.rule;
    const lead = rule?.supLead ?? DEFAULT_SUP_LEAD;
    const stay = rule?.supStay ?? DEFAULT_SUP_STAY;
    const count = Math.max(1, Math.floor(rule?.supCount ?? 1));
    const split = rule?.splitOver ? rule.splitOver * 60 : null;

    // Games on only some of this weekday's dates (e.g. one Friday): name the dates, "(Only 12/4)".
    const dates: Date[] = [];
    for (let d = addDays(first, (grp.dayIndex - first.getDay() + 7) % 7); d <= last; d = addDays(d, 7)) if (!isSkipped(d)) dates.push(d);
    const withGames = new Set(grp.games.map((g) => dayKey(g.date)));
    const only = dates.length > 1 && withGames.size < dates.length
      ? ` (Only ${datesText(dates.filter((d) => withGames.has(dayKey(d))), () => false)})`
      : '';

    const starts = [...new Set(grp.games.map((g) => g.start))].sort((a, b) => a - b);
    const parts = splitNight(starts, lead, stay, split);
    // Building: the sport's setting, else the place most of its games are at (if the file says; Fusion Play doesn't).
    const places = grp.games.map((g) => g.facility.trim()).filter(Boolean);
    const common = places.sort((a, b) => places.filter((x) => x === b).length - places.filter((x) => x === a).length)[0] ?? '';
    const facility = rule?.facility || common;
    const list = days.get(grp.dayIndex) ?? [];
    parts.forEach((part, i) => {
      const start = part[0] - (i === 0 ? lead : HANDOFF);
      const end = part[part.length - 1] + stay;
      for (let n = 0; n < count; n++) list.push({ sport: grp.label + only, facility, start, end });
    });
    days.set(grp.dayIndex, list);
  }

  const weeks = Math.floor(Math.round((last.getTime() - first.getTime()) / DAY_MS) / 7) + 1;
  const title = `Supervisor Draft - ${DAY_NAMES[first.getDay()]} ${md(first)} - ${DAY_NAMES[last.getDay()]} ${md(last)}`;
  notes.push(
    `Built from ${games.length} Fusion Play game${games.length === 1 ? '' : 's'}, ${md(first)} to ${md(last)}` +
      `${weeks > 1 ? ` (${weeks} weeks: each pick repeats every week)` : ''}.`,
  );
  if (skipText) notes.push(`No games on ${skipText}, so those dates are skipped. Change this in Export if it's wrong.`);
  if (unknown.size)
    notes.push(
      `Not in Settings → Sports & positions, so default times were used (arrive ${DEFAULT_SUP_LEAD} min before, stay ` +
        `${DEFAULT_SUP_STAY} min after the last game, no building): ${[...unknown].sort().join(', ')}. Add a row or alias for each.`,
    );
  const noBuilding = [...new Set(sorted.filter((g) => g.rule && !g.rule.facility).map((g) => g.label))];
  if (noBuilding.length) notes.push(`No building set for ${noBuilding.join(', ')} (Settings → Sports & positions).`);

  return {
    title,
    fileName: `${title.replace(/\//g, '-')}.xlsx`,
    days,
    skip: skipText,
    notes,
  };
}
