// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import type { SqlClient } from '../db/SqlClient';
import type { ProseMirrorJSON } from '../../types/domain';
import { richDocExtensions } from '../editor/extensions';
import { fromEditorDoc, toEditorDoc } from '../editor/unknownContent';
import { createVaultKeys } from './crypto';
import { createMemoryTransport } from './memoryTransport';
import { createSyncEngine } from './engine';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
/** A block no Annoto has: what a newer version could write. */
const CHART = { type: 'futureChart', attrs: { kind: 'bar', series: [3, 5] }, content: [{ type: 'text', text: 'Q1' }] };
const STORED = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Plan' }] }, CHART] };

let editor: Editor | null = null;
afterEach(() => editor?.destroy());

async function device(id: string, keys: Awaited<ReturnType<typeof createVaultKeys>>['keys'], transport: ReturnType<typeof createMemoryTransport>) {
  const db = createTestClient();
  await runMigrations(db);
  return { db, engine: createSyncEngine({ db, transport, keys, deviceId: id, blobs: true }) };
}
const storedDoc = async (db: SqlClient): Promise<ProseMirrorJSON> =>
  JSON.parse((await db.select<{ doc: string }>("SELECT doc FROM object_docs WHERE object_id = 'o1'"))[0].doc) as ProseMirrorJSON;

describe('a block from a newer Annoto, through an edit on this version and sync', () => {
  it('comes back to the device that wrote it byte for byte', async () => {
    const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
    const transport = createMemoryTransport();
    await transport.putVault(keyring);
    const newer = await device('newer', keys, transport);
    const here = await device('here', keys, transport);
    await newer.db.execute("INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES ('o1', 'builtin-type-page', 'Plan', 't0', 't0')");
    await newer.db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('o1', ?, 't0')", [JSON.stringify(STORED)]);
    await newer.engine.cycle();
    await here.engine.cycle();

    // This version opens the note, the person types, and the editor saves.
    editor = new Editor({ extensions: richDocExtensions(''), content: toEditorDoc(await storedDoc(here.db)) });
    editor.chain().setTextSelection(5).insertContent(' for Q1').run();
    const saved = fromEditorDoc(editor.getJSON() as ProseMirrorJSON);
    await here.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [JSON.stringify(saved)]);
    await here.engine.cycle();
    await newer.engine.cycle();

    const back = await storedDoc(newer.db);
    expect(JSON.stringify(back.content?.[1])).toBe(JSON.stringify(CHART));
    expect(back.content?.[0].content).toEqual([{ type: 'text', text: 'Plan for Q1' }]);
  });
});
