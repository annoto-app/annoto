import { useEffect, useState } from 'react';
import { useWorkspaceStoreApi } from '../../../stores/WorkspaceContext';
import { base64ToBlob } from '../../../lib/media/media';
import { RECORDING_BARS, shapeOf } from '../../../lib/media/shape';

/** Until the shape is known, and when it can't be: a flat line, never a made-up shape. */
const FLAT: number[] = Array<number>(RECORDING_BARS).fill(0);
/** ponytail: longer than this stays flat. Chromium decodes at the file's own rate, and an hour already takes ~700 MB. */
const LONGEST_S = 3600;

/** Shapes read from the audio, by attachment, for this session. */
const shapes = new Map<string, Promise<number[]>>();

/**
 * A recording's waveform: the one the recorder saved, else (an older recording) read from its audio. It is never
 * written into the note: opening a note must not change it.
 */
export function useRecordingShape(saved: number[] | null, attachmentId: string | null, seconds: number): number[] {
  const store = useWorkspaceStoreApi();
  const [read, setRead] = useState<{ id: string; bars: number[] } | null>(null);
  const id = saved || !seconds || seconds > LONGEST_S ? null : attachmentId;
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const shape = shapes.get(id) ?? store.getState().loadAttachment(id).then((a) => (a ? shapeOf(base64ToBlob(a.data, a.mime)) : FLAT));
    shapes.set(id, shape);
    shape.then(
      (bars) => { if (alive) setRead({ id, bars }); },
      (e: unknown) => { shapes.delete(id); console.warn('[annoto] could not read the waveform of a recording:', e); },
    );
    return () => { alive = false; };
  }, [id, store]);
  return saved ?? (read && read.id === id ? read.bars : FLAT);
}
