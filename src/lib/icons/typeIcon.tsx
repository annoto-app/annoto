import React from 'react';
import { DsIcon } from './DsIcon';
import type { DsIconName } from './dsIcons';

/**
 * Object-type icon keys → design-system glyph, in picker order (the built-ins' first). The keys
 * are what the DB stores; any other non-empty string that is not key-like is user content (an
 * emoji) and renders verbatim.
 */
const KNOWN = {
  'file-text': 'FileText', calendar: 'Calendar', clock: 'Clock', box: 'Box', user: 'User', book: 'Book',
  'square-check': 'CheckSq', sparkle: 'Sparkle', star: 'Star', hash: 'Hash', tag: 'Tag', globe: 'Globe',
  link: 'Link', pin: 'Pin', inbox: 'Inbox', image: 'Image', quote: 'Quote', code: 'Code', home: 'Home',
  sun: 'Sun', moon: 'Moon', list: 'List', grid: 'Grid', table: 'Table', command: 'Command',
} satisfies Record<string, DsIconName>;

export type TypeIconKey = keyof typeof KNOWN;

/** Every glyph a type can wear, in picker order. */
export const TYPE_ICON_KEYS = Object.keys(KNOWN) as TypeIconKey[];

/**
 * Keys older DBs stored → today's key. Pre-Lucide builtins kept emoji (Page='📄', Daily
 * Note='📅'); the Tasks seed stored Lucide's pre-rename 'check-square'; a short-lived picker
 * offered Lucide names the design system draws differently.
 */
const ALIASES: Record<string, TypeIconKey> = {
  '📄': 'file-text', '📅': 'calendar', 'check-square': 'square-check',
  house: 'home', 'map-pin': 'pin', sparkles: 'sparkle', lightbulb: 'sparkle', users: 'user', contact: 'user',
  notebook: 'book', 'book-open': 'book', newspaper: 'file-text', 'pen-line': 'file-text', bookmark: 'link',
  'list-todo': 'square-check', 'clipboard-list': 'list', folder: 'box', package: 'box', archive: 'box',
  layers: 'grid', camera: 'image', 'message-circle': 'quote', target: 'star', flag: 'star', trophy: 'star',
};

/** Looks like an icon key (kebab-case word), not an emoji the person typed. */
const KEY_LIKE = /^[a-z][a-z0-9-]*$/;

const ICON_SIZE = 16;

/**
 * Resolve an `ObjectType.icon` value to a renderable node.
 * - known key (or an older alias) → the design-system glyph (currentColor, 16px)
 * - an emoji or other text → the string itself
 * - null / empty / unknown key → the `fallback` glyph (default `file-text`)
 */
export function resolveTypeIcon(
  icon: string | null | undefined,
  fallback: TypeIconKey = 'file-text',
): React.ReactNode {
  const key = icon ? (ALIASES[icon] ?? icon) : icon;
  if (key && key in KNOWN) return <DsIcon name={KNOWN[key as TypeIconKey]} size={ICON_SIZE} />;
  // An unknown key still draws a glyph, never the raw word.
  if (icon && !KEY_LIKE.test(icon)) return icon;
  return <DsIcon name={KNOWN[fallback]} size={ICON_SIZE} />;
}
