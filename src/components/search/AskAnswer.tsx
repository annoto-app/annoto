import type { ReactElement } from 'react';
import type { AskState } from './useAskNotes';
import { useMeaningSelector } from '../../stores/MeaningContext';

/** The answer part of ⌘K's Ask view; the notes it names are the palette's rows under it. */
export function AskAnswer({ state, blocked }: { state: AskState; blocked: string | null }): ReactElement {
  const byMeaning = useMeaningSelector((s) => s.model?.state === 'ready');
  if (blocked) return <p className="app-palette__answer app-palette__answer--quiet" role="status">{blocked}</p>;
  switch (state.status) {
    case 'idle': return <p className="app-palette__answer app-palette__answer--quiet" role="status">Type a question and press ↵.</p>;
    case 'asking': return <p className="app-palette__answer app-palette__answer--quiet" role="status" aria-busy="true"><span className="app-palette__dots" aria-hidden="true" />Reading your notes on this computer…</p>;
    case 'nothing': return <p className="app-palette__answer app-palette__answer--quiet" role="status">{byMeaning ? <>No note says anything about “{state.question}”.</> : <>No note holds the words of “{state.question}”. Try the words your notes would use.</>}</p>;
    case 'failed': return <p className="app-palette__answer app-palette__answer--error" role="alert">Not answered: {state.message}</p>;
    case 'answered': return <p className="app-palette__answer" role="status">{state.text}</p>;
  }
}
