import type { SettingsSection } from '../../lib/nav/target';
import type { DesktopOnly } from './DesktopOnlySection';
import type { ComponentType } from 'react';
import { AudioLines, FileInput, FileOutput, Keyboard, Mic, RefreshCw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Box, CalendarDays, Home } from '../../lib/icons/ui';

/** The section list's headings, in its order. */
export const SECTION_GROUPS = ['Annoto', 'Your day', 'Your data'] as const;

export interface SectionDef {
  id: SettingsSection;
  label: string;
  icon: ComponentType;
  group: (typeof SECTION_GROUPS)[number];
  /** What people type in ⌘K for what the section holds, beside its name. */
  words: string[];
}

export const SECTIONS: readonly SectionDef[] = [
  { id: 'general', label: 'General', icon: SlidersHorizontal, group: 'Annoto', words: ['theme', 'appearance', 'week', 'reminders', 'notifications', 'launcher', 'version', 'about'] },
  { id: 'types', label: 'Types', icon: Box, group: 'Annoto', words: ['properties', 'templates', 'icons', 'colors'] },
  { id: 'keyboard', label: 'Keyboard', icon: Keyboard, group: 'Annoto', words: ['shortcuts', 'keys', 'hotkeys'] },
  { id: 'ai', label: 'AI', icon: Sparkles, group: 'Annoto', words: ['mcp', 'connect', 'notes', 'token', 'meaning', 'semantic', 'search'] },
  { id: 'home', label: 'Home', icon: Home, group: 'Your day', words: ['accounts', 'claude', 'chatgpt', 'slack', 'gmail', 'connectors', 'nudge', 'promises', 'notifications'] },
  { id: 'calendars', label: 'Calendars', icon: CalendarDays, group: 'Your day', words: ['google', 'outlook', 'icloud', 'ics', 'events'] },
  { id: 'recording', label: 'Meeting recording', icon: Mic, group: 'Your day', words: ['microphone', 'transcripts', 'speech', 'audio', 'permissions'] },
  { id: 'dictation', label: 'Dictation', icon: AudioLines, group: 'Your day', words: ['voice', 'microphone', 'dictionary', 'words'] },
  { id: 'import', label: 'Import', icon: FileInput, group: 'Your data', words: ['markdown', 'obsidian', 'folder'] },
  { id: 'export', label: 'Export', icon: FileOutput, group: 'Your data', words: ['markdown', 'backup'] },
];
/** Where the build syncs: the web (spec §13) and the Mac (plan 3). */
export const SYNC_SECTION: SectionDef = { id: 'sync', label: 'Sync', icon: RefreshCw, group: 'Your data', words: ['server', 'devices', 'passphrase', 'lock', 'phone'] };

/** The sections only the desktop app can run (the web build shows DesktopOnlySection instead). */
const DESKTOP_ONLY: readonly SettingsSection[] = ['calendars', 'recording', 'dictation', 'ai', 'import', 'export'] satisfies DesktopOnly[];
export const isDesktopOnly = (s: SettingsSection): s is DesktopOnly => DESKTOP_ONLY.includes(s as DesktopOnly);
