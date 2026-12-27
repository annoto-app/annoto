import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProseMirrorJSON } from '../../../types/domain';
import { SECTION_CAPTIONS } from '../../editor/template';
import { createTestClient } from '../../db/testClient';
import { runMigrations } from '../../db/migrations';
import { createRepos } from '../../db/index';
import { newId } from '../../db/ids';
import { createWorkspaceStore, type WorkspaceStore } from '../../../stores/useWorkspaceStore';
import { createMeaningStore } from '../../../stores/useMeaningStore';
import { readNote } from '../readNote';
import { evalClient, startEngine } from './engine';
import { filler } from './notes';
import { VAULT, VAULT_TODAY, type VaultNote } from './vault';

/*
 * Related on a set of notes shaped like a used one (vault.ts), through the app's own code and with the real model. Run as
 * quality.eval.test.ts is; ANNOTO_TEST_DETAIL=1 prints every row:
 *   ANNOTO_TEST_EMBED=<folder> npx vitest run src/lib/meaning/eval/vault --disable-console-intercept
 */
const folder = process.env.ANNOTO_TEST_EMBED;
const detail = !!process.env.ANNOTO_TEST_DETAIL;
const FILLER = 150;
const RELATED = 5;

const text = (t: string): ProseMirrorJSON[] => (t ? [{ type: 'text', text: t }] : []);
const CAPTIONS = new Set(Object.values(SECTION_CAPTIONS));
const paragraph = (t: string): ProseMirrorJSON => ({ type: 'paragraph', ...(CAPTIONS.has(t) ? { attrs: { variant: 'caption' } } : {}), content: text(t) });

function todo(line: string): ProseMirrorJSON {
  const done = line.startsWith('[x]');
  const [words, date] = line.slice(4).split(' @');
  return { type: 'taskItem', attrs: { id: newId(), checked: done, state: done ? 'done' : 'open' }, content: [{ type: 'paragraph', content: [...text(words), ...(date ? [{ type: 'dueDate', attrs: { date, label: date } }] : [])] }] };
}

/** Lines as vault.ts writes them, neighbours of a kind in one list. */
function docOf(lines: string[]): ProseMirrorJSON {
  const blocks: ProseMirrorJSON[] = [];
  const into = (type: string, item: ProseMirrorJSON, attrs?: Record<string, unknown>) => {
    const last = blocks.at(-1);
    if (last?.type === type) last.content!.push(item);
    else blocks.push({ type, ...(attrs ? { attrs } : {}), content: [item] });
  };
  for (const l of lines) {
    if (l.startsWith('# ')) blocks.push({ type: 'heading', attrs: { level: 2 }, content: text(l.slice(2)) });
    else if (l.startsWith('- ')) into('bulletList', { type: 'listItem', content: [paragraph(l.slice(2))] });
    else if (/^\[[ x]\] /.test(l)) into('taskList', todo(l));
    else if (l.startsWith('REC ')) blocks.push({ type: 'meetingRecording', attrs: { recordingId: newId(), title: '', summary: l.slice(4), moments: null }, content: [] });
    else if (l.startsWith('T ')) blocks.at(-1)!.content!.push(paragraph(l.slice(2)));
    else blocks.push(paragraph(l));
  }
  return { type: 'doc', content: blocks };
}

const PROPS: Record<string, { name: string; kind: 'text' | 'date' | 'label' | 'object'; choices?: string[] }[]> = {
  Meeting: [{ name: 'Date', kind: 'date' }, { name: 'People', kind: 'object' }],
  Project: [{ name: 'Status', kind: 'label', choices: ['Planned', 'In progress', 'In corso', 'Done'] }, { name: 'Due', kind: 'date' }, { name: 'Owner', kind: 'object' }],
  Person: [{ name: 'Role', kind: 'text' }, { name: 'Email', kind: 'text' }, { name: 'Birthday', kind: 'date' }],
};

describe.skipIf(!folder)('a used set of notes, with the model', () => {
  let engine: Awaited<ReturnType<typeof startEngine>>;
  let stores: { words: WorkspaceStore; both: WorkspaceStore };
  const ids = new Map<string, string>();
  const keyOf = (id: string) => [...ids].find(([, v]) => v === id)?.[0] ?? '?';

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${VAULT_TODAY}T10:00:00`) });
    const began = performance.now();
    engine = await startEngine(folder!);
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const builtin = await repos.objectTypes.findAll();
    const typeIds = new Map([['Page', builtin.find((t) => t.name === 'Page')!.id], ['Daily', builtin.find((t) => t.name === 'Daily Note')!.id]]);
    const defs = new Map<string, string>();
    for (const [name, props] of Object.entries(PROPS)) {
      const type = await repos.objectTypes.create({ name, properties: props.map((p) => ({ id: newId(), ...p })) });
      typeIds.set(name, type.id);
      type.properties.forEach((p) => defs.set(`${name}.${p.name}`, p.id));
    }
    const page = typeIds.get('Page')!;
    const store = createWorkspaceStore(repos, page);
    await store.getState().loadObjectTypes();
    const people = VAULT.filter((n) => n.type === 'Person');
    const more: VaultNote[] = filler(FILLER).map((n) => ({ key: n.key, type: n.type === 'Daily Note' || n.type === 'Project' ? 'Page' : (n.type as 'Page' | 'Meeting'), title: n.title, about: [], lines: n.lines }));
    const all = [...people, ...VAULT.filter((n) => n.type !== 'Person'), ...more];
    for (const [i, n] of all.entries()) {
      const { id } = await repos.objects.create({ typeId: typeIds.get(n.type)!, title: n.title });
      ids.set(n.key, id);
      await store.getState().loadObjects();
      for (const [name, value] of Object.entries(n.props ?? {})) {
        const names = [value].flat();
        const target = (name === 'People' || name === 'Owner') ? names.map((v) => ids.get(people.find((p) => p.title === v)!.key)!) : value;
        await store.getState().setPropertyValue(id, defs.get(`${n.type}.${name}`)!, target);
      }
      await store.getState().saveDoc(id, docOf(n.lines));
      // Written on its day, not all today.
      const on = `${n.props?.Date ?? (n.type === 'Daily' ? n.title : `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`)}T17:00:00.000Z`;
      await db.execute('UPDATE objects SET created_at = ?, updated_at = ? WHERE id = ?', [on, on, id]);
    }
    const built = performance.now();
    const meaning = createMeaningStore({ client: evalClient(engine, db), repo: repos.meaning, read: (id) => readNote(repos, id) });
    await meaning.getState().init();
    await meaning.getState().pass(() => true);
    expect(meaning.getState().waiting).toBe(0);
    console.info(`built in ${Math.round((built - began) / 1000)} s, read by meaning in ${Math.round((performance.now() - built) / 1000)} s`);
    const open = async (on: boolean) => {
      const ws = createWorkspaceStore(repos, page, on ? { meaning: meaning.getState() } : {});
      await ws.getState().loadObjectTypes();
      await ws.getState().loadObjects();
      await ws.getState().loadTasks();
      return ws;
    };
    stores = { words: await open(false), both: await open(true) };
  }, 300_000);
  afterAll(() => { engine?.stop(); vi.useRealTimers(); });

  const percent = (n: number, of: number) => `${Math.round((n / Math.max(1, of)) * 100)}%`;

  it.each(['words', 'both'] as const)('Related lists notes on the same subject (%s)', async (how) => {
    const state = stores[how].getState();
    const about = new Map(VAULT.map((n) => [n.key, n.about]));
    let [shown, right, found, withPartner, alone, aloneShown, first] = [0, 0, 0, 0, 0, 0, 0];
    for (const n of VAULT) {
      const linked = new Set(n.type === 'Person' ? VAULT.filter((m) => [m.props?.People, m.props?.Owner].flat().includes(n.title)).map((m) => m.key) : []);
      const partners = VAULT.filter((m) => m.key !== n.key && m.about.some((a) => n.about.includes(a)));
      const rows = (await state.relatedNotes(ids.get(n.key)!, RELATED)).map((h) => ({ ...h, key: keyOf(h.objectId) }));
      const good = rows.filter((r) => about.get(r.key)?.some((a) => n.about.includes(a)));
      if (detail) console.info(`${n.key} [${n.about.join(' ')}]${linked.size ? ' (person)' : ''} → ${rows.map((r) => `${good.includes(r) ? '✓' : '✗'}${r.key} “${r.snippet.slice(0, 60).replaceAll('\n', ' ')}”`).join(' | ') || '—'}`);
      if (partners.length) {
        withPartner += 1;
        found += good.length ? 1 : 0;
        first += rows[0] && good.includes(rows[0]) ? 1 : 0;
        shown += rows.length;
        right += good.length;
      } else {
        alone += 1;
        aloneShown += rows.length;
      }
    }
    console.info(`Related · ${how}: ${percent(right, shown)} of the rows are on the subject, the first ${percent(first, withPartner)}, some ${percent(found, withPartner)} of ${withPartner} notes · ${(aloneShown / alone).toFixed(1)} rows under a note nothing is related to (${alone})`);
    // Before: half of the rows on the subject, and four under a note nothing is related to.
    expect(right / shown).toBeGreaterThanOrEqual(0.8);
    expect(aloneShown / alone).toBeLessThanOrEqual(0.5);
  }, 300_000);
});
