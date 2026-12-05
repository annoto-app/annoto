// Wire types of the sync endpoints, shared by the server and the client. Ciphertext is base64; the server never decrypts it.

/** The server's request-body cap (413 above it). Attachments travel as base64 in /api/sql params and in pushes. */
export const MAX_BODY_BYTES = 50 * 1024 * 1024
/** The most changes one push may carry (400 above it). */
export const MAX_PUSH_CHANGES = 5000
/** A pull page holds at most this much base64 ciphertext, and always at least one entry (R16): a page of large
 *  entries must stay far below V8's string limit. */
export const MAX_PULL_BYTES = 32 * 1024 * 1024

export interface KdfParams {
  alg: 'argon2id'
  memoryKiB: number
  iterations: number
  parallelism: 1
}
/** Stored by the server as one JSON; every field is opaque to it. */
export interface Keyring {
  vaultId: string
  kdf: KdfParams
  salt: string
  wrappedDk: string
  wrappedDkRecovery: string
}

export interface PushChange { rowId: string; baseRev: number; ciphertext: string; blob: boolean }
/** stale: `rev` is the row's current revision. */
export interface PushResult { rowId: string; status: 'ok' | 'stale'; rev: number }
export interface PulledChange { rev: number; rowId: string; ciphertext: string | null; blob: boolean; device: string }
export interface PullPage { changes: PulledChange[]; lastRev: number; more: boolean }
/** How long `GET /api/rev?after=N` holds the request when the vault is still at N: under the clients' 30 s request
 *  limit, and under common proxy idle timeouts. */
export const REV_WAIT_MS = 20_000

/** GET /api/rev: the vault's latest revision, and the id of the vault the server holds (null: none). A device whose
 *  keys belong to another vault id stops syncing (P2-R24). */
export interface RevInfo { rev: number; vaultId: string | null }
