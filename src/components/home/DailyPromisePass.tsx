import { useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useOptionalFeedStore } from '../../stores/FeedContext';
import { useListenStoreApi } from '../../stores/ListenContext';
import { useDictationStoreApi } from '../../stores/DictationContext';
import { findPromises, notePromiseText } from '../../lib/home/findPromises';
import { promiseNote } from '../../lib/home/promises';
import { MAX_FAILURES, passDue, passNote } from '../../lib/home/dailyPass';
import { dailyPassDay, dailyPromisePass, setDailyPassDay } from '../../lib/home/prefs';
import { todayIso } from '../../lib/date/day';

/** How often it looks whether the pass is due. */
const TICK_MS = 60_000;

/**
 * The Daily-note pass (lib/home/dailyPass), behind its switch in Settings › Home: once a day, after a few idle
 * minutes, the writing model reads yesterday's Daily note and its promises go to the Home, like "Find promises" on
 * it. Silent: no toast; the rows say where they came from. Desktop app only; renders nothing.
 */
export function DailyPromisePass(): null {
  const ws = useWorkspaceStoreApi();
  const feed = useOptionalFeedStore();
  const listen = useListenStoreApi();
  const dictation = useDictationStoreApi();
  const on = dailyPromisePass.use();

  useEffect(() => {
    if (!on || !feed || !isTauri()) return;
    // Idle counts from the switch turned on (or the app opened), then from each key or click in Annoto.
    let lastInput = Date.now();
    const touched = () => { lastInput = Date.now(); };
    window.addEventListener('keydown', touched, true);
    window.addEventListener('pointerdown', touched, true);
    let running = false;
    let failures = 0;
    let failedDay = '';

    const tick = async () => {
      const today = todayIso();
      if (failedDay !== today) { failures = 0; failedDay = today; }
      const l = listen.getState();
      const busy = l.status !== 'idle' || l.summarizing !== null || dictation.getState().phase !== 'idle';
      if (running || !passDue({ on: true, lastDay: dailyPassDay(), today, idleMs: Date.now() - lastInput, busy, modelReady: l.summaryModel.state === 'ready' })) return;
      running = true;
      try {
        const st = ws.getState();
        const daily = passNote(st.objects, st.dailyNoteTypeId, today);
        const note = daily ? promiseNote(st.objects, st.objectTypes, daily.id) : null;
        const text = note ? notePromiseText(await st.getDoc(note.id)) : '';
        if (note && text) await feed.getState().proposePromises(note, await findPromises(text, note));
        setDailyPassDay(today);
      } catch (e) {
        // Mostly the model busy (a dictation started): the next idle minute tries again, a few times a day at most.
        console.warn('[annoto] The Daily-note promise pass did not run:', e);
        failures += 1;
        if (failures >= MAX_FAILURES) setDailyPassDay(today);
      } finally {
        running = false;
      }
    };
    const timer = setInterval(() => void tick(), TICK_MS);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', touched, true);
      window.removeEventListener('pointerdown', touched, true);
    };
  }, [on, feed, ws, listen, dictation]);

  return null;
}
