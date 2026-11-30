import React from "react";
import { Plus } from "lucide-react";
import { RuleChips } from "./RuleChips";
import { isGroup, patchNode, dropNode, addToGroup } from "../../../lib/collections/treeOps";
import type { Group, Rule, SourceDef, PropMeta } from "../../../lib/collections/types";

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
        Match{" "}
        <span className="qb-conn">
          <button
            type="button"
            className={node.op === "and" ? "on" : ""}
            onClick={() => setOp("and")}
          >
            AND
          </button>
          <button
            type="button"
            className={node.op === "or" ? "on" : ""}
            onClick={() => setOp("or")}
          >
            OR
          </button>
        </span>{" "}
        of:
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
        <button type="button" onClick={addRule}>
          <Plus size={12} aria-hidden="true" />
          Condition
        </button>
        <button type="button" onClick={addGroup}>
          <Plus size={12} aria-hidden="true" />
          Group
        </button>
      </div>
    </div>
  );
}
