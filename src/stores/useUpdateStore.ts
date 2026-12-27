import { createStore } from 'zustand/vanilla';
import { tauriUpdateClient, type DownloadProgress, type UpdateClient } from '../lib/updates/client';
import { browserNewsStorage, markComing } from '../lib/updates/news';

export type UpdateStep =
  | { kind: 'offer' }
  | { kind: 'downloading'; progress: DownloadProgress | null }
  /** Downloaded and checked: it waits for the person, who may be writing. */
  | { kind: 'ready' }
  | { kind: 'restarting' }
  /** `downloaded`: the restart was refused, not the download; trying again needs no network. */
  | { kind: 'failed'; error: string; downloaded: boolean };

export interface UpdateState {
  /** The newer version on offer; null while there is none. */
  version: string | null;
  step: UpdateStep;
  check(): Promise<void>;
  /** The pill's one action, whatever comes next: download, restart, or try again. */
  advance(): Promise<void>;
  /** Puts the update off: nothing more is said until the next start asks again. */
  later(): void;
  /** Installs and restarts; called once the update's page covers the window. It returns only when it could not. */
  restart(): Promise<void>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createUpdateStore(client: UpdateClient) {
  return createStore<UpdateState>()((set, get) => {
    async function download(version: string): Promise<void> {
      set({ step: { kind: 'downloading', progress: null } });
      try {
        // Progress travels apart from the answer: a last word that comes after it must not undo it.
        await client.download((progress) => set((s) => (s.step.kind === 'downloading' ? { step: { kind: 'downloading', progress } } : s)));
        markComing(browserNewsStorage(), version); // early: the storage reaches the disk a moment after it is written
        set({ step: { kind: 'ready' } });
      } catch (e) {
        set({ step: { kind: 'failed', error: message(e), downloaded: false } });
      }
    }

    return {
      version: null,
      step: { kind: 'offer' },
      async check() {
        try {
          set({ version: await client.check() });
        } catch (e) {
          // Offline at launch is ordinary: the row stays away, the reason goes to the log.
          console.warn('Update check failed:', message(e));
        }
      },
      async advance() {
        const { version, step } = get();
        if (!version) return;
        if (step.kind === 'offer' || (step.kind === 'failed' && !step.downloaded)) await download(version);
        else if (step.kind === 'ready' || step.kind === 'failed') set({ step: { kind: 'restarting' } });
      },
      later: () => set({ version: null, step: { kind: 'offer' } }),
      async restart() {
        try {
          await client.restart();
        } catch (e) {
          set({ step: { kind: 'failed', error: message(e), downloaded: true } });
        }
      },
    };
  });
}

export type UpdateStore = ReturnType<typeof createUpdateStore>;

/** One for the window: a download outlives the pill that shows it. */
export const updateStore = createUpdateStore(tauriUpdateClient);

/** How much is downloaded, 0 to 100; null while the size is not known. */
export const percent = (p: DownloadProgress | null): number | null => (p?.total ? Math.min(100, Math.floor((p.done / p.total) * 100)) : null);
