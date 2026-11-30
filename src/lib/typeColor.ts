import type { TypeColor } from '../components/ui/Tag';

export type { TypeColor };

/** The 10 object-type palette hues (mirrors the `--type-*` tokens). */
export const TYPE_COLORS: readonly TypeColor[] = [
  'slate', 'blue', 'indigo', 'violet', 'magenta',
  'red', 'orange', 'amber', 'green', 'teal',
];

const SET = new Set<string>(TYPE_COLORS);

/**
 * Narrow a free-form `ObjectType.color` string to a valid `TypeColor`.
 * Returns `undefined` for null/empty/unknown so a stray DB value degrades to
 * neutral instead of producing a broken `var(--type-{junk})`.
 */
export function asTypeColor(color: string | null | undefined): TypeColor | undefined {
  return color && SET.has(color) ? (color as TypeColor) : undefined;
}
