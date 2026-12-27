import type { ReactElement } from 'react';
import { useStore } from 'zustand';
import { percent, updateStore, type UpdateStore } from '../../stores/useUpdateStore';

/** An update on its way, under the logo: a line that fills, while the notes stay as they are. */
export function UpdateBar({ store = updateStore }: { store?: UpdateStore }): ReactElement | null {
  const step = useStore(store, (s) => s.step);
  if (step.kind !== 'downloading') return null;
  const done = percent(step.progress);
  return (
    <span className="upd-bar" role="progressbar" aria-label="Downloading the update" aria-valuemin={0} aria-valuemax={100} aria-valuenow={done ?? undefined}>
      <span style={{ transform: `scaleX(${(done ?? 0) / 100})` }} />
    </span>
  );
}
