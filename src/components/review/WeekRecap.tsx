import type { ReactElement } from 'react';
import { Sparkles } from 'lucide-react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useListenSelector } from '../../stores/ListenContext';
import { useWritingModel, writingModelNotReady } from '../../hooks/useWritingModel';
import { shortDate } from '../../lib/date/day';
import type { AskClient } from '../../lib/ai/ask';
import type { RecapInput } from '../../lib/review/recap';
import { Button } from '../ui/Button';
import { useWeekRecap, type RecapState } from './useWeekRecap';
import type { WeekReview } from './useWeekReview';

/** The review as the recap reads it: names instead of ids, each meeting with its summary. */
function recapInput(review: WeekReview, range: string, title: (id: string) => string): RecapInput {
  return {
    range,
    tasks: review.tasks,
    meetings: review.meetings.map((m) => ({
      title: m.title,
      when: `${shortDate(m.day).split(',')[0]}${m.time ? ` ${m.time.slice(0, 5)}` : ''}`,
      summary: m.noteId ? review.summaries[m.noteId] ?? null : null,
    })),
    people: review.people.map((p) => title(p.personId)),
    created: review.notes.created.map((o) => o.title || 'Untitled'),
    edited: review.notes.edited.map((n) => ({ title: n.object.title || 'Untitled', days: n.days })),
  };
}

/**
 * A short paragraph about the week by the writing model on this computer, written when asked. In the desktop app
 * only, where the model runs; until it is downloaded, it says what it needs.
 */
export function WeekRecap({ start, range, review, client }: { start: string; range: string; review: WeekReview; client?: AskClient }): ReactElement | null {
  const canWrite = useWritingModel();
  const model = useListenSelector((s) => s.summaryModel);
  const objects = useWorkspaceSelector((s) => s.objects);
  const { state, write } = useWeekRecap(start, client);
  if (!canWrite) return null;

  const blocked = writingModelNotReady(model, 'A recap');
  if (blocked) return <section className="review-recap" aria-label="Recap"><p className="review-recap__note" role="status">{blocked}</p></section>;
  const title = (id: string) => objects.find((o) => o.id === id)?.title || 'Untitled';
  const writing = state.status === 'writing';
  const { label, note } = WORDS[state.status];

  // One button in every state, so focus stays on it while the recap is written.
  return (
    <section className="review-recap" aria-label="Recap">
      {state.status === 'written' && <p className="review-recap__text" role="status">{state.text}</p>}
      {state.status === 'failed' && <p className="review-recap__error" role="alert">Not written: {state.message}</p>}
      <div className="review-recap__row">
        <Button variant="secondary" size="sm" leadingIcon={<Sparkles size={14} />} aria-disabled={writing || undefined}
          onClick={() => { if (!writing) write(recapInput(review, range, title)); }}>
          {label}
        </Button>
        {note && (
          <span className="review-recap__note" role={writing ? 'status' : undefined}>
            {writing && <span className="app-palette__dots" aria-hidden="true" />}{note}
          </span>
        )}
      </div>
    </section>
  );
}

const WORDS: Record<RecapState['status'], { label: string; note: string | null }> = {
  idle: { label: 'Write a recap', note: 'By the writing model, on this computer. Nothing leaves it.' },
  writing: { label: 'Writing…', note: 'Writing a recap on this computer…' },
  written: { label: 'Write again', note: 'Written on this computer from this page.' },
  failed: { label: 'Try again', note: null },
};
