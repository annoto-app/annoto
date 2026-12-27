import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { MeaningClient, Near } from '../client';
import type { SqlClient } from '../../db/SqlClient';

// Stands in for src-tauri/src/listen/meaning.rs in the quality check: the same model, words before each text, sizes and
// comparisons. A change there is made here too.
const DIMS = 512;
const SCALE = 400;
const PORT = 47931;
const KEY = 'eval';

const hexOf = (v: Int8Array): string => Buffer.from(v.buffer, v.byteOffset, v.length).toString('hex');

function compact(numbers: readonly number[]): Int8Array {
  const kept = numbers.slice(0, DIMS);
  const length = Math.hypot(...kept);
  return Int8Array.from(kept, (x) => Math.max(-128, Math.min(127, Math.round((x / length) * SCALE))));
}

function dot(a: Int8Array, b: Int8Array): number {
  let sum = 0;
  for (let i = 0; i < DIMS; i++) sum += a[i] * b[i];
  return sum;
}

/** `folder` holds `llama/` and the model, as the app keeps them. */
export async function startEngine(folder: string): Promise<{ embed(texts: string[]): Promise<Int8Array[]>; stop(): void }> {
  const llama = join(folder, 'llama');
  const bin = [llama, ...readdirSync(llama).map((d) => join(llama, d))].map((d) => join(d, 'llama-server')).find(existsSync)!;
  const model = join(folder, readdirSync(folder).find((f) => f.endsWith('.gguf'))!);
  const child: ChildProcess = spawn(bin, ['-m', model, '--host', '127.0.0.1', '--port', String(PORT), '--api-key', KEY, '--no-webui', '--embeddings', '-c', '16384', '-np', '16', '-b', '2048', '-ub', '2048', '-ngl', '99'], { stdio: 'ignore' });
  const base = `http://127.0.0.1:${PORT}`;
  while (!(await fetch(`${base}/health`).then((r) => r.ok, () => false))) await new Promise((r) => setTimeout(r, 100));
  const seen = new Map<string, Int8Array>();
  return {
    async embed(texts) {
      const fresh = [...new Set(texts)].filter((t) => !seen.has(t));
      if (fresh.length) {
        const ask = () => fetch(`${base}/v1/embeddings`, { method: 'POST', headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ input: fresh }) });
        // Again once: the engine closes a connection left alone for 5 seconds, and fetch may pick that one.
        const response = await ask().catch(ask);
        const { data } = (await response.json()) as { data: { index: number; embedding: number[] }[] };
        data.forEach((d) => seen.set(fresh[d.index], compact(d.embedding)));
      }
      return texts.map((t) => seen.get(t)!);
    },
    stop: () => { child.kill(); },
  };
}

export function evalClient(engine: { embed(texts: string[]): Promise<Int8Array[]> }, db: SqlClient): MeaningClient {
  const unused = async () => {};
  const rows = async (column: 'gist' | 'pieces') =>
    (await db.select<{ id: string; v: Uint8Array }>(`SELECT object_id AS id, ${column} AS v FROM meaning_index`)).map((r) => ({ id: r.id, v: new Int8Array(r.v) }));
  const first = (found: Near[], limit: number) => found.sort((a, b) => b.score - a.score).slice(0, limit);
  return {
    model: async () => ({ state: 'ready', bytes: 0, have: 0 }), onModel: async () => () => {}, download: unused, stop: unused, remove: unused,
    async embed(pieces, gist) {
      const vectors = await engine.embed([...pieces.map((p) => `title: ${p.title || 'none'} | text: ${p.text}`), ...(gist === null ? [] : [`task: sentence similarity | query: ${gist}`])]);
      return { pieces: vectors.slice(0, pieces.length).map(hexOf).join(''), gist: vectors.slice(pieces.length).map(hexOf).join('') };
    },
    async search(question, limit) {
      const [asked] = await engine.embed([`task: search result | query: ${question}`]);
      return first((await rows('pieces')).filter((r) => r.v.length).map(({ id, v }) => {
        const scored = Array.from({ length: v.length / DIMS }, (_, i) => ({ i, s: dot(v.subarray(i * DIMS, (i + 1) * DIMS), asked) / SCALE ** 2 })).sort((a, b) => b.s - a.s);
        return { objectId: id, score: scored[0].s, pieces: scored.slice(0, 4).map((p) => p.i) };
      }), limit);
    },
    async alike(objectId, limit) {
      const notes = (await rows('gist')).filter((r) => r.v.length);
      const middle = Array.from({ length: DIMS }, (_, i) => notes.reduce((sum, n) => sum + n.v[i], 0) / notes.length);
      const apart = new Map(notes.map((n) => [n.id, Array.from(n.v, (x, i) => x - middle[i])]));
      const own = apart.get(objectId);
      if (!own) return [];
      const near = [...apart].filter(([id]) => id !== objectId).map(([id, v]) => ({ objectId: id, score: v.reduce((sum, x, i) => sum + x * own[i], 0) / (Math.hypot(...v) * Math.hypot(...own)), pieces: [] }));
      return first(near, limit);
    },
  };
}
