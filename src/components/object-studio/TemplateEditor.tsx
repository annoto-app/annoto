import { Plus } from '../../lib/icons/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Habit, ObjectTemplate, ObjectType, TemplateSet } from '../../types/domain';
import { DocEditor } from '../doc-editor/DocEditor';
import { emptyDoc } from '../../lib/editor/content';
import { newId } from '../../lib/db/ids';
import { todayIso } from '../../lib/date/day';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';

interface Props {
  type: ObjectType;
  isDaily: boolean;
  onSave: (templates: TemplateSet | null) => void;
  /** Selected (and scrolled to) first — "Save as template" opens here. */
  initialTemplateId?: string;
  /** The selected template's starting properties and tags (TemplateDefaults); `change` saves a patch of it. */
  renderDefaults?: (template: ObjectTemplate, change: (patch: Partial<ObjectTemplate>) => void) => ReactNode;
}

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * The templates new objects of `type` start from. One is the default (applied
 * automatically); daily notes can also pin a template to a weekday. Any template
 * can be inserted by hand with `/Template: <name>`. Docs autosave (DocEditor
 * debounces); todo ids are re-stamped per use (lib/editor/template).
 */
export function TemplateEditor({ type, isDaily, onSave, initialTemplateId, renderDefaults }: Props) {
  const set = type.templates ?? null;
  const templates = set?.templates ?? [];
  const defaultId = set?.defaultId ?? null;
  const habits = set?.habits ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(initialTemplateId ?? templates[0]?.id ?? null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Opened on a template (Save as template): bring the editor into view below the type's properties.
  useEffect(() => { if (initialTemplateId) rootRef.current?.scrollIntoView?.({ block: 'start' }); }, [initialTemplateId]);
  const selected = templates.find((t) => t.id === selectedId) ?? templates[0] ?? null;
  // Name edits stay local until blur/Enter so typing never races the store refresh.
  const [draftName, setDraftName] = useState<{ id: string; name: string } | null>(null);
  const [draftTitle, setDraftTitle] = useState<{ id: string; title: string } | null>(null);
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
  // An emptied title pattern is dropped, so new objects take the typed title again.
  const commitTitle = () => {
    setDraftTitle(null);
    const t = draftTitle && templates.find((x) => x.id === draftTitle.id);
    if (!draftTitle || !t || draftTitle.title.trim() === (t.title ?? '')) return;
    const { title: _old, ...rest } = t;
    const value = draftTitle.title.trim();
    save(templates.map((x) => (x.id === t.id ? (value ? { ...rest, title: value } : rest) : x)));
  };

  const hint = isDaily
    ? 'Today and future days start from the default — or from a weekday’s template — while their note is still empty. Past days stay blank.'
    : `New ${type.name} objects start from the default; ⌘N lets you pick another.`;

  return (
    <div className="template-editor" role="group" aria-label={`${type.name} templates`} ref={rootRef}>
      <div className="template-editor__head">
        <h3>Templates</h3>
        <p className="muted">{hint} Insert any template with <kbd>/Template</kbd>.</p>
        <p className="muted">
          In a template, <code>{'{{date}}'}</code>, <code>{'{{time}}'}</code> and <code>{'{{title}}'}</code> become the
          {isDaily ? ' day,' : ' date,'} the time and the title.
        </p>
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
            <Input
              size="sm"
              aria-label="Template name"
              value={draftName?.id === selected.id ? draftName.name : selected.name}
              onChange={(e) => setDraftName({ id: selected.id, name: e.target.value })}
              onBlur={commitName}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
            {isDaily && (
              <Select
                size="sm"
                aria-label="Use on"
                value={selected.weekday ?? ''}
                onChange={(e) => update(selected.id, { weekday: e.target.value === '' ? null : Number(e.target.value) })}
              >
                <option value="">Any day</option>
                {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </Select>
            )}
            {selected.id !== defaultId && (
              <Button variant="ghost" size="sm" onClick={() => save(templates, selected.id)}>Set as default</Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => remove(selected.id)}>Delete</Button>
          </div>
          {!isDaily && (
            <label className="template-editor__field">
              <span className="template-editor__lbl">Title</span>
              <Input
                size="sm"
                aria-label="Title of new objects"
                placeholder="The title you type — e.g. {{date}} {{title}}"
                value={draftTitle?.id === selected.id ? draftTitle.title : selected.title ?? ''}
                onChange={(e) => setDraftTitle({ id: selected.id, title: e.target.value })}
                onBlur={commitTitle}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              />
            </label>
          )}
          {!isDaily && renderDefaults?.(selected, (patch) => update(selected.id, patch))}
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
              <Input
                size="sm"
                aria-label="New habit"
                placeholder="New habit"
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
