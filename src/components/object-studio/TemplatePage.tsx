import type { ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import { useNav } from '../../stores/NavContext';
import type { ObjectTemplate, ObjectType, TemplateSet } from '../../types/domain';
import { patchTemplate, putTemplateBack, removeTemplate } from '../../lib/editor/templateSet';
import { Check } from '../../lib/icons/ui';
import { DocEditor } from '../doc-editor/DocEditor';
import { showToast } from '../toast/toastStore';
import { Button } from '../ui/Button';
import { MoreMenu } from '../ui/MoreMenu';
import { Select } from '../ui/Select';
import { HabitList } from './HabitList';
import { QuietField } from './QuietField';
import { TemplateDefaults } from './TemplateDefaults';
import { useTypeEdits } from './useTypeEdits';
import { WEEKDAYS } from './weekdays';

/** What a template is called until it is named; its page opens with this selected. */
export const NEW_TEMPLATE_NAME = 'New template';

interface Props { type: ObjectType; template: ObjectTemplate; isDaily: boolean }

/** One template, laid out as the object it makes: title, tags, properties, text. Everything saves as it is changed. */
export function TemplatePage({ type, template, isDaily }: Props): ReactElement {
  const { openTarget } = useNav();
  const edits = useTypeEdits(type.id);
  const change = (patch: Partial<ObjectTemplate>) => void edits.templates((set) => patchTemplate(set, template.id, patch));
  const isDefault = type.templates?.defaultId === template.id;

  function remove(): void {
    openTarget({ kind: 'settings', section: 'types', typeId: type.id });
    // The text is saved as the editor loses the focus, a moment ago: Undo brings back what the store has by then.
    let before: TemplateSet = { templates: [], defaultId: null };
    void edits.templates((set) => {
      before = set;
      return removeTemplate(set, template.id);
    });
    showToast({
      key: 'template-delete',
      text: `Deleted “${template.name}”`,
      action: { label: 'Undo', run: () => void edits.templates((set) => putTemplateBack(set, before, template.id)) },
    });
  }

  return (
    <>
      <header className="tpl-head">
        <h2 className="settings__title tpl-head__name">
          <QuietField label="Template name" value={template.name} autoComplete="off" autoFocus={template.name === NEW_TEMPLATE_NAME}
            onFocus={(e) => { if (template.name === NEW_TEMPLATE_NAME) e.target.select(); }}
            onCommit={(name) => change({ name })} />
        </h2>
        {isDaily ? (
          <Select size="sm" aria-label="Use on" value={template.weekday ?? ''} onChange={(e) => change({ weekday: e.target.value === '' ? null : Number(e.target.value) })}>
            <option value="">Any day</option>
            {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </Select>
        ) : null}
        {isDefault
          ? <span className="tpl-head__default"><Check size={14} aria-hidden="true" />Default</span>
          : <Button variant="secondary" size="sm" onClick={() => void edits.templates((set) => ({ ...set, defaultId: template.id }))}>Set as default</Button>}
        <MoreMenu label="More for this template" items={[{ id: 'delete', label: 'Delete template', icon: <Trash2 />, danger: true, onSelect: remove }]} />
      </header>
      <div className={isDaily ? 'tpl-page tpl-page--day' : 'tpl-page'}>
        {isDaily ? null : (
          <>
            <QuietField className="tpl-page__title" label="Title of new objects" placeholder="The title you type" value={template.title ?? ''} allowEmpty autoComplete="off"
              onCommit={(title) => change({ title: title || undefined })} />
            <TemplateDefaults type={type} template={template} onChange={change} />
          </>
        )}
        <DocEditor
          objectId={`template:${type.id}:${template.id}`}
          doc={template.doc}
          placeholder="Write what every new note should start with…"
          onChange={(_, doc) => change({ doc })}
        />
      </div>
      <p className="type-sec__hint tpl-foot">
        <code>{'{{date}}'}</code>, <code>{'{{time}}'}</code> and <code>{'{{title}}'}</code> fill in when the template is used. Put it in any note with <code>/Template</code>.
      </p>
      {isDaily ? <HabitList type={type} template={template} /> : null}
    </>
  );
}
