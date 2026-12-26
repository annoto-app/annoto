import type { SettingsSection } from '../../lib/nav/target';
import type { DesktopOnly } from './DesktopOnlySection';

export interface SectionDef {
  id: SettingsSection;
  label: string;
  /** What people type in ⌘K for what the section holds, beside its name. */
  words: string[];
}

export const SECTIONS: readonly SectionDef[] = [
  { id: 'general', label: 'General', words: ['theme', 'appearance', 'reminders', 'notifications', 'launcher', 'version', 'about'] },
  { id: 'types', label: 'Types', words: ['properties', 'templates', 'icons', 'colors'] },
  { id: 'calendars', label: 'Calendars', words: ['google', 'outlook', 'icloud', 'ics', 'events'] },
  { id: 'recording', label: 'Meeting recording', words: ['microphone', 'transcripts', 'speech', 'audio', 'permissions'] },
  { id: 'dictation', label: 'Dictation', words: ['voice', 'microphone', 'dictionary', 'words'] },
  { id: 'home', label: 'Home', words: ['nudge', 'promises', 'notifications'] },
  { id: 'ai', label: 'AI', words: ['mcp', 'connect', 'claude', 'token'] },
  { id: 'keyboard', label: 'Keyboard', words: ['shortcuts', 'keys', 'hotkeys'] },
  { id: 'import', label: 'Import', words: ['markdown', 'obsidian', 'folder'] },
  { id: 'export', label: 'Export', words: ['markdown', 'backup'] },
];
/** Where the build syncs: the web (spec §13) and the Mac (plan 3). */
export const SYNC_SECTION: SectionDef = { id: 'sync', label: 'Sync', words: ['server', 'devices', 'passphrase', 'lock', 'phone'] };

/** The sections only the desktop app can run (the web build shows DesktopOnlySection instead). */
const DESKTOP_ONLY: readonly SettingsSection[] = ['calendars', 'recording', 'dictation', 'ai', 'import', 'export'] satisfies DesktopOnly[];
export const isDesktopOnly = (s: SettingsSection): s is DesktopOnly => DESKTOP_ONLY.includes(s as DesktopOnly);
