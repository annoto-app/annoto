import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestClient } from '../../db/testClient';
import { runMigrations } from '../../db/migrations';
import { catchUpSearch } from '../../db/searchCatchUp';
import { createRepos } from '../../db/index';
import { createWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { createMeaningStore } from '../../../stores/useMeaningStore';
import { ASK_NOTES } from '../../ai/ask';
import { readNote } from '../readNote';
import { evalClient, startEngine } from './engine';
import { ABSENT, filler, NOTES, QUERIES, TWINS, type EvalNote, type Kind } from './notes';

/*
 * How well search by meaning finds, with the real model, through the app's own code: the notes cut, indexed and ranked
 * as in the app. Not run by CI, which has no model. To run it, give a folder with `llama/` and the model in it:
 *   ANNOTO_TEST_EMBED=<folder> npx vitest run src/lib/meaning/eval --disable-console-intercept
 * It prints the figures and fails when they fall well under those of the pull request that added it.
 */
const folder = process.env.ANNOTO_TEST_EMBED;
const FILLER = 300;

const text = (t: string) => ({ type: 'text', text: t });
const doc = (lines: string[]) => ({
  type: 'doc',
  content: lines.map((l) => (l.startsWith('# ') ? { type: 'heading', attrs: { level: 2 }, content: [text(l.slice(2))] } : { type: 'paragraph', content: [text(l)] })),
});

/** The same notes with their lines in the middle of a day's: the title says nothing, and most of the note is about other things. */
function buried(): EvalNote[] {
  const days = filler(400, 99).filter((n) => n.lines.length >= 8 && n.lines.length < 40);
  return NOTES.map((n, i) => {
    const { title, lines } = days[i];
    const at = lines.length >> 1;
    return { ...n, title, type: 'Daily Note', lines: [...lines.slice(0, at), ...n.lines, ...lines.slice(at)] };
  });
}

describe.skipIf(!folder)('search by meaning, with the model', () => {
  let engine: Awaited<ReturnType<typeof startEngine>>;
  beforeAll(async () => { engine = await startEngine(folder!); }, 60_000);
  afterAll(() => engine?.stop());

  async function workspace(notes: EvalNote[]) {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const ids = new Map<string, string>();
    for (const n of notes) {
      const { id } = await repos.objects.create({ typeId: page, title: n.title });
      await repos.objectDocs.save(id, doc(n.lines));
      ids.set(id, n.key);
    }
    const meaning = createMeaningStore({ client: evalClient(engine, db), repo: repos.meaning, read: (id) => readNote(repos, id) });
    await meaning.getState().init();
    await meaning.getState().pass(() => true);
    expect(meaning.getState().waiting).toBe(0);
    const open = async (on: boolean) => {
      const ws = createWorkspaceStore(repos, page, on ? { meaning: meaning.getState() } : {});
      await ws.getState().loadObjects();
      return ws.getState();
    };
    const [words, both] = [await open(false), await open(true)];
    await catchUpSearch(db);
    return { words, both, keyOf: (id: string) => ids.get(id)!, idOf: (key: string) => [...ids].find(([, k]) => k === key)![0] };
  }

  const share = (places: number[], within: number) => Math.round((places.filter((p) => p > 0 && p <= within).length / places.length) * 100);

  it.each([['alone', NOTES], ['buried', buried()]] as const)('finds the note that answers (%s)', async (set, targets) => {
    const w = await workspace([...targets, ...filler(FILLER)]);
    const places: Record<'words' | 'both', { kind: Kind; at: number }[]> = { words: [], both: [] };
    const inSearch: number[] = [];
    let rows = 0;
    for (const { q, kind, keys } of QUERIES) {
      for (const how of ['words', 'both'] as const) {
        const found = await w[how].notesFor(q);
        places[how].push({ kind, at: found.findIndex((h) => keys.includes(w.keyOf(h.objectId))) + 1 });
      }
      const near = (await w.both.searchByMeaning(q))!;
      rows += near.length;
      inSearch.push(near.findIndex((h) => keys.includes(w.keyOf(h.objectId))) + 1);
    }
    let noise = 0;
    for (const q of ABSENT) noise += (await w.both.searchByMeaning(q))!.length ? 1 : 0;
    const line = (how: 'words' | 'both') => `${how}: first ${share(places[how].map((p) => p.at), 1)}%, in 5 ${share(places[how].map((p) => p.at), 5)}%, read by Ask ${share(places[how].map((p) => p.at), ASK_NOTES)}% (${(['exact', 'words', 'synonym', 'cross'] as const).map((k) => `${k} ${share(places[how].filter((p) => p.kind === k).map((p) => p.at), 5)}%`).join(', ')})`;
    console.info(`${set} · ${line('words')}\n${set} · ${line('both')}\n${set} · By meaning in search: the right note ${share(inSearch, 5)}%, ${(rows / QUERIES.length).toFixed(1)} rows; ${noise} of ${ABSENT.length} subjects not in the notes show something`);
    expect(share(places.both.map((p) => p.at), 5)).toBeGreaterThanOrEqual(set === 'alone' ? 80 : 72);
    expect(noise).toBeLessThanOrEqual(8);
  }, 300_000);

  it('lists the note on the same subject under Related', async () => {
    const w = await workspace([...NOTES, ...TWINS, ...filler(FILLER)]);
    const places: Record<'words' | 'both', number[]> = { words: [], both: [] };
    for (const { key, of } of TWINS) for (const [from, to] of [[key, of], [of, key]]) {
      for (const how of ['words', 'both'] as const) places[how].push((await w[how].relatedNotes(w.idOf(from), 5)).findIndex((h) => w.keyOf(h.objectId) === to) + 1);
    }
    console.info(`Related · words: in 5 ${share(places.words, 5)}% · both: first ${share(places.both, 1)}%, in 5 ${share(places.both, 5)}%`);
    expect(share(places.both, 5)).toBeGreaterThanOrEqual(60);
  }, 300_000);
});
