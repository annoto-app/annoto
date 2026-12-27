import { useEffect, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { SidebarItem } from '../ui/SidebarItem';
import { UpdateDeparture } from '../updates/UpdateScene';
import { DsIcon } from '../../lib/icons/DsIcon';
import { updateStore, type UpdateStep, type UpdateStore } from '../../stores/useUpdateStore';

function rowLabel(step: UpdateStep, version: string): string {
  switch (step.kind) {
    case 'offer': return `Update to ${version}`;
    case 'downloading': return `Downloading ${version}…`;
    case 'ready': return 'Restart to update';
    case 'restarting': return 'Restarting…';
    case 'failed': return `Update failed: ${step.error} Try again`;
  }
}

/**
 * A newer Annoto, in the sidebar footer: asked once at launch. One click downloads it while the person goes on
 * (UpdateBar shows how far it is), a second one restarts into it: never on its own, as they may be writing.
 * ponytail: one check per launch; a window left open for weeks hears of a release at the next start.
 * Add a daily re-check if that proves too slow.
 */
export function UpdateRow({ store = updateStore }: { store?: UpdateStore }): ReactElement | null {
  const { version, step, check, advance, restart } = useStore(store);
  useEffect(() => { void check(); }, [check]);
  if (!version) return null;

  const label = rowLabel(step, version);
  return (
    <>
      <SidebarItem
        icon={<DsIcon name="ArrowR" rotate={90} />}
        label={label}
        title={label}
        color={step.kind === 'ready' ? 'indigo' : undefined}
        disabled={step.kind === 'downloading' || step.kind === 'restarting'}
        onClick={() => void advance()}
      />
      {step.kind === 'restarting' ? createPortal(<UpdateDeparture version={version} onCovered={() => void restart()} />, document.body) : null}
    </>
  );
}
