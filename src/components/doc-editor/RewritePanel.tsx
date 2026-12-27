import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { Editor } from '@tiptap/core';
import { applyRewrite, REWRITE_PRESETS, selectedText, type RewritePreset } from '../../lib/ai/rewrite';
import { useDictationSelector } from '../../stores/DictationContext';
import { useListenSelector } from '../../stores/ListenContext';
import { writingModelNotReady } from '../../hooks/useWritingModel';
import { formatCombo } from '../../lib/keymap/keymap';
import { isMac } from '../settings/keys';
import { BAR_KEY } from './barKey';

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const CHANGED = 'The text changed meanwhile, so nothing was replaced.';

/**
 * The selection bar's Rewrite: a ready-made rewrite or one typed, done by the writing model on this
 * computer. The answer replaces the selection only while this stays open; Esc or a click away drops it.
 */
export function RewritePanel({ editor, onClose }: { editor: Editor; onClose: () => void }): ReactElement {
  const rewrite = useDictationSelector((s) => s.rewrite);
  const model = useListenSelector((s) => s.summaryModel);
  const [query, setQuery] = useState('');
  // The highlighted ready-made rewrite; -1 while typing one's own.
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  // A bar waits a moment after a selection before it shows, and a hidden field takes no focus: ⌘J pressed sooner would
  // leave the caret in the note, where the next ↵ replaces the selected text. So the bar shows now, then the field.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    editor.view.dispatch(editor.state.tr.setMeta(BAR_KEY, 'show'));
    field.current?.focus();
  }, [editor]);
  const listId = useId();
  const optionId = (i: number) => `${listId}-${i}`;
  const blocked = writingModelNotReady(model, 'Rewriting');

  async function run(preset: RewritePreset): Promise<void> {
    const selected = selectedText(editor);
    if (busy || blocked || !selected.text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await rewrite(selected.text, preset.instruction);
      if (!open.current) return;
      if (applyRewrite(editor, selected, answer, preset.todos)) onClose();
      else setError(CHANGED);
    } catch (e) {
      if (open.current) setError(`Not rewritten: ${message(e)}`);
    } finally {
      if (open.current) setBusy(false);
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const last = REWRITE_PRESETS.length - 1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i < 0 ? (step > 0 ? 0 : last) : (i + step + last + 1) % (last + 1)));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const typed = query.trim();
      if (active >= 0) void run(REWRITE_PRESETS[active]);
      else if (typed) void run({ label: typed, instruction: typed });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      editor.commands.focus();
    }
  };

  return (
    <div className="sel-bar__rewrite" role="group" aria-label="Rewrite the selection" aria-busy={busy}>
      <input
        ref={field}
        role="combobox"
        aria-label="How to rewrite it"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={active >= 0 && !blocked ? optionId(active) : undefined}
        placeholder="Describe the change…"
        value={query}
        readOnly={busy || blocked !== null}
        onChange={(e) => { setQuery(e.target.value); setActive(e.target.value.trim() ? -1 : 0); }}
        onKeyDown={onKeyDown}
      />
      <ul id={listId} role="listbox" aria-label="Ready-made rewrites" className="sel-bar__rewrite-list">
        {REWRITE_PRESETS.map((p, i) => (
          <li
            key={p.label}
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            aria-disabled={busy || blocked !== null}
            className="sel-bar__rewrite-option"
            // mousedown keeps the focus in the field (a click would blur it first)
            onMouseDown={(e) => { e.preventDefault(); setActive(i); void run(p); }}
            // move, not enter: the panel grows under a pointer that stands still
            onMouseMove={() => { if (!busy) setActive(i); }}
          >
            {p.label}
          </li>
        ))}
      </ul>
      {error ? <p role="alert" className="sel-bar__rewrite-note sel-bar__rewrite-note--error">{error}</p>
        : <p role="status" className="sel-bar__rewrite-note">{blocked ?? (busy ? 'Rewriting on this computer…' : `Runs on this computer; ${formatCombo('Mod+KeyZ', isMac())} takes it back`)}</p>}
    </div>
  );
}
