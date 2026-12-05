// @vitest-environment node
// A wall-clock check, run alone by `npm run test:perf` (CI too): inside the parallel suite a busy computer, not the
// code, decides how long it takes.
import { expect, it } from 'vitest';
import { projectsInMotion } from './projects';
import { NOW, TODAY, obj, task, type } from './fixtures';

const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400e3).toISOString();
const TYPES = [
  type('td', 'Daily Note'),
  type('tproj', 'Project'),
  type('tm', 'Meeting', [{ id: 'date', name: 'Date', kind: 'date' }, { id: 'rel', name: 'Related to', kind: 'object' }]),
];

it('stays fast on a big workspace: 20,000 notes, 600 projects, 60,000 links', () => {
  const P = 600, N = 20_000;
  const objects = [
    ...Array.from({ length: P }, (_, i) => obj(`p${i}`, 'tproj', `Project ${i}`, {}, daysAgo(1))),
    ...Array.from({ length: N }, (_, i) => obj(`o${i}`, 'tm', `Meeting ${i}`, { date: TODAY, rel: [`p${i % P}`] })),
  ];
  const links = Array.from({ length: 3 * N }, (_, i) => ({ sourceObjectId: `o${i % N}`, targetObjectId: i % 5 ? `o${(i * 13) % N}` : `p${i % P}` }));
  const tasks = Array.from({ length: N }, (_, i) => task(`t${i}`, i % 4 ? `o${i}` : `p${i % P}`, TODAY));
  const started = performance.now();
  const rows = projectsInMotion({
    objects, objectTypes: TYPES, tasks, activity: { docUpdatedAt: {}, links }, feed: [], dailyNoteTypeId: 'td', today: TODAY, now: NOW,
  });
  // Before indexing, every project scanned the whole workspace: about two seconds here; indexed it takes ~50ms.
  expect(performance.now() - started).toBeLessThan(1000);
  expect(rows).toHaveLength(P);
  expect(rows[0].signals).toContain('Meeting today');
});
