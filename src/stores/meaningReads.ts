// Search that also finds by meaning (docs/search-by-meaning.md): ⌘K's By meaning rows and Related notes. Kept out of
// useWorkspaceStore.ts, which spreads them in. With it off, not ready or failing, Related goes by the words alone.
import type { Repos } from '../lib/db/index';
import { tells, tokens, type RelatedHit, type SearchHit } from '../lib/db/SearchRepo';
import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../types/domain';
import type { Near } from '../lib/meaning/client';
import { notePieces, type NotePiece } from '../lib/meaning/pieces';
import { NEAREST, nearEnough, relatedness } from '../lib/meaning/rank';
import { titleLookup, withLiveLabels } from '../lib/editor/wikilink';
import { ownText } from '../lib/editor/ownText';
import { findPersonType } from '../lib/calendar/meetingNotes';

/** What search by meaning answers (useMeaningStore). */
export interface MeaningSearch {
  /** null: it is off, not ready or did not answer. */
  near(question: string, limit: number): Promise<Near[] | null>;
  alike(objectId: string, limit: number): Promise<Near[]>;
}

export interface MeaningReads {
  /** Notes that say what `query` says, in any words, nearest first; the snippet is the piece that says it. null: they
   *  were not looked for (search by meaning is off, not ready or failing). */
  searchByMeaning(query: string): Promise<SearchHit[] | null>;
  /** Other objects most like this one, by its distinctive words and by meaning, not already linked to or from it. */
  relatedNotes(objectId: string, limit: number): Promise<SearchHit[]>;
}

interface Deps {
  repos: Repos;
  get: () => { objects: AnnotoObject[]; objectTypes: ObjectType[]; getDoc(objectId: string): Promise<ProseMirrorJSON> };
  meaning?: MeaningSearch;
}

/** Notes looked at for By meaning, before the near enough are kept. */
const CANDIDATES = 12;
/** More notes than anyone keeps: Related weighs how alike every note reads. */
const EVERY = 100_000;
/** The notes holding a note's distinctive words that Related weighs. */
const SHARING = 40;
/** A note with fewer telling words than this says too little for its vector to tell: empty notes all read alike. */
const SAYS_ENOUGH = 3;
/** Rows By meaning in ⌘K. */
const ROWS = 5;
const SNIPPET_CHARS = 160;

const saysEnough = (text: string): boolean => new Set(tokens(text).filter(tells)).size >= SAYS_ENOUGH;
const rarityOf = (shared: RelatedHit['shared'] = []): number => shared.reduce((sum, t) => sum + t.rarity, 0);

/** The line of a related note that says why it is there: the one with the most of the shared words, else its first. */
function tellingLine(text: string, shared: RelatedHit['shared']): string {
  const lines = text.split('\n').map((line) => {
    const held = new Set(tokens(line));
    return { line, by: rarityOf(shared.filter((t) => held.has(t.term))) };
  });
  return lines.reduce((best, l) => (l.by > best.by ? l : best)).line;
}

export function meaningReads({ repos, get, meaning }: Deps): MeaningReads {
  /** A deleted note can linger in an index for a moment. */
  const known = () => new Map(get().objects.map((o) => [o.id, o.title]));
  const docOf = async (objectId: string): Promise<ProseMirrorJSON> => withLiveLabels(await get().getDoc(objectId), titleLookup(get().objects));
  const piecesOf = async (objectId: string): Promise<NotePiece[]> => notePieces(await docOf(objectId));
  const ownTextOf = async (objectId: string): Promise<string> => {
    const { objects, objectTypes } = get();
    const typeId = objects.find((o) => o.id === objectId)?.typeId;
    return ownText(await docOf(objectId), objectTypes.find((t) => t.id === typeId)?.templates);
  };
  /** A person's full name counts as one word, the first: two notes that say "Sam Lee" share two rare words, and no subject. */
  const namesOnce = (text: string): string => {
    const { objects, objectTypes } = get();
    const person = findPersonType(objectTypes)?.id;
    const surnames = new Set(objects.filter((o) => person && o.typeId === person).flatMap((o) => tokens(o.title).slice(1)));
    return tokens(text).filter((t) => !surnames.has(t)).join(' ');
  };

  return {
    async searchByMeaning(query) {
      const found = await meaning?.near(query, CANDIDATES);
      if (!found) return null;
      const titles = known();
      const near = nearEnough(found.filter((n) => titles.has(n.objectId))).slice(0, ROWS);
      return Promise.all(near.map(async ({ objectId, pieces: [best] }) => ({
        objectId, title: titles.get(objectId)!, snippet: ((await piecesOf(objectId))[best]?.text ?? '').replaceAll('\n', ' · ').slice(0, SNIPPET_CHARS),
      })));
    },
    async relatedNotes(objectId, limit) {
      const titles = known();
      const own = await ownTextOf(objectId);
      const [byWords, near] = await Promise.all([
        repos.search.related(objectId, namesOnce(own), SHARING),
        saysEnough(own) ? meaning?.alike(objectId, EVERY) ?? [] : [],
      ]);
      const alike = new Map(near.map((n) => [n.objectId, n.score]));
      const shared = new Map(byWords.map((h) => [h.objectId, h.shared]));
      const free = await repos.search.unlinked(objectId, near.map((n) => n.objectId));
      const nearest = (alike.get(free[0]) ?? 0) >= NEAREST && (await meaning?.alike(free[0], 1))?.[0]?.objectId === objectId ? free[0] : null;
      const ids = new Set([...shared.keys(), ...free]);
      const ranked = [...ids]
        .filter((id) => titles.has(id))
        .map((id) => ({ id, by: relatedness(rarityOf(shared.get(id)), alike.get(id), id === nearest) }))
        .filter((r) => r.by > 0)
        .sort((a, b) => b.by - a.by)
        .slice(0, limit * 2);
      const rows = await Promise.all(ranked.map(async ({ id }) => {
        const words = shared.get(id) ?? [];
        const text = await ownTextOf(id);
        if (!saysEnough(text) && !relatedness(rarityOf(words))) return [];
        return [{ objectId: id, title: titles.get(id)!, snippet: tellingLine(text, words).slice(0, SNIPPET_CHARS) }];
      }));
      return rows.flat().slice(0, limit);
    },
  };
}
