// Matching typed names to roster people (first name, full name, or nickname/alias).
import type { Draft, Group, Person, Settings } from '../types';

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** All the strings that should resolve to this person (lower-case). */
export function namesFor(p: Person, settings: Settings): string[] {
  const ps = settings.people[p.id];
  const list = [p.short, p.sheetName, ps?.fullName ?? '', ...(ps?.aliases ?? [])];
  return list.map(norm).filter(Boolean);
}

/** Find the roster person a typed name refers to, or null if not on the roster. */
export function resolvePerson(text: string, roster: Person[], settings: Settings): Person | null {
  const t = norm(text);
  if (!t) return null;
  return roster.find((p) => namesFor(p, settings).includes(t)) ?? null;
}

/**
 * Autocomplete: people matching what's been typed, best first.
 * Exact match > starts-with > contains. People in `preferGroup` come first within each rank.
 */
export function suggest(
  text: string,
  roster: Person[],
  settings: Settings,
  preferGroup?: Group,
): Person[] {
  const t = norm(text);
  if (!t) return [];
  const scored: { p: Person; score: number }[] = [];
  roster.forEach((p, i) => {
    const names = namesFor(p, settings);
    let score = -1;
    if (names.includes(t)) score = 300;
    else if (names.some((n) => n.startsWith(t) || n.split(' ').some((w) => w.startsWith(t)))) score = 200;
    else if (names.some((n) => n.includes(t))) score = 100;
    if (score < 0) return;
    if (preferGroup && p.group === preferGroup) score += 50;
    scored.push({ p, score: score - i / 1000 }); // keep picking order as a tie-breaker
  });
  return scored.sort((a, b) => b.score - a.score).map((s) => s.p);
}

/** Short first names from column R. If two people share a first name, add a last initial. */
export function makeShortNames(sheetNames: string[]): string[] {
  const first = sheetNames.map((n) => n.trim().split(/\s+/)[0]);
  return sheetNames.map((n, i) => {
    const dup = first.filter((f) => f.toLowerCase() === first[i].toLowerCase()).length > 1;
    const parts = n.trim().split(/\s+/);
    return dup && parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : first[i];
  });
}

/**
 * A pasted picking order → clean lines, top = picks first. One name per line (or comma-separated if it's
 * all on one line). Numbering and bullets ("1.", "2)", "-", "•") are removed. A "New Kids" line is kept
 * (it starts the new-staff group). Repeated names are dropped.
 */
export function parseOrderList(text: string): string[] {
  const lines = text.includes('\n') ? text.split(/\r?\n/) : text.split(',');
  const out: string[] = [];
  for (const raw of lines) {
    const name = raw.replace(/^\s*(\d+\s*[.)\-:]?|[-•*])\s*/, '').replace(/\s+/g, ' ').trim();
    if (name && !out.some((x) => norm(x) === norm(name))) out.push(name);
  }
  return out;
}

/**
 * Match pasted names to people the app already knows (this draft's roster, the last picking order), so
 * "Ced" or "Cedrick Johnson" keeps Cedrick's saved WhenToWork name. A known person keeps their name as
 * first written; anyone else is new. Returns the names to use, in order, plus the ones never seen before.
 */
export function matchOrder(lines: string[], known: Person[], settings: Settings): { names: string[]; isNew: string[] } {
  const names: string[] = [];
  const isNew: string[] = [];
  for (const line of lines) {
    if (/^new\s*kids?$/i.test(line)) { names.push(line); continue; }
    const p = resolvePerson(line, known, settings);
    if (p) names.push(p.sheetName);
    else { names.push(line); isNew.push(line); }
  }
  return { names, isNew };
}

/** People from a list of names (as matchOrder gives them), with short names. A "New Kids" line starts that group. */
export function peopleFromNames(names: string[]): Person[] {
  const raw: { name: string; group: Group }[] = [];
  let group: Group = 'returner';
  for (const n of names) {
    if (/^new\s*kids?$/i.test(n)) { group = 'new'; continue; }
    raw.push({ name: n.trim(), group });
  }
  const shorts = makeShortNames(raw.map((x) => x.name));
  return raw.map((x, i) => ({ id: x.name.toLowerCase(), sheetName: x.name, short: shorts[i], group: x.group, row: null }));
}

/** Everyone the app already knows by name: this draft's roster plus the last picking order. */
export function knownSups(draft: Draft | null, settings: Settings): Person[] {
  const list = [...(draft?.roster ?? [])];
  for (const p of peopleFromNames(settings.pickingOrder ?? [])) if (!list.some((x) => x.id === p.id)) list.push(p);
  return list;
}

/** WhenToWork full name for a person: from settings, else the column-R name if it has a last name. */
export function fullNameFor(p: Person, settings: Settings): string {
  const fromSettings = settings.people[p.id]?.fullName?.trim();
  if (fromSettings) return fromSettings;
  return p.sheetName.trim().includes(' ') ? p.sheetName.trim() : '';
}

/** Is this name already on the roster? Matches the full sheet name or the short name, ignoring case. */
export function onRoster(name: string, roster: Person[]): boolean {
  const n = name.trim().toLowerCase();
  return roster.some((p) => p.sheetName.toLowerCase() === n || p.short.toLowerCase() === n);
}

/**
 * Add the supervisors kept in Settings (people not on the director's sheet) to a newly imported draft.
 * Returns which were added, and which the sheet already lists (those can be dropped from Settings).
 */
export function carryOverSups(draft: Draft, extraSups: string[]): { added: string[]; onSheet: string[] } {
  const added: string[] = [];
  const onSheet: string[] = [];
  for (const raw of extraSups) {
    const name = raw.trim();
    if (!name) continue;
    if (onRoster(name, draft.roster)) {
      onSheet.push(name);
      continue;
    }
    draft.roster.push({ id: name.toLowerCase(), sheetName: name, short: name.split(/\s+/)[0], group: 'extra', row: null });
    added.push(name);
  }
  return { added, onSheet };
}
