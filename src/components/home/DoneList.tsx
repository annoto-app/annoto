import type { ReactElement } from 'react';
import { Undo2 } from 'lucide-react';
import { useFeedStoreApi } from '../../stores/FeedContext';
import type { DoneToday } from '../../lib/home/dayEnd';
import { Check } from '../../lib/icons/ui';
import { IconButton } from '../ui/IconButton';
import { TriCheckbox } from '../ui/TriCheckbox';
import type { TodoActions } from './useTodoActions';

interface Props {
  done: DoneToday;
  actions: TodoActions;
}

/** What got done today, struck through: a to-do can be unticked, an ask brought back. */
export function DoneList({ done, actions }: Props): ReactElement {
  const feed = useFeedStoreApi();
  return (
    <ul className="home-list home-donelist" aria-label="Done today">
      {done.todos.map((t) => (
        <li key={t.taskId} className="home-todo">
          <TriCheckbox state={t.state} ariaLabel={t.text || 'Untitled'} onCycle={() => void actions.cycle(t)} />
          <button type="button" className="home-todo__main" onClick={() => actions.open(t)}><span className="home-todo__text">{t.text || 'Untitled'}</span></button>
        </li>
      ))}
      {done.items.map((i) => (
        <li key={i.id} className="home-todo">
          <Check size={16} className="home-todo__glyph" aria-hidden="true" />
          <span className="home-todo__text">{i.who ? `${i.who}: ` : ''}{i.title}</span>
          <div className="home-actions"><IconButton size="sm" label="Bring back" onClick={() => void feed.getState().reopen(i.id)}><Undo2 /></IconButton></div>
        </li>
      ))}
    </ul>
  );
}
