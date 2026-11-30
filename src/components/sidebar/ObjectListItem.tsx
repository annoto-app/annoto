import type { ReactNode } from 'react';
import type { AnnotoObject } from '../../types/domain';
import type { TypeColor } from '../../lib/typeColor';
import { SidebarItem } from '../ui/SidebarItem';
import { IconButton } from '../ui/IconButton';
import { DsIcon } from '../../lib/icons/DsIcon';
import { objectLabel } from '../../lib/objectLabel';

interface Props {
  object: AnnotoObject;
  active: boolean;
  color?: TypeColor;
  icon?: ReactNode;
  level?: number;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}

export function ObjectListItem({ object, active, color, icon, level, onSelect, onDelete }: Props) {
  return (
    <li>
      <div className="sidebar-row">
        <SidebarItem
          label={objectLabel(object.title)}
          active={active}
          color={color}
          icon={icon}
          level={level}
          onClick={() => onSelect(object.id)}
        />
        <IconButton
          label={`Delete ${objectLabel(object.title)}`}
          size="sm"
          onClick={() => onDelete(object.id)}
        >
          <DsIcon name="X" />
        </IconButton>
      </div>
    </li>
  );
}
