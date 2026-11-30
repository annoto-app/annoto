import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { createListenStore } from '../../stores/useListenStore';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenClient } from '../../lib/listen/types';
import type { ViewTarget } from '../../lib/nav/target';
import { todayIso } from '../../lib/date/day';
import { OnboardingWizard } from './OnboardingWizard';

let captured: ViewTarget | null = null;
function NavProbe() { captured = useNav().currentTarget; return null; }

function listenStore() {
  const client = {
    check: vi.fn(async () => ({ supported: true, model: { state: 'downloading' as const, progress: 0.42 }, summaryModel: { state: 'missing' as const }, permissions: { mic: 'undetermined' as const, call: 'askable' as const } })),
    checkAudio: vi.fn(async () => {}), onCheck: vi.fn(async () => () => {}),
    start: vi.fn(async () => {}), stop: vi.fn(async () => {}), status: vi.fn(async () => ({ running: false })), audio: vi.fn(async () => ''),
    onEvent: vi.fn(async () => () => {}), retryModel: vi.fn(async () => {}), resetMic: vi.fn(async () => {}),
    summaryPart: vi.fn(async () => ({ notes: '', moments: [] })), summaryWhole: vi.fn(async () => ({ summary: '', key_moments: [] })),
  } satisfies ListenClient;
  return createListenStore(client, { appendToNote: async () => {}, saveAudio: async () => '', setRecordingSummary: async () => {}, now: () => new Date(), storage: null });
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  const listen = listenStore();
  await listen.getState().init();
  const onDone = vi.fn();
  captured = null;
  render(
    <NavProvider><NavProbe />
      <WorkspaceProvider store={s}><ListenProvider store={listen}><OnboardingWizard onDone={onDone} /></ListenProvider></WorkspaceProvider>
    </NavProvider>,
  );
  return { s, onDone };
}

const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

describe('OnboardingWizard', () => {
  it('walks the five steps: types made, a capture seen landing, then today\'s note', async () => {
    const { s, onDone } = await setup();
    expect(heading()).toBe('Welcome to Annoto');
    fireEvent.click(screen.getByRole('button', { name: 'Start fresh' }));

    expect(heading()).toBe('What do you keep track of?');
    // Projects and People come chosen; Books is added, Projects taken away.
    fireEvent.click(screen.getByRole('button', { name: /Books/ }));
    fireEvent.click(screen.getByRole('button', { name: /Projects/ }));
    expect(screen.getByRole('button', { name: /Books/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Projects/ })).toHaveAttribute('aria-pressed', 'false');
    next();
    await waitFor(() => expect(heading()).toBe('Capture from anywhere'));
    const names = s.getState().objectTypes.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['Person', 'Book']));
    expect(names).not.toContain('Project');

    await act(() => s.getState().captureBlock('inbox', 'Call the plumber', null));
    expect(await screen.findByText('Call the plumber')).toBeInTheDocument();
    expect(screen.getByText('Landed in your Inbox')).toBeInTheDocument();
    next();

    expect(heading()).toBe('Meetings and AI');
    expect(screen.getByRole('progressbar', { name: 'Speech model' })).toHaveAttribute('aria-valuenow', '42');
    next();

    expect(heading()).toBe("You're set");
    fireEvent.click(screen.getByRole('button', { name: "Open today's note" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(captured).toEqual({ kind: 'day', date: todayIso() });
  });

  it('sends someone with notes elsewhere to Settings › Sync, and ends', async () => {
    const { onDone } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'I have notes on another device' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(captured).toEqual({ kind: 'settings', section: 'sync' });
  });

  it('skips the rest at any step, creating nothing', async () => {
    const { s, onDone } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Start fresh' }));
    fireEvent.click(screen.getByRole('button', { name: /Books/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip setup' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(s.getState().objectTypes.some((t) => t.name === 'Project')).toBe(false);
  });

  it('goes back a step', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Start fresh' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toBe('Welcome to Annoto');
  });
});
