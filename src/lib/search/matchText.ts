/** A run of a text, and whether it is what the search matched. */
export interface Piece { text: string; hit: boolean }

/** Lower case without accents, as the search index compares words ("Città" is found by "citta"). */
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const queryWords = (query: string): string[] => fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const WORD = /[\p{L}\p{N}\p{M}]+/gu;

/** `text` cut at the words of `query`: each piece says whether a typed word starts there. */
export function matchPieces(text: string, query: string): Piece[] {
  const typed = queryWords(query);
  const pieces: Piece[] = [];
  let end = 0;
  for (const m of text.matchAll(WORD)) {
    const word = fold(m[0]);
    // The longest typed word this one starts with ("re" and "rel" both typed: "rel").
    const length = Math.max(0, ...typed.filter((t) => word.startsWith(t)).map((t) => t.length));
    if (length === 0) continue;
    if (m.index > end) pieces.push({ text: text.slice(end, m.index), hit: false });
    end = m.index + length;
    pieces.push({ text: text.slice(m.index, end), hit: true });
  }
  if (end < text.length) pieces.push({ text: text.slice(end), hit: false });
  return pieces;
}

/** Whether every word of `query` starts a word of `title`: then the title says why it was found. */
export function titleMatches(title: string, query: string): boolean {
  const words = (title.match(WORD) ?? []).map(fold);
  return queryWords(query).every((t) => words.some((w) => w.startsWith(t)));
}
