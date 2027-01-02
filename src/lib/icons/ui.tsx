// Lucide's names and props, drawn with the design system's glyphs (DsIcon). Swap an import from
// 'lucide-react' to here for any name below; names the kit does not draw stay Lucide.
import type { ReactElement } from 'react';
import { DsIcon, type DsIconProps } from './DsIcon';

export type IconProps = Omit<DsIconProps, 'name' | 'rotate'>;
// Lucide's default size, so call sites that pass none keep theirs.
const LUCIDE_SIZE = 24;

export function Plus({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Plus" size={size} {...p} />; }
export function X({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="X" size={size} {...p} />; }
export function ChevronRight({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="ChevRight" size={size} {...p} />; }
export function ChevronLeft({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="ChevRight" rotate={180} size={size} {...p} />; }
export function ChevronDown({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="ChevDown" size={size} {...p} />; }
export function ChevronUp({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="ChevDown" rotate={180} size={size} {...p} />; }
export function Check({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Check" size={size} {...p} />; }
export function Search({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Search" size={size} {...p} />; }
export function Inbox({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Inbox" size={size} {...p} />; }
export function Hash({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Hash" size={size} {...p} />; }
export function CalendarDays({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Calendar" size={size} {...p} />; }
export function Calendar({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Calendar" size={size} {...p} />; }
export function Trash2({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Trash" size={size} {...p} />; }
export function Link({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Link" size={size} {...p} />; }
export function Link2({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Link" size={size} {...p} />; }
export function MoreHorizontal({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="More" size={size} {...p} />; }
export function List({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="List" size={size} {...p} />; }
export function Code({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Code" size={size} {...p} />; }
export function Minus({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Minus" size={size} {...p} />; }
export function FileText({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="FileText" size={size} {...p} />; }
export function Box({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Box" size={size} {...p} />; }
export function LayoutGrid({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Grid" size={size} {...p} />; }
export function Globe({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Globe" size={size} {...p} />; }
export function Image({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Image" size={size} {...p} />; }
export function Heading({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Heading" size={size} {...p} />; }
export function Quote({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Quote" size={size} {...p} />; }
export function Home({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Home" size={size} {...p} />; }
export function CheckSquare({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="CheckSq" size={size} {...p} />; }
export function SquareCheck({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="CheckSq" size={size} {...p} />; }
export function Layers({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Grid" size={size} {...p} />; }
export function Settings({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Settings" size={size} {...p} />; }
export function Table({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Table" size={size} {...p} />; }
export function Columns3({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Columns" size={size} {...p} />; }
export function Clock({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Clock" size={size} {...p} />; }
export function Filter({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Filter" size={size} {...p} />; }
export function ArrowUpDown({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Sort" size={size} {...p} />; }
export function Star({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Star" size={size} {...p} />; }
export function Tag({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Tag" size={size} {...p} />; }
export function Bold({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Bold" size={size} {...p} />; }
export function Italic({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Italic" size={size} {...p} />; }
export function ArrowDown({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="ArrowR" rotate={90} size={size} {...p} />; }
export function ArrowUp({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="ArrowR" rotate={-90} size={size} {...p} />; }
export function Info({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Info" size={size} {...p} />; }
export function Warning({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Warning" size={size} {...p} />; }
export function Question({ size = LUCIDE_SIZE, ...p }: IconProps): ReactElement { return <DsIcon name="Question" size={size} {...p} />; }
