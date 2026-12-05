import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import type { WorkspaceState } from '../../stores/useWorkspaceStore';
import { ASK_NOTES, askNotes, questionWords, tauriAskClient, type AskClient, type Hit } from '../../lib/ai/ask';
import { todayIso } from '../../lib/date/day';

export interface AskedNote {
  objectId: string;
  title: string;
}

export type AskState =
  | { status: 'idle' }
  | { status: 'asking'; question: string }
  /** `cited`: the notes the answer comes from; `read`: every note it was given, for when it cites none. */
  | { status: 'answered'; question: string; text: string; cited: AskedNote[]; read: AskedNote[] }
  /** No note holds the question's words: the model is not asked. */
  | { status: 'nothing'; question: string }
  | { status: 'failed'; question: string; message: string };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** "Budget call (Meeting, updated 2026-12-03)", "Daily note 2026-12-03": what the model reads above a note. */
function headingOf(s: WorkspaceState, hit: Hit): string {
  const obj = s.objects.find((o) => o.id === hit.objectId);
  if (!obj) return hit.title;
  if (obj.typeId === s.dailyNoteTypeId) return `Daily note ${obj.title}`;
  const type = s.objectTypes.find((t) => t.id === obj.typeId)?.name;
  return `${hit.title || 'Untitled'} (${[type, `updated ${obj.updatedAt.slice(0, 10)}`].filter(Boolean).join(', ')})`;
}

/** Ask your notes from ⌘K: finds the notes, asks the writing model, keeps only the latest question's answer. */
export function useAskNotes(client: AskClient = tauriAskClient): { state: AskState; ask: (question: string) => void; reset: () => void } {
  const store = useWorkspaceStoreApi();
  const [state, setState] = useState<AskState>({ status: 'idle' });
  const latest = useRef(0);
  useEffect(() => () => { latest.current += 1; }, []);

  const ask = useCallback((question: string) => {
    const q = question.trim();
    if (!q) return;
    const mine = ++latest.current;
    const settle = (next: AskState) => { if (mine === latest.current) setState(next); };
    setState({ status: 'asking', question: q });
    void (async () => {
      try {
        const words = questionWords(q);
        const hits = words.length ? await store.getState().searchAny(words, ASK_NOTES) : [];
        if (hits.length === 0) return settle({ status: 'nothing', question: q });
        const s = store.getState();
        const notes = askNotes(hits, words, (h) => headingOf(s, h));
        const answer = await client.ask(q, notes.map((n) => ({ title: n.heading, text: n.text })), todayIso());
        const read = notes.map(({ objectId, title }) => ({ objectId, title }));
        const cited = answer.sources.map((i) => read[i]).filter((n): n is AskedNote => n !== undefined);
        settle({ status: 'answered', question: q, text: answer.text, cited, read });
      } catch (e) {
        settle({ status: 'failed', question: q, message: message(e) });
      }
    })();
  }, [store, client]);

  const reset = useCallback(() => { latest.current += 1; setState({ status: 'idle' }); }, []);
  return { state, ask, reset };
}
