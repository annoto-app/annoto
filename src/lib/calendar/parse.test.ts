import { describe, it, expect } from 'vitest';
import { NotACalendarError, parseCalendar } from './parse';
import { FROM, TO, WEEKLY, ics, longHistory, vevent } from './fixtures';

const parse = (text: string, address: string | null = null) => parseCalendar(text, { calendarId: 'c1', from: FROM, to: TO, address });
const starts = (title: string, text: string) => parse(text).occurrences.filter((o) => o.title.startsWith(title)).map((o) => o.start);

describe('parseCalendar', () => {
  it('reads the calendar name, and the address when the name is one', () => {
    expect(parse(ics([]))).toMatchObject({ name: 'me@example.com', address: 'me@example.com' });
    expect(parse(ics([], 'Personal'))).toMatchObject({ name: 'Personal', address: null });
  });

  it('keeps a weekly Rome meeting at 10:00 across the end of daylight saving', () => {
    const s = starts('Weekly sync', ics(WEEKLY));
    expect(s).toContain('2026-10-19T08:00:00.000Z');
    expect(s).toContain('2026-10-26T09:00:00.000Z');
  });

  it('drops an excluded date and a cancelled occurrence, and moves an overridden one keeping its original identity', () => {
    const occ = parse(ics(WEEKLY)).occurrences;
    const at = (iso: string) => occ.find((o) => o.start === iso);
    expect(at('2026-11-02T09:00:00.000Z')).toBeUndefined();
    expect(at('2026-11-16T09:00:00.000Z')).toBeUndefined();
    expect(at('2026-11-09T09:00:00.000Z')).toBeUndefined();
    expect(at('2026-11-09T14:00:00.000Z')).toMatchObject({ key: 'w1@2026-11-09T09:00:00.000Z', title: 'Weekly sync (moved)', end: '2026-11-09T14:30:00.000Z' });
    expect(at('2026-10-19T08:00:00.000Z')?.key).toBe('w1@2026-10-19T08:00:00.000Z');
  });

  it('hides cancelled events and the ones the person declined', () => {
    const text = ics([
      vevent('UID:x', 'SUMMARY:Off', 'STATUS:CANCELLED', 'DTSTART:20261020T090000Z', 'DTEND:20261020T100000Z'),
      vevent('UID:d', 'SUMMARY:Declined', 'DTSTART:20261021T090000Z', 'DTEND:20261021T100000Z',
        'ATTENDEE;CN=Alex;PARTSTAT=DECLINED:mailto:alex@x.org', 'ATTENDEE;CN=Tom;PARTSTAT=ACCEPTED:mailto:tom@x.org'),
    ]);
    expect(parse(text, 'ALEX@x.org').occurrences.map((o) => o.title)).toEqual([]);
    expect(parse(text, null).occurrences.map((o) => o.title)).toEqual(['Declined']);
  });

  it('reads all-day events as local days with an exclusive end; no summary reads Busy', () => {
    const [o] = parse(ics([vevent('UID:a', 'DTSTART;VALUE=DATE:20261019', 'DTEND;VALUE=DATE:20261021')])).occurrences;
    expect(o).toMatchObject({ key: 'a', allDay: true, start: '2026-10-19', end: '2026-10-21', title: 'Busy' });
  });

  it('keeps only occurrences inside the window', () => {
    const text = ics([
      vevent('UID:old', 'SUMMARY:Old', 'DTSTART:20250101T090000Z', 'DTEND:20250101T100000Z'),
      vevent('UID:in', 'SUMMARY:In', 'DTSTART:20261020T090000Z', 'DTEND:20261020T100000Z'),
      vevent('UID:far', 'SUMMARY:Far', 'DTSTART:20280101T090000Z', 'DTEND:20280101T100000Z'),
    ]);
    expect(parse(text).occurrences.map((o) => o.key)).toEqual(['in']);
  });

  it('keeps each email; leaves out groups, Google rooms and groups, and people who declined; a CN that is an address is no CN', () => {
    const [o] = parse(ics([vevent('UID:p1', 'SUMMARY:Sync', 'DTSTART:20261020T090000Z', 'DTEND:20261020T100000Z',
      'ORGANIZER;CN=Tom:mailto:Tom@X.org',
      'ATTENDEE;CN=sam.rivera@x.org:mailto:sam.rivera@x.org',
      'ATTENDEE;CUTYPE=GROUP;CN=SW Team:mailto:sw@x.org',
      'ATTENDEE;CN=Blue Room:mailto:c_188@resource.calendar.google.com',
      'ATTENDEE;CN=Team cal:mailto:abc@group.calendar.google.com',
      'ATTENDEE;CN=Anna;PARTSTAT=DECLINED:mailto:anna@x.org',
      'ATTENDEE:mailto:info@x.org')]), 'alex@x.org').occurrences;
    expect(o.attendees).toEqual([
      { name: 'Tom', email: 'tom@x.org' },
      { name: 'Sam Rivera', email: 'sam.rivera@x.org' },
      { name: 'Info', email: 'info@x.org' },
    ]);
  });

  it('an address that is not an email (Outlook hides them) is no key; people with one stay apart, by name', () => {
    const [o] = parse(ics([vevent('UID:p2', 'SUMMARY:Sync', 'DTSTART:20261020T090000Z', 'DTEND:20261020T100000Z',
      'ORGANIZER;CN=John Smith:invalid:nomail',
      'ATTENDEE;CN=Jane Doe:invalid:nomail',
      'ATTENDEE;CN=Ann:mailto:')]), 'alex@x.org').occurrences;
    expect(o.attendees).toEqual([{ name: 'John Smith', email: null }, { name: 'Jane Doe', email: null }, { name: 'Ann', email: null }]);
  });

  it('an address never becomes a name: stripped from a CN, and an address with no words in it gives none', () => {
    const [o] = parse(ics([vevent('UID:p3', 'SUMMARY:Sync', 'DTSTART:20261020T090000Z', 'DTEND:20261020T100000Z',
      'ATTENDEE;CN=Tom (tom@x.org):mailto:tom@x.org',
      'ATTENDEE;CN=<ann@x.org>:mailto:ann@x.org',
      'ATTENDEE:mailto:_@x.org')]), 'alex@x.org').occurrences;
    expect(o.attendees).toEqual([{ name: 'Tom', email: 'tom@x.org' }, { name: 'Ann', email: 'ann@x.org' }]);
  });

  it('lists the organiser first, then attendees by name — taken from the address when the invite has none — without rooms or the person', () => {
    const [o] = parse(ics([vevent('UID:m', 'SUMMARY:Sync', 'DTSTART:20261020T090000Z', 'DTEND:20261020T100000Z',
      'ORGANIZER;CN=Tom:mailto:tom@x.org',
      'ATTENDEE;CN=Tom:mailto:tom@x.org',
      'ATTENDEE;CN=Sam Rivera:mailto:sam@x.org',
      'ATTENDEE:mailto:anna@x.org',
      'ATTENDEE:mailto:leo.van-dyke@x.org',
      'ATTENDEE;CUTYPE=RESOURCE;CN=Room 1:mailto:room@x.org',
      'ATTENDEE;CN=Alex:mailto:alex@x.org',
      'LOCATION: Main room ', 'DESCRIPTION:Agenda\\nNext steps')]), 'alex@x.org').occurrences;
    expect(o.attendees).toEqual([
      { name: 'Tom', email: 'tom@x.org' }, { name: 'Sam Rivera', email: 'sam@x.org' },
      { name: 'Anna', email: 'anna@x.org' }, { name: 'Leo Van Dyke', email: 'leo.van-dyke@x.org' },
    ]);
    expect(o.location).toBe('Main room');
    expect(o.description).toBe('Agenda\nNext steps');
  });

  it("reads a time zone the file names but does not define through the system's zone data", () => {
    const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', vevent('UID:ny', 'SUMMARY:NY call', 'DTSTART;TZID=America/New_York:20261020T090000',
      'DTEND;TZID=America/New_York:20261020T100000', 'RRULE:FREQ=WEEKLY;COUNT=3'), 'END:VCALENDAR'].join('\r\n');
    // 09:00 in New York: 13:00Z in daylight time, 14:00Z after the US change on 1 November.
    expect(parse(text).occurrences.map((o) => o.start)).toEqual(['2026-10-20T13:00:00.000Z', '2026-10-27T13:00:00.000Z', '2026-11-03T14:00:00.000Z']);
  });

  it('skips an event it cannot read instead of failing the whole calendar', () => {
    const text = ics([vevent('UID:bad', 'SUMMARY:Broken'), vevent('UID:ok', 'SUMMARY:Fine', 'DTSTART:20261020T090000Z', 'DTEND:20261020T100000Z')]);
    expect(parse(text).occurrences.map((o) => o.title)).toEqual(['Fine']);
  });

  it('refuses a page that is not a calendar', () => {
    expect(() => parse('<html><body>Sign in</body></html>')).toThrow(NotACalendarError);
  });

  it('parses years of history quickly: 5,000 past meetings and 200 weekly series since 2020', () => {
    const text = longHistory(5000, 200);
    const t0 = performance.now();
    const { occurrences } = parseCalendar(text, { calendarId: 'c1', from: new Date('2026-07-21T00:00:00Z'), to: new Date('2027-10-19T00:00:00Z'), address: null });
    // ~1 s on an idle machine, ~2 s beside a Rust build, 5–8 s inside the full parallel suite: the
    // budget guards against a slow (e.g. quadratic: minutes) parse, not against a busy computer.
    expect(performance.now() - t0).toBeLessThan(20_000);
    expect(occurrences.filter((o) => o.title.startsWith('Series')).length).toBeGreaterThan(200 * 60);
  }, 30_000);
});
