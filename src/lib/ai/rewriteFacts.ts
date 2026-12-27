/*
 * What a rewrite did to the facts of a text (docs/rewrite.md): the numbers and names that went missing or appeared. A
 * small model drops a dose or turns "38% to 41%" into "rose 3%" without a word; code can tell. It says what to look
 * at and blocks nothing: "make it shorter" is meant to leave things out.
 */

export interface FactChanges {
  leftOut: string[];
  added: string[];
}

const UNITS = 'mg|kg|g|ml|cl|l|km|cm|mm|m|kB|MB|GB|TB|h|min|ms|s';
const NUMBER = new RegExp(`[€$£]?\\d+(?:[.,:]\\d+)*(?:\\s?(?:%|€|\\$|£|(?:${UNITS})(?![\\p{L}\\p{N}])))?`, 'gu');
/** Whole numbers up to this one are often written as words ("3 weeks", "three weeks"): not worth a word. */
const SPELLED_OUT = 12;

interface Fact { key: string; label: string; strong: boolean }

function numbers(text: string): Fact[] {
  return (text.match(NUMBER) ?? []).map((label) => {
    const [value] = label.match(/\d+(?:[.,:]\d+)*/)!;
    // 5,400 in English is 5.400 in Italian: the digits are the number.
    return { key: value.replace(/\D/g, ''), label, strong: label !== value || value.length > 2 || Number(value) > SPELLED_OUT };
  });
}

const WORD = /\p{L}[\p{L}\p{M}'’-]*/gu;
/** With more names than this among its words (German nouns, a title), a text's capitals don't tell its names. */
const MOST_CAPITALS = 0.3;

/** Capitalized words inside a sentence, neighbours together: "Maya", "Casa Verde". The first word of a sentence could be
 *  any word, so it doesn't count. */
function names(text: string): string[] {
  const words = [...text.matchAll(WORD)].map((m) => ({
    word: m[0],
    at: m.index,
    end: m.index + m[0].length,
    starts: /(?:^|[.!?:•\n-])\s*$/.test(text.slice(0, m.index)),
    capital: /^\p{Lu}\p{Ll}{2,}/u.test(m[0]),
  }));
  const inside = words.filter((w) => !w.starts);
  const found = inside.filter((w) => w.capital).reduce<{ name: string; end: number }[]>((out, w) => {
    const last = out.at(-1);
    return last && text.slice(last.end, w.at) === ' ' ? [...out.slice(0, -1), { name: `${last.name} ${w.word}`, end: w.end }] : [...out, { name: w.word, end: w.end }];
  }, []);
  return found.length > MOST_CAPITALS * inside.length && found.length > 2 ? [] : found.map((n) => n.name);
}

const once = (labels: string[]): string[] => [...new Set(labels)];

/** `sameWords`: the two still share most of their words. A translation doesn't, and spells names and months its way, so
 *  then only the numbers are compared. */
export function factChanges(before: string, after: string, sameWords: boolean): FactChanges {
  const [was, is] = [numbers(before), numbers(after)];
  // A number left out may still be there in another form ("3%", "3 percent"); one that appeared must have been a fact
  // before, not the 3 of "3 weeks".
  const gone = was.filter((n) => n.strong && !is.some((m) => m.key === n.key));
  const came = is.filter((n) => n.strong && !was.some((m) => m.strong && m.key === n.key));
  const missing = (from: string, to: string) => {
    const there = (to.match(WORD) ?? []).map((w) => w.toLowerCase());
    // "Feb" stands for February, "Maya's" for Maya.
    const kept = (w: string) => there.some((x) => x.length >= 3 && (x.startsWith(w) || w.startsWith(x)));
    return sameWords ? names(from).filter((n) => !n.toLowerCase().split(' ').every(kept)) : [];
  };
  return {
    leftOut: once([...gone.map((n) => n.label), ...missing(before, after)]),
    added: once([...came.map((n) => n.label), ...missing(after, before)]),
  };
}
