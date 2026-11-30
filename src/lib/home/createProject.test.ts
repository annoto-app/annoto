import { describe, it, expect } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { CLICKUP_PROJECT_PROP } from './projects';
import { createProjectFromClickUp } from './createProject';

async function setup(withProjectType: boolean) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjectTypes();
  if (withProjectType) {
    const id = await ws.getState().createType({ name: 'Project' });
    await ws.getState().updateType(id, { properties: [{ id: 'wp', name: 'Type', kind: 'label', choices: ['Work', 'Personal'] }] });
  }
  return ws;
}

describe('createProjectFromClickUp', () => {
  it('creates a Work project with the ClickUp slug, adding the property when missing', async () => {
    const ws = await setup(true);
    const id = await createProjectFromClickUp(ws, 'Orion Pro', 'orion-pro');
    const st = ws.getState();
    const projectType = st.objectTypes.find((t) => t.name === 'Project')!;
    const prop = projectType.properties.find((p) => p.name === CLICKUP_PROJECT_PROP);
    expect(prop).toMatchObject({ kind: 'text' });
    const created = st.objects.find((o) => o.id === id)!;
    expect(created.title).toBe('Orion Pro');
    expect(created.typeId).toBe(projectType.id);
    expect(created.properties?.[prop!.id]).toBe('orion-pro');
    expect(created.properties?.wp).toBe('Work');
  });

  it('rejects when there is no Project type', async () => {
    const ws = await setup(false);
    await expect(createProjectFromClickUp(ws, 'Orion Pro', 'orion-pro')).rejects.toThrow(/Project type/);
  });
});
