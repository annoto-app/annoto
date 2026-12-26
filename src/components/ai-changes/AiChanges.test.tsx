import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { makeMcpDeps } from '../../lib/mcp/testDeps';
import { docPlainText } from '../../lib/editor/doc';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';
import { useVersionHistory } from '../history/historyStore';
import { AiChangeNotice } from './AiChangeNotice';
import { AiChanges } from './AiChanges';
import { useAiChanges } from './useAiChanges';

let current: ViewTarget | null = null;
const List = () => <AiChanges changes={useAiChanges()} />;
function NavProbe() { current = useNav().currentTarget; return null; }

async function setup() {
  const mcp = await makeMcpDeps();
  await mcp.rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'Test client' } });
  const ws = () => mcp.workspace.getState();
  const page = async (title: string, text: string) => {
    const id = await ws().createObjectTitled(title);
    await ws().saveDoc(id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
    return id;
  };
  const text = async (id: string) => docPlainText(await ws().getDoc(id));
  const show = (ui: React.ReactNode, at: ViewTarget) => render(
    <NavProvider initial={at}><NavProbe /><WorkspaceProvider store={mcp.workspace}>{ui}<Toaster /></WorkspaceProvider></NavProvider>,
  );
  /** An AI client's call, with what it makes React do. */
  const call = (name: string, args: Record<string, unknown>) => act(() => mcp.tool(name, args));
  return { ...mcp, ws, page, text, show, call };
}

function Go({ to }: { to: ViewTarget }) { const { openTarget } = useNav(); return <button onClick={() => openTarget(to)}>Go</button>; }

const rewrite = (id: string, text = 'By the AI') => ({ id, mode: 'replace', blocks: [{ type: 'paragraph', text }] });
const toasts = () => screen.getByLabelText('Notifications');

beforeEach(() => {
  useToasts.setState({ toasts: [] });
  useVersionHistory.setState({ objectId: null });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});

describe('Settings › AI: Changes by your AI', () => {
  it('says so when there is nothing yet', async () => {
    const { show } = await setup();
    show(<List />, { kind: 'settings', section: 'ai' });
    expect(await screen.findByText('No changes yet')).toBeInTheDocument();
  });

  it('lists a change as it happens, opens its page, and undoes it', async () => {
    const { show, call, page, text } = await setup();
    const id = await page('Garden plan', 'Beans');
    show(<List />, { kind: 'settings', section: 'ai' });
    await call('update_object', rewrite(id));
    const list = await screen.findByRole('list', { name: 'Changes by your AI' });
    expect(within(list).getByText('Test client rewrote it')).toBeInTheDocument();
    const undo = within(list).getByRole('button', { name: 'Undo: Test client rewrote it (Garden plan)' });
    undo.focus();
    fireEvent.click(undo);
    await waitFor(() => expect(undo).toHaveTextContent('Undone'));
    expect(undo).toHaveFocus();
    expect(await text(id)).toBe('Beans');
    fireEvent.click(within(list).getByText('Garden plan'));
    expect(current).toEqual({ kind: 'object', objectId: id });
  });

  it('offers the version history when the same lines were edited since', async () => {
    const { show, call, page, ws, text } = await setup();
    const id = await page('Garden plan', 'Beans');
    await call('update_object', rewrite(id));
    await ws().saveDoc(id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mine now' }] }] });
    show(<List />, { kind: 'settings', section: 'ai' });
    fireEvent.click(await screen.findByRole('button', { name: /^Undo: / }));
    fireEvent.click(await within(toasts()).findByRole('button', { name: 'Version history' }));
    expect(useVersionHistory.getState().objectId).toBe(id);
    expect(await text(id)).toBe('Mine now');
  });

  it('leaves out a page in the Trash', async () => {
    const { show, call, ws } = await setup();
    show(<List />, { kind: 'settings', section: 'ai' });
    await call('create_object', { type_name: 'Page', title: 'Seed list' });
    expect(await screen.findByText('Test client made this page')).toBeInTheDocument();
    await act(() => ws().deleteObject(ws().objects[0].id));
    expect(await screen.findByText('No changes yet')).toBeInTheDocument();
  });
});

describe('the notice on the page an AI changes', () => {
  it('says who changed the page on screen, with Undo', async () => {
    const { show, call, page, text } = await setup();
    const id = await page('Garden plan', 'Beans');
    show(<AiChangeNotice />, { kind: 'object', objectId: id });
    await call('update_object', rewrite(id));
    expect(toasts()).toHaveTextContent('Test client rewrote this page');
    fireEvent.click(within(toasts()).getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await text(id)).toBe('Beans'));
  });

  it('is quiet when the changed page is not on screen', async () => {
    const { show, call, page } = await setup();
    const [seen, other] = [await page('Garden plan', 'Beans'), await page('Other', 'Peas')];
    show(<AiChangeNotice />, { kind: 'object', objectId: seen });
    await call('update_object', rewrite(other));
    expect(toasts()).toBeEmptyDOMElement();
  });

  it('counts several changes in one toast that leads to the list', async () => {
    const { show, call, page } = await setup();
    const id = await page('Garden plan', 'Beans');
    show(<AiChangeNotice />, { kind: 'object', objectId: id });
    await call('update_object', rewrite(id, 'One'));
    await call('update_object', rewrite(id, 'Two'));
    await call('update_object', { id, title: 'Garden plan 2027' });
    expect(within(toasts()).getAllByRole('button')).toHaveLength(1);
    expect(toasts()).toHaveTextContent('Test client made 3 changes here');
    fireEvent.click(within(toasts()).getByRole('button', { name: 'See changes' }));
    expect(current).toEqual({ kind: 'settings', section: 'ai' });
  });

  it('goes when the person moves to another page', async () => {
    const { show, call, page } = await setup();
    const [id, other] = [await page('Garden plan', 'Beans'), await page('Other', 'Peas')];
    show(<><AiChangeNotice /><Go to={{ kind: 'object', objectId: other }} /></>, { kind: 'object', objectId: id });
    await call('update_object', rewrite(id));
    expect(toasts()).toHaveTextContent('rewrote this page');
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(toasts()).toBeEmptyDOMElement();
  });

  it('waits for the person when Annoto is not the window in front', async () => {
    const { show, call, page } = await setup();
    const id = await page('Garden plan', 'Beans');
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    show(<AiChangeNotice />, { kind: 'object', objectId: id });
    await call('update_object', rewrite(id));
    expect(useToasts.getState().toasts[0].duration).toBeNull();
  });
});
