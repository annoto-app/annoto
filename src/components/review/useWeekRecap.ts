import { useCallback, useEffect, useRef, useState } from 'react';
import { tauriAskClient, type AskClient } from '../../lib/ai/ask';
import { recapNotes, recapQuestion, type RecapInput } from '../../lib/review/recap';
import { todayIso } from '../../lib/date/day';

export type RecapState =
  | { status: 'idle' }
  | { status: 'writing' }
  | { status: 'written'; text: string }
  | { status: 'failed'; message: string };

const IDLE: RecapState = { status: 'idle' };
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The week's recap by the writing model on this computer, only when asked (`write`), never on its own. One per week
 * `start`: another week shows its own, or none, and an answer that comes after the page moved on waits for its week.
 * Asked again, only the latest answer counts.
 */
export interface WeekRecapApi {
  state: RecapState;
  write(input: RecapInput): void;
}

export function useWeekRecap(start: string, client: AskClient = tauriAskClient): WeekRecapApi {
  const [byWeek, setByWeek] = useState<Record<string, RecapState>>({});
  const latest = useRef<Record<string, number>>({});
  const live = useRef(true);
  // Set again on mount: StrictMode mounts twice, and the first unmount must not silence the page for good.
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const write = useCallback((input: RecapInput) => {
    const mine = (latest.current[start] ?? 0) + 1;
    latest.current[start] = mine;
    const settle = (next: RecapState) => {
      if (live.current && latest.current[start] === mine) setByWeek((s) => ({ ...s, [start]: next }));
    };
    const notes = recapNotes(input);
    if (notes.length === 0) return settle({ status: 'failed', message: 'This week holds nothing to recap.' });
    settle({ status: 'writing' });
    client.ask(recapQuestion(input.range), notes, todayIso())
      .then((answer) => settle(answer.text.trim() ? { status: 'written', text: answer.text.trim() } : { status: 'failed', message: 'The recap came back empty.' }))
      .catch((e: unknown) => settle({ status: 'failed', message: message(e) }));
  }, [start, client]);

  return { state: byWeek[start] ?? IDLE, write };
}
