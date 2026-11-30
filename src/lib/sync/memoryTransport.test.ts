// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createMemoryTransport } from './memoryTransport';
import { MAX_PULL_BYTES } from './protocol';

const change = (rowId: string, ciphertext = 'AAEC', blob = false) => ({ rowId, baseRev: 0, ciphertext, blob });
/** `mib` MiB of bytes as base64: 4/3 as many characters go in the page. */
const ciphertextOf = (mib: number) => Buffer.alloc(mib * 1024 * 1024, 7).toString('base64');

// Mirrors the server store's paging test (server/vault.test.ts), so engine tests page as the server does.
describe('memory transport', () => {
  it('like the server, names its vault with the revision and refuses a push while it has none (P2-R24)', async () => {
    const t = createMemoryTransport();
    expect(await t.rev()).toEqual({ rev: 0, vaultId: null });
    await expect(t.push('d', [change('r1')])).rejects.toThrow(/409/);
    await t.putVault({ vaultId: 'v', kdf: { alg: 'argon2id', memoryKiB: 64, iterations: 1, parallelism: 1 }, salt: 's', wrappedDk: 'w', wrappedDkRecovery: 'r' });
    await t.push('d', [change('r1')]);
    expect(await t.rev()).toEqual({ rev: 1, vaultId: 'v' });
  });

  it('large entries split pull pages by bytes, and one over the budget comes alone (R16)', async () => {
    const t = createMemoryTransport();
    await t.putVault({ vaultId: 'v', kdf: { alg: 'argon2id', memoryKiB: 64, iterations: 1, parallelism: 1 }, salt: 's', wrappedDk: 'w', wrappedDkRecovery: 'r' });
    const twelve = ciphertextOf(12);
    expect(twelve.length * 2).toBe(MAX_PULL_BYTES); // two of them fill a page exactly
    for (const id of ['a', 'b', 'c']) await t.push('d', [change(id, twelve, true)]);
    await t.push('d', [change('small')]);
    await t.push('d', [change('huge', ciphertextOf(30), true)]); // 40 MiB, over the budget by itself
    await t.push('d', [change('after')]);

    const pages: string[][] = [];
    for (let since = 0, more = true; more; ) {
      const page = await t.pull(since, 500, true);
      pages.push(page.changes.map((c) => c.rowId));
      since = page.lastRev;
      more = page.more;
    }

    expect(pages).toEqual([['a', 'b'], ['c', 'small'], ['huge'], ['after']]);
    // Pulled without blobs, their ciphertext stays on the server and costs the page nothing.
    const light = await t.pull(0, 500, false);
    expect(light.changes.map((c) => c.rowId)).toEqual(['a', 'b', 'c', 'small', 'huge', 'after']);
    expect(light.more).toBe(false);
    expect(await t.pull(0, 3, false)).toMatchObject({ lastRev: 3, more: true });
  }, 60_000);
});
