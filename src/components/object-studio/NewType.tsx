import { useId, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { Plus } from '../../lib/icons/ui';
import { TYPE_COLORS } from '../../lib/typeColor';
import type { ObjectType } from '../../types/domain';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Popover } from '../ui/Popover';
import { TypeLook } from './TypeLook';

/** The first color no type wears yet, so a new one stands apart in the sidebar. */
const freeColor = (types: readonly ObjectType[]): string => TYPE_COLORS.find((c) => !types.some((t) => t.color === c)) ?? TYPE_COLORS[0];

/** New type: its name, color and icon, then its page opens for the properties. */
export function NewType(): ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  return (
    <span ref={root} className="new-type" data-popover-root="">
      <Button variant="secondary" size="sm" leadingIcon={<Plus size={14} />} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((on) => !on)}>New type</Button>
      {open ? <Popover label="New type" align="end" onClose={(refocus) => { setOpen(false); if (refocus) root.current?.querySelector('button')?.focus(); }}><NewTypeForm onDone={() => setOpen(false)} /></Popover> : null}
    </span>
  );
}

function NewTypeForm({ onDone }: { onDone: () => void }): ReactElement {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const createType = useWorkspaceSelector((s) => s.createType);
  const { openTarget } = useNav();
  const nameId = useId();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('box');
  const [color, setColor] = useState<string | null>(() => freeColor(objectTypes));
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const typeId = await createType({ name: name.trim(), icon, color });
      onDone();
      openTarget({ kind: 'settings', section: 'types', typeId });
    } catch {
      setError('The type could not be saved. Try again.');
    }
  }

  return (
    <form className="new-type__form" onSubmit={(e) => void create(e)}>
      <Input id={nameId} size="sm" aria-label="Type name" placeholder="Name, such as Recipe" autoFocus autoComplete="off" value={name} error={error ?? undefined} onChange={(e) => setName(e.target.value)} />
      <TypeLook icon={icon} color={color} onIcon={setIcon} onColor={setColor} />
      <Button type="submit" size="sm" disabled={!name.trim()}>Create type</Button>
    </form>
  );
}
