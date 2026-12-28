import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stubPhone } from '../../hooks/testPhone';
import { NavProvider, useNav } from '../../stores/NavContext';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { showToast } from '../toast/toastStore';
import { CreateSheet } from './CreateSheet';

vi.mock('../toast/toastStore', () => ({ showToast: vi.fn() }));

const type = (id: string, name: string, templates: { id: string; name: string }[] = []) =>
  ({ id, name, icon: 'file', color: 'blue', templates: templates.length > 0 ? { templates, defaultId: null } : null });
const Where = () => { const { currentTarget: at } = useNav(); return <output>{at.kind === 'object' ? at.objectId : at.kind}</output>; };

function open(captureBlock = vi.fn(async () => {})) {
  const createObject = vi.fn(async () => 'new-1');
  const store = createWorkspaceStore({} as never, 'page');
  store.setState({
    objectTypes: [type('page', 'Page'), type('meeting', 'Meeting', [{ id: 't1', name: 'Weekly' }, { id: 't2', name: 'One to one' }])] as never,
    captureBlock, createObject, loadTasks: vi.fn(async () => {}),
  });
  const onClose = vi.fn();
  render(<WorkspaceProvider store={store}><NavProvider initial={{ kind: 'home' }}><Where /><CreateSheet onClose={onClose} /></NavProvider></WorkspaceProvider>);
  return { captureBlock, createObject, onClose };
}
const field = () => screen.getByRole('textbox');
const write = (words: string) => fireEvent.change(field(), { target: { value: words } });
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => { stubPhone(true); vi.mocked(showToast).mockClear(); });

describe('what the + opens', () => {
  it('waits for a tap before the keyboard comes over the types, and for words before it saves', () => {
    open();
    expect(field()).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'Inbox' })).toBeDisabled();
  });

  it.each([
    ['Inbox', 'inbox', 'Call the plumber', null],
    ['Today', 'today', '', 'paragraph'],
    ['To-do', 'today', '', 'taskList'],
  ])('keeps the words in %s', async (name, dest, title, block) => {
    const { captureBlock, onClose } = open();
    write(' Call the plumber ');
    tap(name);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(captureBlock).toHaveBeenCalledWith(dest, title, block ? expect.objectContaining({ type: block }) : null);
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'done' }));
  });

  it('keeps the words on the screen when they could not be saved', async () => {
    const { onClose } = open(vi.fn(async () => { throw new Error('disk full'); }));
    write('Call the plumber');
    tap('Inbox');
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error' })));
    expect(field()).toHaveValue('Call the plumber');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('makes an object with the words as its title, and opens it', async () => {
    const { createObject } = open();
    write('Garden plan');
    tap('Page');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('new-1'));
    expect(createObject).toHaveBeenCalledWith('page', 'Garden plan', undefined);
  });

  it('asks which template first, and goes back to the types with the words kept', async () => {
    const { createObject } = open();
    write('Kickoff');
    tap('Meeting');
    tap('Back');
    expect(field()).toHaveValue('Kickoff');
    tap('Meeting');
    tap('One to one');
    await waitFor(() => expect(createObject).toHaveBeenCalledWith('meeting', 'Kickoff', 't2'));
  });
});
