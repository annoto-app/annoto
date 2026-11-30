import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { todayIso } from '../../lib/date/day';
import { DayHabits } from './DayHabits';

async function setup(habitIds: string[], habits = [{ id: 'j', name: 'Journaling' }]) {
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

describe('DayHabits', () => {
  it('renders nothing when the day tracks no habits', async () => {
    const { store } = await setup([]);
    const { container } = render(<WorkspaceProvider store={store}><DayHabits dayIso={todayIso()} /></WorkspaceProvider>);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the day’s habits and checks one in for the day', async () => {
    const { store } = await setup(['j']);
    render(<WorkspaceProvider store={store}><DayHabits dayIso={todayIso()} /></WorkspaceProvider>);
    const toggle = screen.getByRole('button', { name: /Journaling/ });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    await waitFor(() => expect(store.getState().habitCheckins.has(`${todayIso()}:j`)).toBe(true));
    await waitFor(() => expect(screen.getByRole('button', { name: /Journaling/ })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('does not let a future day be checked', async () => {
    const { store } = await setup(['j']);
    render(<WorkspaceProvider store={store}><DayHabits dayIso="2999-01-01" /></WorkspaceProvider>);
    expect(screen.getByRole('button', { name: /Journaling/ })).toBeDisabled();
  });

  const TWO = [{ id: 'j', name: 'Journaling' }, { id: 'w', name: 'Walk' }];
  const view = (store: Awaited<ReturnType<typeof setup>>['store']): ReactElement => (
    <WorkspaceProvider store={store}><DayHabits dayIso={todayIso()} /></WorkspaceProvider>
  );

  it('pops only the dot just checked', async () => {
    const { store } = await setup(['j', 'w'], TWO);
    render(view(store));
    expect(screen.getByRole('button', { name: /Journaling/ })).not.toHaveClass('day-hdot--just-done');
    fireEvent.click(screen.getByRole('button', { name: /Journaling/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Journaling/ })).toHaveClass('day-hdot--just-done'));
    expect(screen.getByRole('button', { name: /Walk/ })).not.toHaveClass('day-hdot--just-done');
  });

  it('celebrates the streaks once the last habit of the day is checked, not before', async () => {
    const { store } = await setup(['j', 'w'], TWO);
    const { container } = render(view(store));
    const list = () => container.querySelector('.day-habits');
    fireEvent.click(screen.getByRole('button', { name: /Journaling/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Journaling/ })).toHaveAttribute('aria-pressed', 'true'));
    expect(list()).not.toHaveClass('day-habits--all');
    fireEvent.click(screen.getByRole('button', { name: /Walk/ }));
    await waitFor(() => expect(list()).toHaveClass('day-habits--all'));
    fireEvent.click(screen.getByRole('button', { name: /Walk/ })); // unchecking ends it
    await waitFor(() => expect(list()).not.toHaveClass('day-habits--all'));
    expect(screen.getByRole('button', { name: /Walk/ })).not.toHaveClass('day-hdot--just-done');
  });
});
