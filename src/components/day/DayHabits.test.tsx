import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { addDays, shortDate, todayIso } from '../../lib/date/day';
import { useToasts } from '../toast/toastStore';
import { DayHabits } from './DayHabits';
import type { Habit } from '../../types/domain';

async function setup(habitIds: string[], habits: Habit[] = [{ id: 'j', name: 'Journaling' }]) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const types = await repos.objectTypes.findAll();
  const pageTypeId = types.find((t) => t.name === 'Page')!.id;
  const daily = types.find((t) => t.name === 'Daily Note')!;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const set = daily.templates!;
  // Every template tracks the same habits, so the test is weekday-independent.
  await store.getState().setTypeTemplates(daily.id, {
    ...set,
    habits,
    templates: set.templates.map((t) => ({ ...t, habitIds })),
  });
  return { store };
}

/** The viewed day's dot: the last of the habit's row. */
const dayDot = (habit: string) => screen.getAllByRole('button', { name: new RegExp(`^${habit},`) }).at(-1)!;

describe('DayHabits', () => {
  it('renders nothing when the day tracks no habits', async () => {
    const { store } = await setup([]);
    const { container } = render(<WorkspaceProvider store={store}><DayHabits dayIso={todayIso()} /></WorkspaceProvider>);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the day’s habits and checks one in for the day', async () => {
    const { store } = await setup(['j']);
    render(<WorkspaceProvider store={store}><DayHabits dayIso={todayIso()} /></WorkspaceProvider>);
    const toggle = dayDot('Journaling');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    await waitFor(() => expect(store.getState().habitCheckins.has(`${todayIso()}:j`)).toBe(true));
    await waitFor(() => expect(dayDot('Journaling')).toHaveAttribute('aria-pressed', 'true'));
  });

  it('does not let a future day be checked', async () => {
    const { store } = await setup(['j']);
    render(<WorkspaceProvider store={store}><DayHabits dayIso="2999-01-01" /></WorkspaceProvider>);
    expect(dayDot('Journaling')).toBeDisabled();
  });

  const TWO = [{ id: 'j', name: 'Journaling' }, { id: 'w', name: 'Walk' }];
  const view = (store: Awaited<ReturnType<typeof setup>>['store']): ReactElement => (
    <WorkspaceProvider store={store}><DayHabits dayIso={todayIso()} /></WorkspaceProvider>
  );

  it('pops only the dot just checked', async () => {
    const { store } = await setup(['j', 'w'], TWO);
    render(view(store));
    expect(dayDot('Journaling')).not.toHaveClass('day-hdot--just-done');
    fireEvent.click(dayDot('Journaling'));
    await waitFor(() => expect(dayDot('Journaling')).toHaveClass('day-hdot--just-done'));
    expect(dayDot('Walk')).not.toHaveClass('day-hdot--just-done');
  });

  it('celebrates the streaks once the last habit of the day is checked, not before', async () => {
    const { store } = await setup(['j', 'w'], TWO);
    const { container } = render(view(store));
    const list = () => container.querySelector('.day-habits');
    fireEvent.click(dayDot('Journaling'));
    await waitFor(() => expect(dayDot('Journaling')).toHaveAttribute('aria-pressed', 'true'));
    expect(list()).not.toHaveClass('day-habits--all');
    fireEvent.click(dayDot('Walk'));
    await waitFor(() => expect(list()).toHaveClass('day-habits--all'));
    fireEvent.click(dayDot('Walk')); // unchecking ends it
    await waitFor(() => expect(list()).not.toHaveClass('day-habits--all'));
    expect(dayDot('Walk')).not.toHaveClass('day-hdot--just-done');
  });

  it('marks and unmarks a past day late, and counts the streak again at once', async () => {
    const { store } = await setup(['j']);
    render(view(store));
    const past = addDays(todayIso(), -1);
    const dot = (state: string) => screen.getByRole('button', { name: `Journaling, ${shortDate(past)}: ${state}` });
    expect(screen.getByRole('img', { name: 'Streak: 0' })).toBeInTheDocument();
    fireEvent.click(dot('not done'));
    await waitFor(() => expect(dot('done')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('img', { name: 'Streak: 1' })).toBeInTheDocument();
    expect(store.getState().habitCheckins.has(`${past}:j`)).toBe(true);
    fireEvent.click(dot('done'));
    await waitFor(() => expect(screen.getByRole('img', { name: 'Streak: 0' })).toBeInTheDocument());
  });

  it('offers no click on the days before a habit started', async () => {
    const { store } = await setup(['j'], [{ id: 'j', name: 'Journaling', since: todayIso() }]);
    render(view(store));
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('says so when a day cannot be saved', async () => {
    const { store } = await setup(['j']);
    store.setState({ setHabitCheckin: async () => { store.setState({ error: 'disk full' }); } });
    render(view(store));
    fireEvent.click(dayDot('Journaling'));
    await waitFor(() => expect(useToasts.getState().toasts.map((t) => t.text)).toContain(`Couldn't save “Journaling” for ${shortDate(todayIso())}. disk full`));
  });
});
