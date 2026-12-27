import type { Habit, ObjectTemplate, TemplateSet } from '../../types/domain';

/** `set` with one template changed; a title or anything else set to undefined is dropped. An unknown id changes nothing. */
export function patchTemplate(set: TemplateSet, id: string, patch: Partial<ObjectTemplate>): TemplateSet {
  return {
    ...set,
    templates: set.templates.map((t) => (t.id === id
      ? Object.fromEntries(Object.entries({ ...t, ...patch }).filter(([, v]) => v !== undefined)) as unknown as ObjectTemplate
      : t)),
  };
}

/** `set` without a template. The default falls to the first one left. */
export function removeTemplate(set: TemplateSet, id: string): TemplateSet {
  const templates = set.templates.filter((t) => t.id !== id);
  return { ...set, templates, defaultId: set.defaultId === id ? templates[0]?.id ?? null : set.defaultId };
}

/** Undo of removeTemplate: the template as it stood in `before`, the default again if it was. A set left without templates
 *  is not kept, so its habits come back from there too. */
export function putTemplateBack(set: TemplateSet, before: TemplateSet, id: string): TemplateSet {
  const index = before.templates.findIndex((t) => t.id === id);
  if (index < 0 || set.templates.some((t) => t.id === id)) return set;
  return {
    ...set,
    habits: set.habits?.length ? set.habits : before.habits,
    templates: set.templates.toSpliced(index, 0, before.templates[index]),
    defaultId: before.defaultId === id ? id : set.defaultId,
  };
}

/** Shows or hides a habit on the days that use this template. */
export function toggleHabit(set: TemplateSet, templateId: string, habitId: string): TemplateSet {
  const ids = set.templates.find((t) => t.id === templateId)?.habitIds ?? [];
  return patchTemplate(set, templateId, { habitIds: ids.includes(habitId) ? ids.filter((x) => x !== habitId) : [...ids, habitId] });
}

/** A new habit, defined for the whole set and on in the templates named. */
export function addHabit(set: TemplateSet, habit: Habit, templateIds: readonly string[], index = set.habits?.length ?? 0): TemplateSet {
  return {
    ...set,
    habits: (set.habits ?? []).toSpliced(index, 0, habit),
    templates: set.templates.map((t) => (templateIds.includes(t.id) ? { ...t, habitIds: [...(t.habitIds ?? []), habit.id] } : t)),
  };
}

export function removeHabit(set: TemplateSet, habitId: string): TemplateSet {
  return {
    ...set,
    habits: (set.habits ?? []).filter((h) => h.id !== habitId),
    templates: set.templates.map((t) => (t.habitIds ? { ...t, habitIds: t.habitIds.filter((id) => id !== habitId) } : t)),
  };
}
