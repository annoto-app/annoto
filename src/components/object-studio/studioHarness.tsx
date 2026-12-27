import { render } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import type { ObjectType, TemplateSet } from '../../types/domain';
import type { ViewTarget } from '../../lib/nav/target';
import { NavProvider, useNav } from '../../stores/NavContext';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { TypeCrumbs } from '../settings/TypeCrumbs';
import { TypesStudio } from './ObjectStudio';

export interface Studio {
  store: WorkspaceStore;
  /** The type as it is stored now. */
  type: (name: string) => ObjectType;
  where: () => ViewTarget;
  /** Takes the page away with whatever is being typed on it. */
  close: () => void;
}

/** Settings › Types over a real store with the types `types`, open on `open` (a type's name, and a template's id). */
export async function renderStudio(
  types: { name: string; icon?: string; color?: string; properties?: ObjectType['properties']; templates?: TemplateSet }[] = [],
  open: { type?: string; templateId?: string } = {},
): Promise<Studio> {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const builtin = await repos.objectTypes.findAll();
  const store = createWorkspaceStore(repos, builtin.find((t) => t.name === 'Page')!.id);
  await store.getState().loadObjectTypes();
  for (const { name, icon, color, properties, templates } of types) {
    const known = builtin.find((t) => t.name === name);
    const id = known?.id ?? await store.getState().createType({ name, icon, color });
    if (properties) await store.getState().updateType(id, { properties });
    if (templates) await store.getState().setTypeTemplates(id, templates);
  }
  await store.getState().loadObjectTypes();
  const type = (name: string): ObjectType => {
    const found = store.getState().objectTypes.find((t) => t.name === name);
    if (!found) throw new Error(`no type ${name}`);
    return found;
  };
  let target: ViewTarget = { kind: 'settings', section: 'types', typeId: open.type && type(open.type).id, templateId: open.templateId };
  function Current() {
    const { currentTarget } = useNav();
    target = currentTarget;
    if (currentTarget.kind !== 'settings') return null;
    return (
      <>
        {currentTarget.typeId ? <TypeCrumbs typeId={currentTarget.typeId} templateId={currentTarget.templateId} /> : null}
        <TypesStudio typeId={currentTarget.typeId} templateId={currentTarget.templateId} />
      </>
    );
  }
  const { unmount } = render(<NavProvider initial={target}><WorkspaceProvider store={store}><Current /></WorkspaceProvider></NavProvider>);
  return { store, type, where: () => target, close: unmount };
}
