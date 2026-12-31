import type { ReactElement } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import type { ProseMirrorJSON } from '../../types/domain';
import { DocEditor } from './DocEditor';

const doc = (...lines: string[]): ProseMirrorJSON => ({
  type: 'doc',
  content: lines.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
});

async function renderEditor(findable: boolean, onChange = vi.fn(), content = doc('Call the marina about the berth.', 'The marina opens at nine.'), around: (editor: ReactElement) => ReactElement = (editor) => editor) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  render(
    <NavProvider>
      <WorkspaceProvider store={store}>
        {around(<DocEditor objectId="o1" doc={content} onChange={onChange} findable={findable} />)}
      </WorkspaceProvider>
    </NavProvider>,
  );
  await screen.findByText(/Call the marina/);
  return onChange;
}

const pressFind = () => fireEvent.keyDown(window, { key: 'f', code: 'KeyF', ctrlKey: true });
const marks = () => [...document.querySelectorAll('.find-match')];

/** The editor as a Meeting note has it: the title above, the live transcript beside. */
const inPage = (editor: ReactElement) => (
  <div className="app-doc"><h1>Marina call</h1>{editor}<ol data-testid="live"><li><p>The harbor master is out.</p></li></ol></div>
);

describe('Find in page', () => {
  it('counts the words around the note too, and steps through all of them in page order', async () => {
    await renderEditor(true, vi.fn(), undefined, inPage);
    pressFind();
    const input = await screen.findByRole('textbox', { name: 'Find in page' });
    fireEvent.change(input, { target: { value: 'marina' } });
    expect(await screen.findByText('2 of 3')).toBeInTheDocument(); // the title is the first; it starts at the cursor
    fireEvent.click(screen.getByRole('button', { name: 'Replace…' }));
    expect(screen.getByRole('button', { name: 'Replace' })).toBeEnabled();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replace' })).toBeDisabled(); // the title is not the note's text
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(screen.getByText('3 of 3')).toBeInTheDocument();
    expect(marks()[1].classList).toContain('find-match--current');
  });

  it('finds what is said while it is open: the live transcript grows under it', async () => {
    await renderEditor(true, vi.fn(), undefined, inPage);
    pressFind();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Find in page' }), { target: { value: 'harbor' } });
    expect(await screen.findByText('1 of 1')).toBeInTheDocument();
    const line = document.createElement('li');
    line.innerHTML = '<p>Then we call the harbor.</p>';
    screen.getByTestId('live').append(line);
    expect(await screen.findByText('1 of 2')).toBeInTheDocument();
  });

  it('stays on its match when the words also come up before it', async () => {
    await renderEditor(true, vi.fn(), undefined, inPage);
    pressFind();
    const input = await screen.findByRole('textbox', { name: 'Find in page' });
    fireEvent.change(input, { target: { value: 'the' } });
    await screen.findByText('1 of 4');
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(screen.getByText('4 of 4')).toBeInTheDocument(); // the live transcript's
    const related = document.createElement('p');
    related.textContent = 'Notes on the quay.';
    screen.getByTestId('live').before(related);
    expect(await screen.findByText('5 of 5')).toBeInTheDocument();
  });

  it('finds text in a folded section and opens it at that match', async () => {
    const folded: ProseMirrorJSON = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Call the marina about the berth.' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Later' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'The marina opens at nine.' }] },
      ],
    };
    await renderEditor(true, vi.fn(), folded);
    const lastLine = () => [...document.querySelectorAll('.ProseMirror > p')].at(-1)!;
    fireEvent.click(document.querySelector('.fold-toggle')!);
    expect(lastLine().classList).toContain('fold-hidden');
    pressFind();
    const input = await screen.findByRole('textbox', { name: 'Find in page' });
    fireEvent.change(input, { target: { value: 'marina' } });
    await screen.findByText('1 of 2'); // the folded one counts
    expect(lastLine().classList).toContain('fold-hidden');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
    expect(lastLine().classList).not.toContain('fold-hidden');
  });

  it('Ctrl/⌘F opens it; typing highlights every match and counts them', async () => {
    await renderEditor(true);
    pressFind();
    const input = await screen.findByRole('textbox', { name: 'Find in page' });
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: 'MARINA' } });
    expect(await screen.findByText('1 of 2')).toBeInTheDocument();
    expect(marks()).toHaveLength(2);
    expect(marks()[0].classList).toContain('find-match--current');
  });

  it('Enter and Shift+Enter step through the matches, wrapping around', async () => {
    await renderEditor(true);
    pressFind();
    const input = await screen.findByRole('textbox', { name: 'Find in page' });
    fireEvent.change(input, { target: { value: 'marina' } });
    await screen.findByText('1 of 2');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });

  it('says when nothing matches', async () => {
    await renderEditor(true);
    pressFind();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Find in page' }), { target: { value: 'harbor' } });
    expect(await screen.findByText('No results')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next match' })).toBeDisabled();
  });

  it('Esc closes it and clears the highlight', async () => {
    await renderEditor(true);
    pressFind();
    const input = await screen.findByRole('textbox', { name: 'Find in page' });
    fireEvent.change(input, { target: { value: 'marina' } });
    await waitFor(() => expect(marks()).toHaveLength(2));
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('search')).toBeNull();
    await waitFor(() => expect(marks()).toHaveLength(0));
  });

  it('Replace all rewrites every match and saves the note', async () => {
    const onChange = await renderEditor(true);
    pressFind();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Find in page' }), { target: { value: 'marina' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Replace with' }), { target: { value: 'harbor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace all' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const saved = JSON.stringify(onChange.mock.calls.at(-1)![1]);
    expect(saved).toContain('Call the harbor about the berth.');
    expect(saved).toContain('The harbor opens at nine.');
    expect(screen.getByText('No results')).toBeInTheDocument();
  });

  it('an editor that is not the view’s main note leaves Ctrl/⌘F alone', async () => {
    await renderEditor(false);
    pressFind();
    expect(screen.queryByRole('search')).toBeNull();
  });
  it('closing the note right after a search leaves nothing running', async () => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => errors.push(e.error);
    window.addEventListener('error', onError);
    await renderEditor(true);
    pressFind();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Find in page' }), { target: { value: 'marina' } });
    cleanup(); // the view goes away before the next frame scrolls to the match
    await new Promise((r) => setTimeout(r, 50));
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);
  });
});
