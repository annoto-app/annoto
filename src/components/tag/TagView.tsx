import React, { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { useViewData } from '../../stores/useViewData';
import { ViewShell } from '../shell/ViewShell';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { EmptyState } from '../ui/EmptyState';
import { MoreMenu } from '../ui/MoreMenu';
import { asTypeColor } from '../../lib/typeColor';
import { Merge, Pencil } from 'lucide-react';
import { Hash, Trash2 } from '../../lib/icons/ui';
import { QPopButton } from '../collection/QPopButton';
import { ColorSwatches } from '../ui/AppearancePickers';
import { ListSurface } from '../collection/surfaces/ListSurface';
import { buildRowLookups } from '../collection/surfaces/rowLookups';
import { useMoveDate } from '../tasks/useMoveDate';
import { todayIso } from '../../lib/date/day';
import type { ViewDef } from '../../lib/collections/types';
import type { Tag } from '../../types/domain';
import { sameTagName, tagQuery } from '../../lib/tags/suggest';

const TAG_LIST_VIEW: ViewDef = { id: 'tag-list', name: 'List', surface: 'list' };

interface TagViewProps {
  target: { kind: 'tag'; tagId: string };
}

export function TagView({ target }: TagViewProps): React.ReactElement | null {
  const tags = useWorkspaceSelector((s) => s.tags);
  const renameTag = useWorkspaceSelector((s) => s.renameTag);
  const { openTarget } = useNav();
  const setTagColor = useWorkspaceSelector((s) => s.setTagColor);
  const deleteTag = useWorkspaceSelector((s) => s.deleteTag);
  const mergeTags = useWorkspaceSelector((s) => s.mergeTags);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const objects = useWorkspaceSelector((s) => s.objects);
  const lookups = useMemo(() => buildRowLookups(objectTypes, objects), [objectTypes, objects]);
  const { forRow } = useMoveDate();
  const data = useViewData(target);
  const api = useWorkspaceStoreApi();

  const tag = tags.find((t) => t.id === target.tagId) ?? null;
  const [draft, setDraft] = useState(tag?.name ?? '');
  const [merging, setMerging] = useState(false);
  const [mergeTarget, setMergeTarget] = useState('');
  // A rename onto a name another tag already has: merge into that tag, once confirmed.
  const [mergeInto, setMergeInto] = useState<Tag | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-seed the rename/merge form when a different tag is selected
    setDraft(tag?.name ?? '');
    setMerging(false);
    setMergeTarget('');
    setMergeInto(null);
  }, [tag?.id, tag?.name]);

  // Another tab or Back can still lead to a tag deleted since.
  if (!tag) return <ViewShell label="Tag" title="Not found"><EmptyState size="page" icon={<Hash />} title="Tag not found" hint="It may have been deleted." /></ViewShell>;
  if (data.kind !== 'tag') return null;
  const { tagObjects } = data;

  const color = asTypeColor(tag.color);
  const others = tags.filter((t) => t.id !== tag.id);

  function commitRename(close?: () => void) {
    const v = tagQuery(draft);
    const taken = others.find((t) => sameTagName(t.name, v));
    if (v && taken) {
      setDraft(tag?.name ?? '');
      setMergeInto(taken);
      close?.();
    } else if (v && v !== tag?.name) void renameTag(target.tagId, v);
    else setDraft(tag?.name ?? '');
  }

  /** Merges this tag into `targetId` and opens it: this one is gone. */
  async function mergeAndOpen(targetId: string) {
    await mergeTags(target.tagId, targetId);
    if (!api.getState().tags.some((t) => t.id === target.tagId)) openTarget({ kind: 'tag', tagId: targetId });
  }

  const crumb = (
    <span
      className="app-crumb-tag"
      style={
        color
          ? ({
              '--_s': `var(--type-${color}-solid)`,
              '--_b': `var(--type-${color}-soft)`,
            } as CSSProperties)
          : undefined
      }
    >
      <Hash /> {tag.name}
    </span>
  );

  const actions = (
    <>
      <QPopButton iconOnly align="end" label="Edit tag" icon={<Pencil size={15} />} width={248}>
        {(close) => (
          <div className="cv-menu">
            <div className="cv-settings">
              <label className="cv-settings__row">
                <span className="cv-settings__k">Name</span>
                <Input
                  size="sm"
                  aria-label="Tag name"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => commitRename()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRename(close);
                    }
                    if (e.key === 'Escape') setDraft(tag.name);
                  }}
                />
              </label>
              <div className="cv-settings__row cv-settings__row--top">
                <span className="cv-settings__k">Color</span>
                <ColorSwatches value={color ?? ''} onChange={(c) => void setTagColor(tag.id, c || null)} />
              </div>
            </div>
          </div>
        )}
      </QPopButton>
      <MoreMenu
        items={[
          // no merge target exists for a lone tag — omit instead of a silent no-op
          ...(others.length > 0
            ? [{
                id: 'merge',
                label: 'Merge into…',
                icon: <Merge />,
                onSelect: () => setMerging(true),
              }]
            : []),
          {
            id: 'delete',
            label: 'Delete',
            icon: <Trash2 />,
            danger: true,
            onSelect: () => void deleteTag(target.tagId).then(() => openTarget({ kind: 'home' })),
          },
        ]}
      />
    </>
  );

  return (
    <ViewShell label="Tag" crumb={crumb} actions={actions} doc>
      <div className="tag-view">
        <h1 className="app-title">#{tag.name}</h1>
        {mergeInto && (
          <div className="tag-merge-row" role="group" aria-label="Merge tags" onKeyDown={(e) => e.key === 'Escape' && setMergeInto(null)}>
            <p className="tag-merge-row__q">
              #{mergeInto.name} already exists. Merge #{tag.name} into it?{' '}
              {tagObjects.length === 1 ? 'Its 1 object moves there.' : `Its ${tagObjects.length} objects move there.`}
            </p>
            <Button size="sm" autoFocus onClick={() => void mergeAndOpen(mergeInto.id)}>
              Merge
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMergeInto(null)}>
              Cancel
            </Button>
          </div>
        )}
        {merging && others.length > 0 && (
          <div className="tag-merge-row">
            <label>
              Merge into
              <Select
                size="sm"
                value={mergeTarget}
                onChange={(e) => setMergeTarget(e.target.value)}
              >
                <option value="">Choose a tag…</option>
                {others.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </label>
            <Button
              size="sm"
              disabled={!mergeTarget}
              onClick={() => void mergeAndOpen(mergeTarget)}
            >
              Merge
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMerging(false)}>
              Cancel
            </Button>
          </div>
        )}
        {tagObjects.length === 0 ? (
          <EmptyState size="page" icon={<Hash />} title="No objects with this tag" hint="Add it to a note from the tag bar under its title." />
        ) : (
          // Same rows as a collection's List view: type icon, title, due, type chip.
          <ListSurface
            rows={tagObjects}
            view={TAG_LIST_VIEW}
            ctx={{ onNavigate: (row) => openTarget({ kind: 'object', objectId: row.id }), onToggle: (row) => void cycleTodo('obj:' + row.id), moveDate: forRow, editable: true }}
            lookups={lookups}
            today={todayIso()}
          />
        )}
      </div>
    </ViewShell>
  );
}
