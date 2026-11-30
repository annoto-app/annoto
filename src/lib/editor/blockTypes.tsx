import type { ReactNode } from 'react';
import { Pilcrow, ListOrdered, ListChecks } from 'lucide-react';
import { Heading, List, Quote, Code, Minus, Search } from '../icons/ui';
import type { BlockType, BlockContent } from '../../types/domain';

export interface BlockTypeMeta {
  type: BlockType;
  label: string;
  icon: ReactNode;
}

const ICON = 16;

export const BLOCK_TYPES: BlockTypeMeta[] = [
  { type: 'paragraph', label: 'Text', icon: <Pilcrow size={ICON} /> },
  { type: 'heading', label: 'Heading', icon: <Heading size={ICON} /> },
  { type: 'bullet', label: 'Bulleted list', icon: <List size={ICON} /> },
  { type: 'numbered', label: 'Numbered list', icon: <ListOrdered size={ICON} /> },
  { type: 'todo', label: 'To-do', icon: <ListChecks size={ICON} /> },
  { type: 'quote', label: 'Quote', icon: <Quote size={ICON} /> },
  { type: 'code', label: 'Code', icon: <Code size={ICON} /> },
  { type: 'divider', label: 'Divider', icon: <Minus size={ICON} /> },
  { type: 'queryEmbed', label: 'Query', icon: <Search size={ICON} /> },
];

export interface TriggerResult {
  type: BlockType;
  attrs?: BlockContent['attrs'];
}

export function markdownTrigger(text: string): TriggerResult | null {
  if (text === '# ') return { type: 'heading', attrs: { level: 1 } };
  if (text === '## ') return { type: 'heading', attrs: { level: 2 } };
  if (text === '### ') return { type: 'heading', attrs: { level: 3 } };
  if (text === '- ' || text === '* ') return { type: 'bullet' };
  if (text === '1. ') return { type: 'numbered' };
  if (text === '[] ' || text === '[ ] ') return { type: 'todo', attrs: { checked: false } };
  if (text === '> ') return { type: 'quote' };
  if (text === '```') return { type: 'code' };
  if (text === '---') return { type: 'divider' };
  return null;
}
