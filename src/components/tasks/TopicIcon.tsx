import type { CSSProperties, ReactElement } from 'react';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { asTypeColor } from '../../lib/typeColor';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';

/** An object's type icon, in its type's colour. */
export function TopicIcon({ id }: { id: string }): ReactElement {
  const typeId = useWorkspaceSelector((s) => s.objects.find((o) => o.id === id)?.typeId);
  const type = useWorkspaceSelector((s) => s.objectTypes.find((t) => t.id === typeId));
  const color = asTypeColor(type?.color);
  return <span className="topic__ic" style={{ '--_s': color ? `var(--type-${color}-solid)` : undefined } as CSSProperties} aria-hidden="true">{resolveTypeIcon(type?.icon)}</span>;
}
