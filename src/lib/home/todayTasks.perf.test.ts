// @vitest-environment node
// A wall-clock check, run alone by `npm run test:perf` (CI too): the Home works Today out again every minute and on
// every change to a to-do.
import { expect, it } from 'vitest';
import { keepOrder, todayTasks } from './todayTasks';
import { NOW, TODAY, task } from './fixtures';
import { addDays } from '../date/day';

it('stays fast on a big workspace: 20,000 to-dos, 4,000 of them late', () => {
  const tasks = Array.from({ length: 20_000 }, (_, i) => task(`t${i}`, `n${i % 5_000}`, i % 5 === 0 ? addDays(TODAY, -(i % 300) - 1) : i % 5 === 1 ? null : addDays(TODAY, (i % 40) + 1)));
  const started = performance.now();
  const ids = todayTasks(tasks, [], TODAY, NOW).map((r) => r.id);
  expect(keepOrder(ids, ids)).toHaveLength(4_000);
  expect(performance.now() - started).toBeLessThan(200); // about 3 ms here
});
