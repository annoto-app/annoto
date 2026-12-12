import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useNav } from '../../stores/NavContext';
import { openExternal } from '../../lib/openExternal';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useFeedSelector } from '../../stores/FeedContext';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { dayMeetings } from '../../lib/calendar/today';
import { attachedNotes } from '../../lib/calendar/meetingNotes';
import type { Occurrence } from '../../lib/calendar/types';
import { ViewShell } from '../shell/ViewShell';
import { todayIso } from '../../lib/date/day';
import { reviewableWeek, weekStart } from '../../lib/review/week';
import { summaryParts, type SummaryPart } from '../../lib/home/summary';
import { useIsWebBuild } from '../../stores/syncController';
import { todayAgenda } from '../../lib/home/agenda';
import { todayTasks } from '../../lib/home/todayTasks';
import { waitingRows } from '../../lib/home/waiting';
import { promisesDue } from '../../lib/home/promises';
import { findProjectType, projectsInMotion } from '../../lib/home/projects';
import { BriefingHeader } from './BriefingHeader';
import { WaitingSection } from './WaitingSection';
import { OthersSection } from './OthersSection';
import { ProjectsSection } from './ProjectsSection';
import { useNow } from './useNow';
import { useHomeKeys } from './useHomeKeys';

const MINUTE = 60_000;
const NO_OCCURRENCES: Occurrence[] = [];

/** The LifeOS Home (spec 2026-10-18 LifeOS): the day, who is waiting on you, who you wait on, projects in motion. */
export function HomeView() {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const activity = useWorkspaceSelector((s) => s.activity);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const loadActivity = useWorkspaceSelector((s) => s.loadActivity);
  const items = useFeedSelector((s) => s.items);
  const calendars = useCalendarSelector((s) => s.calendars);
  const days = useCalendarSelector((s) => s.days);
  const loadDay = useCalendarSelector((s) => s.loadDay);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  const { openTarget } = useNav();
  const openConnect = () => openTarget({ kind: 'settings', section: 'ai' });
  const root = useRef<HTMLDivElement>(null);
  const openNote = useCallback((objectId: string) => openTarget({ kind: 'object', objectId }), [openTarget]);
  const openers = useMemo(() => ({ openExternal, openNote }), [openNote]);
  useHomeKeys(root, openers);

  // Doc edit times and links decide which projects are moving; fresh each time the Home shows.
  useEffect(() => { void loadActivity(); }, [loadActivity]);

  // Ticks each minute: the window stays mounted while hidden, so the morning must not show yesterday.
  const now = useNow(MINUTE);
  const today = todayIso();
  useEffect(() => { void loadDay(today); }, [loadDay, today]);
  const occurrences = days[today] ?? NO_OCCURRENCES;
  const calendar = dayMeetings(occurrences, calendars, today, now);
  // Meetings are listed in the Daily, not here; the summary counts them, and a note that
  // belongs to a meeting is reached from its meeting in the Daily, not listed as "All day".
  const attached = attachedNotes(calendar.meetings.map((m) => m.occ), today, objects, objectTypes, noteLinks);
  const projectTypeId = findProjectType(objectTypes)?.id ?? null;
  const agenda = todayAgenda(objects, objectTypes, dailyNoteTypeId, today, tasks).filter((e) => !attached.has(e.object.id));
  const next = calendar.meetings.find((m) => m.next);
  const todays = todayTasks(tasks, items, objects, projectTypeId, today);
  const projects = projectsInMotion({ objects, objectTypes, tasks, activity, feed: items, dailyNoteTypeId, today, now });
  const behind = projects.reduce<(typeof projects)[number] | null>((top, p) => (p.overdue > (top?.overdue ?? 0) ? p : top), null);
  const web = useIsWebBuild();
  const promised = promisesDue(items, today, now);
  const parts = summaryParts({
    events: agenda.length,
    meetings: calendar.meetings.length,
    nextAt: next ? next.time.slice(0, 5) : null,
    tasks: todays.length,
    overdue: todays.filter((t) => t.overdue).length,
    people: waitingRows(items, now).length,
    promises: promised.due,
    latePromises: promised.late,
  });
  // Meetings and tasks are listed in today's note; people in Waiting on you, where focus goes to the first row.
  const openPart = (to: SummaryPart['opens']) => {
    if (to === 'day') return openTarget({ kind: 'day', date: today });
    const heading = document.getElementById('home-waiting');
    (heading?.closest('section')?.querySelector<HTMLElement>('.home-person__main') ?? heading)?.focus();
  };
  const reviewWeek = reviewableWeek(today);
  const review = reviewWeek
    ? { text: reviewWeek === weekStart(today) ? 'Review this week' : 'Review last week', onOpen: () => openTarget({ kind: 'week', start: reviewWeek }) }
    : null;
  const behindId = behind?.objectId ?? null;
  const alert = behind ? { text: `${behind.name} ${behind.overdue} overdue`, onOpen: behindId ? () => openTarget({ kind: 'object', objectId: behindId }) : null } : null;

  return (
    <ViewShell label="Home" crumb={<span className="app-crumb-cur">Home</span>} doc>
      <div className="home" ref={root}>
        <BriefingHeader today={today} parts={parts} calendars={!web} alert={alert} review={review} onOpen={openPart} onPlan={() => openTarget({ kind: 'calendar', mode: 'day', date: today })} />
        <WaitingSection openExternal={openExternal} openNote={openNote} onConnect={openConnect} />
        <OthersSection {...openers} />
        <ProjectsSection rows={projects} openExternal={openExternal} />
      </div>
    </ViewShell>
  );
}
