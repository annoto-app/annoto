import { memo, useMemo, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { formatDuration } from '../../../lib/media/media';
import { inBars } from '../../../lib/media/shape';
import { speakerBars, type Speaker } from '../../../lib/listen/playback';
import type { Line } from '../../../lib/listen/types';
import type { WaveState } from './AudioNoteView';

const STEP_S = 5;
/** Wide enough to read as blocks of colour, one for each speaker. */
const DRAWN_BARS = 96;

interface Props extends WaveState {
  bars: number[];
  /** Left out or empty (an old recording): the bars keep the plain colour. */
  lines: Line[] | null;
  /** What was said at a second of the recording. */
  said: (seconds: number) => string;
}

/** Drawn once: while the audio plays only the mask over the bars moves. */
const Bars = memo(function Bars({ bars, who }: { bars: number[]; who: Speaker[] | null }): ReactElement {
  return (
    <span className="rec-wave__shape">
      {bars.map((h, i) => <span key={i} className="rec-wave__bar" data-who={who?.[i]} style={{ height: `${h * 100}%` }} />)}
    </span>
  );
});

/** A recording's waveform: each bar in the colour of who speaks, and the words at the point you hover or drag. */
export function RecordingWave({ bars: saved, lines, said, time, total, seek, toggle }: Props): ReactElement {
  const bars = useMemo(() => inBars(saved, DRAWN_BARS), [saved]);
  // `key` by the keyboard: it shows at once, a pointer's fades in.
  const [peek, setPeek] = useState<{ ratio: number; key: boolean } | null>(null);
  const who = useMemo(() => (lines?.length && total ? speakerBars(lines, total, bars.length) : null), [lines, total, bars.length]);

  const ratioAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return r.width ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const ratio = ratioAt(e);
    setPeek({ ratio, key: false });
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) seek(ratio);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onPointerMove(e);
    seek(ratioAt(e));
  };
  const jump = (seconds: number) => {
    if (!total) return;
    const to = Math.max(0, Math.min(total - 1, seconds)); // the very end would stop the player and go back to 0
    seek(to / total);
    setPeek({ ratio: to / total, key: true });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: time - STEP_S, ArrowDown: time - STEP_S, ArrowRight: time + STEP_S, ArrowUp: time + STEP_S, Home: 0, End: total }[e.key];
    if (to !== undefined) jump(to);
    else if (e.key === ' ' || e.key === 'Enter') toggle();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const at = peek ? peek.ratio * total : 0;
  const words = peek && total ? said(at) : '';
  // Looked up once a second, not every frame: an hour of meeting is many lines.
  const second = Math.floor(time);
  const now = useMemo(() => said(second), [said, second]);
  return (
    <div className="rec-wave">
      <div className="rec-wave__bars" style={{ '--heard': `${total ? (time / total) * 100 : 0}%` } as CSSProperties}
        role="slider" tabIndex={0} aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(time)} aria-valuetext={now ? `${formatDuration(time)}, ${now}` : formatDuration(time)}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onKeyDown={onKeyDown}
        onPointerUp={(e) => { if (e.pointerType === 'touch') setPeek(null); }}
        onPointerLeave={() => setPeek(null)} onPointerCancel={() => setPeek(null)} onBlur={() => setPeek(null)}>
        <Bars bars={bars} who={who} />
      </div>
      {peek && words && (
        <div className="rec-wave__said" data-key={peek.key ? '' : undefined} aria-hidden="true"
          // Slides from the left edge to the right one with the point, so it never leaves the waveform.
          style={{ left: `${peek.ratio * 100}%`, translate: `${-peek.ratio * 100}% 0` }}>
          <p><span>{formatDuration(at)}</span>{words}</p>
        </div>
      )}
    </div>
  );
}
