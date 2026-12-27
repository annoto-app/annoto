import { useEffect, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { TriangleAlert } from 'lucide-react';
import { IconButton } from '../ui/IconButton';
import { ProgressRing } from '../ui/ProgressRing';
import { UpdateDeparture } from '../updates/UpdateScene';
import { DsIcon } from '../../lib/icons/DsIcon';
import { percent, updateStore, type UpdateStep, type UpdateStore } from '../../stores/useUpdateStore';

interface Words {
  text: string;
  /** What a click does next; none while the pill only waits. `name`: the same in full, for who cannot see the pill. */
  action?: { label: string; name: string };
}

function wordsFor(step: UpdateStep, version: string): Words {
  switch (step.kind) {
    case 'offer': return { text: `Annoto ${version}`, action: { label: 'Update', name: `Update to ${version}` } };
    case 'downloading': return { text: 'Downloading' };
    case 'ready': return { text: 'Update ready', action: { label: 'Restart', name: 'Restart to update' } };
    case 'restarting': return { text: 'Restarting…' };
    case 'failed': return { text: 'Update failed', action: { label: 'Try again', name: 'Try again' } };
  }
}

/** The pill's picture. One ring from the first byte to the restart: it fills, then closes in its tick. */
function StepMark({ step }: { step: UpdateStep }): ReactElement {
  if (step.kind === 'offer') return <DsIcon name="ArrowR" rotate={90} size={15} />;
  if (step.kind === 'failed') return <TriangleAlert aria-hidden="true" size={15} />;
  const done = step.kind === 'downloading' ? percent(step.progress) : 100;
  return <ProgressRing done={done ?? 25} total={100} />;
}

/**
 * A newer Annoto, in the sidebar footer: asked once at launch. One pill that changes in place. One click downloads
 * it while the person goes on, a second one restarts into it: never on its own, as they may be writing.
 * ponytail: one check per launch; a window left open for weeks hears of a release at the next start.
 * Add a daily re-check if that proves too slow.
 */
export function UpdateRow({ store = updateStore }: { store?: UpdateStore }): ReactElement | null {
  const { version, step, check, advance, later, restart } = useStore(store);
  useEffect(() => { void check(); }, [check]);
  if (!version) return null;

  const { text, action } = wordsFor(step, version);
  const done = step.kind === 'downloading' ? percent(step.progress) : null;
  const progress = step.kind === 'downloading'
    ? { role: 'progressbar', 'aria-label': 'Downloading the update', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': done ?? undefined }
    : {};
  return (
    <>
      <div className="upd-pill" data-step={step.kind} data-busy={(step.kind === 'downloading' && done === null) || undefined}>
        <span className="upd-pill__ic" {...progress}><StepMark step={step} /></span>
        <span className="upd-pill__text" aria-live="polite">{text}</span>
        {done === null ? null : <span className="upd-pill__n" aria-hidden="true">{done}%</span>}
        {action ? (
          <>
            <button type="button" className="upd-pill__go" aria-label={action.name} onClick={() => void advance()}>{action.label}</button>
            <IconButton size="sm" className="upd-pill__x" label="Later" onClick={later}><DsIcon name="X" /></IconButton>
          </>
        ) : null}
      </div>
      {step.kind === 'failed' ? <p className="upd-why" role="alert">{step.error}</p> : null}
      {step.kind === 'restarting' ? createPortal(<UpdateDeparture version={version} onCovered={() => void restart()} />, document.body) : null}
    </>
  );
}
