/** ICS test fixtures for the calendar parser (spec 2026-10-19 LifeOS piece 2). */

export const FROM = new Date('2026-10-01T00:00:00.000Z');
export const TO = new Date('2026-12-31T00:00:00.000Z');

export const ROME_TZ = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Rome',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
].join('\r\n');

/** One VEVENT from its content lines. */
export const vevent = (...lines: string[]): string => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');

/** A calendar file holding the Rome time zone and the given events. */
export function ics(events: string[], name = 'me@example.com'): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', `X-WR-CALNAME:${name}`, ROME_TZ, ...events, 'END:VCALENDAR', ''].join('\r\n');
}

/** Every Monday 10:00–10:30 in Rome from 12 Oct 2026, one Monday removed and one moved. */
export const WEEKLY = [
  vevent('UID:w1', 'SUMMARY:Weekly sync', 'DTSTART;TZID=Europe/Rome:20261012T100000', 'DTEND;TZID=Europe/Rome:20261012T103000',
    'RRULE:FREQ=WEEKLY;BYDAY=MO', 'EXDATE;TZID=Europe/Rome:20261102T100000'),
  vevent('UID:w1', 'RECURRENCE-ID;TZID=Europe/Rome:20261109T100000', 'SUMMARY:Weekly sync (moved)',
    'DTSTART;TZID=Europe/Rome:20261109T150000', 'DTEND;TZID=Europe/Rome:20261109T153000'),
  vevent('UID:w1', 'RECURRENCE-ID;TZID=Europe/Rome:20261116T100000', 'STATUS:CANCELLED',
    'DTSTART;TZID=Europe/Rome:20261116T100000', 'DTEND;TZID=Europe/Rome:20261116T103000'),
];

/**
 * A heavy real calendar: `singles` one-off meetings spread over the five years before the
 * window and `series` open weekly meetings running since 2020.
 */
export function longHistory(singles: number, series: number): string {
  const day = (i: number) => {
    const d = new Date(Date.UTC(2021, 9, 1) + (i % 1800) * 86_400_000);
    return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  };
  return ics([
    ...Array.from({ length: singles }, (_, i) => vevent(`UID:one${i}`, `SUMMARY:Call ${i}`, `DTSTART:${day(i)}T090000Z`, `DTEND:${day(i)}T093000Z`)),
    ...Array.from({ length: series }, (_, i) => vevent(`UID:s${i}`, `SUMMARY:Series ${i}`, 'DTSTART;TZID=Europe/Rome:20200106T090000', 'DTEND;TZID=Europe/Rome:20200106T093000', 'RRULE:FREQ=WEEKLY')),
  ]);
}
