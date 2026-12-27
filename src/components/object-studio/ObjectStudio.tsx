import type { ReactElement } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { TemplatePage } from './TemplatePage';
import { TypeList } from './TypeList';
import { TypePage } from './TypePage';

interface Props {
  /** Open on this type's page… */
  typeId?: string;
  /** …or on this template of it. */
  templateId?: string;
}

/** Settings › Types: the list, a type's page, or a template's. One deleted since falls back to the page above it. */
export function TypesStudio({ typeId, templateId }: Props): ReactElement {
  const type = useWorkspaceSelector((s) => s.objectTypes.find((t) => t.id === typeId));
  const isDaily = useWorkspaceSelector((s) => s.dailyNoteTypeId) === typeId;
  const template = type?.templates?.templates.find((t) => t.id === templateId);
  if (type && template) return <TemplatePage key={template.id} type={type} template={template} isDaily={isDaily} />;
  if (type) return <TypePage key={type.id} type={type} isDaily={isDaily} />;
  return <TypeList />;
}
