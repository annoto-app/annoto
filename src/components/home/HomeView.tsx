import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useNav } from '../../stores/NavContext';
import { openExternal } from '../../lib/openExternal';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useFeedSelector } from '../../stores/FeedContext';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { dayMeetings, meetingsRead } from '../../lib/calendar/today';
import type { Occurrence } from '../../lib/calendar/types';
import { ViewShell } from '../shell/ViewShell';
import { todayIso } from '../../lib/date/day';
import { reviewableWeek, weekOf } from '../../lib/review/week';
import { meetingAhead } from '../../lib/home/meetingAhead';
import { projectsInMotion } from '../../lib/home/projects';
import { BriefingHeader } from './BriefingHeader';
import { WaitingSection } from './WaitingSection';
import { MeetingCard } from './MeetingCard';
import { OthersSection } from './OthersSection';
import { OverdueSection } from './OverdueSection';
import { ProjectsSection } from './ProjectsSection';
import { useNow } from './useNow';
import { useHomeKeys } from './useHomeKeys';

const MINUTE = 60_000;
const NO_OCCURRENCES: Occurrence[] = [];

/** The LifeOS Home (spec 2026-10-18 LifeOS): the meeting to be in, what is overdue, who is waiting on you, projects in motion,
 *  who you wait on. A few rows of each, so all of it is in sight. The to-dos of today are the Daily note's and the Tasks page's. */
export function HomeView() {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const activity = useWorkspaceSelector((s) => s.activity);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const loadActivity = useWorkspaceSelector((s) => s.loadActivity);
  const items = useFeedSelector((s) => s.items);
  const accounts = useFeedSelector((s) => s.accounts);
  const calendars = useCalendarSelector((s) => s.calendars);
  const statuses = useCalendarSelector((s) => s.statuses);
  const days = useCalendarSelector((s) => s.days);
  const loadDay = useCalendarSelector((s) => s.loadDay);
  const { openTarget } = useNav();
  const openConnect = () => openTarget({ kind: 'settings', section: 'home' });
  const root = useRef<HTMLDivElement>(null);
  const openNote = useCallback((objectId: string) => openTarget({ kind: 'object', objectId }), [openTarget]);
  const openers = useMemo(() => ({ openExternal, openNote }), [openNote]);

  // Doc edit times and links decide which projects are moving; fresh each time the Home shows.
  useEffect(() => { void loadActivity(); }, [loadActivity]);

  // Ticks each minute: the window stays mounted while hidden, so the morning must not show yesterday.
  const now = useNow(MINUTE);
  const today = todayIso();
  useHomeKeys(root, openers);
  useEffect(() => { void loadDay(today); }, [loadDay, today]);
  const occurrences = days[today] ?? NO_OCCURRENCES;
  const calendar = dayMeetings(occurrences, calendars, today, now);
  // The Daily lists the meetings; here, the one to be in or to get ready for.
  const ahead = meetingAhead(calendar.meetings, now);
  const projects = projectsInMotion({ objects, objectTypes, tasks, activity, feed: items, accounts, dailyNoteTypeId, today, now });
  const reviewWeek = reviewableWeek(today);
  const review = reviewWeek
    ? { text: reviewWeek === weekOf(today, 1) ? 'Review this week' : 'Review last week', onOpen: () => openTarget({ kind: 'week', start: reviewWeek }) }
    : null;

  return (
    <ViewShell label="Home" crumb={<span className="app-crumb-cur">Home</span>} doc>
      <div className="home" ref={root}>
        <BriefingHeader today={today} review={review} />
        {ahead.meeting ? <MeetingCard key={ahead.meeting.occ.key} ahead={{ ...ahead, meeting: ahead.meeting }} today={today} now={now} onOpenDay={() => openTarget({ kind: 'day', date: today })} /> : null}
        <OverdueSection today={today} meetings={meetingsRead(days[today], calendars, statuses, calendar.meetings)} />
        <WaitingSection openExternal={openExternal} openNote={openNote} onConnect={openConnect} />
        <ProjectsSection rows={projects} openExternal={openExternal} />
        <OthersSection {...openers} />
      </div>
    </ViewShell>
  );
}
