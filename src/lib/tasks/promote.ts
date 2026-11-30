import type { ObjectType } from '../../types/domain';
import type { DocTodo } from '../editor/doc';
import { findStatusLabelDef, labelChoiceForState } from './statusLabel';

/**
 * Properties to stamp on the object created by promoting a doc todo (issue #80,
 * extracted from `promoteTodo`). Carries the todo's state onto the target type's
 * first checkbox def — else its status-label def — and the todo's date onto the
 * first date def. Spec §4: state is never silently dropped when a status source
 * exists on the target type.
 */
export function buildCarriedProperties(
  todo: Pick<DocTodo, 'state' | 'date'>,
  toType: Pick<ObjectType, 'properties'>,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const checkboxDef = toType.properties.find((d) => d.kind === 'checkbox');
  if (checkboxDef) {
    properties[checkboxDef.id] = todo.state;
  } else {
    const statusDef = findStatusLabelDef(toType.properties);
    if (statusDef) {
      // done → Done; doing → Doing when the def has that choice, else the open
      // choice (not done ⇒ stays open); open → Todo/Open.
      const choice =
        labelChoiceForState(statusDef, todo.state) ??
        (todo.state === 'doing' ? labelChoiceForState(statusDef, 'open') : null);
      if (choice !== null) properties[statusDef.id] = choice;
    }
  }
  const dateDef = toType.properties.find((d) => d.kind === 'date');
  if (dateDef && todo.date) {
    properties[dateDef.id] = todo.date;
  }
  return properties;
}
