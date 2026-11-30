import { fromB64, toB64 } from './crypto';
import { MAX_BODY_BYTES, MAX_PULL_BYTES, type Keyring, type PulledChange } from './protocol';
import type { SyncTransport } from './transport';

/** Mirrors the server's push validation (server/vault.ts MAX_CHANGES): a bigger push is a 400 there. */
const MAX_CHANGES = 5000;

export interface MemoryTransport extends SyncTransport {
  /** Every stored entry (the latest per row), oldest first. */
  entries(): PulledChange[];
  /** Flips one ciphertext bit, as a damaged disk or a tampering server would. */
  corrupt(rowId: string): void;
}

/** An in-memory vault for tests with the server's semantics (server/vault.ts, serve.ts): one latest entry per row,
 *  compare-and-swap on its revision, pages ordered by revision and bounded by bytes (R16), blob ciphertext withheld
 *  when `blobs` is false, the push route's 413 (body cap), 400 (too many changes) and 409 (no vault yet, P2-R24),
 *  and the vault's id with its revision. */
export function createMemoryTransport(): MemoryTransport {
  let keyring: Keyring | null = null;
  const latest = new Map<string, PulledChange>();
  let lastRev = 0;

  const ordered = () => [...latest.values()].sort((x, y) => x.rev - y.rev);
  /** The server's max(rev): 0 once erased, while new revisions go on counting from lastRev. */
  const rev = () => (latest.size ? lastRev : 0);

  return {
    async getVault() {
      return keyring && { ...keyring };
    },
    async putVault(k) {
      if (keyring) throw new Error('Sync PUT /api/vault failed: 409 ');
      keyring = { ...k };
    },
    async rewrap(expectedWrappedDk, k) {
      if (!keyring || keyring.wrappedDk !== expectedWrappedDk) throw new Error('Sync POST /api/vault/rewrap failed: 409 ');
      keyring = { ...k };
    },
    async eraseVault(vaultId) {
      if (keyring?.vaultId !== vaultId) throw new Error('Sync POST /api/vault/erase failed: 409 ');
      keyring = null;
      latest.clear();
    },
    async push(device, changes) {
      if (new TextEncoder().encode(JSON.stringify({ device, changes })).length > MAX_BODY_BYTES) {
        throw new Error('Sync POST /api/push failed: 413 Too large');
      }
      if (changes.length > MAX_CHANGES) throw new Error('Sync POST /api/push failed: 400 Bad request');
      if (!keyring) throw new Error('Sync POST /api/push failed: 409 No vault');
      const results = changes.map((c) => {
        const current = latest.get(c.rowId)?.rev ?? 0;
        if (current !== c.baseRev) return { rowId: c.rowId, status: 'stale' as const, rev: current };
        lastRev += 1;
        latest.set(c.rowId, { rev: lastRev, rowId: c.rowId, ciphertext: c.ciphertext, blob: c.blob, device });
        return { rowId: c.rowId, status: 'ok' as const, rev: lastRev };
      });
      return { results, lastRev };
    },
    async pull(since, limit, blobs) {
      const newer = ordered().filter((e) => e.rev > since);
      const page: PulledChange[] = [];
      let bytes = 0;
      for (const e of newer.slice(0, limit)) {
        const ciphertext = blobs || !e.blob ? e.ciphertext : null;
        if (page.length && bytes + (ciphertext?.length ?? 0) > MAX_PULL_BYTES) break;
        bytes += ciphertext?.length ?? 0;
        page.push({ ...e, ciphertext });
      }
      return { changes: page, lastRev: page.length ? page[page.length - 1].rev : since, more: newer.length > page.length };
    },
    async row(rowId) {
      const e = latest.get(rowId);
      return e ? { ...e } : null;
    },
    rev: async () => ({ rev: rev(), vaultId: keyring?.vaultId ?? null }),
    // ponytail: answers at once, as a server from before long polls; the scheduler's fallback covers it.
    watch: async () => ({ rev: rev(), vaultId: keyring?.vaultId ?? null }),
    entries: () => ordered().map((e) => ({ ...e })),
    corrupt(rowId) {
      const e = latest.get(rowId);
      if (!e?.ciphertext) throw new Error('No such entry');
      const bytes = fromB64(e.ciphertext);
      bytes[bytes.length - 1] ^= 1;
      latest.set(rowId, { ...e, ciphertext: toB64(bytes) });
    },
  };
}
