// Matching typed names to roster people (first name, full name, or nickname/alias).
import type { Group, Person, Settings } from '../types';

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

/** WhenToWork full name for a person: from settings, else the column-R name if it has a last name. */
export function fullNameFor(p: Person, settings: Settings): string {
  const fromSettings = settings.people[p.id]?.fullName?.trim();
  if (fromSettings) return fromSettings;
  return p.sheetName.trim().includes(' ') ? p.sheetName.trim() : '';
}
