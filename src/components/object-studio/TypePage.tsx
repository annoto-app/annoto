import { useRef, useState, type ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { ObjectType } from '../../types/domain';
import { showToast } from '../toast/toastStore';
import { Button } from '../ui/Button';
import { Dialog, useDialog } from '../ui/Dialog';
import { MoreMenu } from '../ui/MoreMenu';
import { Popover } from '../ui/Popover';
import { ContextualCollections } from './ContextualCollections';
import { PropertyDefs } from './PropertyDefs';
import { QuietField } from './QuietField';
import { TemplateShelf } from './TemplateShelf';
import { TypeBadge } from './TypeBadge';
import { TypeLook } from './TypeLook';
import { plural } from './plural';
import { useTypeEdits } from './useTypeEdits';

/** One type: what it is called and looks like, then its properties, templates and collections. Everything saves as it is changed. */
export function TypePage({ type, isDaily }: { type: ObjectType; isDaily: boolean }): ReactElement {
  const count = useWorkspaceSelector((s) => s.objects.filter((o) => o.typeId === type.id).length);
  const edits = useTypeEdits(type.id);
  const [deleting, setDeleting] = useState(false);

  // The store refuses it too: its objects would be left without a type.
  function askToDelete(): void {
    if (count === 0) setDeleting(true);
    else showToast({ key: 'type-delete', tone: 'error', text: `${type.name} still has ${plural(count, 'object')}. Move or delete them first.` });
  }

  return (
    <>
      <header className="type-head">
        {type.isBuiltin
          ? <TypeBadge icon={type.icon} color={type.color} size="lg" />
          : <LookButton type={type} onChange={(look) => void edits.look(look)} />}
        <div className="type-head__id">
          <h2 className="settings__title">
            {type.isBuiltin ? type.name : <QuietField label="Type name" value={type.name} autoComplete="off" onCommit={(name) => void edits.look({ name })} />}
          </h2>
          <p className="type-head__meta">{type.isBuiltin ? 'Built-in · ' : ''}{plural(count, 'object')}</p>
        </div>
        {type.isBuiltin ? null : (
          <MoreMenu label="More for this type" items={[{ id: 'delete', label: 'Delete type…', icon: <Trash2 />, danger: true, onSelect: askToDelete }]} />
        )}
      </header>
      {type.isBuiltin ? null : <PropertyDefs type={type} />}
      <TemplateShelf type={type} isDaily={isDaily} />
      <ContextualCollections type={type} />
      {deleting ? <DeleteType type={type} onClose={() => setDeleting(false)} /> : null}
    </>
  );
}

/** The panel opens on the color worn, for the keyboard. */
const focusWorn = (el: HTMLElement | null): void => el?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });

/** The type's badge; a click changes its color and icon. */
function LookButton({ type, onChange }: { type: ObjectType; onChange: (look: { icon?: string; color?: string | null }) => void }): ReactElement {
  const [open, setOpen] = useState(false);
  const badge = useRef<HTMLButtonElement>(null);
  return (
    <span className="type-head__look" data-popover-root="">
      <button ref={badge} type="button" aria-label="Color and icon" data-tooltip="Color and icon" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((on) => !on)}>
        <TypeBadge icon={type.icon} color={type.color} size="lg" />
      </button>
      {open ? (
        <Popover label="Color and icon" onClose={(refocus) => { setOpen(false); if (refocus) badge.current?.focus(); }}>
          <div ref={focusWorn}><TypeLook icon={type.icon} color={type.color} onIcon={(icon) => onChange({ icon })} onColor={(color) => onChange({ color })} /></div>
        </Popover>
      ) : null}
    </span>
  );
}

function DeleteType({ type, onClose }: { type: ObjectType; onClose: () => void }): ReactElement {
  const deleteType = useWorkspaceSelector((s) => s.deleteType);
  const { openTarget } = useNav();
  const control = useDialog(onClose);
  return (
    <Dialog control={control} size="sm" role="alertdialog" title={`Delete ${type.name}?`} aria-describedby="delete-type-text"
      footer={<>
        <Button variant="secondary" onClick={control.close}>Cancel</Button>
        <Button variant="danger" onClick={() => { openTarget({ kind: 'settings', section: 'types' }); void deleteType(type.id); }}>Delete type</Button>
      </>}>
      <p id="delete-type-text" className="sync-lock__text">Its properties, templates and collections go with it. This can’t be undone.</p>
    </Dialog>
  );
}
