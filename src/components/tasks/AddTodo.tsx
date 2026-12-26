import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useToday } from '../../hooks/useToday';
import { isTyping } from '../../lib/keymap/isTyping';
import { newId } from '../../lib/db/ids';
import { todoBlock } from '../../lib/feed/todo';
import { formatRule } from '../../lib/tasks/repeat';
import { Check, Plus } from '../../lib/icons/ui';
import { DueBadge } from '../ui/DueBadge';
import { Input } from '../ui/Input';
import { Kbd } from '../ui/Kbd';
import { showToast } from '../toast/toastStore';
import { parseTodoLine, type TodoLine } from '../home/todoLine';

/**
 * The Tasks page's own field: ↵ puts the to-do in today's Daily note, with the date typed after `!`. N focuses it,
 * as in the Inbox; it keeps the focus, for the next one.
 */
export function AddTodo({ onAdded }: { onAdded: (taskId: string) => void }): ReactElement {
  const captureBlock = useWorkspaceSelector((s) => s.captureBlock);
  const loadTasks = useWorkspaceSelector((s) => s.loadTasks);
  const today = useToday();
  const [input, setInput] = useState('');
  // Said in the field until the next one is typed: its row may be further down the page than you can see.
  const [added, setAdded] = useState<TodoLine | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const todo = parseTodoLine(input, today);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'n') return;
      if (isTyping(e.target) || (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]'))) return;
      e.preventDefault();
      field.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function add(): Promise<void> {
    if (!todo.text) return;
    const id = newId();
    const typed = input;
    setInput('');
    try {
      await captureBlock('today', '', todoBlock({ ...todo, url: null }, today, id));
      await loadTasks();
      setAdded(todo);
      onAdded(id);
    } catch (e) {
      // Give the words back: they were not saved.
      setInput((now) => now || typed);
      showToast({ key: 'add-todo', tone: 'error', text: `Couldn't add the to-do: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void add(); }
    else if (e.key === 'Escape') { if (input) setInput(''); else e.currentTarget.blur(); }
  }

  const when = (t: TodoLine) => <DueBadge due={t.date ?? today} today={today} time={t.time} repeat={t.rule && formatRule(t.rule)} />;

  return (
    <div className="tasks-add">
      <Input
        ref={field}
        size="lg"
        aria-label="Add a to-do"
        aria-description="Goes in today's note. Type ! for a date."
        placeholder="Add a to-do to today's note… “Call Ada !friday 9am”"
        value={input}
        onChange={(e) => { setInput(e.target.value); setAdded(null); }}
        onKeyDown={onKeyDown}
        leadingIcon={<Plus />}
        trailingIcon={(
          <>
            {todo.text ? <span className="tasks-add__end">{when(todo)}<Kbd>↵</Kbd></span> : null}
            <span className="tasks-add__end" role="status">{added ? <><Check aria-hidden="true" /> Added {when(added)}</> : null}</span>
            {!todo.text && !added ? <span className="tasks-add__key" aria-hidden="true"><Kbd>N</Kbd></span> : null}
          </>
        )}
      />
    </div>
  );
}
