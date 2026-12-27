import { createStore } from 'zustand/vanilla';
import type { MeaningClient, MeaningModel, Near } from '../lib/meaning/client';
import type { MeaningRepo } from '../lib/db/MeaningRepo';
import type { NotePiece } from '../lib/meaning/pieces';
import { pieceText } from '../lib/meaning/pieces';

/** Pieces turned into vectors at a time: well under a second on a graphics chip, one or two without. */
const BATCH = 32;
/** Notes taken from the list at a time. It is looked at again after them, so a note written during a long first reading
 *  is read next, not last. */
const NOTES = 50;
/** One note the model can't take is set aside. This many in a row and it is the model that fails: it rests a while. */
const FAILURES = 3;
const REST_MS = 10 * 60_000;

/** What the model reads of a note. */
export interface NoteText {
  /** Its title and type. */
  title: string;
  pieces: NotePiece[];
  gist: string;
}

export interface MeaningDeps {
  client: MeaningClient;
  repo: MeaningRepo;
  /** null: the note is gone. */
  read(objectId: string): Promise<NoteText | null>;
}

export interface MeaningState {
  /** null until the desktop app answered; it stays null in a browser. */
  model: MeaningModel | null;
  /** The notes there are, and the bytes their vectors take. */
  size: { notes: number; bytes: number };
  /** Notes still to read. */
  waiting: number;
  /** Why the last download, stop or removal failed. */
  error: string | null;
  init(): Promise<void>;
  download(): Promise<void>;
  stop(): Promise<void>;
  /** Deletes the model and the index. */
  remove(): Promise<void>;
  /** Empties the index; the next pass fills it again. */
  rebuild(): Promise<void>;
  /** Reads the notes that changed, one after the other, as long as `mayGoOn`. */
  pass(mayGoOn: () => boolean): Promise<void>;
  /** The notes near `question`; null when search by meaning is off, not ready or failing: words alone then find. */
  near(question: string, limit: number): Promise<Near[] | null>;
  /** The notes most like `objectId`; none in those cases. */
  alike(objectId: string, limit: number): Promise<Near[]>;
}

export type MeaningStore = ReturnType<typeof createMeaningStore>;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function createMeaningStore({ client, repo, read }: MeaningDeps) {
  return createStore<MeaningState>((set, get) => {
    let passing = false;
    /** Raised when the index is emptied: a pass at work must not write into the new one. */
    let round = 0;
    /** Notes the model could not take in this run of the app: tried again at the next start, not at every pass. */
    const refused = new Set<string>();
    let restUntil = 0;

    const ready = () => get().model?.state === 'ready';
    const count = async () => {
      const [size, { total }] = await Promise.all([repo.size(), repo.waiting(1)]);
      set({ size, waiting: total });
    };
    const act = async (what: () => Promise<void>) => {
      set({ error: null });
      try {
        await what();
      } catch (e) {
        set({ error: message(e) });
      }
    };
    const find = async (what: () => Promise<Near[]>): Promise<Near[] | null> => {
      if (!ready()) return null;
      try {
        return await what();
      } catch (e) {
        console.warn('[annoto] search by meaning did not answer; words alone were searched:', e);
        return null;
      }
    };

    /** A note's vectors, a batch at a time; null when it must wait. */
    async function vectors(text: NoteText, mayGoOn: () => boolean): Promise<{ pieces: string; gist: string } | null> {
      const pieces = text.pieces.length || !text.title ? text.pieces : [{ heading: '', text: text.title }];
      const input = pieces.map((p) => ({ title: text.title, text: pieceText(p) }));
      if (!input.length) return { pieces: '', gist: '' };
      let found = { pieces: '', gist: '' };
      for (let i = 0; i < input.length; i += BATCH) {
        if (!mayGoOn()) return null;
        const part = await client.embed(input.slice(i, i + BATCH), i === 0 ? text.gist : null);
        found = { pieces: found.pieces + part.pieces, gist: found.gist || part.gist };
      }
      return found;
    }

    return {
      model: null,
      size: { notes: 0, bytes: 0 },
      waiting: 0,
      error: null,
      async init() {
        await client.onModel((model) => set({ model }));
        set({ model: await client.model() });
        if (ready()) await count();
      },
      download: () => act(client.download),
      stop: () => act(client.stop),
      remove: () => act(async () => {
        round += 1;
        await client.remove();
        await repo.clear();
        set({ model: await client.model() });
        await count();
      }),
      rebuild: () => act(async () => {
        round += 1;
        refused.clear();
        restUntil = 0;
        await repo.clear();
        await count();
      }),
      async pass(mayGoOn) {
        if (passing || !ready() || Date.now() < restUntil) return;
        passing = true;
        const mine = round;
        const goOn = () => mine === round && ready() && mayGoOn();
        let failed: string[] = [];
        /** Reads the next few notes; false when there are none, or it must stop. */
        const readSome = async (): Promise<boolean> => {
          const { total, notes } = await repo.waiting(NOTES + refused.size);
          const todo = notes.filter((n) => !refused.has(n.objectId));
          set({ waiting: total - (notes.length - todo.length) });
          for (const { objectId, stamp } of todo) {
            if (!goOn()) return false;
            try {
              const text = await read(objectId);
              const found = text && (await vectors(text, goOn));
              // Stopped, or the index was emptied meanwhile: the next pass starts this note over.
              if ((text && !found) || mine !== round) return false;
              if (found) await repo.save({ objectId, stamp, ...found });
              failed = [];
            } catch (e) {
              if (message(e) === 'busy') return false;
              console.warn('[annoto] a note could not be read for search by meaning:', e);
              refused.add(objectId);
              failed = [...failed, objectId];
              if (failed.length === FAILURES) {
                failed.forEach((id) => refused.delete(id));
                restUntil = Date.now() + REST_MS;
                return false;
              }
            }
            set((s) => ({ waiting: Math.max(0, s.waiting - 1) }));
          }
          return todo.length > 0;
        };
        try {
          let some = false;
          while (await readSome()) some = true;
          if (some) set({ size: await repo.size() });
        } finally {
          passing = false;
        }
      },
      near: (question, limit) => find(() => client.search(question, limit)),
      alike: async (objectId, limit) => (await find(() => client.alike(objectId, limit))) ?? [],
    };
  });
}
