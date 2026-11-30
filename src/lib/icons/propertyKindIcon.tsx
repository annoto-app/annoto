import type { ReactNode } from 'react';
import { Type, Hash, Calendar, SquareCheck, Tag, Link } from 'lucide-react';
import type { PropertyKind } from '../../types/domain';

const ICON = 15;

const MAP: Record<PropertyKind, () => ReactNode> = {
  text: () => <Type size={ICON} />,
  number: () => <Hash size={ICON} />,
  date: () => <Calendar size={ICON} />,
  checkbox: () => <SquareCheck size={ICON} />,
  label: () => <Tag size={ICON} />,
  object: () => <Link size={ICON} />,
};

/** Lucide glyph for a property kind, shown as the PropertyRow leading icon. */
export function propertyKindIcon(kind: PropertyKind): ReactNode {
  return (MAP[kind] ?? MAP.text)();
}
