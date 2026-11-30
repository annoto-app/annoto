import React from 'react';
import { isGroup } from '../../../lib/collections/treeOps';
import { opLabel, opNeedsValue } from '../../../lib/collections/ops';
import { ruleValueLabel } from './RuleChips';
import type { Group, Rule, PropMeta } from '../../../lib/collections/types';

export interface ReadChipsProps {
  node: Group;
  reg: Record<string, PropMeta>;
  depth?: number;
}

/** Render a single Rule as a chip span. */
function RuleChip({ rule, reg }: { rule: Rule; reg: Record<string, PropMeta> }): React.ReactElement {
  const needsValue = opNeedsValue(rule.cmp);
  const valLabel = needsValue && reg[rule.prop] ? ruleValueLabel(rule, reg) : null;
  return (
    <span className="qb-read-chip">
      <b>{reg[rule.prop]?.label ?? rule.prop}</b>
      {' '}
      {opLabel(rule.cmp)}
      {valLabel ? <> <i>{valLabel}</i></> : null}
    </span>
  );
}

/** Recursive read-only rendering of a Group tree as a chip sentence. */
export function ReadChips({ node, reg, depth = 0 }: ReadChipsProps): React.ReactElement {
  return (
    <span className="qb-read-grp">
      {depth > 0 && '('}
      {node.rules.map((child, i) => (
        <React.Fragment key={child.id}>
          {i > 0 && <span className="qb-read-andor">{node.op}</span>}
          {isGroup(child) ? (
            <ReadChips node={child} reg={reg} depth={depth + 1} />
          ) : (
            <RuleChip rule={child as Rule} reg={reg} />
          )}
        </React.Fragment>
      ))}
      {depth > 0 && ')'}
    </span>
  );
}
