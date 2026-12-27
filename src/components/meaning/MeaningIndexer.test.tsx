import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { createStore } from 'zustand/vanilla';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { MeaningProvider } from '../../stores/MeaningContext';
import type { MeaningState, MeaningStore } from '../../stores/useMeaningStore';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import { MeaningIndexer } from './MeaningIndexer';

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

function setup(state: 'ready' | 'missing' = 'ready') {
  const pass = vi.fn<MeaningState['pass']>(async () => {});
  const ws = createStore(() => ({ catalogVersion: 0 }));
  const meaning = createStore(() => ({ model: { state, bytes: 1, have: 0 }, waiting: 0, pass })) as unknown as MeaningStore;
  render(<WorkspaceProvider store={ws as unknown as WorkspaceStore}><MeaningProvider store={meaning}><MeaningIndexer /></MeaningProvider></WorkspaceProvider>);
  return { pass, change: () => act(() => ws.setState((s) => ({ catalogVersion: s.catalogVersion + 1 }))), meaning };
}

describe('MeaningIndexer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('reads the notes a moment after the start, then only after something changed', async () => {
    const { pass, change } = setup();
    await wait(5_000);
    expect(pass).toHaveBeenCalledTimes(1);
    await wait(60_000);
    expect(pass).toHaveBeenCalledTimes(1);
    change();
    await wait(5_000);
    expect(pass).toHaveBeenCalledTimes(2);
  });

  it('never while someone types, and a key stops the pass at work', async () => {
    const { pass } = setup();
    for (let i = 0; i < 10; i++) { fireEvent.keyDown(window, { key: 'a' }); await wait(2_000); }
    expect(pass).not.toHaveBeenCalled();
    await wait(5_000);
    const [mayGoOn] = pass.mock.calls[0];
    expect(mayGoOn()).toBe(true);
    fireEvent.keyDown(window, { key: 'a' });
    expect(mayGoOn()).toBe(false);
  });

  it('goes on with the notes a stopped pass left', async () => {
    const { pass, meaning } = setup();
    await wait(5_000);
    act(() => meaning.setState({ waiting: 3 }));
    await wait(5_000);
    expect(pass).toHaveBeenCalledTimes(2);
  });

  it('does nothing when search by meaning is off', async () => {
    const { pass } = setup('missing');
    await wait(60_000);
    expect(pass).not.toHaveBeenCalled();
  });
});
