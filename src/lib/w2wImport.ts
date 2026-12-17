// Read a WhenToWork schedule export (CSV) to auto-fill full names and position names.
import type { Draft, Settings } from '../types';
import { fullNameFor } from './roster';

/** Minimal CSV parser that handles quoted values ("a, b" and "" escapes). */
export function parseCSV(text: string): string[][] {
  text = text.replace(/^\uFEFF/, ''); // invisible "byte order mark" some programs put at the start
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export interface W2WExportData {
  /** employee name -> positions they worked in the export */
  employees: Map<string, Set<string>>;
  positions: string[];
}

/** The first header that passes one of the tests, trying the tests in order (best first). */
function pickColumn(head: string[], tests: ((h: string) => boolean)[]): number {
  for (const test of tests) {
    const i = head.findIndex(test);
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * Find the employee and position columns by their header names.
 * A real WhenToWork export has "Employee Number" (often blank) before "Employee Name", and "Position ID"
 * (a number) before "Position Name", so a "...name" header is preferred, and ID/number columns are skipped.
 */
export function readW2WExport(csv: string): W2WExportData {
  const rows = parseCSV(csv.replace(/^﻿/, ''));
  if (rows.length < 2) throw new Error('That CSV has no data rows.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const isIdColumn = (h: string) => /\b(id|number|no|#)\b/.test(h);
  const nameCol = pickColumn(head, [
    (h) => h.includes('employee') && h.includes('name'),
    (h) => h.includes('employee') && !isIdColumn(h),
    (h) => h.includes('name') && !h.includes('position') && !isIdColumn(h),
  ]);
  const posCol = pickColumn(head, [
    (h) => h.includes('position') && h.includes('name'),
    (h) => h.includes('position') && !isIdColumn(h),
  ]);
  if (nameCol < 0) throw new Error('Could not find an "employee" column in that CSV.');
  const employees = new Map<string, Set<string>>();
  const positions = new Set<string>();
  for (const r of rows.slice(1)) {
    const name = (r[nameCol] ?? '').trim();
    const pos = posCol >= 0 ? (r[posCol] ?? '').trim() : '';
    if (pos) positions.add(pos);
    if (!name || /^(open|unassigned)/i.test(name)) continue;
    if (!employees.has(name)) employees.set(name, new Set());
    if (pos) employees.get(name)!.add(pos);
  }
  return { employees, positions: [...positions].sort() };
}

/** First name from "First Last" or "Last, First". */
export function firstNameOf(full: string): string {
  const t = full.trim();
  return (t.includes(',') ? t.split(',')[1] : t).trim().split(/\s+/)[0] ?? '';
}

export interface ApplyResult {
  settings: Settings;
  report: string[];
}

/**
 * Fill in missing WhenToWork names for sups (matching first names, only when exactly one person
 * matches), add people who worked official/ref positions to the officials roster, and remember
 * the position names.
 */
export function applyW2WExport(data: W2WExportData, draft: Draft | null, settings: Settings): ApplyResult {
  const next: Settings = structuredClone(settings);
  const report: string[] = [];
  const all = [...data.employees.keys()];
  const byFirst = (first: string) => all.filter((n) => firstNameOf(n).toLowerCase() === first.toLowerCase());

  next.knownPositions = [...new Set([...settings.knownPositions, ...data.positions])].sort();
  // Names checked in the Export window. Added to the ones from earlier files: an export only lists people
  // who had shifts in it, so loading a few different weeks builds up the whole staff.
  const before = new Set(settings.w2wEmployees ?? []);
  next.w2wEmployees = [...new Set([...before, ...all])].sort();
  const newNames = next.w2wEmployees.length - before.size;
  report.push(`Found ${all.length} employees (${newNames} new, ${next.w2wEmployees.length} known in all) and ${data.positions.length} position names.`);

  // Sups from the sheet
  for (const p of draft?.roster ?? []) {
    if (next.people[p.id]?.fullName?.trim()) continue; // already mapped by hand
    const exact = all.find((n) => n.toLowerCase() === p.sheetName.toLowerCase());
    const matches = exact ? [exact] : byFirst(p.short);
    if (matches.length === 1) {
      next.people[p.id] = { aliases: next.people[p.id]?.aliases ?? [], fullName: matches[0] };
      report.push(`Sup ${p.short} → ${matches[0]}`);
    } else if (matches.length > 1) report.push(`Sup ${p.short}: several matches (${matches.join(', ')}). Pick one in Settings.`);
    else report.push(`Sup ${p.short}: no match in the WhenToWork file.`);
  }

  // Officials: anyone who worked an official/ref/umpire position
  const isOfficialPos = (pos: string) => /offic|ref|ump/i.test(pos);
  const existing = new Set(next.officialsRoster.map((s) => s.toLowerCase()));
  const knownFull = new Set(Object.values(next.people).map((p) => p.fullName.toLowerCase()));
  let added = 0;
  for (const [name, poss] of data.employees) {
    if (![...poss].some(isOfficialPos) || knownFull.has(name.toLowerCase())) continue;
    let short = firstNameOf(name);
    if (existing.has(short.toLowerCase())) {
      const last = name.includes(',') ? name.split(',')[0].trim() : name.trim().split(/\s+/).slice(-1)[0];
      short = `${short} ${last[0] ?? ''}.`;
    }
    if (existing.has(short.toLowerCase())) continue;
    existing.add(short.toLowerCase());
    next.officialsRoster.push(short);
    next.people[`o:${short.toLowerCase()}`] = { fullName: name, aliases: [] };
    added++;
  }
  report.push(`Added ${added} officials to the officials roster.`);
  return { settings: next, report };
}
