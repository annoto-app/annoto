import { useState, type ReactElement, type ReactNode } from 'react';
import { CalendarDays, FileText, LayoutTemplate } from 'lucide-react';
import { useToday } from '../../hooks/useToday';
import { paragraph } from '../../lib/capture/blocks';
import { newId } from '../../lib/db/ids';
import { needsTemplateChoice, templateOptions } from '../../lib/editor/template';
import { todoBlock } from '../../lib/feed/todo';
import { DsIcon } from '../../lib/icons/DsIcon';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { asTypeColor } from '../../lib/typeColor';
import type { ViewTarget } from '../../lib/nav/target';
import { isWebLink } from '../../lib/webLink';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { ObjectType, ProseMirrorJSON } from '../../types/domain';
import { parseTodoLine } from '../home/todoLine';
import { useCreateObject } from '../search/useCreateObject';
import { showToast } from '../toast/toastStore';
import { Button } from '../ui/Button';
import { Dialog, useDialog } from '../ui/Dialog';
import { Input } from '../ui/Input';

const tint = (type: ObjectType) => {
  const color = asTypeColor(type.color);
  return color ? { color: `var(--type-${color}-solid)`, background: `var(--type-${color}-soft)` } : undefined;
};

/**
 * What the phone's + opens: a line to write, kept in one tap (the Inbox, a to-do, today's note), or an object of a
 * type, with that line as its title. A type with templates to choose from asks which one first.
 */
export function CreateSheet({ onClose }: { onClose: () => void }): ReactElement {
  const control = useDialog(onClose);
  const { types, create } = useCreateObject();
  const { openTarget } = useNav();
  const captureBlock = useWorkspaceSelector((s) => s.captureBlock);
  const loadTasks = useWorkspaceSelector((s) => s.loadTasks);
  const today = useToday();
  const [text, setText] = useState('');
  const [picking, setPicking] = useState<ObjectType | null>(null);
  const words = text.trim();

  const make = (type: ObjectType, templateId?: string | null) => { control.close(); void create(type.id, words, 'replace', templateId); };

  /** Saves the line and says where it is. The sheet stays, with the words in it, until they are saved. */
  async function keep(dest: 'inbox' | 'today', title: string, block: ProseMirrorJSON | null, said: string, at: ViewTarget): Promise<void> {
    try {
      await captureBlock(dest, title, block);
      if (at.kind === 'tasks') await loadTasks();
    } catch (e) {
      showToast({ key: 'create', tone: 'error', text: `Couldn't save it: ${e instanceof Error ? e.message : String(e)}` });
      return;
    }
    control.close();
    showToast({ key: 'create', tone: 'done', text: said, action: { label: 'Open', run: () => openTarget(at) } });
  }
  const link = isWebLink(words) ? words : undefined;
  const toInbox = () => keep('inbox', words, link ? paragraph(words, link) : null, 'Saved to the Inbox', { kind: 'inbox' });
  const toTodo = () => keep('today', '', todoBlock({ ...parseTodoLine(text, today), url: null }, today, newId()), 'To-do added', { kind: 'tasks' });
  const toDay = () => keep('today', '', paragraph(words, link), "Added to today's note", { kind: 'day', date: today });

  const to = (label: string, icon: ReactNode, run: () => Promise<void>) => (
    <Button variant="secondary" leadingIcon={icon} disabled={!words} onClick={() => void run()}>{label}</Button>
  );

  if (picking) {
    return (
      <Dialog control={control} title={`New ${picking.name}`} className="create-sheet"
        headerEnd={<Button variant="ghost" onClick={() => setPicking(null)}>Back</Button>}>
        {templateOptions(picking.templates).map((option) => (
          <button key={option.id ?? 'blank'} type="button" className="an-more__item" onClick={() => make(picking, option.id)}>
            {option.id ? <LayoutTemplate /> : <FileText />}{option.name}
          </button>
        ))}
      </Dialog>
    );
  }
  return (
    <Dialog control={control} title="New" className="create-sheet">
      <Input size="lg" data-no-autofocus aria-label="A thought, or a title" placeholder="Capture a thought…" value={text} enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && words) { e.preventDefault(); void toInbox(); } }} />
      <div className="create-sheet__to" role="group" aria-label="Save it to">
        {to('Inbox', <DsIcon name="Inbox" />, toInbox)}
        {to('To-do', <DsIcon name="CheckSq" />, toTodo)}
        {to('Today', <CalendarDays />, toDay)}
      </div>
      <div className="create-sheet__types" role="group" aria-label="Or create">
        {types.map((type) => (
          <button key={type.id} type="button" className="create-sheet__type" onClick={() => (needsTemplateChoice(type.templates) ? setPicking(type) : make(type))}>
            <span className="create-sheet__ic" style={tint(type)} aria-hidden="true">{resolveTypeIcon(type.icon)}</span>
            {type.name}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
