import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import { newId } from '../db/ids';
import { CLICKUP_PROJECT_PROP, findProjectType, workPersonalDef } from './projects';

/**
 * "Create project in Annoto" from a ClickUp project preview (LifeOS spec §4.4, §6): a
 * Work Project that stores the ClickUp slug, so later refreshes merge it into one row.
 */
export async function createProjectFromClickUp(ws: WorkspaceStore, name: string, slug: string): Promise<string> {
  const type = findProjectType(ws.getState().objectTypes);
  if (!type) throw new Error('No Project type to create the project in');
  let slugDef = type.properties.find((d) => d.name === CLICKUP_PROJECT_PROP);
  if (!slugDef) {
    slugDef = { id: newId(), name: CLICKUP_PROJECT_PROP, kind: 'text' };
    await ws.getState().updateType(type.id, { properties: [...type.properties, slugDef] });
  }
  const id = await ws.getState().createObjectTitled(name, type.id);
  await ws.getState().setPropertyValue(id, slugDef.id, slug);
  const wp = workPersonalDef(type);
  if (wp) await ws.getState().setPropertyValue(id, wp.id, 'Work');
  return id;
}
