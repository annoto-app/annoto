import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import type { AnnotoObject } from '../../types/domain';
import { getValue } from '../../lib/types/propertyValues';
import { PropertyValueRow } from './PropertyValueRow';
import { useMeetingPeople } from './useMeetingPeople';

interface Props {
  object: AnnotoObject;
}

export function PropertyPanel({ object }: Props) {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const objects = useWorkspaceSelector((s) => s.objects);
  const setPropertyValue = useWorkspaceSelector((s) => s.setPropertyValue);
  const updateType = useWorkspaceSelector((s) => s.updateType);
  const createObjectTitled = useWorkspaceSelector((s) => s.createObjectTitled);
  const trash = useWorkspaceSelector((s) => s.trash);
  const restoreObject = useWorkspaceSelector((s) => s.restoreObject);
  const { openTarget } = useNav();
  const meetingPeople = useMeetingPeople(object);

  const type = objectTypes.find((t) => t.id === object.typeId) ?? null;
  if (!type || type.properties.length === 0) return null;

  return (
    <section aria-label="Properties" className="property-panel">
      {type.properties.map((def) => (
        <PropertyValueRow
          key={def.id}
          def={def}
          value={getValue(object.properties, def.id)}
          onSetValue={(defId, value) => void setPropertyValue(object.id, defId, value)}
          objects={objects}
          objectTypes={objectTypes}
          onCreateObject={createObjectTitled}
          onAddChoice={(defId, choice) => void updateType(type.id, {
            properties: type.properties.map((p) => (p.id === defId ? { ...p, choices: [...(p.choices ?? []), choice] } : p)),
          })}
          onNavigate={(id) => openTarget({ kind: 'object', objectId: id })}
          extra={meetingPeople?.defId === def.id ? meetingPeople.extra : undefined}
          onRemove={meetingPeople?.defId === def.id ? meetingPeople.onRemove : undefined}
          trash={trash}
          onRestore={(id) => void restoreObject(id)}
        />
      ))}
    </section>
  );
}
