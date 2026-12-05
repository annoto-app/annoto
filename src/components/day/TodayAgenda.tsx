import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { useId, useState, type CSSProperties, type ReactElement } from 'react';
import { objectLabel } from '../../lib/objectLabel';
import type { Occurrence } from '../../lib/calendar/types';
import type { AllDayChip, MeetingRow } from '../../lib/calendar/today';
import type { MeetingPrep } from '../../lib/calendar/meetingPrep';
import { MeetingPrepPanel } from '../meeting/MeetingPrep';

interface Props {
  /** Objects dated to this day (from objectsByDay), minus the daily note itself. */
  onDay: AnnotoObject[];
  onSelect: (id: string) => void;
  /** The day's meetings and all-day events from the person's calendars (calendar spec 2026-10-19 §4.6). */
  calendar?: { allDay: AllDayChip[]; meetings: MeetingRow[] };
  /** Draw the now-line at this time: only the note of today. */
  now?: Date;
  /** "<Name> calendar couldn't update · showing 2 h ago", or null. */
  stale?: string | null;
  noteOf?: (occ: Occurrence) => string | null;
  onNotes?: (occ: Occurrence) => void;
  openExternal?: (url: string) => void;
  /** Join that also records into the meeting's note; without it Join only opens the call. */
  onJoin?: (occ: Occurrence) => void;
  /** What there is from before with a meeting's people; undefined when nothing (the row stays quiet). */
  prepOf?: (row: MeetingRow) => MeetingPrep | undefined;
}

const NONE = { allDay: [], meetings: [] };
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** '15m', '1h', '1h 30m'. */
function length(occ: Occurrence): string {
  const min = Math.max(0, Math.round((Date.parse(occ.end) - Date.parse(occ.start)) / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

const hue = (color: string | null | undefined): CSSProperties => {
  const c = asTypeColor(color) ?? 'slate';
  return { '--_s': `var(--type-${c}-solid)`, '--_b': `var(--type-${c}-soft)` } as CSSProperties;
};

interface MeetingProps {
  row: MeetingRow;
  hasNote: boolean;
  onNotes?: () => void;
  openExternal?: (url: string) => void;
  onJoin?: (occ: Occurrence) => void;
  prep?: MeetingPrep;
  onOpen: (id: string) => void;
}

function Meeting({ row, hasNote, onNotes, openExternal, onJoin, prep, onOpen }: MeetingProps): ReactElement {
  const { occ } = row;
  // The next meeting's prep starts open: it is the one to get ready for.
  const [prepOpen, setPrepOpen] = useState(row.next);
  const prepId = useId();
  return (
    <div className={row.past ? 'app-ag is-past' : 'app-ag'}>
      <span className="app-ag__time">{hhmm(new Date(occ.start))}</span>
      <div className="app-ag__ev app-ag__ev--meeting" style={hue(row.color)}>
        <span className="app-ag__top">
          <span className="app-ag__name">{occ.title}</span>
          {row.next ? <span className="app-ag__next">Next</span> : null}
          <span className="app-ag__dur">{length(occ)}</span>
        </span>
        {row.people ? <span className="app-ag__meta">{row.people}</span> : null}
        <span className="app-ag__acts">
          {occ.videoUrl && openExternal ? <button type="button" className="app-ag__act" onClick={() => (onJoin ? onJoin(occ) : openExternal(occ.videoUrl!))}>Join</button> : null}
          {onNotes ? <button type="button" className="app-ag__act" onClick={onNotes}>{hasNote ? 'Open notes' : 'Notes'}</button> : null}
          {prep ? (
            <button type="button" className="app-ag__act" aria-expanded={prepOpen} aria-controls={prepId} onClick={() => setPrepOpen((o) => !o)}>{prepOpen ? 'Hide prep' : 'Prep'}</button>
          ) : null}
        </span>
        {prep && prepOpen ? <MeetingPrepPanel prep={prep} onOpen={onOpen} id={prepId} /> : null}
      </div>
    </div>
  );
}

/**
 * "Today" — the day's meetings, all-day events and dated objects as a calendar-style list,
 * with the past dimmed, the next one marked and a now-line on today's note.
 *
 * Renders nothing when the day has none of them.
 */
export function TodayAgenda({ onDay, onSelect, calendar = NONE, now, stale, noteOf, onNotes, openExternal, onJoin, prepOf }: Props): ReactElement | null {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  if (onDay.length === 0 && calendar.allDay.length === 0 && calendar.meetings.length === 0) return null;

  const rows = calendar.meetings;
  const firstAhead = rows.findIndex((r) => !r.past && !r.now);
  const at = firstAhead === -1 ? rows.length : firstAhead;
  const meeting = (r: MeetingRow) => (
    <Meeting key={`${r.occ.calendarId}:${r.occ.key}`} row={r} hasNote={noteOf?.(r.occ) != null} onNotes={onNotes ? () => onNotes(r.occ) : undefined} openExternal={openExternal} onJoin={onJoin} prep={prepOf?.(r)} onOpen={onSelect} />
  );

  return (
    <section className="day-railsec" aria-label="Today">
      <div className="day-railsec__h"><span className="day-railsec__lbl">Today</span></div>
      {stale ? <p className="day-agenda__stale">{stale}</p> : null}
      <div className="day-agenda">
        {calendar.allDay.map(({ occ, color }) => (
          <div className="app-ag" key={`${occ.calendarId}:${occ.key}`}>
            <span className="app-ag__time allday">All-day</span>
            <div className="app-ag__ev app-ag__ev--meeting" style={hue(color)}>
              <span className="app-ag__top"><span className="app-ag__name">{occ.title}</span></span>
            </div>
          </div>
        ))}
        {onDay.map((o) => {
          const type = objectTypes.find((t) => t.id === o.typeId);
          return (
            <div className="app-ag" key={o.id}>
              <span className="app-ag__time allday">All-day</span>
              <button className="app-ag__ev" style={hue(type?.color)} onClick={() => onSelect(o.id)}>
                <span className="app-ag__top">
                  <span className="app-ag__name">{objectLabel(o.title)}</span>
                </span>
                <span className="app-ag__meta">
                  <span className="app-ag__icon" aria-hidden="true">{resolveTypeIcon(type?.icon)}</span>
                  {type?.name ?? 'Object'}
                </span>
              </button>
            </div>
          );
        })}
        {rows.slice(0, at).map(meeting)}
        {now && rows.length > 0 ? (
          <div className="app-ag app-ag--now">
            <span className="app-ag__time">{hhmm(now)}</span>
            <span className="app-ag__nowbar" aria-hidden="true" />
          </div>
        ) : null}
        {rows.slice(at).map(meeting)}
      </div>
    </section>
  );
}
