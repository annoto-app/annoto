import type { ReactNode } from 'react';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { ObjectChip } from '../ui/ObjectChip';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { objectLabel } from '../../lib/objectLabel';

interface Props {
  /** Id of the referenced object. */
  objectId: string;
  /** Pass the object directly when the call site already has it (skips lookup). */
  object?: AnnotoObject;
  /** Chip presentation. @default "inline" */
  variant?: 'inline' | 'small' | 'wide';
  /** Body snippet for the wide variant. */
  snippet?: ReactNode;
  /** Text shown in place of the title (a wikilink's alias); the title moves to the tooltip. */
  alias?: string | null;
  onSelect: (id: string) => void;
}

/**
 * Store-connected object reference. Resolves the object + its type (title,
 * type name, `--type-*` color, Lucide icon) and renders an {@link ObjectChip}.
 * A dangling id renders a neutral "Missing" chip.
 */
export function ObjectRefChip({ objectId, object, variant = 'inline', snippet, alias, onSelect }: Props) {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);

  const obj = object ?? objects.find((o) => o.id === objectId);
  const type = obj ? objectTypes.find((t) => t.id === obj.typeId) : undefined;
  const title = obj ? objectLabel(obj.title) : 'Missing';
  const shown = obj && alias ? alias : title;

  return (
    <ObjectChip
      variant={variant}
      title={shown}
      tooltip={shown === title ? undefined : title}
      typeName={type?.name}
      color={asTypeColor(type?.color)}
      icon={resolveTypeIcon(type?.icon)}
      snippet={snippet}
      onClick={() => onSelect(objectId)}
    />
  );
}
