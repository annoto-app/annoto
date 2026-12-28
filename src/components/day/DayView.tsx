import { useMemo, useState, useEffect, type CSSProperties } from 'react';
import { openExternal } from '../../lib/openExternal';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { dayMeetings, meetingsRead, staleLine } from '../../lib/calendar/today';
import { useNow } from '../home/useNow';
import { attachedNotes, noteForOccurrence } from '../../lib/calendar/meetingNotes';
import type { Occurrence } from '../../lib/calendar/types';
import { useViewData } from '../../stores/useViewData';
import { useNav } from '../../stores/NavContext';
import { DocEditor } from '../doc-editor/DocEditor';
import { ConflictBanner } from '../sync/ConflictBanner';
import { createTypeOptions } from '../doc-editor/WikiLinkSuggestion';
import { objectsByDay } from '../../lib/date/calendar';
import { isoWeek, todayIso } from '../../lib/date/day';
import { useFirstWeekday } from '../../lib/date/firstWeekday';
import { weekOf } from '../../lib/review/week';
import { emptyDoc } from '../../lib/editor/content';
import { instantiateTemplate, pickTemplate, shouldApplyTemplate, templateVars } from '../../lib/editor/template';
import type { ProseMirrorJSON } from '../../types/domain';
import type { TaskItem } from '../../lib/tasks/types';
import { CalendarDays } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { DayStrip } from './DayStrip';
import { DueCard } from './DueCard';
import { AlsoToday } from './AlsoToday';
import { TodayAgenda } from './TodayAgenda';
import { Button } from '../ui/Button';
import { DayDone } from './DayDone';
import { LinkedRow } from './LinkedRow';
import { DayHabits } from './DayHabits';
import { TypePicker } from '../sidebar/TypePicker';
import { useMeetingActions } from '../meeting/useMeetingActions';
import { holdLeaving, useLeavingTasks } from '../task-row/useLeavingTasks';
import { useDayLines } from '../tasks/useDayLines';
import { dueOn } from '../../lib/tasks/dueOn';
import { isLate } from '../../lib/tasks/late';
import { isEmptyPrep, type MeetingPrep } from '../../lib/calendar/meetingPrep';
import { rowKey, useAgendaPreps } from '../meeting/useMeetingPrep';

const NO_OCCURRENCES: Occurrence[] = [];
const NO_TASKS: TaskItem[] = [];

/**
 * Daily Note — a calm writing column plus a "day at a glance" rail.
 *
 * Two-column layout inside the reading column:
 *   .day-grid
 *     .day-grid__col   → the note (DocEditor) + a LinkedRow footer of pill chips
 *     .day-grid__rail  → DueCard (any day but today), then TodayAgenda ("Today")
 *
 * What changed vs. the old single-column DayView:
 *   - Today's note has the to-dos of other notes at its top (AlsoToday): those
 *     for today, and at most three overdue ones. Tasks has all that is overdue,
 *     by topic.
 *   - "On this day" + "Mentions" replaced by LinkedRow ("Referenced in this
 *     note"): the note's backlinks as grouped context quotes under the note;
 *     dated objects live in TodayAgenda.
 *   - "Add to this day" removed — dated objects are created from their own
 *     surfaces; every day is editable, and its note is created on the first
 *     real write (and deleted again if it goes back to blank).
 *
 * TodayAgenda currently lists the day's dated objects as All-day rows —
 * times/durations need a `time` property on the event type (see TodayAgenda).
 * Habits come from the day's Daily Note template (DayHabits; lib/habits).
 */
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const utcDay = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function DayView({ target }: { target: { kind: 'day'; date: string } }) {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const saveDaily = useWorkspaceSelector((s) => s.saveDaily);
  const searchObjects = useWorkspaceSelector((s) => s.searchObjects);
  const createObjectTitled = useWorkspaceSelector((s) => s.createObjectTitled);
  const pageTypeId = useWorkspaceSelector((s) => s.pageTypeId);
  const { openTarget } = useNav();
  const promoteTodo = useWorkspaceSelector((s) => s.promoteTodo);
  const [promoteTaskId, setPromoteTaskId] = useState<string | null>(null);

  // Types offered by the `[[` / `@` create rows — Page first, Daily Note dropped.
  const createTypes = useMemo(
    () => createTypeOptions(objectTypes, pageTypeId, dailyNoteTypeId),
    [objectTypes, pageTypeId, dailyNoteTypeId],
  );


  const data = useViewData(target);

  // Listen for 'annoto:promote-todo' emitted by the slash command inside the editor.
  useEffect(() => {
    function handler(e: Event) {
      const taskId = (e as CustomEvent<{ taskId: string }>).detail?.taskId;
      if (taskId) setPromoteTaskId(taskId);
    }
    document.addEventListener('annoto:promote-todo', handler);
    return () => document.removeEventListener('annoto:promote-todo', handler);
  }, []);

  // A day without a note shows a draft — its template for today/future days, else
  // blank. Nothing is created until the first real write (saveDaily), so browsing
  // the calendar never leaves empty notes behind.
  const dailyTemplates = objectTypes.find((t) => t.id === dailyNoteTypeId)?.templates;
  const draftDoc = useMemo(() => {
    const template = shouldApplyTemplate({ hasDoc: false, isDaily: true, title: target.date, today: todayIso() })
      ? pickTemplate(dailyTemplates, target.date)
      : null;
    return template ? instantiateTemplate(template.doc, templateVars(target.date, target.date)) : emptyDoc();
  }, [target.date, dailyTemplates]);
  // Resolve the note from the store, not from `data`: right after a date change
  // `data` still carries the PREVIOUS day's bundle for a render, and mounting the
  // new day's editor on it would copy that note into this day on the next save.
  const note = objects.find((o) => o.typeId === dailyNoteTypeId && o.title === target.date);
  const noteDoc = note
    ? (data.kind === 'day' && data.objectId === note.id ? data.doc : null) // loading → wait
    : draftDoc;
  // The editor only reads `doc` at mount; hold the last one across the brief null
  // while a just-created note's bundle loads, so the first keystroke never remounts it.
  const [lastDoc, setLastDoc] = useState<{ date: string; doc: ProseMirrorJSON } | null>(null);
  if (noteDoc && lastDoc?.doc !== noteDoc) setLastDoc({ date: target.date, doc: noteDoc });
  const editorDoc = noteDoc ?? (lastDoc?.date === target.date ? lastDoc.doc : null);

  const byDay = useMemo(
    () => objectsByDay(objects, objectTypes, dailyNoteTypeId),
    [objects, objectTypes, dailyNoteTypeId],
  );

  // The day's meetings from the person's calendars (calendar spec 2026-10-19 §4.6).
  const calendars = useCalendarSelector((s) => s.calendars);
  const statuses = useCalendarSelector((s) => s.statuses);
  // Ticks each minute: an open note keeps its now-line, past and Next in step with the clock.
  const now = useNow(60_000);
  const calendarDays = useCalendarSelector((s) => s.days);
  const loadCalendarDay = useCalendarSelector((s) => s.loadDay);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  useEffect(() => { void loadCalendarDay(target.date); }, [loadCalendarDay, target.date]);
  const date = target.date;
  const first = useFirstWeekday();
  const { openNotes, join } = useMeetingActions(date);
  const calendar = dayMeetings(calendarDays[date] ?? NO_OCCURRENCES, calendars, date, now);
  const preps = useAgendaPreps(calendar.meetings, date);

  // Today's note only: what other notes have for today, and the few older to-dos it is about.
  const isToday = date === todayIso();
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const datedLines = useWorkspaceSelector((s) => s.datedLines);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const { leaving, tick } = useLeavingTasks((taskId) => void cycleTodo(taskId));
  const held = isToday ? holdLeaving(tasks, leaving) : NO_TASKS;
  const { lines, sendAway } = useDayLines({ today: todayIso(), tasks: held, meetings: isToday ? meetingsRead(calendarDays[date], calendars, statuses, calendar.meetings) : null });

  if (data.kind !== 'day') return null;

  // A note that belongs to a meeting is reached from its meeting, not listed again.
  // Only timed meetings of calendars still listed carry notes; all-day events have no Notes.
  const attached = attachedNotes(calendar.meetings.map((m) => m.occ), date, objects, objectTypes, noteLinks);
  const onDay = (byDay.get(date) ?? []).filter((o) => o.id !== data.objectId && !attached.has(o.id));

  // Standard topbar: page identity only. Day navigation is page-specific, so it
  // lives in the content header beside the title (design: daily-redesign).
  const crumb = (
    <>
      <span className="app-crumb-ic" style={{ '--_s': 'var(--type-red-solid)', '--_b': 'var(--type-red-soft)' } as CSSProperties} aria-hidden="true">
        <CalendarDays />
      </span>
      <span className="app-crumb-cur app-crumb-cur--strong">Daily note</span>
    </>
  );
  const goDay = (iso: string) => openTarget({ kind: 'day', date: iso });
  const week = weekOf(date, first);

  // A project or another Task object for today is in the agenda beside the note.
  const planned = dueOn(held, date, data.objectId ?? '').filter((t) => t.kind === 'todo');
  // A to-do at the top of the note is not listed again under its meeting.
  const listed = new Set([...planned, ...lines.map((l) => l.task)].map((t) => t.taskId));
  const prepOf = (prep: MeetingPrep | undefined): MeetingPrep | undefined => {
    if (!prep || listed.size === 0) return prep;
    const rest = { ...prep, todos: prep.todos.filter((t) => !listed.has(t.taskId)) };
    return isEmptyPrep(rest) ? undefined : rest;
  };

  const openObject = (id: string) => openTarget({ kind: 'object', objectId: id });

  return (
    <ViewShell label="Day" name={`${WEEKDAY.format(utcDay(date))} ${MONTH_DAY.format(utcDay(date))}`} crumb={crumb} doc className="app-view--day">
      <header className="day-head">
        <div className="day-head__l">
          <h1 className="day-head__t">
            {WEEKDAY.format(utcDay(date))}
            <span> {MONTH_DAY.format(utcDay(date))}</span>
          </h1>
          <p className="day-head__meta">
            <button type="button" className="home-textlink" data-tooltip="Open the week's review" aria-description="Open the week's review" onClick={() => openTarget({ kind: 'week', start: week })}>
              Week {isoWeek(week)}
            </button>
          </p>
        </div>
        <nav className="day-head__nav" aria-label="Day navigation">
          <Button variant="secondary" size="sm" className="day-today-btn" onClick={() => goDay(todayIso())}>Today</Button>
          <DayStrip date={date} onSelectDay={goDay} />
        </nav>
      </header>
      <div className="day-grid">
        {/* ── left: the note ─────────────────────────────────────────── */}
        <div className="day-grid__col">
          <section aria-label="Daily note" className="app-blocks">
            {data.objectId && <ConflictBanner objectId={data.objectId} />}
            {isToday && <AlsoToday today={date} planned={planned} dated={datedLines.filter((l) => l.date === date && l.objectId !== data.objectId)} lines={lines} total={held.filter((t) => isLate(t, date)).length} leaving={leaving} onTick={tick} onAway={sendAway} />}
            {editorDoc && (
              <DocEditor
                findable
                key={`${date}:${data.docVersion}`}
                objectId={`day:${date}`}
                doc={editorDoc}
                // The id is bound at mount, so a late flush after navigating still
                // lands on the day this editor was opened for.
                onChange={(id, doc, base) => void saveDaily(id.slice('day:'.length), doc, base)}
                onSearchObjects={(q) => searchObjects(q)}
                onCreateObject={(t, typeId) => createObjectTitled(t, typeId)}
                createTypes={createTypes}
                objectTypes={objectTypes}
                templates={objectTypes.find((t) => t.id === dailyNoteTypeId)?.templates?.templates}
                templateContext={{ title: target.date, date: target.date }}
              />
            )}
          </section>

          {date === todayIso() && <DayDone today={date} now={now} meetingsLeft={calendar.meetings.filter((m) => !m.past).length} />}

          {/* "Referenced in this note" — the note's backlinks as grouped context */}
          <LinkedRow backlinks={data.backlinks} onSelect={openObject} />
        </div>

        {/* ── right: the day at a glance ─────────────────────────────── */}
        <aside className="day-grid__rail" aria-label="Day at a glance">
          {!isToday && <DueCard dayIso={date} dailyObjectId={data.objectId ?? ''} />}
          <TodayAgenda
            onDay={onDay}
            onSelect={openObject}
            calendar={calendar}
            now={date === todayIso() ? now : undefined}
            stale={staleLine(calendars, statuses, now)?.text ?? null}
            noteOf={(occ) => noteForOccurrence(occ, date, objects, objectTypes, noteLinks)}
            onNotes={(occ) => void openNotes(occ)}
            openExternal={openExternal}
            onJoin={(occ) => void join(occ)}
            prepOf={(row) => prepOf(preps[rowKey(row)])}
          />
          <DayHabits dayIso={date} />
        </aside>
      </div>

      {promoteTaskId && (
        <TypePicker
          types={objectTypes.filter((t) => t.id !== dailyNoteTypeId)}
          onPick={(typeId) => {
            // promoteTodo rewrites the host doc and bumps docReplacedVersion, which
            // useViewData folds into the editor remount key once the fresh doc
            // has loaded — no explicit remount() needed.
            void promoteTodo(promoteTaskId, typeId);
            setPromoteTaskId(null);
          }}
          onClose={() => setPromoteTaskId(null)}
        />
      )}
    </ViewShell>
  );
}
