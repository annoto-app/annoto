import { useState, type ReactElement } from 'react';
import { EyeOff } from 'lucide-react';
import type { MentionSource } from '../../stores/mentionActions';
import type { UnlinkedMention } from '../../lib/editor/mentions';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { X } from '../../lib/icons/ui';

/** Lines shown per note before "more in this note". */
const SHOWN_LINES = 3;

interface Props {
  source: MentionSource;
  /** The note's title as shown, for the buttons' names. */
  label: string;
  busy: boolean;
  onOpen: (id: string) => void;
  onLink: (occurrences: number[]) => void;
  onIgnore: (mention: UnlinkedMention | null) => void;
}

const occurrencesOf = (mentions: UnlinkedMention[]): number[] => mentions.flatMap((m) => m.occurrences);

/** One note that names the object: its row (with Link all and Ignore for the note), then its lines, each with Link
 *  and Ignore at the end, shown on hover and keyboard focus. */
export function MentionSourceGroup({ source, label, busy, onOpen, onLink, onIgnore }: Props): ReactElement {
  const [all, setAll] = useState(false);
  const { sourceObjectId: id, mentions } = source;
  const shown = all ? mentions : mentions.slice(0, SHOWN_LINES);

  return (
    <li className="mention-source">
      <ObjectRefChip
        objectId={id}
        variant="row"
        menu
        onSelect={onOpen}
        actions={<>
          {/* On every note, one mention or more: the rows' dates then line up. */}
          <Button variant="ghost" size="sm" disabled={busy} aria-label={`Link all in ${label}`} onClick={() => onLink(occurrencesOf(mentions))}>
            Link all
          </Button>
          <IconButton size="sm" label="Ignore this note" disabled={busy} onClick={() => onIgnore(null)}><EyeOff /></IconButton>
        </>}
      />
      <ul className="mention-source__lines">
        {shown.map((m) => {
          const lineId = `mention-${id}-${m.occurrences[0]}`;
          return (
            <li key={m.occurrences[0]} className="mention-line">
              <p id={lineId} className="mention-line__text">{m.before}<mark>{m.match}</mark>{m.after}</p>
              <span className="mention-line__acts">
                <Button variant="ghost" size="sm" aria-describedby={lineId} disabled={busy} onClick={() => onLink(m.occurrences)}>Link</Button>
                <IconButton size="sm" label="Ignore" aria-describedby={lineId} disabled={busy} onClick={() => onIgnore(m)}><X /></IconButton>
              </span>
            </li>
          );
        })}
      </ul>
      {mentions.length > SHOWN_LINES && !all && (
        <button type="button" className="mention-source__more" onClick={() => setAll(true)}>
          {mentions.length - SHOWN_LINES} more in this note
        </button>
      )}
    </li>
  );
}
