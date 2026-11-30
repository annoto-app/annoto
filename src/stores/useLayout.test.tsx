import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { NavProvider, useNav, useLayout } from './NavContext';

function Probe() {
  const { currentTarget } = useNav();
  const { tabs, activeTabId, openInNewTab, closeTab, selectTab } = useLayout();
  return (
    <div>
      <span data-testid="cur">{currentTarget.kind}</span>
      <span data-testid="count">{tabs.length}</span>
      <span data-testid="active">{tabs.findIndex((t) => t.id === activeTabId)}</span>
      <button onClick={() => openInNewTab({ kind: 'tasks' })}>newtasks</button>
      <button onClick={() => selectTab(tabs[0].id)}>first</button>
      <button onClick={() => closeTab(activeTabId)}>close</button>
    </div>
  );
}

describe('useLayout via NavProvider', () => {
  it('opens a new tab, switches active, and closes back', () => {
    render(<NavProvider><Probe /></NavProvider>);
    expect(screen.getByTestId('count').textContent).toBe('1');
    act(() => screen.getByText('newtasks').click());
    expect(screen.getByTestId('count').textContent).toBe('2');
    expect(screen.getByTestId('cur').textContent).toBe('tasks');
    act(() => screen.getByText('first').click());
    expect(screen.getByTestId('cur').textContent).toBe('home');
    act(() => screen.getByText('close').click());
    expect(screen.getByTestId('cur').textContent).toBe('tasks'); // closed home → right neighbor
    expect(screen.getByTestId('count').textContent).toBe('1');
  });

  it('onNavigate fires when the tab changes via openInNewTab', () => {
    const spy = vi.fn();
    render(<NavProvider onNavigate={spy}><Probe /></NavProvider>);
    act(() => screen.getByText('newtasks').click());
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith({ kind: 'tasks' });
  });

  it('two NavProviders keep independent tab state', () => {
    const { unmount } = render(<NavProvider><Probe /></NavProvider>);
    act(() => screen.getByText('newtasks').click());
    expect(screen.getByTestId('count').textContent).toBe('2');
    unmount();
    render(<NavProvider><Probe /></NavProvider>);
    expect(screen.getByTestId('count').textContent).toBe('1'); // fresh store, not shared
  });
});
