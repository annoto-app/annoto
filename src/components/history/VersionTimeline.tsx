import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement, type Ref } from 'react';
import { notchAt, notchHeight, type Change } from '../../lib/history/timeline';

/** The room kept at each end of the track, so the first and last notch are whole (history.css uses the same). */
const EDGE_PX = 8;
/** Versions passed by Page Up and Page Down. */
const PAGE = 5;

interface Props {
  /** The step of the note as it is now, at the right end; the versions are 0 to last - 1, oldest first. */
  last: number;
  value: number;
  onChange: (step: number) => void;
  /** What the value reads as: date, time and size of the change. */
  valueText: string;
  changes: ReadonlyMap<number, Change>;
  /** Steps whose version can't be read. */
  broken: ReadonlySet<number>;
  /** Dates under the track, by step. */
  marks: readonly { step: number; label: string }[];
  ref?: Ref<HTMLDivElement>;
}

/** A slider over the versions: one notch each, as tall as the change it made. Drag or click along it, or use the keys. */
export function VersionTimeline({ last, value, onChange, valueText, changes, broken, marks, ref }: Props): ReactElement {
  const dragging = useRef(false);

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    onChange(notchAt((e.clientX - left - EDGE_PX) / Math.max(width - 2 * EDGE_PX, 1), last));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); // a drag along the track selects no text
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragging.current = true;
    pick(e);
  };
  const end = () => { dragging.current = false; };

  const onKeyDown = (e: KeyboardEvent) => {
    const to: Record<string, number> = {
      ArrowLeft: value - 1, ArrowDown: value - 1, ArrowRight: value + 1, ArrowUp: value + 1,
      PageDown: value - PAGE, PageUp: value + PAGE, Home: 0, End: last,
    };
    if (!(e.key in to) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    onChange(Math.min(Math.max(to[e.key], 0), last));
  };

  const place = (step: number) => ({ '--_at': step / last }) as CSSProperties;

  return (
    <div className="vh-time">
      <div
        ref={ref}
        className="vh-time__track"
        role="slider"
        tabIndex={0}
        aria-label="Note version"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={value}
        aria-valuetext={valueText}
        style={{ '--_steps': last } as CSSProperties}
        onKeyDown={onKeyDown}
        onPointerDown={down}
        onPointerMove={(e) => dragging.current && pick(e)}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        {Array.from({ length: last + 1 }, (_, step) => {
          const change = changes.get(step);
          return (
            <span
              key={step}
              aria-hidden="true"
              className="vh-notch"
              data-on={step === value || undefined}
              data-past={step < value || undefined}
              data-state={broken.has(step) ? 'broken' : change ? undefined : 'unmeasured'}
              style={{ ...place(step), ...(change && { height: notchHeight(change) }) }}
            />
          );
        })}
      </div>
      <div className="vh-time__marks" aria-hidden="true">
        {marks.map((m) => <span key={m.step} style={place(m.step)}>{m.label}</span>)}
      </div>
    </div>
  );
}
