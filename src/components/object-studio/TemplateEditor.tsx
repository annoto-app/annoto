import { Plus } from '../../lib/icons/ui';
import { useState } from 'react';
import type { Habit, ObjectTemplate, ObjectType, TemplateSet } from '../../types/domain';
import { DocEditor } from '../doc-editor/DocEditor';
import { emptyDoc } from '../../lib/editor/content';
import { newId } from '../../lib/db/ids';
import { todayIso } from '../../lib/date/day';
import { Button } from '../ui/Button';

interface Props {
  type: ObjectType;
  isDaily: boolean;
  onSave: (templates: TemplateSet | null) => void;
}

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * The templates new objects of `type` start from. One is the default (applied
 * automatically); daily notes can also pin a template to a weekday. Any template
 * can be inserted by hand with `/Template: <name>`. Docs autosave (DocEditor
 * debounces); todo ids are re-stamped per use (lib/editor/template).
 */
export function TemplateEditor({ type, isDaily, onSave }: Props) {
  const set = type.templates ?? null;
  const templates = set?.templates ?? [];
  const defaultId = set?.defaultId ?? null;
  const habits = set?.habits ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(templates[0]?.id ?? null);
  const selected = templates.find((t) => t.id === selectedId) ?? templates[0] ?? null;
  // Name edits stay local until blur/Enter so typing never races the store refresh.
  const [draftName, setDraftName] = useState<{ id: string; name: string } | null>(null);
  const [newHabit, setNewHabit] = useState('');

  const save = (next: ObjectTemplate[], nextDefault: string | null = defaultId, nextHabits: Habit[] = habits) => {
    if (next.length === 0) return onSave(null);
    const keepDefault = next.some((t) => t.id === nextDefault) ? nextDefault : next[0].id;
    onSave({ templates: next, defaultId: keepDefault, ...(nextHabits.length ? { habits: nextHabits } : {}) });
  };
  const update = (id: string, patch: Partial<ObjectTemplate>) =>
    save(templates.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const add = () => {
    const t: ObjectTemplate = { id: newId(), name: 'New template', weekday: null, doc: emptyDoc() };
    save([...templates, t], defaultId ?? t.id);
    setSelectedId(t.id);
  };
  const remove = (id: string) => {
    save(templates.filter((t) => t.id !== id));
    setSelectedId(null);
  };
  // Habits: defined once on the set, each template opts in by id (lib/habits).
  const toggleHabit = (t: ObjectTemplate, habitId: string) => {
    const ids = t.habitIds ?? [];
    update(t.id, { habitIds: ids.includes(habitId) ? ids.filter((x) => x !== habitId) : [...ids, habitId] });
  };
  const addHabit = (t: ObjectTemplate) => {
    const name = newHabit.trim();
    setNewHabit('');
    if (!name) return;
    const habit: Habit = { id: newId(), name, since: todayIso() };
    save(templates.map((x) => (x.id === t.id ? { ...x, habitIds: [...(x.habitIds ?? []), habit.id] } : x)), defaultId, [...habits, habit]);
  };
  const removeHabit = (habitId: string) =>
    save(
      templates.map((x) => ({ ...x, habitIds: (x.habitIds ?? []).filter((id) => id !== habitId) })),
      defaultId,
      habits.filter((h) => h.id !== habitId),
    );

  const commitName = () => {
    if (draftName && draftName.name.trim()) update(draftName.id, { name: draftName.name.trim() });
    setDraftName(null);
  };

  const hint = isDaily
    ? 'Today and future days start from the default — or from a weekday’s template — while their note is still empty. Past days stay blank.'
    : `New ${type.name} objects start from the default.`;

  return (
    <div className="template-editor" role="group" aria-label={`${type.name} templates`}>
      <div className="template-editor__head">
        <h3>Templates</h3>
        <p className="muted">{hint} Insert any template with <kbd>/Template</kbd>.</p>
      </div>

      <div className="template-editor__chips" role="group" aria-label="Templates">
        {templates.map((t) => (
          <button
            key={t.id}
            type="button"
            className="template-chip"
            aria-pressed={t.id === selected?.id}
            onClick={() => setSelectedId(t.id)}
          >
            {t.name}
            {t.id === defaultId && <span className="template-chip__tag">Default</span>}
            {isDaily && t.weekday != null && <span className="template-chip__tag">{SHORT[t.weekday]}</span>}
          </button>
        ))}
        <Button variant="ghost" size="sm" leadingIcon={<Plus size={14} />} onClick={add}>New template</Button>
      </div>

      {selected && (
        <>
          <div className="template-editor__bar">
            <input
              aria-label="Template name"
              className="template-editor__name"
              value={draftName?.id === selected.id ? draftName.name : selected.name}
              onChange={(e) => setDraftName({ id: selected.id, name: e.target.value })}
              onBlur={commitName}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
            {isDaily && (
              <select
                aria-label="Use on"
                value={selected.weekday ?? ''}
                onChange={(e) => update(selected.id, { weekday: e.target.value === '' ? null : Number(e.target.value) })}
              >
                <option value="">Any day</option>
                {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select>
            )}
            {selected.id !== defaultId && (
              <Button variant="ghost" size="sm" onClick={() => save(templates, selected.id)}>Set as default</Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => remove(selected.id)}>Delete</Button>
          </div>
          {isDaily && (
            <div className="template-habits" role="group" aria-label="Habits">
              <span className="template-habits__lbl">Habits</span>
              {habits.map((h) => (
                <span className="template-habit" key={h.id}>
                  <button
                    type="button"
                    className="template-habit__toggle"
                    aria-pressed={(selected.habitIds ?? []).includes(h.id)}
                    onClick={() => toggleHabit(selected, h.id)}
                  >
                    {h.name}
                  </button>
                  <button type="button" className="template-habit__rm" aria-label={`Remove habit ${h.name}`} onClick={() => removeHabit(h.id)}>×</button>
                </span>
              ))}
              <input
                aria-label="New habit"
                className="template-habits__new"
                placeholder="+ Add habit"
                value={newHabit}
                onChange={(e) => setNewHabit(e.target.value)}
                onBlur={() => addHabit(selected)}
                onKeyDown={(e) => { if (e.key === 'Enter') addHabit(selected); }}
              />
              <p className="template-habits__hint">Highlighted habits show in the Daily rail on days that use this template.</p>
            </div>
          )}
          <div className="template-editor__doc">
            <DocEditor
              key={`${type.id}:${selected.id}`}
              objectId={`template:${type.id}:${selected.id}`}
              doc={selected.doc}
              placeholder="Write what every new note should start with…"
              onChange={(_, doc) => update(selected.id, { doc })}
            />
          </div>
        </>
      )}
    </div>
  );
}
