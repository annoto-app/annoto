import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useLayout } from '../../stores/NavContext';
import { ViewShell } from '../shell/ViewShell';
import type { ViewTarget } from '../../lib/nav/target';
import { TabStrip } from './TabStrip';
import { landing } from './useTabDrag';

const PAGES: ViewTarget[] = [{ kind: 'home' }, { kind: 'inbox' }, { kind: 'tasks' }, { kind: 'calendar' }];

async function setup(active = 1) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, page);
  render(
    <NavProvider initial={{ targets: PAGES, active }}>
      <WorkspaceProvider store={store}><TabStrip onNewTab={() => {}} /></WorkspaceProvider>
    </NavProvider>,
  );
}
const labels = () => screen.getAllByRole('tab').map((t) => t.textContent);
const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(name) });
const front = () => screen.getByRole('tab', { selected: true }).textContent;

describe('landing', () => {
  const centers = [50, 150, 250, 350];
  /** The second or third of four 100 px tabs, moved by `dx`. */
  const moved = (from: number, dx: number) => landing(centers, from, from * 100 + dx, from * 100 + 100 + dx);
  it('takes a place once its near edge crosses the middle of the tab in it', () => {
    expect(moved(1, 0)).toBe(1);
    expect(moved(1, 49)).toBe(1);
    expect(moved(1, 51)).toBe(2);
    expect(moved(1, 200)).toBe(3);
    expect(moved(2, -49)).toBe(2);
    expect(moved(2, -51)).toBe(1);
    expect(moved(2, -200)).toBe(0);
  });
});

describe('TabStrip: moving around', () => {
  it('a middle click closes a tab', async () => {
    await setup();
    fireEvent(tab('Tasks'), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(labels()).toEqual(['Home', 'Inbox', 'Calendar']);
  });

  it('arrows go along the tabs and around; with ⌥ they move the tab', async () => {
    await setup();
    tab('Inbox').focus();
    fireEvent.keyDown(tab('Inbox'), { key: 'ArrowRight' });
    expect([front(), document.activeElement?.textContent]).toEqual(['Tasks', 'Tasks']);
    fireEvent.keyDown(tab('Tasks'), { key: 'End' });
    fireEvent.keyDown(tab('Calendar'), { key: 'ArrowRight' });
    expect(front()).toBe('Home');
    fireEvent.keyDown(tab('Home'), { key: 'ArrowRight', altKey: true });
    expect(labels()).toEqual(['Inbox', 'Home', 'Tasks', 'Calendar']);
    fireEvent.keyDown(tab('Home'), { key: 'Delete' });
    expect(labels()).toEqual(['Inbox', 'Tasks', 'Calendar']);
  });

  it('a right-click menu closes the others and brings one back', async () => {
    await setup();
    fireEvent.contextMenu(tab('Tasks'));
    let menu = within(screen.getByRole('menu', { name: 'Tab' }));
    expect(menu.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Close tab', 'Close other tabs', 'Close tabs to the right']);
    fireEvent.click(menu.getByText('Close other tabs'));
    expect(labels()).toEqual(['Tasks']);
    fireEvent.contextMenu(tab('Tasks'));
    menu = within(screen.getByRole('menu', { name: 'Tab' }));
    fireEvent.click(menu.getByText('Reopen closed tab'));
    expect(labels()).toEqual(['Home', 'Tasks']);
  });

  it('names a tab in full on hover, with the key that goes to it', async () => {
    await setup();
    expect(tab('Tasks')).toHaveAttribute('data-tooltip', 'Tasks');
    expect(tab('Tasks').getAttribute('data-tooltip-kbd')).toMatch(/3$/);
  });
});

describe('ViewShell: where the page was', () => {
  function Page() {
    const { tabs, activeTabId, selectTab } = useLayout();
    return (
      <>
        {tabs.map((t) => <button key={t.id} onClick={() => selectTab(t.id)}>{t.target.kind}</button>)}
        <ViewShell key={activeTabId} label="Page">text</ViewShell>
      </>
    );
  }
  const scroller = () => document.querySelector('.app-scroll')!;

  it('comes back to its scroll with its tab; another tab has its own', () => {
    render(<NavProvider initial={{ targets: PAGES, active: 0 }}><Page /></NavProvider>);
    scroller().scrollTop = 320;
    fireEvent.scroll(scroller());
    fireEvent.click(screen.getByText('inbox'));
    expect(scroller().scrollTop).toBe(0);
    fireEvent.click(screen.getByText('home'));
    expect(scroller().scrollTop).toBe(320);
  });
});
