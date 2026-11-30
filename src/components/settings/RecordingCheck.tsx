import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Check } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { useListenSelector } from '../../stores/ListenContext';

const BARS = 12;

/** One side's loudness, live, as in the capsule. */
function Meter({ name, value }: { name: 'You' | 'Others'; value: number }): ReactElement {
  const lit = Math.round(value * BARS);
  return (
    <span className="setup-meter" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <span className="setup-meter__name" aria-hidden="true">{name}</span>
      <span className="setup-meter__bars" aria-hidden="true">
        {Array.from({ length: BARS }, (_, i) => <i key={i} className={i < lit ? 'is-lit' : undefined} />)}
      </span>
    </span>
  );
}

function Verdict({ ok, yes, no }: { ok: boolean; yes: string; no: string }): ReactElement {
  return (
    <p className={ok ? 'setup-verdict setup-verdict--ok' : 'setup-verdict'}>
      {ok ? <Check aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
      {ok ? yes : no}
    </p>
  );
}

/** Settings' Test (settings spec §4): 5 seconds of both sides, then what was heard. */
export function RecordingCheck({ busy }: { busy: boolean }): ReactElement {
  const run = useListenSelector((s) => (s.check?.sources === 'both' ? s.check : null));
  const runCheck = useListenSelector((s) => s.runCheck);
  return (
    <div className="setup-check">
      <div className="setup-check__head">
        <div className="setup-row__about">
          <span className="setup-row__name">Try it</span>
          <span className="setup-row__line">5 seconds: what Annoto hears from you and from the call</span>
        </div>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void runCheck('both', 5)}>Test</Button>
      </div>
      {run && !run.done ? (
        <div className="setup-check__live">
          <p className="setup-row__line">{run.opened ? 'Say something, and play a sound in the call.' : 'Opening the microphone and the call…'}</p>
          <Meter name="You" value={run.mic} />
          <Meter name="Others" value={run.system} />
        </div>
      ) : null}
      {/* Always there, so a screen reader hears the result when it arrives. */}
      <div className="setup-check__result" role="status" aria-label="Test result">
        {run?.done ? (run.error ? <p className="setup-verdict"><TriangleAlert aria-hidden="true" />{run.error}</p> : (
          <>
            <Verdict ok={run.heardMic} yes="Heard you" no="Didn't hear you — check the microphone" />
            <Verdict ok={run.heardSystem} yes="Heard the call" no="Nothing from the call — play something and test again" />
          </>
        )) : null}
      </div>
    </div>
  );
}
