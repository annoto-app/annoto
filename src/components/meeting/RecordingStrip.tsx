import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Check, X } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { useListenSelector } from '../../stores/ListenContext';
import { useNav } from '../../stores/NavContext';
import type { ModelState } from '../../lib/listen/types';
import { RecordingCapsule } from './RecordingCapsule';
import { needsSetup, type Finished } from '../../stores/useListenStore';

/** "32 min", "1 h", "1 h 5 min": how long a finished recording ran. */
function duration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const DONE: Record<Finished['kind'], (seconds: number) => string> = {
  transcript: (s) => `Transcript added to this note · ${duration(s)}`,
  recording: (s) => `Recording added to this note · ${duration(s)}`,
  nothing: () => 'Nothing was heard — the note is unchanged.',
};

/** Scrolls the note to the recording block just added at its end. */
function showAdded(): void {
  const target = [...document.querySelectorAll('.ProseMirror .rec-block')].at(-1);
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
}

/** Under Record: where the transcription happens, or the speech model getting ready (spec §4.1, §4.4). */
function ModelLine({ model, retry }: { model: ModelState; retry: () => void }): ReactElement {
  if (model.state === 'ready') return <span className="rec-idle__hint">Transcribed on this computer</span>;
  if (model.state === 'failed') {
    return (
      <span className="rec-idle__warn" role="status">
        <TriangleAlert aria-hidden="true" />
        <span>{`Couldn't get the speech model (${model.message}).`}</span>
        <Button variant="ghost" size="sm" onClick={retry}>Try again</Button>
      </span>
    );
  }
  const percent = model.state === 'downloading' ? Math.floor(model.progress * 100) : 0;
  return (
    <span className="rec-idle__hint rec-idle__model">
      <span>Getting the speech model ready</span>
      <span className="rec-progress" role="progressbar" aria-label="Speech model" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{ transform: `scaleX(${percent / 100})` }} />
      </span>
      <span className="rec-idle__pct">{`${percent}%`}</span>
    </span>
  );
}

/**
 * Recording at the top of a Meeting note (meeting recording spec §4): Record when idle, with where
 * the transcription happens; the capsule while it records here; a word when it is done.
 */
export function RecordingStrip({ noteId, noteTitle, endsAt = null }: { noteId: string; noteTitle: string; endsAt?: string | null }): ReactElement | null {
  const supported = useListenSelector((s) => s.supported);
  const status = useListenSelector((s) => s.status);
  const recordingId = useListenSelector((s) => s.noteId);
  const recordingTitle = useListenSelector((s) => s.noteTitle);
  const model = useListenSelector((s) => s.model);
  const finished = useListenSelector((s) => s.finished);
  const error = useListenSelector((s) => s.error);
  const start = useListenSelector((s) => s.start);
  const retryModel = useListenSelector((s) => s.retryModel);
  const dismissFinished = useListenSelector((s) => s.dismissFinished);
  const { openTarget } = useNav();
  const setup = useListenSelector(needsSetup);

  if (!supported) return null;

  if (status !== 'idle' && recordingId !== noteId) {
    return (
      <div className="rec rec-elsewhere">
        <span className="rec__dot" aria-hidden="true" />
        <button type="button" className="rec__link" onClick={() => recordingId && openTarget({ kind: 'object', objectId: recordingId })}>
          {`Recording in ${recordingTitle || 'another note'}`}
        </button>
      </div>
    );
  }

  if (status !== 'idle') return <RecordingCapsule>{model.state !== 'ready' ? <ModelLine model={model} retry={() => void retryModel()} /> : null}</RecordingCapsule>;

  return (
    <div className="rec">
      {finished?.noteId === noteId ? (
        <div className="rec-done" role="status">
          <Check aria-hidden="true" />
          <span className="rec-done__text">{DONE[finished.kind](finished.seconds)}</span>
          {finished.kind !== 'nothing' ? <Button variant="ghost" size="sm" onClick={showAdded}>Show</Button> : null}
          <IconButton size="sm" label="Dismiss" onClick={dismissFinished}><X aria-hidden="true" /></IconButton>
        </div>
      ) : null}
      <div className="rec-idle">
        <Button variant="secondary" size="sm" leadingIcon={<span className="rec__dot rec__dot--idle" />} onClick={() => void start(noteId, noteTitle, { endsAt: endsAt ?? undefined })}>
          Record
        </Button>
        <ModelLine model={model} retry={() => void retryModel()} />
        {setup ? <Button variant="ghost" size="sm" onClick={() => openTarget({ kind: 'settings', section: 'recording' })}>Set up recording</Button> : null}
      </div>
      {error ? <p className="rec-error" role="alert"><TriangleAlert aria-hidden="true" />{error}</p> : null}
    </div>
  );
}
