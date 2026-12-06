import type { ReactElement } from 'react';
import { Sparkles } from 'lucide-react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useListenSelector } from '../../stores/ListenContext';
import { useWritingModel, writingModelNotReady } from '../../hooks/useWritingModel';
import { Button } from '../ui/Button';
import type { RecapState, WeekRecapApi } from './useWeekRecap';
import type { WeekReview } from './useWeekReview';
import { recapInput, titleLookup } from './reviewInputs';
import { useOptionalFeedStore } from '../../stores/FeedContext';
import { weekPromises } from '../../lib/review/promises';

/**
 * A short paragraph about the week by the writing model on this computer, written when asked. In the desktop app
 * only, where the model runs; until it is downloaded, it says what it needs.
 */
export function WeekRecap({ start, range, review, recap }: { start: string; range: string; review: WeekReview; recap: WeekRecapApi }): ReactElement | null {
  const canWrite = useWritingModel();
  const feed = useOptionalFeedStore();
  const model = useListenSelector((s) => s.summaryModel);
  const objects = useWorkspaceSelector((s) => s.objects);
  const { state, write } = recap;
  if (!canWrite) return null;

  const blocked = writingModelNotReady(model, 'A recap');
  if (blocked) return <section className="review-recap" aria-label="Recap"><p className="review-recap__note" role="status">{blocked}</p></section>;
  const title = titleLookup(objects);
  const writing = state.status === 'writing';
  const { label, note } = WORDS[state.status];

  // One button in every state, so focus stays on it while the recap is written.
  return (
    <section className="review-recap" aria-label="Recap">
      {state.status === 'written' && <p className="review-recap__text" role="status">{state.text}</p>}
      {state.status === 'failed' && <p className="review-recap__error" role="alert">Not written: {state.message}</p>}
      <div className="review-recap__row">
        <Button variant="secondary" size="sm" leadingIcon={<Sparkles size={14} />} aria-disabled={writing || undefined}
          onClick={() => {
            if (writing) return;
            // The Promises section as it is now, read when asked: the recap names what was kept and what is still owed.
            const promises = feed ? weekPromises(feed.getState().items, feed.getState().closed, start) : null;
            write(recapInput(review, range, title, promises));
          }}>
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
