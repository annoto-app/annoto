import type { MeaningModel, Near } from '../lib/meaning/client';
import { notePieces } from '../lib/meaning/pieces';
import type { ProseMirrorJSON } from '../types/domain';

/*
 * Search by meaning in the preview, which has no model: words that mean the same stand in for it, enough for the sample
 * notes ("retreat" finds the offsite). Settings shows it on; `?preview&meaning=off|downloading|stopped|failed|reading`
 * shows its other states.
 */

const SAME: string[][] = [
  ['retreat', 'ritiro', 'getaway', 'offsite', 'farmhouse', 'days away'],
  ['vegetables', 'orto', 'tomatoes', 'herbs', 'seeds'],
  ['remodel', 'ristrutturare', 'demolition', 'backsplash'],
  ['website', 'sito', 'homepage', 'marketing site'],
];
const SIZE = 349_694_404;
const VECTOR = '00'.repeat(512);

const state = (model: object, have: number): MeaningModel => ({ ...model, bytes: SIZE, have }) as MeaningModel;

export function meaningModel(show: string | null): MeaningModel {
  switch (show) {
    case 'off': return state({ state: 'missing' }, 0);
    case 'stopped': return state({ state: 'missing' }, 147_000_000);
    case 'downloading': return state({ state: 'downloading', progress: 0.42 }, 147_000_000);
    case 'failed': return state({ state: 'failed', message: 'embeddinggemma-300M-Q8_0.gguf did not match its checksum' }, 0);
    default: return state({ state: 'ready' }, SIZE);
  }
}

export function meaningEmbed({ pieces }: { pieces: unknown[] }, show: string | null): { pieces: string; gist: string } {
  if (show === 'reading') throw 'busy';
  return { pieces: VECTOR.repeat(pieces.length), gist: VECTOR };
}

type Select = (query: string) => Promise<unknown>;

async function near(text: string, select: Select): Promise<Near[]> {
  const asked = text.toLowerCase();
  const same = SAME.filter((words) => words.some((w) => asked.includes(w))).flat();
  const rows = (await select('SELECT object_id AS id, doc FROM object_docs')) as { id: string; doc: string }[];
  return rows.flatMap(({ id, doc }) => {
    const pieces = notePieces(JSON.parse(doc) as ProseMirrorJSON).map((p, i) => ({ i, hits: same.filter((w) => p.text.toLowerCase().includes(w)).length })).filter((p) => p.hits > 0).sort((a, b) => b.hits - a.hits);
    return pieces.length ? [{ objectId: id, score: Math.min(0.6, 0.4 + pieces.length * 0.05), pieces: pieces.slice(0, 4).map((p) => p.i) }] : [];
  }).sort((a, b) => b.score - a.score);
}

export const meaningSearch = async (question: string, limit: number, select: Select): Promise<Near[]> => (await near(question, select)).slice(0, limit);

export async function meaningAlike(objectId: string, limit: number, select: Select): Promise<Near[]> {
  const [own] = (await select(`SELECT doc FROM object_docs WHERE object_id = '${objectId.replace(/'/g, '')}'`)) as { doc: string }[];
  return own ? (await near(own.doc, select)).filter((n) => n.objectId !== objectId).slice(0, limit) : [];
}
