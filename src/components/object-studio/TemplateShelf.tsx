import type { ReactElement } from 'react';
import { useNav } from '../../stores/NavContext';
import type { ObjectTemplate, ObjectType } from '../../types/domain';
import { newId } from '../../lib/db/ids';
import { emptyDoc } from '../../lib/editor/content';
import { addTemplate } from '../../lib/editor/template';
import { Plus } from '../../lib/icons/ui';
import { shortcutLabel } from '../settings/keys';
import { NEW_TEMPLATE_NAME } from './TemplatePage';
import { TemplatePreview } from './TemplatePreview';
import { useTypeEdits } from './useTypeEdits';
import { WEEKDAYS } from './weekdays';

/** When a template is used without being picked. */
const usedOn = (t: ObjectTemplate, defaultId: string | null, isDaily: boolean): string | null => {
  if (isDaily && t.weekday != null) return WEEKDAYS[t.weekday];
  return t.id === defaultId ? 'Default' : null;
};

/** A type's templates as small sheets; one opens on its own page. */
export function TemplateShelf({ type, isDaily }: { type: ObjectType; isDaily: boolean }): ReactElement {
  const { openTarget } = useNav();
  const edits = useTypeEdits(type.id);
  const templates = type.templates?.templates ?? [];
  const open = (templateId: string) => openTarget({ kind: 'settings', section: 'types', typeId: type.id, templateId });

  async function add(): Promise<void> {
    const template: ObjectTemplate = { id: newId(), name: NEW_TEMPLATE_NAME, weekday: null, doc: emptyDoc() };
    await edits.templates((set) => addTemplate(set, template));
    open(template.id);
  }

  return (
    <section className="type-sec" aria-labelledby="type-templates">
      <h3 id="type-templates" className="settings__sub">Templates</h3>
      <p className="type-sec__hint">
        {isDaily
          ? 'A day starts from its weekday’s template, or else from the default. Past days stay blank.'
          : `A new ${type.name} starts from the default. ${shortcutLabel('newObject')} lets you pick another.`}
      </p>
      <ul className="sheets" aria-label="Templates">
        {templates.map((t) => {
          const when = usedOn(t, type.templates?.defaultId ?? null, isDaily);
          return (
            <li key={t.id}>
              <button type="button" className="sheet" aria-label={when ? `${t.name}, ${when}` : t.name} onClick={() => open(t.id)}>
                <TemplatePreview template={t} />
                <span className="sheet__name">{t.name}</span>
                {when ? <span className="sheet__when">{when}</span> : null}
              </button>
            </li>
          );
        })}
        <li>
          <button type="button" className="sheet sheet--new" onClick={() => void add()}>
            <span className="sheet__paper"><Plus size={18} aria-hidden="true" /></span>
            <span className="sheet__name">New template</span>
          </button>
        </li>
      </ul>
    </section>
  );
}
