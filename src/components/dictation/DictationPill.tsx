import { useState, type ReactElement } from 'react';
import { Info, TriangleAlert, X } from 'lucide-react';
import { Button } from '../ui/Button';
import type { PillView } from '../../stores/useDictationStore';

/** The microphone's level as five bars, louder in the middle. */
function Level({ level }: { level: number }): ReactElement {
  return (
    <span className="dictation__level" aria-hidden="true">
      {[0.45, 0.75, 1, 0.75, 0.45].map((k, i) => <i key={i} style={{ transform: `scaleY(${Math.max(0.15, Math.min(1, level * k * 1.4))})` }} />)}
    </span>
  );
}

/** Copies the text that could not go in; it stays on screen, selectable, either way. */
function CopyText({ text }: { text: string }): ReactElement {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false));
  return (
    <>
      <p className="dictation__leftover">{text}</p>
      <Button variant="secondary" size="sm" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy text'}</Button>
      {copied === false ? <span className="dictation__hint">Select the text above to copy it.</span> : null}
    </>
  );
}

function label({ phase, editing }: PillView): string {
  if (phase === 'starting') return 'Opening the microphone…';
  if (phase === 'writing') return editing ? 'Editing…' : 'Writing…';
  return editing ? 'Say how to change the selection' : 'Listening';
}

/** Dictation's indicator: listening, writing, or what went wrong; null when there is nothing to say. */
export function DictationPill({ view, shortcut, onCancel, onDismiss }: { view: PillView; shortcut: string; onCancel(): void; onDismiss(): void }): ReactElement | null {
  const { phase, handsFree, error, notice, leftover } = view;
  if (phase !== 'idle') {
    const hint = phase !== 'listening' ? null : handsFree ? `${shortcut} to finish` : 'Let go to finish';
    return (
      <div className="dictation" role="status" aria-label="Dictation">
        <span className={phase === 'listening' ? 'dictation__dot' : 'dictation__dot dictation__dot--still'} aria-hidden="true" />
        <span className="dictation__label">{label(view)}</span>
        {phase === 'listening' ? <Level level={view.level} /> : null}
        {hint ? <span className="dictation__hint">{hint}</span> : null}
        <Button variant="ghost" size="sm" aria-label="Cancel dictation" aria-keyshortcuts="Escape" data-tooltip="Cancel" data-tooltip-kbd="Esc" onClick={onCancel}><X aria-hidden="true" /></Button>
      </div>
    );
  }
  if (!error && !notice && !leftover) return null;
  return (
    <div className="dictation dictation--message" role={error ? 'alert' : 'status'} aria-label="Dictation">
      {error ? <TriangleAlert className="dictation__icon dictation__icon--warn" aria-hidden="true" /> : <Info className="dictation__icon" aria-hidden="true" />}
      <div className="dictation__body">
        <p className="dictation__text">{error ?? notice}</p>
        {leftover ? <CopyText text={leftover} /> : null}
      </div>
      <Button variant="ghost" size="sm" aria-label="Dismiss" onClick={onDismiss}><X aria-hidden="true" /></Button>
    </div>
  );
}
