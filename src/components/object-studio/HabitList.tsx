import { useRef, useState, type ReactElement } from 'react';
import type { Habit, ObjectTemplate, ObjectType } from '../../types/domain';
import { newId } from '../../lib/db/ids';
import { todayIso } from '../../lib/date/day';
import { addHabit, removeHabit, toggleHabit } from '../../lib/editor/templateSet';
import { Plus, X } from '../../lib/icons/ui';
import { SettingRow } from '../settings/SettingRow';
import { showToast } from '../toast/toastStore';
import { IconButton } from '../ui/IconButton';
import { Switch } from '../ui/Switch';
import { useTypeEdits } from './useTypeEdits';

/** The Daily note's habits, each on or off for the days that use this template. One list for every template. */
export function HabitList({ type, template }: { type: ObjectType; template: ObjectTemplate }): ReactElement {
  const edits = useTypeEdits(type.id);
  const habits = type.templates?.habits ?? [];
  const [typed, setTyped] = useState('');
  const field = useRef<HTMLInputElement>(null);

  function add(): void {
    const name = typed.trim();
    setTyped('');
    if (name) void edits.templates((set) => addHabit(set, { id: newId(), name, since: todayIso() }, [template.id]));
  }

  function remove(habit: Habit, index: number): void {
    const usedBy = (type.templates?.templates ?? []).filter((t) => t.habitIds?.includes(habit.id)).map((t) => t.id);
    void edits.templates((set) => removeHabit(set, habit.id));
    field.current?.focus({ preventScroll: true });
    showToast({
      key: 'habit-remove',
      text: `Removed the habit “${habit.name}”`,
      action: { label: 'Undo', run: () => void edits.templates((set) => addHabit(set, habit, usedBy, index)) },
    });
  }

  return (
    <section className="type-sec" aria-labelledby="template-habits">
      <h3 id="template-habits" className="settings__sub">Habits</h3>
      <p className="type-sec__hint">The ones turned on show beside the note, on days that use this template.</p>
      <ul className="setup-list" aria-label="Habits">
        {habits.map((h, i) => (
          <SettingRow key={h.id} name={h.name}>
            <IconButton size="sm" className="row-remove" label={`Remove habit ${h.name}`} onClick={() => remove(h, i)}><X size={15} /></IconButton>
            <Switch checked={(template.habitIds ?? []).includes(h.id)} aria-label={h.name} onChange={() => void edits.templates((set) => toggleHabit(set, template.id, h.id))} />
          </SettingRow>
        ))}
        <li className="add-row">
          <Plus size={15} aria-hidden="true" />
          <input ref={field} className="quiet-field" aria-label="New habit" placeholder="Add habit" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={add}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); add(); }
              if (e.key === 'Escape') { e.stopPropagation(); setTyped(''); }
            }} />
        </li>
      </ul>
    </section>
  );
}
