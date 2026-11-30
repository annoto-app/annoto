// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createVaultKeys, rowId, sealRow, toB64 } from './crypto';
import { createSyncEngine } from './engine';
import { createAttachmentFetcher } from './lazy';
import { SYNC_EPOCH } from './schemaVersion';
import { encodePk } from './tables';
import type { SyncTransport } from './transport';
import { TEST_VAULTS, closeTestVaults } from './testVaults';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;

describe.each(TEST_VAULTS)('lazy attachments ($name)', (kind) => {
  afterEach(closeTestVaults);

  /** `a` (full pulls) adds an image; `b` (the web: blobs false) has pulled without its body. */
  async function setup() {
    const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
    const transport = await kind.open();
    await transport.putVault(keyring); // the server takes pushes for a vault only (P2-R24)
    const mk = async (deviceId: string, blobs: boolean) => {
      const db = createTestClient();
      await runMigrations(db);
      return { db, engine: createSyncEngine({ db, transport, keys, deviceId, blobs }) };
    };
    const a = await mk('mac', true);
    const b = await mk('web', false);
    await a.db.execute(
      "INSERT INTO attachments(id, name, mime, size, data, created_at) VALUES ('at1', 'p.png', 'image/png', 4, 'AAAA', 't0')",
    );
    await a.engine.push();
    await b.engine.pull();
    return { keys, transport, a, b };
  }
  const count = async (db: ReturnType<typeof createTestClient>) =>
    (await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM attachments'))[0].n;

  it('an attachment pulled without its body is fetched on first open and not pushed back', async () => {
    const { keys, transport, b } = await setup();
    expect(await count(b.db)).toBe(0);
    await b.engine.push(); // its own seed rows go first, so only the fetched row is in question
    const fetchOne = createAttachmentFetcher({ db: b.db, transport, keys });
    expect(await fetchOne('at1')).toEqual({ id: 'at1', name: 'p.png', mime: 'image/png', size: 4, data: 'AAAA' });
    expect(await count(b.db)).toBe(1);
    expect((await b.engine.push()).pushed).toBe(0);
  });

  it('a failed fetch returns null and a later call succeeds', async () => {
    const { keys, transport, b } = await setup();
    let fail = true;
    const flaky: SyncTransport = {
      ...transport,
      row: async (id) => {
        if (fail) {
          fail = false;
          throw new Error('offline');
        }
        return transport.row(id);
      },
    };
    const fetchOne = createAttachmentFetcher({ db: b.db, transport: flaky, keys });
    expect(await fetchOne('at1')).toBeNull();
    expect((await fetchOne('at1'))?.data).toBe('AAAA');
  });

  it('a missing entry returns null', async () => {
    const { keys, transport, b } = await setup();
    expect(await createAttachmentFetcher({ db: b.db, transport, keys })('nope')).toBeNull();
  });

  it('a higher-epoch entry is not applied', async () => {
    const { keys, transport, b } = await setup();
    const id = await rowId(keys, 'attachments', encodePk(['new']));
    const payload = {
      tbl: 'attachments', pk: encodePk(['new']), op: 'upsert' as const, epoch: SYNC_EPOCH + 1,
      row: { id: 'new', name: 'n', mime: 'image/png', size: 1, data: 'QQ==', created_at: 't0' },
    };
    await transport.push('mac', [{ rowId: id, baseRev: 0, ciphertext: toB64(await sealRow(keys, id, payload)), blob: true }]);
    expect(await createAttachmentFetcher({ db: b.db, transport, keys })('new')).toBeNull();
    expect(await count(b.db)).toBe(0);
  });

  it('a damaged entry returns null', async () => {
    const { keys, transport, b } = await setup();
    const id = await rowId(keys, 'attachments', encodePk(['bad']));
    await transport.push('mac', [{ rowId: id, baseRev: 0, ciphertext: toB64(new Uint8Array(40)), blob: true }]);
    expect(await createAttachmentFetcher({ db: b.db, transport, keys })('bad')).toBeNull();
    expect(await count(b.db)).toBe(0);
  });
});
