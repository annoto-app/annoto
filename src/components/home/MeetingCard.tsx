import { useId, useState, type CSSProperties, type ReactElement } from 'react';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { useFeedSelector } from '../../stores/FeedContext';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { noteForOccurrence } from '../../lib/calendar/meetingNotes';
import type { MeetingRow } from '../../lib/calendar/today';
import type { FeedItem } from '../../lib/feed/types';
import { firstNames, isSoon, meetingWhen, openBetween, waitingNames, type MeetingAhead } from '../../lib/home/meetingAhead';
import { asTypeColor } from '../../lib/typeColor';
import { MeetingPrepPanel } from '../meeting/MeetingPrep';
import { useMeetingActions } from '../meeting/useMeetingActions';
import { rowKey, useAgendaPreps } from '../meeting/useMeetingPrep';
import { Button } from '../ui/Button';
import { Collapse } from '../ui/Collapse';

const THEN_CAP = 3;

/** One side of what is open with the meeting's people, in words. */
function Open({ label, items }: { label: string; items: FeedItem[] }): ReactElement | null {
  if (items.length === 0) return null;
  return (
    <div className="mprep__sec">
      <p className="mprep__h">{label}</p>
      <ul className="home-meet__open">
        {items.map((i) => <li key={i.id}><b>{i.who}</b> {i.title}</li>)}
      </ul>
    </div>
  );
}

function thenText(row: MeetingRow): string {
  const [from, to] = row.time.split('–');
  return row.now ? `${row.occ.title} until ${to}` : `${from} ${row.occ.title}`;
}

interface Props {
  ahead: MeetingAhead & { meeting: MeetingRow };
  today: string;
  now: Date;
  /** Opens today's Daily note, which lists every meeting. */
  onOpenDay(): void;
}

/**
 * The meeting to be in or to get ready for: one card, never the day's list (that is the Daily's). Join, Notes and Prep
 * are the Daily's; what is open between the person and the people in it comes from the Home's own rows.
 */
export function MeetingCard({ ahead, today, now, onOpenDay }: Props): ReactElement {
  const { meeting: row, then } = ahead;
  const { occ } = row;
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  const items = useFeedSelector((s) => s.items);
  const { openTarget } = useNav();
  const { join, openNotes } = useMeetingActions(today);
  const prep = useAgendaPreps([row], today)[rowKey(row)];
  const [prepOpen, setPrepOpen] = useState(false);
  const prepId = useId();

  const between = openBetween(items, occ.attendees.map((a) => a.name), now);
  const hasPrep = prep !== undefined || between.asks.length + between.owed.length > 0;
  const hasNote = noteForOccurrence(occ, today, objects, objectTypes, noteLinks) !== null;
  const when = meetingWhen(row, now);
  const soon = isSoon(row, now);
  const facts = [
    row.people,
    between.asks.length ? `${waitingNames(between.asks)} waiting on you` : null,
    between.owed.length ? `you are waiting on ${firstNames(between.owed)}` : null,
    prep?.todos.length ? `${prep.todos.length} open ${prep.todos.length === 1 ? 'to-do' : 'to-dos'}` : null,
  ].filter(Boolean).join(' · ');
  const togglePrep = () => setPrepOpen((o) => !o);

  return (
    <section className="home-meet" data-move="meeting" aria-label={row.now ? 'Meeting now' : 'Next meeting'}>
      <div className="home-meet__card" style={{ '--_s': `var(--type-${asTypeColor(row.color) ?? 'slate'}-solid)` } as CSSProperties}>
        <div className="home-meet__top">
          <p className="home-meet__when"><b>{when.at}</b> {when.note}</p>
          <button
            type="button"
            className="home-meet__title"
            data-home-row=""
            aria-expanded={hasPrep ? prepOpen : undefined}
            aria-controls={hasPrep ? prepId : undefined}
            onClick={() => (hasPrep ? togglePrep() : void openNotes(occ))}
          >
            {occ.title}
          </button>
          <div className="home-meet__acts">
            {hasPrep ? <Button variant="ghost" size="sm" aria-expanded={prepOpen} aria-controls={prepId} onClick={togglePrep}>{prepOpen ? 'Hide prep' : 'Prep'}</Button> : null}
            <Button variant={soon && !occ.videoUrl ? 'primary' : 'secondary'} size="sm" onClick={() => void openNotes(occ)}>{hasNote ? 'Open notes' : 'Notes'}</Button>
            {occ.videoUrl ? <Button variant={soon ? 'primary' : 'secondary'} size="sm" onClick={() => void join(occ)}>Join</Button> : null}
          </div>
        </div>
        {facts ? <p className="home-meet__facts">{facts}</p> : null}
        {hasPrep ? (
          <div id={prepId}>
            <Collapse open={prepOpen}>
              <div className="home-meet__prep">
                <Open label="Waiting on you" items={between.asks} />
                <Open label="Waiting on others" items={between.owed} />
                {prep ? <MeetingPrepPanel prep={prep} onOpen={(objectId) => openTarget({ kind: 'object', objectId })} /> : null}
              </div>
            </Collapse>
          </div>
        ) : null}
      </div>
      {then.length > 0 ? (
        <button type="button" className="home-then" data-tooltip="Open today's note" aria-description="Open today's note" onClick={onOpenDay}>
          {then.some((r) => r.now) ? 'Also' : 'Then'} {then.slice(0, THEN_CAP).map(thenText).join(', ')}{then.length > THEN_CAP ? ` and ${then.length - THEN_CAP} more` : ''}
        </button>
      ) : null}
    </section>
  );
}
