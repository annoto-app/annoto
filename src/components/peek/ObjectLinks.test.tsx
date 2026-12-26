import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useLayout, useNav } from '../../stores/NavContext';
import { targetKey } from '../../lib/nav/target';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { ObjectLinks } from './ObjectLinks';
import { LEAVE_MS, PEEK_DELAY_MS } from './useLinkHover';

function Where() {
  const { tabs } = useLayout();
  return <output data-testid="where">{`${tabs.length} ${targetKey(useNav().currentTarget)}`}</output>;
}
const where = () => screen.getByTestId('where').textContent;
const card = () => document.querySelector('.peek');

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, page);
  const st = store.getState;
  await st().loadObjectTypes();
  const person = await st().createType({ name: 'Person', icon: 'user', color: 'violet' });
  await st().updateType(person, { properties: [{ id: 'role', name: 'Role', kind: 'text' }, { id: 'mail', name: 'Email', kind: 'text' }] });
  const ada = await st().createObject(person, 'Ada Lovelace');
  await st().setPropertyValue(ada, 'role', 'Design lead');
  await st().saveDoc(ada, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Prefers async updates.' }] }] });
  const empty = await st().createObject(page, 'Blank');
  await st().loadObjects();
  const onSelect = vi.fn();
  render(
    <NavProvider><WorkspaceProvider store={store}>
      <Where />
      <ObjectRefChip objectId={ada} onSelect={onSelect} />
      <ObjectRefChip objectId={empty} variant="row" onSelect={onSelect} />
      <ObjectLinks />
    </WorkspaceProvider></NavProvider>,
  );
  return { ada, empty, onSelect, chip: screen.getByRole('button', { name: /Ada/ }) };
}
/** Lets the timers and the note's read both finish. */
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); });

describe('ObjectLinks', () => {
  it('shows what a link leads to once the pointer rests on it, and goes when it leaves', async () => {
    const { chip } = await setup();
    fireEvent.pointerOver(chip);
    await pass(PEEK_DELAY_MS - 50);
    expect(card()).toBeNull();
    await pass(100);
    expect(card()).toHaveTextContent(/Person.*Ada Lovelace.*Role.*Design lead.*Prefers async updates/);
    expect(card()).not.toHaveTextContent('Email'); // it has none
    fireEvent.pointerOut(chip, { relatedTarget: document.body });
    await pass(LEAVE_MS + 50);
    expect(card()).toBeNull();
  });

  it('stays while the pointer is on the card, which opens the object', async () => {
    const { ada, chip } = await setup();
    fireEvent.pointerOver(chip);
    await pass(PEEK_DELAY_MS + 50);
    fireEvent.pointerOut(chip, { relatedTarget: document.body });
    fireEvent.pointerOver(card()!);
    await pass(LEAVE_MS * 3);
    expect(card()).not.toBeNull();
    fireEvent.click(card()!);
    expect(where()).toBe(`1 object:${ada}`);
    expect(card()).toBeNull();
  });

  it('is not for a pointer passing by, a touch, or a key being typed', async () => {
    const { chip } = await setup();
    fireEvent.pointerOver(chip);
    await pass(100);
    fireEvent.pointerOut(chip, { relatedTarget: document.body });
    await pass(PEEK_DELAY_MS * 2);
    expect(card()).toBeNull();
    fireEvent.pointerOver(chip);
    await pass(PEEK_DELAY_MS + 50);
    fireEvent.keyDown(window, { key: 'a' });
    expect(card()).toBeNull();
  });

  it('⌘-click and a middle click open any link in a new tab; a plain click stays the link\'s own', async () => {
    const { ada, empty, onSelect, chip } = await setup();
    fireEvent.click(chip, { metaKey: true });
    expect(where()).toBe(`2 object:${ada}`);
    fireEvent(screen.getByRole('button', { name: /Blank/ }), new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    expect(where()).toBe(`3 object:${empty}`);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledWith(ada);
  });
});
