import React from "react";
import { Plus } from "../../../lib/icons/ui";
import { Button } from "../../ui/Button";
import { Segmented } from "../../ui/Segmented";
import { RuleChips } from "./RuleChips";
import { isGroup, patchNode, dropNode, addToGroup } from "../../../lib/collections/treeOps";
import type { Group, Rule, SourceDef, PropMeta } from "../../../lib/collections/types";

/** "Match all of" / "Match any of": AND and OR, in words. */
const MATCH = [
  { value: "and", label: "All" },
  { value: "or", label: "Any" },
] as const;

export interface GroupNodeProps {
  node: Group;
  entity: SourceDef["entity"];
  reg: Record<string, PropMeta>;
  depth: number;
  onTree: (updater: (t: Group) => Group) => void;
  newRule: () => Rule;
  newGroup: () => Group;
  selfEnabled?: boolean;
}

export function GroupNode({
  node,
  entity,
  reg,
  depth,
  onTree,
  newRule,
  newGroup,
  selfEnabled,
}: GroupNodeProps): React.ReactElement {
  const setOp = (op: "and" | "or") =>
    onTree((t) => patchNode(t, node.id, { op }));

  const addRule = () =>
    onTree((t) => addToGroup(t, node.id, newRule()));

  const addGroup = () =>
    onTree((t) => addToGroup(t, node.id, newGroup()));

  return (
    <div className={`qb-group${depth > 0 ? " qb-group--nested" : ""}`}>
      <div className="qb-group__h">
        <span id={`qb-match-${node.id}`}>Match</span>
        <Segmented
          name={`qb-op-${node.id}`}
          aria-labelledby={`qb-match-${node.id}`}
          value={node.op}
          options={MATCH}
          onChange={setOp}
        />
        <span>of these</span>
      </div>

      <div className="qb-rules">
        {node.rules.map((child) => (
          <div className="qb-line" key={child.id}>
            {isGroup(child) ? (
              <GroupNode
                node={child}
                entity={entity}
                reg={reg}
                depth={depth + 1}
                onTree={onTree}
                newRule={newRule}
                newGroup={newGroup}
                selfEnabled={selfEnabled}
              />
            ) : (
              <RuleChips
                rule={child as Rule}
                entity={entity}
                reg={reg}
                selfEnabled={selfEnabled}
                onChange={(r) => onTree((t) => patchNode(t, r.id, r))}
                onRemove={() => onTree((t) => dropNode(t, child.id))}
              />
            )}
          </div>
        ))}
      </div>

      <div className="qb-add">
        <Button variant="ghost" size="sm" leadingIcon={<Plus />} onClick={addRule}>Condition</Button>
        <Button variant="ghost" size="sm" leadingIcon={<Plus />} onClick={addGroup}>Group</Button>
      </div>
    </div>
  );
}
