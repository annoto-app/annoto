import { useMemo } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import type { ObjectType, PropertyDef, TemplateSet } from '../../types/domain';

const NO_TEMPLATES: TemplateSet = { templates: [], defaultId: null };

/** One line for every type's edits: a template's page saves its text as it closes, when the type's page is already open. */
let last: Promise<unknown> = Promise.resolve();

export interface TypeEdits {
  look: (patch: { name?: string; icon?: string | null; color?: string | null }) => Promise<void>;
  properties: (edit: (defs: PropertyDef[]) => PropertyDef[]) => Promise<void>;
  templates: (edit: (set: TemplateSet) => TemplateSet) => Promise<void>;
}

/**
 * Saves a type as it is edited; there is no Save button. Each edit waits for the one before and starts from what that one
 * saved: a name left by clicking another control is two edits at once, and neither may undo the other.
 */
export function useTypeEdits(typeId: string): TypeEdits {
  const api = useWorkspaceStoreApi();
  return useMemo(() => {
    const queue = (run: (type: ObjectType) => Promise<void>): Promise<void> => {
      const mine = last.then(() => {
        const type = api.getState().objectTypes.find((t) => t.id === typeId);
        return type && run(type);
      });
      last = mine.catch(() => {}); // the store reports a failed save; the next edit still goes on
      return mine;
    };
    return {
      look: (patch) => queue(() => api.getState().updateType(typeId, patch)),
      properties: (edit) => queue((type) => api.getState().updateType(typeId, { properties: edit(type.properties) })),
      templates: (edit) => queue((type) => api.getState().setTypeTemplates(typeId, edit(type.templates ?? NO_TEMPLATES))),
    };
  }, [api, typeId]);
}
