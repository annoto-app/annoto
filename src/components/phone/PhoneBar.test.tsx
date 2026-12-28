import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stubPhone } from '../../hooks/testPhone';
import type { ViewTarget } from '../../lib/nav/target';
import { NavProvider, useNav } from '../../stores/NavContext';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { ViewShell } from '../shell/ViewShell';
import { PhoneBar } from './PhoneBar';

function Page() {
  const { currentTarget, openTarget } = useNav();
  return (
    <div className="app-pane">
      <ViewShell key={JSON.stringify(currentTarget)} label={currentTarget.kind} heading={`The ${currentTarget.kind} page`}>
        <button type="button" onClick={() => openTarget({ kind: 'object', objectId: 'o1' })}>Open a page</button>
      </ViewShell>
    </div>
  );
}

function renderPhone(initial: ViewTarget, { onNew = vi.fn(), onSearch = vi.fn() } = {}) {
  render(
    <WorkspaceProvider store={createWorkspaceStore({} as never, 'page')}>
      <NavProvider initial={initial}><Page /><PhoneBar onNew={onNew} onSearch={onSearch} onBack={vi.fn()} /></NavProvider>
    </WorkspaceProvider>,
  );
  return { onNew, onSearch };
}
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

beforeEach(() => { stubPhone(true); });

describe('PhoneBar', () => {
  it('leads to the four places and marks the one in front', () => {
    renderPhone({ kind: 'home' });
    expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Tasks' }));
    expect(heading()).toBe('The tasks page');
    expect(screen.getByRole('button', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });

  it('shows Back only on a page that lies over another, and Back takes it off', async () => {
    renderPhone({ kind: 'tasks' });
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open a page' }));
    expect(heading()).toBe('The object page');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(heading()).toBe('The tasks page'));
  });

  it('gives the focus to the page that opens', () => {
    renderPhone({ kind: 'home' });
    fireEvent.click(screen.getByRole('button', { name: 'Tasks' }));
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('adds something new from anywhere', () => {
    const { onNew } = renderPhone({ kind: 'home' });
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    expect(onNew).toHaveBeenCalledOnce();
  });

  it('searches from any page, and stays on it', () => {
    const { onSearch } = renderPhone({ kind: 'tasks' });
    fireEvent.click(screen.getByRole('button', { name: 'Open a page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(onSearch).toHaveBeenCalledOnce();
    expect(heading()).toBe('The object page');
  });
});
