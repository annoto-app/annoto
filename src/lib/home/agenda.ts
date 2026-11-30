import type { AnnotoObject, ObjectType } from '../../types/domain';
import { objectsByDay } from '../date/calendar';
import { extractRelations } from '../types/objectRelations';
import type { TaskItem } from '../tasks/types';

export interface AgendaEntry {
  object: AnnotoObject;
  /** Titles of the Person objects it relates to, whatever the property is called. */
  people: string[];
}

/**
 * Today's dated objects for the Home (LifeOS spec §4.2). Daily notes are left out, and so
 * are task objects: Today already lists them as tasks.
 */
export function todayAgenda(objects: AnnotoObject[], objectTypes: ObjectType[], dailyNoteTypeId: string | null, today: string, tasks: TaskItem[] = []): AgendaEntry[] {
  const taskObjects = new Set(tasks.filter((t) => t.kind === 'object').map((t) => t.objectId));
  const byId = new Map(objects.map((o) => [o.id, o]));
  const typeById = new Map(objectTypes.map((t) => [t.id, t]));
  const isPerson = (o: AnnotoObject) => typeById.get(o.typeId)?.name.trim().toLowerCase() === 'person';
  return (objectsByDay(objects, objectTypes, dailyNoteTypeId).get(today) ?? [])
    .filter((o) => o.typeId !== dailyNoteTypeId && !taskObjects.has(o.id))
    .map((object) => ({
      object,
      people: extractRelations(typeById.get(object.typeId)?.properties ?? [], object.properties)
        .map((e) => byId.get(e.targetId))
        .filter((t): t is AnnotoObject => t !== undefined && isPerson(t))
        .map((t) => t.title),
    }));
}
