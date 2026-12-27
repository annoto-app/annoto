import { afterEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { createStore } from 'zustand/vanilla';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenState } from '../../stores/useListenStore';
import { setSidebarHidden } from '../../hooks/useSidebarHidden';
import { SidebarToggle } from './SidebarToggle';

afterEach(() => act(() => setSidebarHidden(false)));

describe('SidebarToggle', () => {
  it('keeps the sign of a recording in sight while the sidebar, which shows it, is hidden', () => {
    const listen = createStore(() => ({ status: 'idle' }) as ListenState);
    const { container } = render(<ListenProvider store={listen}><SidebarToggle /></ListenProvider>);
    const dot = () => container.querySelector('.rec__dot');
    act(() => setSidebarHidden(true));
    expect(screen.getByRole('button', { name: 'Show sidebar' })).toBeInTheDocument();
    expect(dot()).toBeNull();
    act(() => listen.setState({ status: 'recording' }));
    expect(screen.getByRole('button', { name: 'Show sidebar · Recording' })).toContainElement(dot() as HTMLElement);
    act(() => setSidebarHidden(false));
    expect(screen.getByRole('button', { name: 'Hide sidebar' })).toBeInTheDocument();
    expect(dot()).toBeNull();
  });
});
