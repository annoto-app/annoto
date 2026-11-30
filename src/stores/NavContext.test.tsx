import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { NavProvider, useNav } from './NavContext';

function Probe() {
  const { currentTarget, openTarget } = useNav();
  return (
    <div>
      <span data-testid="cur">{currentTarget.kind}</span>
      <button onClick={() => openTarget({ kind: 'object', objectId: 'o9' })}>go</button>
      <span data-testid="id">{currentTarget.kind === 'object' ? currentTarget.objectId : ''}</span>
    </div>
  );
}

describe('NavContext', () => {
  it('defaults to home and openTarget switches the current target', () => {
    render(<NavProvider><Probe /></NavProvider>);
    expect(screen.getByTestId('cur').textContent).toBe('home');
    act(() => { screen.getByText('go').click(); });
    expect(screen.getByTestId('cur').textContent).toBe('object');
    expect(screen.getByTestId('id').textContent).toBe('o9');
  });

  it('calls onNavigate with the target when openTarget is invoked', () => {
    const spy = vi.fn();
    render(<NavProvider onNavigate={spy}><Probe /></NavProvider>);
    expect(spy).not.toHaveBeenCalled();
    act(() => { screen.getByText('go').click(); });
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith({ kind: 'object', objectId: 'o9' });
  });
});
