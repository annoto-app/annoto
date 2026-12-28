import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UpdateRow } from './UpdateRow';
import { createUpdateStore } from '../../stores/useUpdateStore';
import { COMING_KEY } from '../../lib/updates/news';
import type { DownloadProgress, UpdateClient } from '../../lib/updates/client';

const client = (patch: Partial<UpdateClient>): UpdateClient => ({ check: async () => '0.2.0', download: async () => {}, restart: async () => {}, ...patch });

/** A download the test moves along and ends. */
function slowDownload() {
  let tell: (p: DownloadProgress) => void = () => {};
  let finish: () => void = () => {};
  const download = vi.fn((onProgress: (p: DownloadProgress) => void) => {
    tell = onProgress;
    return new Promise<void>((r) => { finish = r; });
  });
  return { download, tell: (p: DownloadProgress) => act(async () => tell(p)), finish: () => act(async () => finish()) };
}

function show(patch: Partial<UpdateClient>) {
  const store = createUpdateStore(client(patch));
  return render(<UpdateRow store={store} />);
}
const click = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
async function startDownload(patch: Partial<UpdateClient>) {
  show(patch);
  await screen.findByRole('button', { name: 'Update to 0.2.0' });
  await click('Update to 0.2.0');
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('sidebar update row', () => {
  it('shows nothing when Annoto is up to date', async () => {
    const check = vi.fn(async () => null);
    const { container } = show({ check });
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing when the check fails (offline at launch)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = show({ check: async () => { throw new Error('offline'); } });
    await waitFor(() => expect(warn).toHaveBeenCalledWith('Update check failed:', 'offline'));
    expect(container).toBeEmptyDOMElement();
  });

  it('downloads behind the person\'s work: a ring that fills in the same pill, and nothing over the notes', async () => {
    const d = slowDownload();
    const restart = vi.fn(async () => {});
    await startDownload({ download: d.download, restart });
    const pill = document.querySelector('.upd-pill')!;
    await d.tell({ done: 12_000_000, total: 40_000_000 });

    expect(screen.getByRole('progressbar', { name: 'Downloading the update' })).toHaveAttribute('aria-valuenow', '30');
    expect(pill).toHaveTextContent('Downloading30%');
    expect(screen.queryByRole('button')).toBeNull(); // nothing to do but wait
    expect(document.querySelector('.upd')).toBeNull();

    await d.finish();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(document.querySelector('.upd-pill')).toBe(pill); // the same one, changed in place
    expect(pill).toHaveTextContent('Update ready');
    expect(document.querySelector('.upd')).toBeNull();
    expect(restart).not.toHaveBeenCalled(); // they may be writing: it waits for the click
    expect(localStorage.getItem(COMING_KEY)).toBe('0.2.0');
  });

  it('restarts on the second click, with its page over the window', async () => {
    const restart = vi.fn(() => new Promise<void>(() => {}));
    await startDownload({ restart });
    await click('Restart to update');

    expect(screen.getByRole('status')).toHaveTextContent('Annoto 0.2.0Restarting…');
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('says why a restart was refused, and tries again without a second download', async () => {
    const restart = vi.fn().mockRejectedValueOnce('Stop the recording first, then update.').mockReturnValueOnce(new Promise(() => {}));
    const download = vi.fn(async () => {});
    await startDownload({ download, restart });
    await click('Restart to update');
    expect(document.querySelector('.upd')).toBeNull(); // the notes are back

    expect(screen.getByText('Update failed')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Stop the recording first, then update.');
    await click('Try again');
    expect(restart).toHaveBeenCalledTimes(2);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('downloads again after a download that failed', async () => {
    const download = vi.fn().mockRejectedValueOnce(new Error('The connection was lost.')).mockReturnValueOnce(new Promise(() => {}));
    await startDownload({ download });
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('The connection was lost.');
    await click('Try again');
    expect(download).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('a progress message that comes after the end does not undo it', async () => {
    const d = slowDownload();
    await startDownload({ download: d.download });
    await d.finish();
    await d.tell({ done: 40, total: 40 });
    expect(screen.getByRole('button', { name: 'Restart to update' })).toBeEnabled();
  });

  it('goes away with Later, until the next start asks again', async () => {
    const store = createUpdateStore(client({}));
    const { container, unmount } = render(<UpdateRow store={store} />);
    await screen.findByRole('button', { name: 'Update to 0.2.0' });
    await click('Later');
    expect(container).toBeEmptyDOMElement();

    unmount();
    render(<UpdateRow store={store} />);
    expect(await screen.findByRole('button', { name: 'Update to 0.2.0' })).toBeInTheDocument();
  });

  it('gives no percentage when the size is not known', async () => {
    const d = slowDownload();
    await startDownload({ download: d.download });
    await d.tell({ done: 3_000_000, total: null });
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
  });

  it('keeps the app\'s shortcuts from acting on notes nobody sees', async () => {
    const onKey = vi.fn();
    window.addEventListener('keydown', onKey);
    await startDownload({ restart: () => new Promise(() => {}) });
    await click('Restart to update');
    fireEvent.keyDown(document.activeElement!, { key: 'w', metaKey: true });
    window.removeEventListener('keydown', onKey);
    expect(document.querySelector('.upd')).toHaveFocus();
    expect(onKey).not.toHaveBeenCalled();
  });
});
