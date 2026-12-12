import { useMemo, useState, useEffect, useRef, type CSSProperties } from 'react';
import { openExternal } from '../../lib/openExternal';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useCalendarSelector, useCalendarStoreApi } from '../../stores/CalendarContext';
import { useListenSelector, useListenStoreApi } from '../../stores/ListenContext';
import { dayMeetings, staleLine } from '../../lib/calendar/today';
import { useNow } from '../home/useNow';
import { attachedNotes, noteForOccurrence, openOrCreateMeetingNote, selfAddresses } from '../../lib/calendar/meetingNotes';
import type { Occurrence } from '../../lib/calendar/types';
import { useViewData } from '../../stores/useViewData';
import { useNav } from '../../stores/NavContext';
import { DocEditor } from '../doc-editor/DocEditor';
import { ConflictBanner } from '../sync/ConflictBanner';
import { createTypeOptions } from '../doc-editor/WikiLinkSuggestion';
import { objectsByDay } from '../../lib/date/calendar';
import { isoWeek, todayIso } from '../../lib/date/day';
import { weekStart } from '../../lib/review/week';
import { emptyDoc } from '../../lib/editor/content';
import { instantiateTemplate, pickTemplate, shouldApplyTemplate, templateVars } from '../../lib/editor/template';
import type { ProseMirrorJSON } from '../../types/domain';
import { CalendarDays } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { DayStrip } from './DayStrip';
import { OverdueCard } from './OverdueCard';
import { TodayAgenda } from './TodayAgenda';
import { Button } from '../ui/Button';
import { LinkedRow } from './LinkedRow';
import { DayHabits } from './DayHabits';
import { TypePicker } from '../sidebar/TypePicker';
import { rowKey, useAgendaPreps } from '../meeting/useMeetingPrep';

const NO_OCCURRENCES: Occurrence[] = [];

/**
 * Daily Note — a calm writing column plus a "day at a glance" rail.
 *
 * Two-column layout inside the reading column:
 *   .day-grid
 *     .day-grid__col   → the note (DocEditor) + a LinkedRow footer of pill chips
 *     .day-grid__rail  → OverdueCard (overdue, then due), then TodayAgenda ("Today")
 *
 * What changed vs. the old single-column DayView:
 *   - Overdue tasks moved OUT of the flat DailyTasks box into their own
 *     tinted rail card (OverdueCard) so they read as "needs attention".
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
  const calendarStore = useCalendarStoreApi();
  useEffect(() => { void loadCalendarDay(target.date); }, [loadCalendarDay, target.date]);
  const ws = useWorkspaceStoreApi();
  const listen = useListenStoreApi();
  const canRecord = useListenSelector((s) => s.supported);
  // A ref, not state: a second click in the same tick must see the first one.
  const creatingNote = useRef(false);
  const date = target.date;
  const calendar = dayMeetings(calendarDays[date] ?? NO_OCCURRENCES, calendars, date, now);
  const preps = useAgendaPreps(calendar.meetings, date);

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

  const openObject = (id: string) => openTarget({ kind: 'object', objectId: id });
  /** The meeting's note, made when it has none; null when another is being made or it failed (the error shows). */
  const meetingNote = async (occ: Occurrence): Promise<string | null> => {
    if (creatingNote.current) return null;
    creatingNote.current = true;
    try {
      const { linkNote, memory, calendars: cals } = calendarStore.getState();
      return await openOrCreateMeetingNote(ws, { get: () => calendarStore.getState().noteLinks, link: linkNote }, occ, date, { memory, self: selfAddresses(cals) });
    } catch (e) {
      ws.setState({ error: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      creatingNote.current = false;
    }
  };
  const openNotes = async (occ: Occurrence) => {
    const id = await meetingNote(occ);
    if (id) openObject(id);
  };
  /** Join (meeting recording spec §4.1): the call, the meeting's note, and recording into it. */
  const join = async (occ: Occurrence) => {
    if (occ.videoUrl) openExternal(occ.videoUrl);
    const id = await meetingNote(occ);
    if (!id) return;
    await listen.getState().start(id, occ.title, { endsAt: occ.end });
    openObject(id);
  };

  return (
    <ViewShell label="Day" crumb={crumb} doc className="app-view--day">
      <header className="day-head">
        <div className="day-head__l">
          <h1 className="day-head__t">
            {WEEKDAY.format(utcDay(date))}
            <span> {MONTH_DAY.format(utcDay(date))}</span>
          </h1>
          <p className="day-head__meta">
            <button type="button" className="home-textlink" data-tooltip="Open the week's review" aria-description="Open the week's review" onClick={() => openTarget({ kind: 'week', start: weekStart(date) })}>
              Week {isoWeek(date)}
            </button>
            {' · '}
            <button type="button" className="home-textlink" data-tooltip="Put this day's to-dos on its hours, beside your meetings" aria-description="Put this day's to-dos on its hours, beside your meetings" onClick={() => openTarget({ kind: 'calendar', mode: 'day', date })}>
              Plan the day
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

          {/* "Referenced in this note" — the note's backlinks as grouped context */}
          <LinkedRow backlinks={data.backlinks} onSelect={openObject} />
        </div>

        {/* ── right: the day at a glance ─────────────────────────────── */}
        <aside className="day-grid__rail" aria-label="Day at a glance">
          <OverdueCard dayIso={date} dailyObjectId={data.objectId ?? ''} />
          <OverdueCard dayIso={date} dailyObjectId={data.objectId ?? ''} due />
          <TodayAgenda
            onDay={onDay}
            onSelect={openObject}
            calendar={calendar}
            now={date === todayIso() ? now : undefined}
            stale={staleLine(calendars, statuses, now)?.text ?? null}
            noteOf={(occ) => noteForOccurrence(occ, date, objects, objectTypes, noteLinks)}
            onNotes={(occ) => void openNotes(occ)}
            openExternal={openExternal}
            onJoin={canRecord ? (occ) => void join(occ) : undefined}
            prepOf={(row) => preps[rowKey(row)]}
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
