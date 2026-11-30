// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';

describe('a malformed doc in the database', () => {
  it('does not stop the boot, and reads as missing', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const note = await repos.objects.create({ typeId: pageTypeId, title: 'Broken' });
    await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES (?, '{\"type\":\"doc\",\"content\":\"x\"}', 't')", [note.id]);

    await expect(runMigrations(db)).resolves.toBeUndefined();
    expect(await repos.objectDocs.get(note.id)).toBeNull();
  });
});
