import type { ReactElement } from 'react';
import { Monitor } from 'lucide-react';

export type DesktopOnly = 'ai' | 'calendars' | 'recording' | 'dictation' | 'import' | 'export';

/** The sections the web build cannot run: what each needs, and what of it still shows here. */
const COPY: Record<DesktopOnly, { title: string; why: string; here: string }> = {
  ai: {
    title: 'Connect an AI',
    why: "Your AI connects to Annoto's MCP server, which runs inside the desktop app. A browser can't run one.",
    here: 'Connect it in the desktop app: the Home list it fills there shows here too.',
  },
  calendars: {
    title: 'Calendars',
    why: 'The desktop app reads your calendars from their secret links, which stay on that computer.',
    here: 'Add them in the desktop app. Meeting notes you take there show here too.',
  },
  dictation: {
    title: 'Dictation',
    why: 'Dictation turns your voice into text with models that run in the desktop app, on that computer.',
    here: 'Dictate in the desktop app: what you write there shows here too.',
  },
  import: {
    title: 'Import',
    why: 'Import reads a folder of Markdown notes you choose on this computer, which the desktop app can do and a browser cannot.',
    here: 'Import in the desktop app: the notes it brings in show here too.',
  },
  export: {
    title: 'Export',
    why: 'Export writes your notes as Markdown files into a folder you choose, which the desktop app can do and a browser cannot.',
    here: 'Export from the desktop app: it holds the same notes as this one.',
  },
  recording: {
    title: 'Meeting recording',
    why: 'Recording, transcripts and summaries run in the desktop app, on that computer.',
    here: 'Record in the desktop app: the transcript and the summary land in the meeting note, which shows here too.',
  },
};

/** A Settings section on the web build for a part only the desktop app has: says so instead of controls that fail. */
export function DesktopOnlySection({ section }: { section: DesktopOnly }): ReactElement {
  const { title, why, here } = COPY[section];
  return (
    <>
      <h2 className="settings__title">{title}</h2>
      <p className="settings__desktop-only"><Monitor size={14} aria-hidden="true" />Desktop app only</p>
      <p className="settings__text">{why}</p>
      <p className="settings__text">{here}</p>
    </>
  );
}
