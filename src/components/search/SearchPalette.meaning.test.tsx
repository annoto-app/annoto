import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { MeaningSearch } from '../../stores/meaningReads';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { SearchPalette } from './SearchPalette';

const doc = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const VENUE = 'Maya books the venue in Lucca for the offsite.';

function Target() {
  const { currentTarget } = useNav();
  return <span data-testid="obj">{currentTarget.kind === 'object' ? currentTarget.objectId : currentTarget.kind}</span>;
}

async function setup(on = true) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const asked: string[] = [];
  const ids: Record<string, string> = {};
  const near = async (question: string) => { asked.push(question); return [{ objectId: ids.budget, score: 0.5, pieces: [0] }, { objectId: ids.reading, score: 0.45, pieces: [0] }]; };
  const meaning: MeaningSearch = { near: async (q) => (on ? near(q) : null), alike: async () => [] };
  const s = createWorkspaceStore(repos, page, { meaning });
  for (const [key, title, text] of [['budget', 'Budget call', VENUE], ['reading', 'Retreat reading', 'Moscow, 1812.']]) {
    ids[key] = await s.getState().createObject(page);
    await s.getState().renameObject(ids[key], title);
    await s.getState().saveDoc(ids[key], doc(text));
  }
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  render(<NavProvider><WorkspaceProvider store={s}><Target /><SearchPalette open onClose={() => {}} /></WorkspaceProvider></NavProvider>);
  return { asked, ids };
}

const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
/** Typing rests, and what it starts settles. */
const rest = (ms = 400) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const chosen = () => screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')!;
const press = (key: string) => fireEvent.keyDown(screen.getByRole('textbox'), { key });

describe('By meaning in ⌘K', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('lists the notes that say it in other words, with the line, under those that hold the words', async () => {
    const { ids } = await setup();
    type('retreat');
    await rest();
    const rows = screen.getAllByRole('option').map((o) => o.textContent);
    expect(rows[0]).toContain('Retreat reading');
    expect(rows[1]).toContain('Budget call');
    expect(rows[1]).toContain(VENUE);
    expect(rows.filter((r) => r?.includes('Retreat reading'))).toHaveLength(1); // found by its words: not listed twice
    expect(screen.getByText('By meaning')).toBeInTheDocument();
    press('ArrowDown');
    press('Enter');
    expect(screen.getByTestId('obj')).toHaveTextContent(ids.budget);
  });

  it('keeps the chosen row chosen when its rows come in above it', async () => {
    await setup();
    type('zzz');
    await rest(200); // the words found nothing, the meaning is not in yet
    const before = chosen().textContent;
    expect(before).toContain('zzz');
    await rest();
    expect(screen.getByText('By meaning')).toBeInTheDocument();
    expect(chosen().textContent).toBe(before);
    press('ArrowUp');
    expect(within(chosen()).getByText(/Retreat reading/)).toBeInTheDocument();
  });

  it('leaves the chosen row alone when the words come back to what was already found', async () => {
    await setup();
    type('zzz');
    await rest();
    type('zzzz');
    await rest(100);
    type('zzz');
    const before = chosen().textContent;
    await rest();
    expect(chosen().textContent).toBe(before);
  });

  it('asks once typing rests, for what is typed then, and drops what it found for the words before', async () => {
    const { asked } = await setup();
    for (const t of ['r', 're', 'ret', 'retr']) { type(t); await rest(100); }
    expect(asked).toEqual([]);
    await rest();
    expect(asked).toEqual(['retr']);
    type('garden');
    expect(screen.queryByText('By meaning')).not.toBeInTheDocument();
  });

  it('is not there when search by meaning is off', async () => {
    const { asked } = await setup(false);
    type('retreat');
    await rest();
    expect(asked).toEqual([]);
    expect(screen.queryByText('By meaning')).not.toBeInTheDocument();
  });
});
