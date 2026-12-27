// Search that also finds by meaning (docs/search-by-meaning.md): the notes Ask reads, ⌘K's By meaning rows and Related
// notes. Kept out of useWorkspaceStore.ts, which spreads them in. With it off, not ready or failing, each of
// these gives what the words alone find.
import type { Repos } from '../lib/db/index';
import type { SearchHit } from '../lib/db/SearchRepo';
import type { AnnotoObject, ProseMirrorJSON } from '../types/domain';
import { ASK_NOTES, questionWords, type Hit } from '../lib/ai/ask';
import type { Near } from '../lib/meaning/client';
import { notePieces, type NotePiece } from '../lib/meaning/pieces';
import { ALIKE, fuse, NEAR_FOR_ASK, nearEnough } from '../lib/meaning/rank';
import { titleLookup, withLiveLabels } from '../lib/editor/wikilink';

/** What search by meaning answers (useMeaningStore). */
export interface MeaningSearch {
  /** null: it is off, not ready or did not answer. */
  near(question: string, limit: number): Promise<Near[] | null>;
  alike(objectId: string, limit: number): Promise<Near[]>;
}

export interface MeaningReads {
  /** The notes to answer `question` from, best first: those holding its words, and those saying it in others. */
  notesFor(question: string): Promise<Hit[]>;
  /** Notes that say what `query` says, in any words, nearest first; the snippet is the piece that says it. null: they
   *  were not looked for (search by meaning is off, not ready or failing). */
  searchByMeaning(query: string): Promise<SearchHit[] | null>;
  /** Other objects most like this one, by its distinctive words and by meaning, not already linked to or from it. */
  relatedNotes(objectId: string, limit: number): Promise<SearchHit[]>;
}

interface Deps {
  repos: Repos;
  get: () => { objects: AnnotoObject[]; getDoc(objectId: string): Promise<ProseMirrorJSON> };
  meaning?: MeaningSearch;
}

/** Notes each search gives before the two become one list. */
const CANDIDATES = 12;
/** Rows By meaning in ⌘K. */
const ROWS = 5;
const SNIPPET_CHARS = 160;

/** The pieces' lines, each heading once over its own. */
const linesOf = (pieces: readonly NotePiece[]): string[] =>
  pieces.flatMap((p, i) => [...(p.heading && p.heading !== pieces[i - 1]?.heading ? [p.heading] : []), ...p.text.split('\n')]);

export function meaningReads({ repos, get, meaning }: Deps): MeaningReads {
  /** A deleted note can linger in an index for a moment. */
  const known = () => new Map(get().objects.map((o) => [o.id, o.title]));
  const piecesOf = async (objectId: string): Promise<NotePiece[]> =>
    notePieces(withLiveLabels(await get().getDoc(objectId), titleLookup(get().objects)));

  return {
    async notesFor(question) {
      const words = questionWords(question);
      const [byWords, near] = await Promise.all([
        words.length ? repos.search.searchAny(words, CANDIDATES) : [],
        meaning?.near(question, CANDIDATES) ?? null,
      ]);
      const titles = known();
      const close = (near ?? []).filter((n) => n.score >= NEAR_FOR_ASK && titles.has(n.objectId));
      const ids = fuse(close.map((n) => n.objectId), byWords.map((h) => h.objectId)).slice(0, ASK_NOTES);
      return Promise.all(ids.map(async (objectId): Promise<Hit> => {
        const found = close.find((n) => n.objectId === objectId);
        if (!found) return byWords.find((h) => h.objectId === objectId)!;
        const pieces = await piecesOf(objectId);
        // Edited since its vectors were made, a note can have fewer pieces than they say.
        const lead = found.pieces.flatMap((i) => (pieces[i] ? linesOf([pieces[i]]) : []));
        return { objectId, title: titles.get(objectId)!, body: linesOf(pieces).join('\n'), lead };
      }));
    },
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
      const [byWords, alike] = await Promise.all([
        // A few spare rows cover the deleted ones dropped here.
        repos.search.related(objectId, limit + 3),
        meaning?.alike(objectId, CANDIDATES) ?? [],
      ]);
      const close = await repos.search.unlinked(objectId, alike.filter((n) => n.score >= ALIKE).map((n) => n.objectId));
      const ids = fuse(close, byWords.map((h) => h.objectId)).filter((id) => titles.has(id)).slice(0, limit);
      return Promise.all(ids.map(async (id) => byWords.find((h) => h.objectId === id)
        ?? { objectId: id, title: titles.get(id)!, snippet: linesOf(await piecesOf(id)).join(' ').slice(0, SNIPPET_CHARS) }));
    },
  };
}
