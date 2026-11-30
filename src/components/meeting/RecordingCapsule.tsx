import type { ReactElement, ReactNode } from 'react';
import { Info, Square, TriangleAlert } from 'lucide-react';
import { Button } from '../ui/Button';
import { useListenSelector } from '../../stores/ListenContext';
import { HISTORY } from '../../stores/useListenStore';
import { formatDuration } from '../../lib/media/media';
import { useNow } from '../home/useNow';

/** mm:ss since the recording began; re-renders only itself, once a second. */
function Elapsed({ since }: { since: string }): ReactElement {
  const now = useNow(1000);
  return <span className="rec-capsule__time">{formatDuration((now.getTime() - Date.parse(since)) / 1000)}</span>;
}

/** Both sides' voices flowing right to left, as in the launcher; only this re-renders with each level. */
function Wave(): ReactElement {
  const history = useListenSelector((s) => s.history);
  const bars = [...Array<number>(Math.max(0, HISTORY - history.length)).fill(0), ...history];
  return (
    <span className="rec-capsule__wave" aria-hidden="true">
      {bars.map((v, i) => <i key={i} style={{ transform: `scaleY(${Math.max(0.08, v)})` }} />)}
    </span>
  );
}

/**
 * The recording at the top of its note (spec §4.2): the launcher's capsule — the dot, the time, the
 * waveform, Stop — and under it only what matters now. `children`: the speech model's progress.
 */
export function RecordingCapsule({ children }: { children?: ReactNode }): ReactElement {
  const status = useListenSelector((s) => s.status);
  const startedAt = useListenSelector((s) => s.startedAt);
  const warning = useListenSelector((s) => s.warning);
  const railHidden = useListenSelector((s) => s.railHidden);
  const setRailHidden = useListenSelector((s) => s.setRailHidden);
  const stop = useListenSelector((s) => s.stop);
  const on = status === 'recording';
  return (
    <section className="rec rec-capsule" aria-label="Recording">
      <div className="rec-capsule__bar">
        <span className={on ? 'rec-capsule__dot' : 'rec-capsule__dot rec-capsule__dot--still'} aria-hidden="true" />
        {on && startedAt ? <Elapsed since={startedAt} /> : <span className="rec-capsule__state">{status === 'stopping' ? 'Writing the transcript…' : 'Getting ready…'}</span>}
        {on ? <Wave /> : <span className="rec-capsule__fill" />}
        {railHidden ? <Button variant="ghost" size="sm" onClick={() => setRailHidden(false)}>Transcript</Button> : null}
        <Button variant="secondary" size="sm" leadingIcon={<Square aria-hidden="true" />} onClick={() => void stop()} disabled={status === 'stopping'}>Stop</Button>
      </div>
      <div className="rec-capsule__notes">
        {children}
        {warning ? <p className="rec-capsule__warn" role="status"><TriangleAlert aria-hidden="true" />{warning}</p> : null}
        <p className="rec-capsule__notice"><Info aria-hidden="true" />Let the others know you&apos;re recording.</p>
      </div>
    </section>
  );
}
