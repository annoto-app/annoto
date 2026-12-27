import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import type { WorkspaceState } from '../../stores/useWorkspaceStore';
import { askNotes, questionWords, tauriAskClient, type AskClient, type Hit } from '../../lib/ai/ask';
import { evidence } from '../../lib/ai/evidence';
import { todayIso } from '../../lib/date/day';

/** A note under an answer, with the lines of it to read and the words in them to mark. */
export interface AskedNote {
  objectId: string;
  title: string;
  lines: string[];
  words: string[];
}

export type AskState =
  | { status: 'idle' }
  | { status: 'asking'; question: string }
  /** `backed`: the notes hold what the answer says; else they are the closest there are, for the person to look at. */
  | { status: 'answered'; question: string; text: string; backed: boolean; notes: AskedNote[] }
  /** No note holds the question's words, or says it in others: the model is not asked. */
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
        const hits = await store.getState().notesFor(q);
        if (hits.length === 0) return settle({ status: 'nothing', question: q });
        const s = store.getState();
        const notes = askNotes(hits, words, (h) => headingOf(s, h));
        const answer = await client.ask(q, notes.map((n) => ({ title: n.heading, text: n.text })), todayIso());
        const { backed, notes: found } = evidence(q, answer.text, notes.map((n, i) => ({ title: n.title, text: n.text, near: !!hits[i].lead })), answer.sources);
        settle({
          status: 'answered', question: q, text: answer.text, backed,
          notes: found.map(({ note, lines, words }) => ({ objectId: notes[note].objectId, title: notes[note].title, lines, words })),
        });
      } catch (e) {
        settle({ status: 'failed', question: q, message: message(e) });
      }
    })();
  }, [store, client]);

  const reset = useCallback(() => { latest.current += 1; setState({ status: 'idle' }); }, []);
  return { state, ask, reset };
}
