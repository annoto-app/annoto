import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createHabitRepo } from './HabitRepo';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  return createHabitRepo(db);
}

describe('HabitRepo', () => {
  it('stores and clears a check-in', async () => {
    const repo = await setup();
    await repo.setCheckin('2026-09-23', 'j', true);
    expect(await repo.allCheckins()).toEqual(['2026-09-23:j']);
    await repo.setCheckin('2026-09-23', 'j', false);
    expect(await repo.allCheckins()).toEqual([]);
  });

  it('is idempotent when checking twice', async () => {
    const repo = await setup();
    await repo.setCheckin('2026-09-23', 'j', true);
    await repo.setCheckin('2026-09-23', 'j', true);
    expect(await repo.allCheckins()).toEqual(['2026-09-23:j']);
  });
});
