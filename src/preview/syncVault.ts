import { createTauriClient } from '../lib/db/tauriClient';
import { rowId, sealRow, toB64 } from '../lib/sync/crypto';
import { createIndexedDbKeyStore } from '../lib/sync/keyStore';
import { createMemoryTransport } from '../lib/sync/memoryTransport';
import type { PushChange } from '../lib/sync/protocol';
import { SYNC_EPOCH } from '../lib/sync/schemaVersion';
import type { RawAnswer } from '../lib/sync/transport';
import { createVaultActions } from '../lib/sync/vaultActions';
import { markJoined } from '../lib/sync/webBoot';

/**
 * `?preview&sync`: the real sync engine against a vault in the page's memory, for the line under the logo and
 * Settings › Sync. `&sync=slow`, `unreachable`, `failed` or `missing` is how the server behaves (also changed on the
 * open page: `__annotoSync = 'unreachable'`); `&sync=old` is a vault that a newer Annoto wrote to.
 */
const server = createMemoryTransport();
const mode = (): string => (globalThis as { __annotoSync?: string }).__annotoSync ?? new URLSearchParams(location.search).get('sync') ?? '';

export async function seedSyncVault(): Promise<void> {
  const db = await createTauriClient();
  const actions = createVaultActions({
    db, transport: server, keyStore: createIndexedDbKeyStore(),
    kdf: { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 },
  });
  const { keys, vaultId } = await actions.commit((await actions.prepare('preview passphrase')).pending);
  await markJoined(db, vaultId);
  if (mode() !== 'old') return;
  const pk = '["from-a-newer-annoto"]';
  const id = await rowId(keys, 'tags', pk);
  const sealed = await sealRow(keys, id, { tbl: 'tags', pk, op: 'delete', row: null, epoch: SYNC_EPOCH + 1 });
  await server.push('another-device', [{ rowId: id, baseRev: 0, ciphertext: toB64(sealed), blob: false }]);
}

const ok = (value: unknown): RawAnswer => (value === null ? { status: 204, body: '' } : { status: 200, body: JSON.stringify(value) });

/** What Rust's `sync_request` answers. */
export async function syncAnswer(path: string, body: string | null): Promise<RawAnswer> {
  if (mode() === 'slow') return new Promise(() => {});
  if (mode() === 'unreachable') throw "network: can't reach the server"; // as Rust rejects, with a string
  if (mode() === 'failed') return { status: 502, body: 'Bad gateway' };
  if (mode() === 'missing') return ok({ rev: 0, vaultId: null });
  const url = new URL(path, 'http://preview');
  const number = (name: string) => Number(url.searchParams.get(name));
  switch (url.pathname) {
    case '/api/rev': return ok(await server.rev());
    case '/api/vault': return ok(await server.getVault());
    case '/api/pull': return ok(await server.pull(number('since'), number('limit'), number('blobs') === 1));
    case '/api/push': {
      const { device, changes } = JSON.parse(body ?? '') as { device: string; changes: PushChange[] };
      return ok(await server.push(device, changes));
    }
    default: return url.pathname.startsWith('/api/row/') ? ok(await server.row(decodeURIComponent(url.pathname.slice('/api/row/'.length)))) : { status: 404, body: '' };
  }
}
