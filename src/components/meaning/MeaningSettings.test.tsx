import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createStore } from 'zustand/vanilla';
import { MeaningProvider } from '../../stores/MeaningContext';
import type { MeaningModel } from '../../lib/meaning/client';
import type { MeaningState, MeaningStore } from '../../stores/useMeaningStore';
import { MeaningSettings } from './MeaningSettings';

const opened: string[] = [];
vi.mock('../../lib/openExternal', () => ({ openExternal: (url: string) => { opened.push(url); } }));

function show(model: MeaningModel | null, state: Partial<MeaningState> = {}) {
  const actions = { download: vi.fn(async () => {}), stop: vi.fn(async () => {}), remove: vi.fn(async () => {}), rebuild: vi.fn(async () => {}) };
  const store = createStore(() => ({ model, size: { notes: 0, bytes: 0 }, waiting: 0, error: null, ...actions, ...state })) as unknown as MeaningStore;
  render(<MeaningProvider store={store}><MeaningSettings /></MeaningProvider>);
  return actions;
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const MB = 1_000_000;

describe('MeaningSettings', () => {
  beforeEach(() => { opened.length = 0; });

  it('says what it does, its size, that it stays here and whose terms it comes under, before the download', () => {
    const { download } = show({ state: 'missing', bytes: 350 * MB, have: 0 });
    expect(screen.getByText(/nothing leaves it/)).toBeInTheDocument();
    expect(screen.getByText('EmbeddingGemma by Google · 350 MB')).toBeInTheDocument();
    press('Gemma Terms of Use');
    press('Prohibited Use Policy');
    expect(opened).toEqual(['https://ai.google.dev/gemma/terms', 'https://ai.google.dev/gemma/prohibited_use_policy']);
    press('Download');
    expect(download).toHaveBeenCalled();
    expect(screen.queryByText('Your notes')).not.toBeInTheDocument();
  });

  it('a download shows how far it is and can be stopped, gone on with or removed', () => {
    const { stop } = show({ state: 'downloading', progress: 0.42, bytes: 350 * MB, have: 147 * MB });
    expect(screen.getByRole('progressbar', { name: 'Search model' })).toHaveAttribute('aria-valuenow', '42');
    press('Stop');
    expect(stop).toHaveBeenCalled();
  });

  it('a stopped one goes on from there or goes away', () => {
    const { download, remove } = show({ state: 'missing', bytes: 350 * MB, have: 147 * MB });
    expect(screen.getByText(/stopped at 147 MB/)).toBeInTheDocument();
    press('Resume');
    press('Remove');
    expect(download).toHaveBeenCalled();
    expect(remove).toHaveBeenCalled();
  });

  it('a failed one says why and tries again', () => {
    const { download } = show({ state: 'failed', message: 'the model did not match its checksum', bytes: 350 * MB, have: 0 });
    expect(screen.getByText('Couldn’t get it: the model did not match its checksum')).toBeInTheDocument();
    press('Try again');
    expect(download).toHaveBeenCalled();
  });

  it('while the notes are read it shows how many, then the room they take, with Read again', () => {
    const { rebuild } = show({ state: 'ready', bytes: 350 * MB, have: 350 * MB }, { size: { notes: 312, bytes: 4.1 * MB } });
    expect(screen.getByText('312 read · 4 MB on this computer, never synced')).toBeInTheDocument();
    press('Read again');
    expect(rebuild).toHaveBeenCalled();
  });

  it('counts the notes still to read', () => {
    show({ state: 'ready', bytes: 350 * MB, have: 350 * MB }, { size: { notes: 312, bytes: MB }, waiting: 192 });
    expect(screen.getByText('120 of 312')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Your notes' })).toHaveAttribute('aria-valuenow', '38');
  });

  it('is not there in a browser', () => {
    show(null);
    expect(screen.queryByText('Search by meaning')).not.toBeInTheDocument();
  });
});
