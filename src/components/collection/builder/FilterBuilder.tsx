import React from 'react';
import { propRegistry, defaultRule } from '../../../lib/collections/registry';
import { freshId } from '../../../lib/collections/treeOps';
import { ScopeBar } from './ScopeBar';
import { GroupNode } from './GroupNode';
import type { SourceDef, Group, Rule } from '../../../lib/collections/types';
import type { ObjectType } from '../../../types/domain';

export interface FilterBuilderProps {
  source: SourceDef;
  filter: Group;
  objectTypes: ObjectType[];
  onSource: (s: SourceDef) => void;
  onFilter: (updater: (t: Group) => Group) => void;
  /** Contextual (owner-scoped) builder — expose $self ("This object") rule values. */
  selfEnabled?: boolean;
}

export function FilterBuilder({
  source,
  filter,
  objectTypes,
  onSource,
  onFilter,
  selfEnabled,
}: FilterBuilderProps): React.ReactElement {
  const reg = propRegistry(source, objectTypes);
  const typeList = objectTypes.map((t) => ({ id: t.id, name: t.name }));

  const newRule = (): Rule => ({ ...defaultRule(source, objectTypes), id: freshId() });

  const newGroup = (): Group => ({
    id: freshId(),
    op: 'or',
    rules: [{ ...defaultRule(source, objectTypes), id: freshId() }],
  });

  return (
    <div className="qb">
      <ScopeBar source={source} types={typeList} onChange={onSource} />
      <GroupNode
        node={filter}
        entity={source.entity}
        reg={reg}
        depth={0}
        onTree={onFilter}
        newRule={newRule}
        newGroup={newGroup}
        selfEnabled={selfEnabled}
      />
    </div>
  );
}
