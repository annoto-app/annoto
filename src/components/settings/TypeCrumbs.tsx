import type { ReactElement } from 'react';
import { ChevronRight } from '../../lib/icons/ui';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { ViewTarget } from '../../lib/nav/target';

/** Settings › Types › Project › Client project: each place above the open one leads back to it. */
export function TypeCrumbs({ typeId, templateId }: { typeId: string; templateId?: string }): ReactElement {
  const { openTarget } = useNav();
  const type = useWorkspaceSelector((s) => s.objectTypes.find((t) => t.id === typeId));
  const template = type?.templates?.templates.find((t) => t.id === templateId);
  const above: { label: string; target: ViewTarget }[] = [
    { label: 'Settings', target: { kind: 'settings', section: 'general' } },
    ...(type ? [{ label: 'Types', target: { kind: 'settings', section: 'types' } as const }] : []),
    ...(type && template ? [{ label: type.name, target: { kind: 'settings', section: 'types', typeId } as const }] : []),
  ];
  return (
    <>
      {above.map(({ label, target }) => (
        <span key={label} className="crumb-step">
          <button type="button" className="crumb-link" onClick={() => openTarget(target)}>{label}</button>
          <ChevronRight size={14} className="app-crumb-sep" aria-hidden="true" />
        </span>
      ))}
      <span className="app-crumb-cur">{template?.name ?? type?.name ?? 'Types'}</span>
    </>
  );
}
