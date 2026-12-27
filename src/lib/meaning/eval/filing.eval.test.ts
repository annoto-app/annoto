import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnnotoObject } from '../../../types/domain';
import { createTestClient } from '../../db/testClient';
import { runMigrations } from '../../db/migrations';
import { createRepos } from '../../db/index';
import { createMeaningStore } from '../../../stores/useMeaningStore';
import { suggestTopic, topicIndex, topicOf } from '../../tasks/topics';
import type { TaskItem } from '../../tasks/types';
import { PLACE_REACH, placesFor } from '../place';
import { readNote } from '../readNote';
import { evalClient, startEngine } from './engine';
import { HELD, TUNE, type FilingSet } from './filing';
import { filler } from './notes';

/*
 * How well a to-do finds its note: by itself (names and titles, lib/tasks/topics), then as a suggestion (titles, then
 * meaning). Run as quality.eval.test.ts is; it prints the figures and fails when they fall well under those it had when added.
 */
const folder = process.env.ANNOTO_TEST_EMBED;
const DAY = '2026-12-01';

describe.skipIf(!folder)('to-dos filed under their notes, with the model', () => {
  let engine: Awaited<ReturnType<typeof startEngine>>;
  beforeAll(async () => { engine = await startEngine(folder!); }, 60_000);
  afterAll(() => engine?.stop());

  async function ask(set: FilingSet) {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const all = await repos.objectTypes.findAll();
    const page = all.find((t) => t.name === 'Page')!.id;
    const daily = all.find((t) => t.name === 'Daily Note')!.id;
    const project = (await repos.objectTypes.create({ name: 'Project', properties: [{ id: 's', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] }] })).id;
    const add = async (typeId: string, title: string, lines: string[]) => {
      const { id } = await repos.objects.create({ typeId, title });
      await repos.objectDocs.save(id, { type: 'doc', content: lines.map((l) => ({ type: 'paragraph', content: [{ type: 'text', text: l }] })) });
      return id;
    };
    const ids: string[] = [];
    for (const [title, type, text] of set.places) ids.push(await add(type === 'Project' ? project : page, title, [text]));
    for (const [i, n] of filler(300, 5).entries()) await add(daily, new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), n.lines);
    const meaning = createMeaningStore({ client: evalClient(engine, db), repo: repos.meaning, read: (id) => readNote(repos, id) });
    await meaning.getState().init();
    await meaning.getState().pass(() => true);
    const objects: AnnotoObject[] = await repos.objects.findAll();
    const index = topicIndex({ objects, objectTypes: await repos.objectTypes.findAll(), dailyTypeId: daily, meetingTypeId: null, personTypeId: null });
    return Promise.all(set.todos.map(async ([text, place]) => {
      const task: TaskItem = { taskId: text, objectId: 'd', text, state: 'open', date: DAY, kind: 'todo', sourceTitle: DAY, sourceTypeId: daily };
      const near = (await meaning.getState().near(text, PLACE_REACH))!;
      return { text, want: ids[place - 1] ?? null, sure: topicOf(task, index), word: suggestTopic(task, index), near, places: index.places };
    }));
  }
  type Asked = Awaited<ReturnType<typeof ask>>;

  function figures(asked: Asked) {
    const sure = asked.filter((a) => a.sure);
    const unsure = asked.filter((a) => !a.sure);
    const byMeaning = placesFor(new Map(unsure.filter((a) => !a.word).map((a) => [a.text, a.near])), asked[0].places);
    const offered = unsure.map((a) => ({ ...a, got: a.word ?? byMeaning.get(a.text) })).filter((a) => a.got);
    const right = offered.filter((a) => a.got === a.want).length;
    const sureRight = sure.filter((a) => a.sure === a.want).length;
    return { should: asked.filter((a) => a.want).length, sure: sure.length, sureRight, offered: offered.length, right, wrong: offered.filter((a) => a.got !== a.want).map((a) => a.text), sureWrong: sure.filter((a) => a.sure !== a.want).map((a) => a.text) };
  }

  it('is right nearly always, for a good share of them', async () => {
    const [tune, held] = [await ask(TUNE), await ask(HELD)];
    for (const [name, asked] of [['chosen on', tune], ['held out', held]] as const) console.info(name, JSON.stringify(figures(asked)));
    const f = figures(held);
    expect(f.sureRight).toBe(f.sure);
    expect(f.right / f.offered).toBeGreaterThanOrEqual(0.85);
    expect((f.sureRight + f.right) / f.should).toBeGreaterThanOrEqual(0.4);
  }, 120_000);
});
