// Where the web keeps the vault keys between visits. CryptoKey objects go into IndexedDB as they are: structured
// clone keeps them non-extractable, so the raw key bytes never exist in script.
import type { VaultKeys } from './crypto';

export interface StoredVault {
  vaultId: string;
  deviceId: string;
  keys: VaultKeys;
}

export interface KeyStore {
  load(): Promise<StoredVault | null>;
  save(v: StoredVault): Promise<void>;
  clear(): Promise<void>;
}

// Where the keys are found is part of the database's safety: a web start that finds no keys wipes the local
// database (webBoot.ts, the remains of an interrupted Lock). Renaming the IndexedDB name below, STORE or KEY would
// make every browser "lose" its keys at the next start and wipe its unsynced changes. Migrate the old entry first.
const STORE = 'vault';
const KEY = 'current';

/** In memory, for tests. */
export function createMemoryKeyStore(): KeyStore {
  let current: StoredVault | null = null;
  return {
    async load() {
      return current;
    },
    async save(v) {
      current = v;
    },
    async clear() {
      current = null;
    },
  };
}

function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open the key store'));
  });
}

async function run<T>(name: string, mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open(name);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = act(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error('Key store failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Key store aborted'));
    });
  } finally {
    db.close();
  }
}

/** IndexedDB `annoto-sync`, store `vault`, key `current`. Never rename them (see STORE above). */
export function createIndexedDbKeyStore(name = 'annoto-sync'): KeyStore {
  return {
    async load() {
      return (await run<StoredVault | undefined>(name, 'readonly', (s) => s.get(KEY))) ?? null;
    },
    async save(v) {
      await run(name, 'readwrite', (s) => s.put(v, KEY));
    },
    async clear() {
      await run(name, 'readwrite', (s) => s.delete(KEY));
    },
  };
}
