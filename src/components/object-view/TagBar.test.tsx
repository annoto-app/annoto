import { describe, it, expect } from 'vitest';
import { useState, useEffect, type ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider, useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { ObjectViewDataProvider } from '../../stores/ViewDataContext';
import type { ObjectViewData } from '../../stores/useViewData';
import { TagBar } from './TagBar';

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

/**
 * Reactive bridge: mirrors what ObjectView/useViewData does in production.
 * Subscribes to catalogVersion so it re-fetches per-object data after every
 * store write (addTag, removeTag, etc.) and feeds fresh data into the context.
 * Takes an explicit objectId instead of reading the removed activeObjectId.
 */
function StoreLinkedObjectViewProvider({ objectId, children }: { objectId: string; children: ReactNode }) {
  const api = useWorkspaceStoreApi();
  const catalogVersion = useWorkspaceSelector((s) => s.catalogVersion);

  const [data, setData] = useState<ObjectViewData>({
    kind: 'object',
    objectId,
    doc: null,
    docVersion: 0,
    backlinks: [],
    incomingRelations: [],
    objectTags: [],
    contextualSections: [],
  });

  useEffect(() => {
    const s = api.getState();
    void Promise.all([
      s.getObjectTags(objectId),
      s.getBacklinks(objectId),
      s.getIncomingRelations(objectId),
      s.getContextualSections(objectId),
    ]).then(([objectTags, backlinks, incomingRelations, contextualSections]) => {
      setData({
        kind: 'object',
        objectId,
        doc: null,
        docVersion: 0,
        backlinks,
        incomingRelations,
        objectTags,
        contextualSections,
      });
    });
  }, [objectId, catalogVersion, api]);

  return <ObjectViewDataProvider value={data}>{children}</ObjectViewDataProvider>;
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const objectId = await store.getState().createObject(pageTypeId);
  return { store, objectId };
}

describe('TagBar', () => {
  it('reveals an input from the add affordance, adds a tag on Enter, shows a chip', async () => {
    const { store, objectId } = await setup();
    render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={objectId}>
            <TagBar />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /add tag/i }));
    const input = screen.getByLabelText('Add tag');
    fireEvent.change(input, { target: { value: 'Project' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('button', { name: '#Project' })).toBeInTheDocument();
    await waitFor(async () =>
      expect(await store.getState().getObjectTags(objectId)).toHaveLength(1),
    );
  });

  it('removes a tag via its × button', async () => {
    const { store, objectId } = await setup();
    await store.getState().addTag(objectId, 'temp');
    render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={objectId}>
            <TagBar />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );
    fireEvent.click(await screen.findByLabelText('Remove tag'));
    await waitFor(async () =>
      expect(await store.getState().getObjectTags(objectId)).toHaveLength(0),
    );
  });

  it('clicking a tag chip opens its tag view', async () => {
    captured = null;
    const { store, objectId } = await setup();
    await store.getState().addTag(objectId, 'book');
    render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={objectId}>
            <TagBar />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: '#book' }));
    await waitFor(() => expect(captured?.kind).toBe('tag'));
  });

  it('chip uses the tag own color when set, host type tint otherwise', async () => {
    const { store } = await setup();
    // Create a custom (non-builtin) type with color 'red' to use as the host type
    await store.getState().createType({ name: 'Article', icon: null, color: 'red' });
    const articleType = store.getState().objectTypes.find((t) => t.name === 'Article')!;
    // Create an object of that type so it becomes the active object
    const objectId = await store.getState().createObject(articleType.id);
    // Add two tags: 'reading' (will get color 'teal') and 'misc' (no color)
    await store.getState().addTag(objectId, 'reading');
    await store.getState().addTag(objectId, 'misc');
    // Give 'reading' its own color
    const readingTag = store.getState().tags.find((t) => t.name === 'reading')!;
    await store.getState().setTagColor(readingTag.id, 'teal');
    render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={objectId}>
            <TagBar />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );
    // wait for chips to appear
    await screen.findByText('reading');
    // 'reading' chip should use its own color (teal)
    const readingChip = screen.getByText('reading').closest('.an-tag') as HTMLElement;
    expect(readingChip.style.getPropertyValue('--_solid')).toContain('teal');
    // 'misc' chip should fall back to host type color (red)
    const miscChip = screen.getByText('misc').closest('.an-tag') as HTMLElement;
    expect(miscChip.style.getPropertyValue('--_solid')).toContain('red');
  });

  describe('autocomplete', () => {
    async function withTags() {
      const { store, objectId } = await setup();
      const other = await store.getState().createObject(store.getState().pageTypeId);
      const third = await store.getState().createObject(store.getState().pageTypeId);
      await store.getState().addTag(other, 'deep work');
      await store.getState().addTag(other, 'design');
      await store.getState().addTag(third, 'design');
      await store.getState().addTag(other, 'reading');
      await store.getState().addTag(objectId, 'devlog');
      render(
        <NavProvider initial={{ kind: 'object', objectId }}>
          <WorkspaceProvider store={store}>
            <StoreLinkedObjectViewProvider objectId={objectId}>
              <TagBar />
            </StoreLinkedObjectViewProvider>
          </WorkspaceProvider>
        </NavProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: /add tag/i }));
      return { store, objectId, input: screen.getByRole('combobox', { name: 'Add tag' }) };
    }
    const options = () => screen.queryAllByRole('option').map((o) => o.textContent?.replace('↵', ''));

    it('lists existing tags filtered as you type, most used first, then Create tag', async () => {
      const { input } = await withTags();
      fireEvent.change(input, { target: { value: 'de' } });
      // devlog is already on the object, so it is not offered.
      expect(options()).toEqual(['design2', 'deep work1', 'Create tag de']);
      expect(input).toHaveAttribute('aria-expanded', 'true');
    });

    it('moves through the list with the arrow keys and adds the chosen tag on Enter', async () => {
      const { store, objectId, input } = await withTags();
      fireEvent.change(input, { target: { value: 'de' } });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
      expect(input.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1].id);
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(async () => expect((await store.getState().getObjectTags(objectId)).map((t) => t.name)).toContain('deep work'));
      expect(store.getState().tags.filter((t) => t.name === 'de')).toEqual([]);
    });

    it('picks a tag with the mouse', async () => {
      const { store, objectId, input } = await withTags();
      fireEvent.change(input, { target: { value: 'read' } });
      fireEvent.mouseDown(screen.getByRole('option', { name: /reading/ }));
      await waitFor(async () => expect((await store.getState().getObjectTags(objectId)).map((t) => t.name)).toContain('reading'));
    });

    it('selects nothing before you type, so Enter on an empty field adds nothing', async () => {
      const { store, objectId, input } = await withTags();
      expect(options()).toHaveLength(3);
      expect(screen.getAllByRole('option').every((o) => o.getAttribute('aria-selected') === 'false')).toBe(true);
      fireEvent.keyDown(input, { key: 'Enter' });
      expect((await store.getState().getObjectTags(objectId)).map((t) => t.name)).toEqual(['devlog']);
    });
  });
});
