import { useEffect, useRef } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useMeetingActions } from '../../components/meeting/useMeetingActions';
import { useCalendarStoreApi } from '../../stores/CalendarContext';
import { CALENDAR_REFRESH_MS } from '../../stores/useCalendarStore';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import { isoDayOf, todayIso } from '../date/day';
import type { ViewTarget } from '../nav/target';
import { handleLauncherRequest, parseLauncherRequest } from './bridge';
import { daysAhead, upcoming } from './events';
import { hitRows, recentRows } from './hits';

function raise(): void {
  const w = getCurrentWindow();
  void w.unminimize().then(() => w.show()).then(() => w.setFocus())
    .catch((e: unknown) => console.warn('[annoto] the window did not come forward:', e));
}

/** Serve the quick-actions launcher window: it sends `launcher://request` events (JSON
 *  strings) here and gets `launcher://reply` back. No-op outside Tauri. */
export function useLauncherBridge(store: WorkspaceStore, openTarget: (t: ViewTarget) => void): void {
  const calendar = useCalendarStoreApi();
  const actions = useMeetingActions(todayIso());
  // New on every render: read through a ref, so the listener stays on.
  const meeting = useRef(actions);
  useEffect(() => { meeting.current = actions; });

  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    const unlisten = listen<string>('launcher://request', async ({ payload }) => {
      const req = parseLauncherRequest(payload);
      if (!req) return;
      const s = store.getState();
      const reply = await handleLauncherRequest(req, {
        start: async () => {
          const now = new Date();
          await calendar.getState().loadDays(daysAhead(now));
          // A window closed for a while skips its refreshes: this opening shows the cache, the next one what is new.
          void calendar.getState().refreshIfStale(CALENDAR_REFRESH_MS);
          const { days, calendars } = calendar.getState();
          return { events: upcoming(days, calendars, now), recent: recentRows(store.getState(), isoDayOf(now)) };
        },
        search: async (q) => hitRows(await s.searchHits(q), q, store.getState(), todayIso()),
        captureBlock: s.captureBlock,
        saveAttachment: s.saveAttachment,
        open: (target) => {
          raise();
          openTarget(target);
        },
        event: async (act, day, key) => {
          const occ = calendar.getState().days[day]?.find((o) => o.key === key);
          if (!occ) throw new Error('This event is no longer in your calendar');
          // The call takes the screen: Annoto stays behind it, on the meeting's note.
          if (act === 'join') {
            if (await meeting.current.join(occ, day)) return;
            throw new Error('The call is open, but the meeting is not being recorded. Open Annoto to see why');
          }
          raise();
          return meeting.current.openNotes(occ, day);
        },
      });
      await emitTo('launcher', 'launcher://reply', reply);
    });
    return () => { void unlisten.then((f) => f()); };
  }, [store, openTarget, calendar]);
}
