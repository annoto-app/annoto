import { QUESTION_WORDS } from './ask';

/*
 * The lines behind an answer (docs/ask.md): for each thing the answer says, the line of the notes with most of its
 * words. Found here and not by the model, because the smaller one names no note at all. It shows where to look; it does
 * not judge the answer: words in common cannot tell a right answer from a made-up one, so the person reads the line.
 */

/** Words of an answer that carry no fact: "Yes, the notes say it is because…". */
const FILLER = new Set(['yes', 'because', 'according', 'its', 'only', 'after', 'before', 'until', 'you', 'your', 'secondo', 'perche', 'dalla', 'dal', 'alle', 'entro', 'dopo', 'prima']);
/** Words this long or longer match by their start ("moves" and "moved", "sistema" and "sistemerà"). */
const STEM = 4;
/** Lines shown for one note, and notes shown when none backs the answer. */
const LINES = 2;
const CLOSEST = 3;

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const isNumber = (w: string): boolean => /\d/.test(w);

const WORD = /\d+(?:[.,:]\d+)*|\p{L}[\p{L}\p{M}]*/gu;
/** A word as it is compared: folded, a number by its digits ("5,400" in English is "5.400" in Italian). */
const plain = (w: string): string => (isNumber(w) ? w.replace(/\D/g, '') : fold(w));

/** The words of `text` that say something, as they are written. */
function telling(text: string): string[] {
  const words = text.match(WORD) ?? [];
  return [...new Set(words.filter((w) => isNumber(w) || (w.length >= 3 && !QUESTION_WORDS.has(fold(w)) && !FILLER.has(fold(w)))))];
}

function same(x: string, y: string): boolean {
  const [a, b] = [plain(x), plain(y)];
  if (a === b) return true;
  if (isNumber(a) || isNumber(b) || a.length < STEM || b.length < STEM) return false;
  const start = Math.max(STEM, Math.min(a.length, b.length) - 2);
  return a.slice(0, start) === b.slice(0, start);
}
const holds = (words: readonly string[], w: string): boolean => words.some((x) => same(x, w));

/** One note under an answer: the lines to read in it, and the words in them to mark. */
export interface Evidence {
  /** An index into the notes that were read. */
  note: number;
  /** As they are in the note; none when it shares no word (it was named by the model). */
  lines: string[];
  words: string[];
}

export interface Backing {
  /** Whether these lines hold what the answer says, or are only the closest there are. */
  backed: boolean;
  notes: Evidence[];
}

interface Line { note: number; text: string; words: string[] }

const sentences = (text: string): string[] => text.split(/\n|(?<=[.!?])\s+/).map((l) => l.replace(/^[-*•]\s+/, '').trim()).filter(Boolean);
const count = (words: readonly string[], w: readonly string[]): number => words.filter((x) => holds(w, x)).length;

/**
 * The lines to read under `answer`. Each sentence of it leads to the line with most of its words, in a note that is about
 * the question; `named` are the notes the model said it used. When neither gives a note (the notes don't say, or say it
 * in another language), the lines closest to the question and the answer. A note found by meaning (`near`) is about the
 * question though it shares no word with it.
 */
export function evidence(question: string, answer: string, notes: readonly { title: string; text: string; near?: boolean }[], named: readonly number[] = []): Backing {
  const asked = telling(question);
  const answered = telling(answer).filter((w) => !holds(asked, w));
  const lines: Line[] = notes.flatMap((n, note) => sentences(n.text).map((text) => ({ note, text, words: telling(text) })));
  const about = notes.map((n) => n.near || asked.length === 0 || count(asked, telling(`${n.title}\n${n.text}`)) > 0);
  /** What a line shares with the answer, numbers most (a price says more than "euro"), then with the question. */
  const score = (line: Line, said: readonly string[]): number =>
    2 * count(said, line.words) + 2 * count(said.filter(isNumber), line.words) + count(asked, line.words);
  const best = (among: readonly Line[], said: readonly string[]): Line | null =>
    among.reduce<Line | null>((top, l) => (score(l, said) > (top ? score(top, said) : 0) ? l : top), null);

  const found = new Map<number, string[]>();
  const add = (line: Line) => {
    const have = found.get(line.note) ?? [];
    if (!have.includes(line.text) && have.length < LINES) found.set(line.note, [...have, line.text]);
  };
  for (const part of sentences(answer)) {
    const said = telling(part).filter((w) => !holds(asked, w));
    const line = best(lines.filter((l) => about[l.note] && count(said, l.words) > 0), said);
    if (line) add(line);
  }
  for (const note of named) {
    if (found.has(note) || !notes[note]) continue;
    found.set(note, []);
    const line = best(lines.filter((l) => l.note === note), answered);
    if (line) add(line);
  }
  const backed = found.size > 0;
  if (!backed) {
    notes.flatMap((_, note) => best(lines.filter((l) => l.note === note), answered) ?? [])
      // On a tie, the line closer to the question.
      .sort((a, b) => score(b, answered) - score(a, answered) || count(asked, b.words) - count(asked, a.words))
      .slice(0, CLOSEST).forEach(add);
  }
  // The answer's own words; when it has none there ("Yes"), the question's.
  const shared = (text: string) => {
    const words = telling(text);
    const said = words.filter((w) => holds(answered, w));
    return said.length ? said : words.filter((w) => holds(asked, w));
  };
  return { backed, notes: [...found].map(([note, own]) => ({ note, lines: own, words: own.flatMap(shared) })) };
}
