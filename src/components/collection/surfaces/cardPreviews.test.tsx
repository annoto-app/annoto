import { describe, it, expect, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { createTestClient } from '../../../lib/db/testClient';
import { runMigrations } from '../../../lib/db/migrations';
import { createRepos } from '../../../lib/db/index';
import { createWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../../stores/WorkspaceContext';
import type { Row, ViewDef } from '../../../lib/collections/types';
import { GallerySurface } from './GallerySurface';
import { buildRowLookups } from './rowLookups';

const view: ViewDef = { id: 'g', name: 'Gallery', surface: 'gallery' };
const MANY = 250;

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const found = await repos.objectTypes.findAll();
  const pageTypeId = found.find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().createType({ name: 'Person', icon: 'user', color: 'violet' });
  const personId = store.getState().objectTypes.find((t) => t.name === 'Person')!.id;
  const rows: Row[] = [];
  for (let i = 0; i < MANY; i++) {
    const o = await repos.objects.create({ typeId: pageTypeId, title: `Note ${i}` });
    await repos.search.indexObject({ objectId: o.id, title: o.title, body: `first line of ${i}\nsecond line` });
    rows.push(o);
  }
  rows.push(await repos.objects.create({ typeId: personId, title: 'Maya Chen' }));
  rows.push(await repos.objects.create({ typeId: pageTypeId, title: 'Empty one' }));
  return { db, store, rows, pageTypeId };
}

describe('gallery card previews', () => {
  it('reads a few hundred cards with one query and loads no document', async () => {
    const { db, store, rows } = await setup();
    const select = vi.spyOn(db, 'select');
    const { container } = render(
      <WorkspaceProvider store={store}>
        <GallerySurface rows={rows} view={view} ctx={{}} lookups={buildRowLookups(store.getState().objectTypes)} today="2026-12-27" />
      </WorkspaceProvider>,
    );
    await waitFor(() => expect(container.querySelectorAll('.app-gcard__text')).toHaveLength(MANY));
    expect(select).toHaveBeenCalledOnce();
    expect(container.querySelector('.app-gcard__text')?.textContent).toBe('first line of 0\nsecond line');
    expect(container.querySelector('.app-gcard__initials')?.textContent).toBe('MC');
    expect(container.querySelectorAll('.app-gcard__cover--in')).toHaveLength(MANY + 1);
  });

  it('shows the open to-dos of an object, not the done ones', async () => {
    const { store, rows } = await setup();
    const objectId = rows[0].id;
    const todo = (text: string, state: 'open' | 'done') => ({ taskId: text, objectId, text, state, date: null, kind: 'todo' as const, sourceTitle: '', sourceTypeId: '' });
    store.setState({ tasks: [todo('Book the venue', 'open'), todo('Send invites', 'done')] });
    const { container } = render(
      <WorkspaceProvider store={store}>
        <GallerySurface rows={rows.slice(0, 1)} view={view} ctx={{}} lookups={buildRowLookups(store.getState().objectTypes)} today="2026-12-27" />
      </WorkspaceProvider>,
    );
    expect(container.querySelector('.app-gcard__cover')?.textContent).toBe('Book the venue');
    expect(container.querySelector<HTMLElement>('.app-gcard__bar span')?.style.width).toBe('50%');
  });

  it('shows the time a meeting note opens with, and its text when there is none', async () => {
    const { db, store } = await setup();
    const repos = createRepos(db);
    await store.getState().createType({ name: 'Meeting', icon: 'calendar', color: 'teal' });
    const type = store.getState().objectTypes.find((t) => t.name === 'Meeting')!;
    await store.getState().updateType(type.id, { properties: [{ id: 'date', name: 'Date', kind: 'date' }] });
    const rows: Row[] = [];
    for (const [title, body] of [['Sync', '09:30–10:00 with the team'], ['Retro', 'What went well']]) {
      const { id } = await repos.objects.create({ typeId: type.id, title });
      const o = await repos.objects.update(id, { properties: { date: '2026-12-23' } });
      await repos.search.indexObject({ objectId: o.id, title, body });
      rows.push(o!);
    }
    const { container } = render(
      <WorkspaceProvider store={store}>
        <GallerySurface rows={rows} view={view} ctx={{}} lookups={buildRowLookups(store.getState().objectTypes)} today="2026-12-27" />
      </WorkspaceProvider>,
    );
    await waitFor(() => expect(container.querySelector('.app-gcard__text')?.textContent).toBe('What went well'));
    expect(container.querySelector('.app-gcard__big')?.textContent).toBe('09:30');
  });
});
