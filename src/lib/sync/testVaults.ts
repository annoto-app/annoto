// Test vaults for the engine suites (spec §15): the in-memory transport, and the real server (server/serve.ts on
// port 0, its vault in a temporary file) reached over HTTP through the fetch transport. Both offer entries() and
// corrupt(), the server's by reading and writing its vault file, so every engine test runs against either.
// Test-only, like ../db/testClient.ts: nothing in the app imports it.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { createAnnotoServer } from '../../../server/serve';
import { createMemoryTransport, type MemoryTransport } from './memoryTransport';
import type { PulledChange } from './protocol';
import { createFetchTransport } from './transport';

export interface TestVaultKind {
  name: string;
  /** A new, empty vault; closeTestVaults() releases it. */
  open(): Promise<MemoryTransport>;
}

const PASSWORD = 'correct horse battery staple';
const closers: (() => Promise<void>)[] = [];

interface EntryRow { rev: number; row_id: string; ciphertext: Uint8Array; device: string; blob: number }

/** The real server with an empty vault in a temporary directory. */
async function openServerVault(): Promise<MemoryTransport> {
  const dir = mkdtempSync(join(tmpdir(), 'annoto-engine-'));
  const vaultPath = join(dir, 'vault.db');
  const server = await createAnnotoServer({ vaultPath, password: PASSWORD, dist: dir });
  // The server runs in the test's own process: a test that encrypts a big row blocks the event loop past the 5 s
  // keep-alive, and the next request then reuses a socket the server is closing (ECONNRESET under a loaded suite).
  server.keepAliveTimeout = 60_000;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  const auth = `Basic ${Buffer.from(`me:${PASSWORD}`).toString('base64')}`;
  const transport = createFetchTransport(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, auth);

  /** Runs `fn` on a second connection to the vault file (WAL: the server sees its writes on its next read). */
  function onVault<T>(fn: (db: DatabaseSync) => T): T {
    const db = new DatabaseSync(vaultPath);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  }

  return {
    ...transport,
    entries: () =>
      onVault((db) => db.prepare('SELECT rev, row_id, ciphertext, device, blob FROM entries ORDER BY rev').all() as unknown as EntryRow[])
        .map((r): PulledChange => ({
          rev: r.rev,
          rowId: r.row_id,
          ciphertext: Buffer.from(r.ciphertext).toString('base64'),
          blob: r.blob === 1,
          device: r.device,
        })),
    corrupt: (rowId) =>
      onVault((db) => {
        const row = db.prepare('SELECT ciphertext FROM entries WHERE row_id = ?').get(rowId) as { ciphertext: Uint8Array } | undefined;
        if (!row) throw new Error('No such entry');
        const bytes = Uint8Array.from(row.ciphertext);
        bytes[bytes.length - 1] ^= 1;
        db.prepare('UPDATE entries SET ciphertext = ? WHERE row_id = ?').run(bytes, rowId);
      }),
  };
}

export const TEST_VAULTS: readonly TestVaultKind[] = [
  { name: 'memory transport', open: async () => createMemoryTransport() },
  { name: 'real server', open: openServerVault },
];

/** Stops the servers opened since the last call and removes their files; for afterEach. */
export async function closeTestVaults(): Promise<void> {
  for (const close of closers.splice(0)) await close();
}
