import { useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { runHomeUndo } from '../home/undoToast';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useObjectViewData } from '../../stores/ViewDataContext';
import { useNav } from '../../stores/NavContext';
import { Tag } from '../ui/Tag';
import { Input } from '../ui/Input';
import { asTypeColor } from '../../lib/typeColor';
import { Plus } from '../../lib/icons/ui';
import { TagSuggestMenu } from '../tag/TagSuggestMenu';
import { useTagRows } from '../tag/useTagRows';
import { tagOptionId, type TagRow } from '../../lib/tags/suggest';
import { useTagEdits } from './useTagEdits';

const LIST_ID = 'tag-bar-suggest';

export function TagBar() {
  const { objectId, objectTags } = useObjectViewData();
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const { openTarget } = useNav();
  const { add, remove } = useTagEdits(objectId);
  const [adding, setAdding] = useState(false);
  // The last tag, marked by a first Backspace: a second one removes it.
  const [armed, setArmed] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);

  // Tint chips with the tag's own color when set; fall back to the host
  // object's type color so the bar reads as part of the object.
  const host = objects.find((o) => o.id === objectId) ?? null;
  const type = host ? objectTypes.find((t) => t.id === host.typeId) : undefined;
  const chipColor = asTypeColor(type?.color);
  const last = objectTags.at(-1);

  /** Esc: the field goes, the focus waits where it came from. */
  function cancel() {
    flushSync(() => setAdding(false));
    addButton.current?.focus();
  }

  return (
    <div
      className="tag-bar"
      // A chip's × must not count as leaving the field.
      onMouseDown={(e) => {
        if (adding && (e.target as Element).closest('.an-tag__remove')) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !(e.target as HTMLInputElement).value && runHomeUndo()) e.preventDefault();
      }}
    >
      {objectTags.map((t) => (
        <Tag
          key={t.id}
          label={t.name}
          className={armed && t.id === last?.id ? 'is-armed' : ''}
          color={asTypeColor(t.color) ?? chipColor}
          onClick={() => openTarget({ kind: 'tag', tagId: t.id })}
          onRemove={() => {
            // The × goes with its chip: keep the focus in the bar.
            if (!adding) addButton.current?.focus();
            remove(t);
          }}
        />
      ))}
      <span className="tag-bar__said" role="status">{armed && last ? `Press Backspace again to remove #${last.name}` : ''}</span>
      {adding ? (
        <TagField
          onAdd={add}
          armed={armed}
          onArm={(on) => setArmed(on && Boolean(last))}
          onRemoveLast={() => last && remove(last)}
          onCancel={cancel}
          onLeave={() => setAdding(false)}
        />
      ) : (
        <button ref={addButton} type="button" className="tag-bar__add" onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden="true" /> Add tag
        </button>
      )}
    </div>
  );
}

interface FieldProps {
  onAdd: (typed: string[]) => void;
  armed: boolean;
  onArm: (on: boolean) => void;
  onRemoveLast: () => void;
  onCancel: () => void;
  onLeave: () => void;
}

/** The field that stays open: Enter or a comma adds, and the next tag can be typed at once. */
function TagField({ onAdd, armed, onArm, onRemoveLast, onCancel, onLeave }: FieldProps) {
  const { objectId } = useObjectViewData();
  const suggest = useTagRows(objectId);
  const [draft, setDraft] = useState('');
  // -1: no row chosen. Typing chooses the first; until then Enter adds nothing.
  const [active, setActive] = useState(-1);
  // Set on Esc: the blur that follows must not add the draft.
  const cancelled = useRef(false);
  const rows = suggest(draft);

  function add(typed: string[]) {
    onAdd(typed);
    onArm(false);
    setDraft('');
    setActive(-1);
  }

  const pick = (row: TagRow) => add([row.kind === 'tag' ? row.tag.name : row.name]);

  function onKeyDown(e: KeyboardEvent) {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length > 0) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i < 0 ? (step > 0 ? 0 : rows.length - 1) : (i + step + rows.length) % rows.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0 && rows[active]) pick(rows[active]);
      else add([draft]);
    } else if (e.key === 'Backspace' && !draft) {
      e.preventDefault();
      // A held key stops at the mark.
      if (!armed) onArm(true);
      else if (!e.repeat) {
        onArm(false);
        onRemoveLast();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelled.current = true;
      onArm(false);
      onCancel();
    }
  }

  return (
    <span className="tag-bar__field">
      <Input
        size="sm"
        role="combobox"
        aria-label="Add tag"
        aria-expanded={rows.length > 0}
        aria-controls={LIST_ID}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 && rows[active] ? tagOptionId(LIST_ID, active) : undefined}
        placeholder="Tag name"
        autoFocus
        value={draft}
        onChange={(e) => {
          const { value } = e.target;
          // A comma ends a tag, typed or pasted: "a, b, c" adds three.
          if (value.includes(',')) return add(value.split(','));
          onArm(false);
          setDraft(value);
          setActive(value.trim() ? 0 : -1);
        }}
        onBlur={() => {
          if (cancelled.current) return;
          add([draft]);
          onLeave();
        }}
        onKeyDown={onKeyDown}
      />
      <TagSuggestMenu id={LIST_ID} rows={rows} activeIndex={active} onPick={pick} />
    </span>
  );
}
