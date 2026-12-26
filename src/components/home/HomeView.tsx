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
import { addDays, todayIso } from '../../lib/date/day';
import { reviewableWeek, weekOf } from '../../lib/review/week';
import { summaryParts, type SummaryPart } from '../../lib/home/summary';
import { useIsWebBuild } from '../../stores/syncController';
import { doneToday, isEvening, loggedDone, tomorrowText } from '../../lib/home/dayEnd';
import { meetingAhead } from '../../lib/home/meetingAhead';
import { todayAgenda } from '../../lib/home/agenda';
import { todayTasks } from '../../lib/home/todayTasks';
import { waitingRows } from '../../lib/home/waiting';
import { promisesDue } from '../../lib/home/promises';
import { projectsInMotion } from '../../lib/home/projects';
import { ListMotion } from '../ui/ListMotion';
import { BriefingHeader } from './BriefingHeader';
import { WaitingSection } from './WaitingSection';
import { goToSection } from './goToSection';
import { MeetingCard } from './MeetingCard';
import { TodaySection } from './TodaySection';
import { useTodoActions } from './useTodoActions';
import { OthersSection } from './OthersSection';
import { ProjectsSection } from './ProjectsSection';
import { useNow } from './useNow';
import { useHomeKeys } from './useHomeKeys';

const MINUTE = 60_000;
const NO_OCCURRENCES: Occurrence[] = [];

/** The LifeOS Home (spec 2026-10-18 LifeOS): the day, the meeting to be in, its to-dos, who is waiting on you, who you wait on, projects in motion. */
export function HomeView() {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const activity = useWorkspaceSelector((s) => s.activity);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const loadActivity = useWorkspaceSelector((s) => s.loadActivity);
  const items = useFeedSelector((s) => s.items);
  const closed = useFeedSelector((s) => s.closed);
  const calendars = useCalendarSelector((s) => s.calendars);
  const days = useCalendarSelector((s) => s.days);
  const loadDay = useCalendarSelector((s) => s.loadDay);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  const { openTarget } = useNav();
  const openConnect = () => openTarget({ kind: 'settings', section: 'ai' });
  const root = useRef<HTMLDivElement>(null);
  const openNote = useCallback((objectId: string) => openTarget({ kind: 'object', objectId }), [openTarget]);
  const openers = useMemo(() => ({ openExternal, openNote }), [openNote]);

  // Doc edit times and links decide which projects are moving; fresh each time the Home shows.
  useEffect(() => { void loadActivity(); }, [loadActivity]);

  // Ticks each minute: the window stays mounted while hidden, so the morning must not show yesterday.
  const now = useNow(MINUTE);
  const today = todayIso();
  const todoActions = useTodoActions(today);
  useHomeKeys(root, openers, todoActions);
  const tomorrow = addDays(today, 1);
  useEffect(() => { void loadDay(today); void loadDay(tomorrow); }, [loadDay, today, tomorrow]);
  const occurrences = days[today] ?? NO_OCCURRENCES;
  const calendar = dayMeetings(occurrences, calendars, today, now);
  // The Daily lists the meetings; here, the one to be in or to get ready for, and how many are left. A note that
  // belongs to a meeting is reached from its meeting in the Daily, not listed as "All day".
  const attached = attachedNotes(calendar.meetings.map((m) => m.occ), today, objects, objectTypes, noteLinks);
  const agenda = todayAgenda(objects, objectTypes, dailyNoteTypeId, today, tasks).filter((e) => !attached.has(e.object.id));
  const next = calendar.meetings.find((m) => m.next);
  const ahead = meetingAhead(calendar.meetings, now);
  const evening = isEvening(now, ahead.left);
  // What was ticked is logged as it happens (App.tsx), so a new read of the to-dos is when to look again.
  const done = useMemo(() => doneToday(tasks, loggedDone(today), closed, today), [tasks, closed, today]);
  const tomorrows = evening
    ? tomorrowText(dayMeetings(days[tomorrow] ?? NO_OCCURRENCES, calendars, tomorrow, now).meetings, tasks.filter((t) => t.date === tomorrow && t.state !== 'done').length)
    : null;
  const met = ahead.left < calendar.meetings.length;
  const todays = todayTasks(tasks, items, today, now);
  const projects = projectsInMotion({ objects, objectTypes, tasks, activity, feed: items, dailyNoteTypeId, today, now });
  const behind = projects.reduce<(typeof projects)[number] | null>((top, p) => (p.overdue > (top?.overdue ?? 0) ? p : top), null);
  const web = useIsWebBuild();
  const promised = promisesDue(items, today, now);
  const parts = summaryParts({
    events: agenda.length,
    meetings: ahead.left,
    met,
    nextAt: next ? next.time.slice(0, 5) : null,
    tasks: todays.length,
    overdue: todays.filter((t) => t.overdue).length,
    people: waitingRows(items, now).length,
    promises: promised.due,
    latePromises: promised.late,
  });
  // Meetings are listed in today's note; to-dos and people here, where focus goes to the section's first row.
  const openPart = (to: SummaryPart['opens']) => {
    if (to === 'day') return openTarget({ kind: 'day', date: today });
    goToSection(to);
  };
  const reviewWeek = reviewableWeek(today);
  const review = reviewWeek
    ? { text: reviewWeek === weekOf(today, 1) ? 'Review this week' : 'Review last week', onOpen: () => openTarget({ kind: 'week', start: reviewWeek }) }
    : null;
  const behindId = behind?.objectId ?? null;
  const alert = behind ? { text: `${behind.name} ${behind.overdue} overdue`, onOpen: behindId ? () => openTarget({ kind: 'object', objectId: behindId }) : null } : null;

  return (
    <ViewShell label="Home" crumb={<span className="app-crumb-cur">Home</span>} doc>
      <div className="home" ref={root}>
        {/* The sentence at the top can take one line more or less: what is under it follows. */}
        <ListMotion order={[...parts.map((p) => p.text), alert?.text].join()} />
        <BriefingHeader today={today} parts={parts} calendars={!web} met={met} alert={alert} review={review} onOpen={openPart} />
        {ahead.meeting ? <MeetingCard key={ahead.meeting.occ.key} ahead={{ ...ahead, meeting: ahead.meeting }} today={today} now={now} onOpenDay={() => openPart('day')} /> : null}
        <TodaySection rows={todays} today={today} now={now} actions={todoActions} open={openers}
          done={done} evening={evening} tomorrow={tomorrows} onOpenTomorrow={() => openTarget({ kind: 'day', date: tomorrow })} />
        <WaitingSection openExternal={openExternal} openNote={openNote} onConnect={openConnect} />
        <OthersSection {...openers} />
        <ProjectsSection rows={projects} openExternal={openExternal} />
      </div>
    </ViewShell>
  );
}
