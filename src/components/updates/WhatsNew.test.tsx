import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as changelog from '../../lib/updates/changelog';
import { APP_VERSION } from '../../lib/updates/news';
import { openExternal } from '../../lib/openExternal';
import { WhatsNew } from './WhatsNew';

vi.mock('../../lib/openExternal', () => ({ openExternal: vi.fn() }));

const RELEASES: changelog.Release[] = [
  { version: APP_VERSION, date: '2026-12-20', intro: ['**Faster.** At once.'], groups: [{ kind: 'Added', items: ['**Dark mode** with `code` ([Themes](https://example.com/themes))'] }] },
  { version: '0.0.2', date: '2026-01-02', intro: [], groups: [{ kind: 'Fixed', items: ['A crash.'] }] },
];
const serve = (releases: changelog.Release[]) => vi.spyOn(changelog, 'loadReleases').mockResolvedValue(releases);
afterEach(() => vi.restoreAllMocks());

describe('What\'s new', () => {
  it('shows this version, and folds the ones skipped on the way', async () => {
    serve(RELEASES);
    render(<WhatsNew from="0.0.1" arriving={false} onClose={() => {}} />);
    expect(await screen.findByRole('dialog', { name: `What's new in Annoto ${APP_VERSION}` })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'New' })).toBeInTheDocument();
    expect(screen.getByText('Dark mode').tagName).toBe('STRONG');
    expect(screen.getByText('0.0.2').closest('details')).not.toHaveAttribute('open');
  });

  it('opens a link in the browser, not in the window', async () => {
    serve(RELEASES);
    render(<WhatsNew from={null} arriving={false} onClose={() => {}} />);
    const link = await screen.findByRole('link', { name: 'Themes' });
    expect(fireEvent.click(link)).toBe(false); // the window stays where it is
    expect(openExternal).toHaveBeenCalledWith('https://example.com/themes');
  });

  it('after an update, takes the page of colour away once it is there', async () => {
    serve(RELEASES);
    render(<WhatsNew from={null} arriving onClose={() => {}} />);
    expect(screen.getByText('Opening your notes…')).toBeInTheDocument();
    await screen.findByRole('dialog');
    await waitFor(() => expect(screen.queryByText('Opening your notes…')).toBeNull());
  });

  it('gets out of the way when there is nothing to tell, or the notes cannot be read', async () => {
    const onClose = vi.fn();
    serve([]);
    const { unmount } = render(<WhatsNew from={null} arriving onClose={onClose} />);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    unmount();

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(changelog, 'loadReleases').mockRejectedValue(new Error('gone'));
    render(<WhatsNew from={null} arriving onClose={onClose} />);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
    expect(warn).toHaveBeenCalled();
  });
});
