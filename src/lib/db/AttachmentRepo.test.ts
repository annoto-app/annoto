import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createAttachmentRepo } from './AttachmentRepo';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  return createAttachmentRepo(db);
}

describe('AttachmentRepo', () => {
  it('stores a file as base64 and reads it back by id', async () => {
    const repo = await setup();
    const id = await repo.create({ name: 'memo.m4a', mime: 'audio/mp4', size: 3, data: 'AAEC' });
    expect(await repo.get(id)).toEqual({ id, name: 'memo.m4a', mime: 'audio/mp4', size: 3, data: 'AAEC' });
  });

  it('returns null for an unknown id', async () => {
    const repo = await setup();
    expect(await repo.get('nope')).toBeNull();
  });
});
