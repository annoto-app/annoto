import { invoke } from '@tauri-apps/api/core';

/*
 * Ask your notes (docs/ask.md): the search index finds the notes that hold the question's words, the best
 * passages of each go to the writing model on this computer (src-tauri/src/listen/ask.rs), and it answers
 * from them, naming the ones it used. With search by meaning on (docs/search-by-meaning.md), so do the notes that say
 * it in other words (stores/meaningReads.ts); without it, the words have to be in the notes.
 */

/** Notes read for one answer, and how much of each: about 1,500 tokens in all, quick on the processor alone. */
export const ASK_NOTES = 6;
export const NOTE_CHARS = 900;
const CHUNK_CHARS = 300;

/** Question words that would match every note. Words under 3 letters never count. */
export const QUESTION_WORDS = new Set([
  // English
  'what', 'when', 'where', 'who', 'whom', 'which', 'why', 'how', 'did', 'does', 'was', 'were', 'are', 'the', 'and', 'for', 'with',
  'about', 'from', 'that', 'this', 'these', 'those', 'have', 'has', 'had', 'any', 'all', 'can', 'could', 'would', 'should', 'will',
  'our', 'your', 'you', 'they', 'them', 'their', 'there', 'tell', 'show', 'list', 'give', 'know', 'say', 'said', 'into', 'than',
  'then', 'also', 'been', 'some', 'much', 'many', 'more', 'most', 'not', 'notes', 'note',
  // Italian
  'cosa', 'che', 'chi', 'come', 'quando', 'dove', 'quale', 'quali', 'quanto', 'quanta', 'quanti', 'quante', 'perché', 'perche',
  'della', 'delle', 'dello', 'degli', 'dei', 'del', 'nel', 'nella', 'nelle', 'nei', 'per', 'con', 'una', 'uno', 'gli', 'sono',
  'era', 'erano', 'abbiamo', 'hanno', 'mio', 'mia', 'miei', 'mie', 'nostro', 'nostra', 'questo', 'questa', 'quello', 'quella',
  'tutto', 'tutti', 'anche', 'non', 'appunti', 'nota',
]);

/** The words of `question` worth searching for: letters and digits, 3 or more, without the commonest question words. */
export function questionWords(question: string): string[] {
  const words = question.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !QUESTION_WORDS.has(w));
  return [...new Set(words)];
}

/** How a question starts, in English and Italian. */
const QUESTION_START = /^(what|who|when|where|why|how|which|did|does|do|is|are|was|were|can|cosa|che|chi|quando|dove|perch[eé]|come|qual[ei]?|quant[aieo])\b/i;

/** Typed as a question: a question mark, or three words or more that start like one. ⌘K offers Ask first then,
 *  so a plain title of three words still opens its note on ↵. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  return t.endsWith('?') || (QUESTION_START.test(t) && t.split(/\s+/).length >= 3);
}

/** A text's lines, those over about CHUNK_CHARS cut at a sentence where it can be. */
export function textChunks(body: string): string[] {
  return body.split('\n').map((l) => l.trim()).filter(Boolean).flatMap((line) => {
    if (line.length <= CHUNK_CHARS) return [line];
    const sentences = line.match(/[^.!?]+[.!?]*\s*/g) ?? [line];
    return sentences.reduce<string[]>((out, s) => {
      const last = out.at(-1);
      return last !== undefined && last.length + s.length <= CHUNK_CHARS ? [...out.slice(0, -1), last + s] : [...out, s];
    }, []).map((c) => c.trim().slice(0, CHUNK_CHARS * 2)).filter(Boolean);
  });
}

/**
 * The parts of `body` that hold the most of `words`, in their order, up to `max` characters; the start of
 * the note when none do (it matched by its title). `lead`: lines to take before those, most wanted first.
 */
export function passages(body: string, words: string[], max = NOTE_CHARS, lead: readonly string[] = []): string {
  const pieces = textChunks(body);
  const score = (c: string) => { const low = c.toLowerCase(); return words.filter((w) => low.includes(w)).length; };
  const ranked = pieces.map((text, at) => ({ text, at, hits: score(text) }));
  // Once each: pieces under one heading all bring it.
  const leading = [...new Set(lead)].flatMap((l) => ranked.filter((p) => p.text === l));
  const matching = ranked.filter((p) => p.hits > 0 && !leading.includes(p)).sort((a, b) => b.hits - a.hits || a.at - b.at);
  const order = leading.length || matching.length ? [...leading, ...matching] : ranked;
  const picked = order.reduce<{ at: number; text: string }[]>((out, p) => {
    const used = out.reduce((n, q) => n + q.text.length + 1, 0);
    return used + p.text.length <= max || out.length === 0 ? [...out, { at: p.at, text: p.text.slice(0, max) }] : out;
  }, []);
  return picked.sort((a, b) => a.at - b.at).map((p) => p.text).join('\n');
}

/** A note as the model reads it. `heading` names it (title, type, date); `text` is its best passages. */
export interface AskNote {
  objectId: string;
  title: string;
  heading: string;
  text: string;
}

export interface Hit {
  objectId: string;
  title: string;
  body: string;
  /** Found by meaning: the lines nearest to the question, the nearest first. */
  lead?: string[];
}

export function askNotes(hits: Hit[], words: string[], heading: (hit: Hit) => string): AskNote[] {
  return hits.slice(0, ASK_NOTES).map((h) => ({ objectId: h.objectId, title: h.title, heading: heading(h), text: passages(h.body, words, NOTE_CHARS, h.lead) }));
}

/** The model's answer; `sources` index the notes it was given. */
export interface ModelAnswer {
  text: string;
  sources: number[];
}

export interface AskClient {
  ask(question: string, notes: { title: string; text: string }[], today: string): Promise<ModelAnswer>;
}

export const tauriAskClient: AskClient = {
  ask: (question, notes, today) => invoke<ModelAnswer>('notes_ask', { question, notes, today }),
};
