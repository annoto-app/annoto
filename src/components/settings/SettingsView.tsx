import { useState, type ReactElement } from 'react';
import { Monitor } from 'lucide-react';
import { ViewShell } from '../shell/ViewShell';
import { SidebarItem } from '../ui/SidebarItem';
import { useNav } from '../../stores/NavContext';
import { useListenSelector } from '../../stores/ListenContext';
import { needsSetup } from '../../stores/useListenStore';
import type { SettingsSection, ViewTarget } from '../../lib/nav/target';
import { GeneralSection } from './GeneralSection';
import { CalendarsSettings } from '../calendar/CalendarsPanel';
import { ConnectAiSettings } from '../home/ConnectAiPanel';
import { TypesStudio } from '../object-studio/ObjectStudio';
import { RecordingSection } from './RecordingSection';
import { KeyboardSection } from './KeyboardSection';
import { SyncSection } from './SyncSection';
import { MacSyncSection } from './MacSyncSection';
import { useDesktopSync, useSyncController } from '../../stores/syncController';
import { DesktopOnlySection, type DesktopOnly } from './DesktopOnlySection';
import { DictationSection } from './DictationSection';
import { ExportSection } from './ExportSection';
import { HomeSection } from './HomeSection';
import { ImportSection } from './ImportSection';
import type { SyncController } from '../../lib/sync/lock';
import type { DesktopSync } from '../../lib/sync/desktopSync';

const SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'types', label: 'Types' },
  { id: 'calendars', label: 'Calendars' },
  { id: 'recording', label: 'Meeting recording' },
  { id: 'dictation', label: 'Dictation' },
  { id: 'home', label: 'Home' },
  { id: 'ai', label: 'AI' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'import', label: 'Import' },
  { id: 'export', label: 'Export' },
];
/** Where the build syncs: the web (spec §13) and the Mac (plan 3). */
const SYNC_SECTION: { id: SettingsSection; label: string } = { id: 'sync', label: 'Sync' };

/** The sections only the desktop app can run (the web build shows DesktopOnlySection instead). */
const DESKTOP_ONLY: readonly SettingsSection[] = ['calendars', 'recording', 'dictation', 'ai', 'import', 'export'] satisfies DesktopOnly[];
const isDesktopOnly = (s: SettingsSection): s is DesktopOnly => DESKTOP_ONLY.includes(s);

/** The section list's quiet mark on the web; screen readers hear it with the name. */
const DESKTOP_HINT = (
  <>
    <span className="an-side__sr">, desktop app only</span>
    <span className="settings__nav-hint" data-tooltip="Desktop app only" aria-hidden="true"><Monitor size={13} /></span>
  </>
);

interface BodyProps {
  section: SettingsSection;
  target: Extract<ViewTarget, { kind: 'settings' }>;
  sync: SyncController | null;
  desktop: DesktopSync | null;
}

function Body({ section, target, sync, desktop }: BodyProps): ReactElement {
  if (sync && isDesktopOnly(section)) return <DesktopOnlySection section={section} />;
  if (section === 'general') return <GeneralSection />;
  if (section === 'calendars') return <CalendarsSettings />;
  if (section === 'ai') return <ConnectAiSettings />;
  if (section === 'home') return <HomeSection />;
  // Keyed on the place asked for: a new "Save as template" opens on its template even when Types is showing.
  if (section === 'types') return <TypesStudio key={`${target.typeId}:${target.templateId}`} typeId={target.typeId} templateId={target.templateId} />;
  if (section === 'keyboard') return <KeyboardSection />;
  if (section === 'dictation') return <DictationSection />;
  if (section === 'import') return <ImportSection />;
  if (section === 'export') return <ExportSection />;
  if (section === 'sync' && sync) return <SyncSection controller={sync} />;
  if (section === 'sync' && desktop) return <MacSyncSection desktop={desktop} />;
  return <RecordingSection />;
}

/**
 * Settings (settings spec §3): everything that sets Annoto up, one section at a time. Without a
 * section it opens where something is missing for recording, else on General.
 */
export function SettingsView({ target }: { target: Extract<ViewTarget, { kind: 'settings' }> }): ReactElement {
  const { openTarget } = useNav();
  const setup = useListenSelector(needsSetup);
  // Chosen once, as the page opens: an Allow or a finished download must not move the person away.
  const [opening] = useState<SettingsSection>(() => (setup ? 'recording' : 'general'));
  const sync = useSyncController();
  const desktop = useDesktopSync();
  const syncs = sync !== null || desktop !== null;
  const sections = syncs ? [...SECTIONS, SYNC_SECTION] : SECTIONS;
  const section = target.section === 'sync' && !syncs ? opening : (target.section ?? opening);
  return (
    <ViewShell label="Settings" crumb={<span className="app-crumb-cur">Settings</span>} doc className="app-view--settings">
      <div className="settings">
        <nav className="settings__nav" aria-label="Settings sections">
          <h1 className="settings__heading">Settings</h1>
          {sections.map((s) => (
            <SidebarItem key={s.id} label={s.label} active={s.id === section} dot={s.id === 'recording' && setup}
              count={sync && isDesktopOnly(s.id) ? DESKTOP_HINT : undefined}
              onClick={() => openTarget({ kind: 'settings', section: s.id })} />
          ))}
        </nav>
        <section className="settings__body" aria-label={sections.find((s) => s.id === section)?.label}>
          <Body section={section} target={target} sync={sync} desktop={desktop} />
        </section>
      </div>
    </ViewShell>
  );
}
