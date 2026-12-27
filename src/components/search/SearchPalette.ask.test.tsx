import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createStore } from 'zustand/vanilla';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenState } from '../../stores/useListenStore';
import type { ModelState } from '../../lib/listen/types';
import { DictationProvider } from '../../stores/DictationContext';
import type { DictationStore, DictationTarget } from '../../stores/useDictationStore';
import { takePendingReveal } from '../../lib/editor/reveal';
import { SearchPalette } from './SearchPalette';

type Asked = { question: string; notes: { title: string; text: string }[]; today: string };

function Target() {
  const { currentTarget } = useNav();
  return <span data-testid="obj">{currentTarget.kind === 'object' ? currentTarget.objectId : currentTarget.kind}</span>;
}

/** Dictation as far as the palette sees it: whether it listens, and the click that starts or ends it. */
function fakeDictation() {
  const toggle = vi.fn<(target: DictationTarget) => void>();
  const store = createStore(() => ({ phase: 'idle', toggle })) as unknown as DictationStore;
  return { store, toggle };
}

async function setup(model: ModelState = { state: 'ready' }, answer: (a: Asked) => unknown = () => ({ text: 'Ines owns the budget.', sources: [0] }), dictation = fakeDictation()) {
  (globalThis as { isTauri?: boolean }).isTauri = true;
  const asked: Asked[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== 'notes_ask') return null;
    asked.push(args as Asked);
    return answer(args as Asked);
  });
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  const budget = await s.getState().createObject(pageTypeId);
  await s.getState().renameObject(budget, 'Budget call');
  await s.getState().saveDoc(budget, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ines owns the budget for the offsite.' }] }] });
  const garden = await s.getState().createObject(pageTypeId);
  await s.getState().renameObject(garden, 'Garden');
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  const listen = createStore<ListenState>(() => ({ summaryModel: model }) as unknown as ListenState);
  render(<NavProvider><WorkspaceProvider store={s}><ListenProvider store={listen}><DictationProvider store={dictation.store}><Target /><SearchPalette open onClose={() => {}} /></DictationProvider></ListenProvider></WorkspaceProvider></NavProvider>);
  return { asked, budget, dictation };
}

afterEach(() => { clearMocks(); delete (globalThis as { isTauri?: boolean }).isTauri; });

const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
const enter = () => fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });

describe('SearchPalette › Ask your notes', () => {
  it('asks a typed question with ↵, from the notes holding its words, and lists the notes the answer comes from', async () => {
    const { asked, budget } = await setup();
    type('Who owns the budget?');
    const ask = await screen.findByRole('option', { name: /Ask your notes: “Who owns the budget\?”/ });
    expect(ask).toHaveAttribute('aria-selected', 'true'); // a question: Ask leads
    await act(async () => { enter(); });
    expect(await screen.findByText('Ines owns the budget.')).toBeInTheDocument();
    expect(asked).toHaveLength(1);
    expect(asked[0].question).toBe('Who owns the budget?');
    expect(asked[0].notes).toEqual([{ title: expect.stringMatching(/^Budget call \(Page, updated \d{4}-\d{2}-\d{2}\)$/), text: 'Ines owns the budget for the offsite.' }]);
    expect(screen.getByRole('group', { name: 'From your notes' })).toBeInTheDocument();
    enter(); // the question answered: ↵ opens the note it names
    expect(screen.getByTestId('obj').textContent).toBe(budget);
  });

  it('shows the line behind the answer, though the model named no note, and opens the note there', async () => {
    const { budget } = await setup({ state: 'ready' }, () => ({ text: 'Ines.', sources: [] }));
    type('Who owns the budget?');
    await act(async () => { enter(); });
    expect(await screen.findByRole('group', { name: 'From your notes' })).toBeInTheDocument();
    const row = screen.getByRole('option', { name: /Budget call/ });
    expect(row).toHaveTextContent('Ines owns the budget for the offsite.');
    expect([...row.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['Ines']);
    enter();
    expect(takePendingReveal(budget)).toEqual({ line: 'Ines owns the budget for the offsite.' });
  });

  it('calls the lines only the closest when the notes do not say', async () => {
    await setup({ state: 'ready' }, () => ({ text: 'The notes do not say who pays.', sources: [] }));
    type('Who pays for the offsite?');
    await act(async () => { enter(); });
    expect(await screen.findByRole('group', { name: 'Closest in your notes' })).toBeInTheDocument();
  });

  it('keeps ↵ on the first object for a title, with Ask under the actions', async () => {
    await setup();
    type('budget call');
    await screen.findByRole('option', { name: /Budget call/ });
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Budget call');
    expect(screen.getByRole('option', { name: /Ask your notes/ })).toBeInTheDocument();
  });

  it('starts the notes under the answer at the first, whichever row Ask was', async () => {
    const { budget } = await setup();
    type('budget call');
    const ask = await screen.findByRole('option', { name: /Ask your notes/ });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'ArrowUp' }); // the last row
    expect(ask).toHaveAttribute('aria-selected', 'true');
    await act(async () => { enter(); });
    await screen.findByText('Ines owns the budget.');
    expect(screen.getByRole('option', { name: /Budget call/ })).toHaveAttribute('aria-selected', 'true');
    enter();
    expect(screen.getByTestId('obj').textContent).toBe(budget);
  });

  it('asks once while the answer is coming, however often ↵ is pressed', async () => {
    let answer: (a: unknown) => void = () => {};
    const { asked } = await setup({ state: 'ready' }, () => new Promise((done) => { answer = done; }));
    type('Who owns the budget?');
    enter();
    await waitFor(() => expect(asked).toHaveLength(1));
    enter();
    type('Who owns the offsite budget?');
    enter();
    expect(asked).toHaveLength(1);
    await act(async () => { answer({ text: 'Ines.', sources: [0] }); });
    expect(await screen.findByText('Ines.')).toBeInTheDocument();
  });

  it('asks nothing when no note holds the words, and says so', async () => {
    const { asked } = await setup();
    type('when is the dentist?');
    await act(async () => { enter(); });
    expect(await screen.findByText(/No note holds the words/)).toBeInTheDocument();
    expect(asked).toHaveLength(0);
  });

  it('asks the edited question again with ↵, and Esc goes back to the search', async () => {
    const { asked } = await setup();
    type('Who owns the budget?');
    await act(async () => { enter(); });
    await screen.findByText('Ines owns the budget.');
    type('Who owns the offsite budget?');
    await act(async () => { enter(); });
    await waitFor(() => expect(asked).toHaveLength(2));
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(screen.getByRole('textbox', { name: 'Search everything' })).toBeInTheDocument();
  });

  it('says why it was not answered', async () => {
    await setup({ state: 'ready' }, () => { throw new Error('The writing model is busy with a meeting summary.'); });
    type('Who owns the budget?');
    await act(async () => { enter(); });
    expect(await screen.findByRole('alert')).toHaveTextContent('Not answered: The writing model is busy');
  });

  it('points to the writing model until it is there, and asks nothing', async () => {
    const { asked } = await setup({ state: 'missing' });
    type('Who owns the budget?');
    await act(async () => { enter(); });
    expect(screen.getByRole('status')).toHaveTextContent('Ask needs the writing model');
    expect(asked).toHaveLength(0);
  });

  it('is not offered where the writing model cannot run', async () => {
    await setup({ state: 'unavailable' });
    type('Who owns the budget?');
    await screen.findByText(/Capture to Inbox/);
    expect(screen.queryByRole('option', { name: /Ask your notes/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ask by voice' })).toBeNull();
  });

  it('Ask by voice dictates the question into the box, and Ask leads', async () => {
    const { dictation } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Ask by voice' }));
    expect(dictation.toggle).toHaveBeenCalledTimes(1);
    const target = dictation.toggle.mock.calls[0][0];
    expect(target.selection).toBe('');
    act(() => { void target.insert('Who owns the budget?'); });
    expect(screen.getByRole('textbox')).toHaveValue('Who owns the budget?');
    expect(await screen.findByRole('option', { name: /Ask your notes: “Who owns the budget\?”/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('a question said by voice takes the place of the one typed', async () => {
    const { dictation } = await setup();
    type('Who owns the budget?');
    fireEvent.click(screen.getByRole('button', { name: 'Ask by voice' }));
    const target = dictation.toggle.mock.calls[0][0];
    expect(target.selection).toBe('Who owns the budget?');
    act(() => { void target.insert('When is the offsite?'); });
    expect(screen.getByRole('textbox')).toHaveValue('When is the offsite?');
  });

  it('shows Ask by voice pressed while it listens, and a click ends it', async () => {
    const dictation = fakeDictation();
    (dictation.store as unknown as { setState(s: object): void }).setState({ phase: 'listening' });
    await setup({ state: 'ready' }, undefined, dictation);
    const mic = screen.getByRole('button', { name: 'Ask by voice' });
    expect(mic).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(mic);
    expect(dictation.toggle).toHaveBeenCalledTimes(1);
  });
});
