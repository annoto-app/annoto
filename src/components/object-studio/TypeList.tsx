import { useMemo, type ReactElement } from 'react';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { ObjectType } from '../../types/domain';
import { ChevronRight } from '../../lib/icons/ui';
import { SettingRow } from '../settings/SettingRow';
import { NewType } from './NewType';
import { TypeBadge } from './TypeBadge';
import { plural } from './plural';

/** What a type is made of, by name: 'Status, Due, Owner · 2 templates'. */
function summary(t: ObjectType): string {
  const templates = t.templates?.templates.length ?? 0;
  return [
    t.properties.map((p) => p.name).join(', ') || (t.isBuiltin ? 'Built-in' : 'No properties yet'),
    templates > 0 ? plural(templates, 'template') : null,
  ].filter(Boolean).join(' · ');
}

/** Settings › Types: every type as a row that opens its page. */
export function TypeList(): ReactElement {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const objects = useWorkspaceSelector((s) => s.objects);
  const { openTarget } = useNav();
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of objects) m.set(o.typeId, (m.get(o.typeId) ?? 0) + 1);
    return m;
  }, [objects]);
  return (
    <>
      <div className="settings__head">
        <h2 className="settings__title">Types</h2>
        <NewType />
      </div>
      <ul className="setup-list" aria-label="Types">
        {objectTypes.map((t) => (
          <SettingRow key={t.id} lead={<TypeBadge icon={t.icon} color={t.color} />} leadSize="icon" name={t.name} about={summary(t)}
            label={t.name} onClick={() => openTarget({ kind: 'settings', section: 'types', typeId: t.id })}>
            <span className="setup-row__state">{plural(counts.get(t.id) ?? 0, 'object')}</span>
            <ChevronRight size={16} className="setup-row__chev" aria-hidden="true" />
          </SettingRow>
        ))}
      </ul>
    </>
  );
}
