import { useRef, useState, type ReactElement } from 'react';
import { FolderInput } from 'lucide-react';
import { objectLabel } from '../../lib/objectLabel';
import { titleHolds } from '../../lib/titleHolds';
import type { TopicIndex } from '../../lib/tasks/topics';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { IconButton } from '../ui/IconButton';
import { ListPicker } from '../ui/ListPicker';
import { Popover } from '../ui/Popover';
import { TopicIcon } from './TopicIcon';

const MAX_FOUND = 8;

/** Files a to-do under a note picked by hand: projects first, the last changed on top. */
export function FileUnder({ text, index, onPick }: { text: string; index: TopicIndex; onPick(id: string): void }): ReactElement {
  const objects = useWorkspaceSelector((s) => s.objects);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const button = useRef<HTMLSpanElement>(null);
  const close = (refocus: boolean) => {
    setPicking(false);
    setQuery('');
    if (refocus) button.current?.querySelector('button')?.focus();
  };
  const typed = query.trim();
  const found = !picking ? [] : objects
    .filter((o) => index.places.has(o.id) && (typed === '' || titleHolds(o.title, typed)))
    .sort((a, b) => Number(index.projects.has(b.id)) - Number(index.projects.has(a.id)) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_FOUND);
  return (
    <span className="prop-anchor topic__file" ref={button} data-open={picking || undefined}>
      <IconButton size="sm" label="File under…" aria-description={text} aria-haspopup="dialog" aria-expanded={picking} onClick={() => (picking ? close(true) : setPicking(true))}><FolderInput /></IconButton>
      {picking ? (
        <Popover label="File under" onClose={close}>
          <ListPicker label="Find a note" placeholder="Find a project or a note…" query={query} onQuery={setQuery}
            options={found.map((o) => ({ id: o.id, content: <><TopicIcon id={o.id} /><span className="an-pop__t">{objectLabel(o.title)}</span></> }))}
            onPick={(id) => { close(false); onPick(id); }} empty={typed ? `Nothing matches “${typed}”` : 'No notes to file it under yet'} />
        </Popover>
      ) : null}
    </span>
  );
}
