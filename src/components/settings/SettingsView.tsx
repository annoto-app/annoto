import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { Monitor } from 'lucide-react';
import { ViewShell } from '../shell/ViewShell';
import { SidebarItem } from '../ui/SidebarItem';
import { useIsPhone } from '../../hooks/usePhone';
import { useNav } from '../../stores/NavContext';
import { useListenSelector } from '../../stores/ListenContext';
import { needsSetup } from '../../stores/useListenStore';
import type { SettingsSection, ViewTarget } from '../../lib/nav/target';
import { GeneralSection } from './GeneralSection';
import { CalendarsSettings } from '../calendar/CalendarsPanel';
import { AiSection } from './AiSection';
import { TypesStudio } from '../object-studio/ObjectStudio';
import { RecordingSection } from './RecordingSection';
import { KeyboardSection } from './KeyboardSection';
import { SyncSection } from './SyncSection';
import { TypeCrumbs } from './TypeCrumbs';
import { MacSyncSection } from './MacSyncSection';
import { useDesktopSync, useSyncController } from '../../stores/syncController';
import { DesktopOnlySection } from './DesktopOnlySection';
import { SECTIONS, SECTION_GROUPS, SYNC_SECTION, isDesktopOnly } from './sections';
import { DictationSection } from './DictationSection';
import { ExportSection } from './ExportSection';
import { HomeSection } from './HomeSection';
import { ImportSection } from './ImportSection';
import type { SyncController } from '../../lib/sync/lock';
import type { DesktopSync } from '../../lib/sync/desktopSync';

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
  if (section === 'ai') return <AiSection />;
  if (section === 'home') return <HomeSection />;
  if (section === 'types') return <TypesStudio typeId={target.typeId} templateId={target.templateId} />;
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
  // On a phone the list is a page, and each section one that opens over it. What a phone cannot use is not on it.
  const phone = useIsPhone();
  const listing = phone && !target.section;
  const sections = (syncs ? [...SECTIONS, SYNC_SECTION] : SECTIONS)
    .filter((s) => !phone || (s.id !== 'keyboard' && !(sync && isDesktopOnly(s.id))));
  const section = target.section === 'sync' && !syncs ? opening : (target.section ?? opening);
  // In a narrow window the list is a row that scrolls sideways: the open section sits in its middle, its neighbours in sight.
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (row.current && el) row.current.scrollLeft = el.offsetLeft - (row.current.clientWidth - el.offsetWidth) / 2;
  }, [section]);
  // Another section, type or template is another page: it starts at its top, not where the last one was scrolled.
  const page = listing ? '' : `${section}:${target.typeId ?? ''}:${target.templateId ?? ''}`;
  const shown = useRef(page);
  const body = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    const scroller = (body.current ?? row.current)?.closest('.app-scroll');
    if (scroller) scroller.scrollTop = 0;
    // What was pressed may have gone with the last page: Tab goes on from the new one, not from the window's start.
    if (document.activeElement === document.body) body.current?.focus({ preventScroll: true });
  }, [page]);
  const crumb = section === 'types' && target.typeId
    ? <TypeCrumbs typeId={target.typeId} templateId={target.templateId} />
    : <span className="app-crumb-cur">Settings</span>;
  const name = sections.find((s) => s.id === section)?.label;
  return (
    <ViewShell label="Settings" heading={listing ? 'Settings' : undefined} name={listing ? undefined : name} crumb={crumb} doc className="app-view--settings">
      <div className="settings">
        {phone && !listing ? null : <nav className="settings__nav" aria-label="Settings sections">
          {phone ? null : <h1 className="settings__heading">Settings</h1>}
          {/* Browsers leave a focused tab half under the row's edge: bring all of it in. */}
          <div className="settings__groups" ref={row} onFocus={(e) => e.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}>
            {SECTION_GROUPS.filter((group) => sections.some((s) => s.group === group)).map((group) => (
              <div key={group} className="settings__group" role="group" aria-label={group}>
                <p className="settings__group-name" aria-hidden="true">{group}</p>
                {sections.filter((s) => s.group === group).map((s) => (
                  <SidebarItem key={s.id} icon={<s.icon />} label={s.label} active={!phone && s.id === section} dot={s.id === 'recording' && setup}
                    count={sync && isDesktopOnly(s.id) ? DESKTOP_HINT : undefined}
                    onClick={() => openTarget({ kind: 'settings', section: s.id })} />
                ))}
              </div>
            ))}
          </div>
        </nav>}
        {listing ? null : <section ref={body} tabIndex={-1} className="settings__body" aria-label={name}>
          <Body section={section} target={target} sync={sync} desktop={desktop} />
        </section>}
      </div>
    </ViewShell>
  );
}
