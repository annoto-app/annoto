import type { ComponentType, CSSProperties } from 'react';
import { ListChecks, Scale, Droplet, Target, Flag, BookOpen, Zap, Heart, Coffee } from 'lucide-react';
import { Link, Star, Globe, type IconProps } from '../../../lib/icons/ui';
import type { BlockColor, BlockIconKey } from '../../../lib/editor/blocks/blockModel';

// Design-system glyphs where the kit draws one, Lucide for the rest: both take these props.
export const BLOCK_GLYPHS: Record<BlockIconKey, ComponentType<IconProps>> = {
  list: ListChecks, scale: Scale, link: Link, drop: Droplet, target: Target, flag: Flag,
  star: Star, book: BookOpen, zap: Zap, heart: Heart, coffee: Coffee, globe: Globe,
};

/** `--_s` / `--_b` = the colour's solid + soft type tokens, read by the block CSS. */
export const tint = (c: BlockColor): CSSProperties =>
  ({ '--_s': `var(--type-${c}-solid)`, '--_b': `var(--type-${c}-soft)` } as CSSProperties);

