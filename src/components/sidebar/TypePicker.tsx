import { useRef } from 'react';
import type { ObjectType } from '../../types/domain';
import { SidebarItem } from '../ui/SidebarItem';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { useFocusTrap } from '../../hooks/useFocusTrap';

interface Props {
  types: ObjectType[];
  onPick: (typeId: string) => void;
  onClose: () => void;
}

export function TypePicker({ types, onPick, onClose }: Props) {
  const menuRef = useRef<HTMLUListElement>(null);
  useFocusTrap(menuRef, { onEscape: onClose });

  return (
    <ul role="menu" className="type-picker" ref={menuRef}>
      {types.map((t) => (
        <li key={t.id} role="none">
          <SidebarItem
            role="menuitem"
            label={t.name}
            color={asTypeColor(t.color)}
            icon={resolveTypeIcon(t.icon)}
            onClick={() => onPick(t.id)}
          />
        </li>
      ))}
    </ul>
  );
}
