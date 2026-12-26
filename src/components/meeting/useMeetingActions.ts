import { useRef } from 'react';
import { openExternal } from '../../lib/openExternal';
import { openOrCreateMeetingNote, selfAddresses } from '../../lib/calendar/meetingNotes';
import type { Occurrence } from '../../lib/calendar/types';
import { useCalendarStoreApi } from '../../stores/CalendarContext';
import { useListenSelector, useListenStoreApi } from '../../stores/ListenContext';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';

export interface MeetingActions {
  /** The meeting's note, made when it has none. */
  openNotes(occ: Occurrence): Promise<void>;
  /** Join (meeting recording spec §4.1): the call, the meeting's note, and recording into it. Where recording is not
   *  possible, only the call. */
  join(occ: Occurrence): Promise<void>;
}

/** What the Daily and the Home do with a meeting of `date`. */
export function useMeetingActions(date: string): MeetingActions {
  const ws = useWorkspaceStoreApi();
  const calendar = useCalendarStoreApi();
  const listen = useListenStoreApi();
  const canRecord = useListenSelector((s) => s.supported);
  const { openTarget } = useNav();
  // A ref, not state: a second click in the same tick must see the first one.
  const creating = useRef(false);

  /** The note's id; null when another is being made or it failed (the error shows). */
  const noteOf = async (occ: Occurrence): Promise<string | null> => {
    if (creating.current) return null;
    creating.current = true;
    try {
      const { linkNote, memory, calendars } = calendar.getState();
      return await openOrCreateMeetingNote(ws, { get: () => calendar.getState().noteLinks, link: linkNote }, occ, date, { memory, self: selfAddresses(calendars) });
    } catch (e) {
      ws.setState({ error: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      creating.current = false;
    }
  };

  return {
    openNotes: async (occ) => {
      const id = await noteOf(occ);
      if (id) openTarget({ kind: 'object', objectId: id });
    },
    join: async (occ) => {
      if (occ.videoUrl) openExternal(occ.videoUrl);
      if (!canRecord) return;
      const id = await noteOf(occ);
      if (!id) return;
      await listen.getState().start(id, occ.title, { endsAt: occ.end });
      openTarget({ kind: 'object', objectId: id });
    },
  };
}
