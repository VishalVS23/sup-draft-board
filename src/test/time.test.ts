import { describe, expect, it } from 'vitest';
import { dateForDay, formatDate, formatTime, overlaps, parseTimeRange, parseTitleStart } from '../lib/time';

const t = (s: string) => {
  const r = parseTimeRange(s)!;
  return `${formatTime(r.start, 'h:mm A')}-${formatTime(r.end, 'h:mm A')}`;
};

describe('time parsing with messy spacing', () => {
  it.each([
    ['6:30 - 10:00', '6:30 PM-10:00 PM'],
    ['6:00- 8:30', '6:00 PM-8:30 PM'],
    ['6:30 -10:00', '6:30 PM-10:00 PM'],
    ['6:00-8:30', '6:00 PM-8:30 PM'],
    ['  7 – 9  ', '7:00 PM-9:00 PM'],
    ['6:15 to 8:45', '6:15 PM-8:45 PM'],
    ['10:00 - 12:00', '10:00 PM-12:00 AM'],
    ['11:30 am - 1 pm', '11:30 AM-1:00 PM'],
  ])('%s', (input, expected) => expect(t(input)).toBe(expected));

  it('returns null for junk', () => {
    expect(parseTimeRange('TBD')).toBeNull();
    expect(parseTimeRange('')).toBeNull();
  });

  it('formats 24-hour too', () => expect(formatTime(18 * 60 + 5, 'HH:mm')).toBe('18:05'));
});

describe('overlap detection', () => {
  const r = (s: string) => parseTimeRange(s)!;
  it('overlapping ranges', () => expect(overlaps(r('6:00 - 8:30'), r('8:00 - 10:00'))).toBe(true));
  it('back-to-back is fine', () => expect(overlaps(r('6:00 - 8:30'), r('8:30 - 10:00'))).toBe(false));
  it('one inside another', () => expect(overlaps(r('6:00 - 10:00'), r('7:00 - 8:00'))).toBe(true));
  it('separate', () => expect(overlaps(r('6:00 - 7:00'), r('8:00 - 9:00'))).toBe(false));
});

describe('dates from the title', () => {
  it('maps weekdays to dates', () => {
    const start = parseTitleStart('Supervisor Draft - Sunday 9/6 - Friday 9/11')!;
    expect(formatDate(dateForDay(start, 5, 2026), 'MM/DD/YYYY')).toBe('09/11/2026');
  });
  it('rolls over month ends', () => {
    const start = parseTitleStart('Supervisor Draft - Sunday 12/27 - Friday 1/1')!;
    expect(formatDate(dateForDay(start, 5, 2026), 'M/D/YYYY')).toBe('1/1/2027');
  });
});
