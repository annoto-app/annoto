import type { MouseEvent, ReactNode } from 'react';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { ObjectChip } from '../ui/ObjectChip';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { objectLabel } from '../../lib/objectLabel';
import { todayIso } from '../../lib/date/day';
import { refMeta } from './refMeta';
import { ObjectRefMenu } from './ObjectRefMenu';

interface Props {
  /** Id of the referenced object. */
  objectId: string;
  /** Pass the object directly when the call site already has it (skips lookup). */
  object?: AnnotoObject;
  /** Chip presentation: `row` for a list of objects. @default "inline" */
  variant?: 'inline' | 'small' | 'row';
  /** A line of the object's text under the title (row). */
  snippet?: ReactNode;
  /** The row's end detail in place of the default (a meeting's date, a type that says something); null for none. */
  meta?: ReactNode;
  /** More buttons at the row's end, before its menu. */
  actions?: ReactNode;
  /** The row's "…" menu (and right-click): the object's actions. Needs the nav and layout providers. */
  menu?: boolean;
  /** Text shown in place of the title (a wikilink's alias); the title moves to the tooltip. */
  alias?: string | null;
  onSelect: (id: string) => void;
}

/** Right-click (or the context-menu key) on a row opens its "…" menu, where the menu already lives. Shift keeps the
 *  system menu, as in the editor. */
function openRowMenu(e: MouseEvent): void {
  const trigger = e.shiftKey ? null : e.currentTarget.querySelector<HTMLButtonElement>('.an-more > button');
  if (!trigger) return;
  e.preventDefault();
  if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
}

/**
 * Store-connected object reference. Resolves the object + its type (title,
 * type name, `--type-*` color, Lucide icon) and renders an {@link ObjectChip}.
 * A dangling id renders a neutral "Missing" chip.
 */
export function ObjectRefChip({ objectId, object, variant = 'inline', snippet, meta, actions, menu, alias, onSelect }: Props) {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const pageTypeId = useWorkspaceSelector((s) => s.pageTypeId);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);

  const obj = object ?? objects.find((o) => o.id === objectId);
  const type = obj ? objectTypes.find((t) => t.id === obj.typeId) : undefined;
  const title = obj ? objectLabel(obj.title) : 'Missing';
  const shown = obj && alias ? alias : title;
  const isRow = variant === 'row';
  const rowMeta = !isRow || !obj ? undefined : meta === undefined ? refMeta(obj, type, { pageTypeId, dailyNoteTypeId, today: todayIso() }) : meta;
  const withMenu = isRow && menu && obj;

  return (
    <ObjectChip
      variant={variant}
      title={shown}
      tooltip={shown === title ? undefined : title}
      typeName={type?.name}
      color={asTypeColor(type?.color)}
      icon={resolveTypeIcon(type?.icon)}
      snippet={snippet}
      meta={rowMeta}
      actions={withMenu ? <>{actions}<ObjectRefMenu object={obj} /></> : actions}
      onContextMenu={withMenu ? openRowMenu : undefined}
      disabled={!obj && isRow}
      objectId={obj?.id}
      // A row shows the object's text already.
      peek={!isRow}
      onClick={() => onSelect(objectId)}
    />
  );
}
