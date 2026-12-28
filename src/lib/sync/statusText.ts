// What the sync status says to a person: the line under the logo, its details, and Settings › Sync use the same words.
import { UPDATE_REQUIRED, VAULT_BEHIND, VAULT_CHANGED, VAULT_MISSING, type SyncStatus } from './scheduler';

const MINUTE = 60_000;

export function ago(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / MINUTE);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
}

export const changes = (n: number): string => `${n} ${n === 1 ? 'change' : 'changes'}`;

/** Why a cycle failed, in words. The errors are transport.ts's, tauriTransport.ts's and fetch's own (isNetworkError);
 *  anything else is shown as it is. */
export function reasonText(error: string): string {
  const status = /failed: (\d{3})\b/.exec(error)?.[1];
  if (status === '401' || status === '403') return `The server refused the password (${status}).`;
  if (status?.startsWith('5')) return `The server had a problem (${status}). Annoto keeps trying.`;
  if (status) return error;
  if (/no answer/i.test(error)) return 'The server took too long to answer. Annoto keeps trying.';
  if (/network|fetch|load failed/i.test(error)) return 'The server gave no answer. It may be off, or its address may have changed. Annoto keeps trying.';
  return error;
}

/** Fine, working, resting, or needs the person. */
export type StatusTone = 'ok' | 'busy' | 'idle' | 'todo';

export interface StatusLine {
  tone: StatusTone;
  label: string;
  /** Said after the label while there is room. */
  more?: string;
  /** The why: on hover, and in the details. */
  hint?: string;
}

/** `online`: whether this device has a network at all. The engine's "offline" covers both that and a server that does
 *  not answer, and only the second is worth the person's attention. */
export function syncLine(s: SyncStatus, now: number, online: boolean): StatusLine {
  switch (s.state) {
    case 'syncing':
      return { tone: 'busy', label: 'Syncing…' };
    case 'offline':
      return online
        ? { tone: 'todo', label: "Can't reach the server", hint: reasonText(s.error ?? '') }
        : { tone: 'idle', label: 'Offline', more: 'changes saved here', hint: "Changes are saved here and sync when you're back online." };
    case 'error':
      return { tone: 'todo', label: 'Sync failed', hint: reasonText(s.error ?? '') };
    case 'paused':
      return {
        tone: 'idle',
        label: 'Sync paused',
        more: s.pending > 0 ? `${s.pending} waiting` : undefined,
        hint: 'Changes are saved here. They sync when you resume, or when Annoto next opens.',
      };
    case 'update-required':
      return { tone: 'todo', label: 'Update Annoto to sync', hint: `${UPDATE_REQUIRED.detail} What you change stays here until this device is updated, then syncs.` };
    case 'vault-changed':
    case 'vault-missing':
      return { tone: 'todo', label: 'Sync stopped', hint: `${(s.state === 'vault-changed' ? VAULT_CHANGED : VAULT_MISSING).title}. The notes here are kept.` };
    case 'vault-behind':
      return { tone: 'todo', label: 'Sync stopped', hint: `${VAULT_BEHIND.title}. The notes here are kept.` };
    case 'idle':
      return s.lastSyncAt ? { tone: 'ok', label: 'Synced', more: ago(s.lastSyncAt, now) } : { tone: 'idle', label: 'Not synced yet' };
  }
}

/** The one line under the logo, by this order: sync that needs the person, then work that runs now and shows nowhere
 *  else, then sync as it is, then where the notes are. */
export function workspaceLine(sync: StatusLine | null, work: string | null): StatusLine {
  if (sync?.tone === 'todo') return sync;
  if (work) return { tone: 'busy', label: work };
  return sync ?? { tone: 'idle', label: 'On this computer' };
}
