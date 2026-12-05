// @vitest-environment node
// A wall-clock check, run alone by `npm run test:perf` (CI too): inside the parallel suite a busy computer, not the
// code, decides how long it takes.
import { expect, it } from 'vitest';
import { parseCalendar } from './parse';
import { longHistory } from './fixtures';

it('parses years of history quickly: 5,000 past meetings and 200 weekly series since 2020', () => {
  const text = longHistory(5000, 200);
  const t0 = performance.now();
  const { occurrences } = parseCalendar(text, { calendarId: 'c1', from: new Date('2026-07-21T00:00:00Z'), to: new Date('2027-10-19T00:00:00Z'), address: null });
  // ~1 s on an idle machine, ~3 s on a busy one: the budget guards against a slow (e.g. quadratic: minutes) parse.
  expect(performance.now() - t0).toBeLessThan(10_000);
  expect(occurrences.filter((o) => o.title.startsWith('Series')).length).toBeGreaterThan(200 * 60);
}, 30_000); // building the 5,000-meeting file takes time too, outside the budget
