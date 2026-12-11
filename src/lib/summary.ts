// "Who works when": plain text sorted by person, handy to paste into an email.
import type { Draft, Settings } from '../types';
import { assignments, personStats, type Assignment } from './draft';
import { DAY_NAMES, dateForDay, formatDate, formatTime } from './time';
import { fullNameFor } from './roster';
import { effectiveYear } from './w2w';

export function whoWorksWhen(draft: Draft, settings: Settings): string {
  const list = assignments(draft, settings);
  const stats = personStats(list);
  const year = effectiveYear(settings);
  const byPerson = new Map<string, Assignment[]>();
  for (const a of list) byPerson.set(a.pid, [...(byPerson.get(a.pid) ?? []), a]);

  const blocks = [...byPerson.values()]
    .map((items) => {
      const p = items[0].person;
      const name = p ? fullNameFor(p, settings) || p.sheetName : items[0].text;
      const sorted = [...items].sort((a, b) => a.dayIndex - b.dayIndex || (a.range?.start ?? 0) - (b.range?.start ?? 0));
      return { name, items: sorted, st: stats.get(items[0].pid)! };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const lines: string[] = [draft.title, ''];
  for (const b of blocks) {
    lines.push(`${b.name} (${b.st.shifts} shift${b.st.shifts === 1 ? '' : 's'}, ${b.st.hours} hrs)`);
    for (const a of b.items) {
      const date = draft.start ? formatDate(dateForDay(draft.start, a.dayIndex, year), 'ddd M/D') : DAY_NAMES[a.dayIndex];
      const time = a.range ? `${formatTime(a.range.start, 'h:mm A')} - ${formatTime(a.range.end, 'h:mm A')}` : '(time?)';
      const role = a.role === 'sup' ? 'Sup' : 'Official';
      lines.push(`   ${date}  ${time}  ${role}: ${a.sport} @ ${a.facility} (#${a.number})`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
