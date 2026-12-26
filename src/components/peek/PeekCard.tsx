import type { ReactElement } from 'react';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { dateLabel, todayIso } from '../../lib/date/day';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { objectLabel } from '../../lib/objectLabel';
import { asTypeColor } from '../../lib/typeColor';
import { formatCell, formatText } from '../collection/surfaces/rowLookups';

/** The first properties that say something: the card answers "who is this", it is not the object's page. */
const MAX_PROPS = 3;

/** What a link leads to, at a glance: its type and title, a few properties, and how its text starts. */
export function PeekCard({ object, text }: { object: AnnotoObject; text: string }): ReactElement {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const today = todayIso();
  const type = objectTypes.find((t) => t.id === object.typeId);
  const color = asTypeColor(type?.color);
  const props = (type?.properties ?? [])
    .filter((p) => p.kind !== 'checkbox' && formatText(object, p.id, objectTypes, objects, today) !== '')
    .slice(0, MAX_PROPS);

  return (
    <>
      <p className="peek__type" style={color ? { color: `var(--type-${color}-solid)` } : undefined}>{resolveTypeIcon(type?.icon)} {type?.name ?? 'Object'}</p>
      <p className="peek__title">{objectLabel(object.title)}</p>
      {props.length > 0 && (
        <dl className="peek__props">
          {props.map((p) => (
            <div key={p.id}>
              <dt>{p.name}</dt>
              <dd>{formatCell(object, p.id, objectTypes, objects, today)}</dd>
            </div>
          ))}
        </dl>
      )}
      {text ? <p className="peek__text">{text}</p> : null}
      {!text && props.length === 0 ? <p className="peek__none">Nothing written yet</p> : null}
      <p className="peek__foot">Changed {dateLabel(object.updatedAt.slice(0, 10), today)}</p>
    </>
  );
}
