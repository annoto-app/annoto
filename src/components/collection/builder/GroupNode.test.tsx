import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { GroupNode } from "./GroupNode";
import type { Group, Rule, PropMeta } from "../../../lib/collections/types";

const reg: Record<string, PropMeta> = {
  status: { id: "status", label: "Status", kind: "label", options: ["Todo", "Done"] },
  rank: { id: "rank", label: "Rank", kind: "number" },
};

const ruleA: Rule = { id: "rA", prop: "status", cmp: "is", value: "Todo" };
const ruleB: Rule = { id: "rB", prop: "rank", cmp: "eq", value: 50 };

const baseNode: Group = { id: "g", op: "and", rules: [ruleA, ruleB] };

const newRule = (): Rule => ({ id: "rN", prop: "status", cmp: "is", value: "Todo" });
const newGroup = (): Group => ({ id: "gN", op: "or", rules: [{ id: "rG", prop: "rank", cmp: "eq", value: 10 }] });

describe("GroupNode", () => {
  it("renders two RuleChips (one per rule)", () => {
    render(
      <GroupNode
        node={baseNode}
        entity="object"
        reg={reg}
        depth={0}
        onTree={() => {}}
        newRule={newRule}
        newGroup={newGroup}
      />
    );
    // Each RuleChips renders a property select — Status and Rank
    const props = screen.getAllByLabelText("Property");
    expect(props).toHaveLength(2);
    expect(props[0]).toHaveValue("status");
    expect(props[1]).toHaveValue("rank");
  });

  it("clicking OR connector calls onTree; applying the updater sets op=or (immutable)", () => {
    const onTree = vi.fn();
    render(
      <GroupNode
        node={baseNode}
        entity="object"
        reg={reg}
        depth={0}
        onTree={onTree}
        newRule={newRule}
        newGroup={newGroup}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /^or$/i }));
    expect(onTree).toHaveBeenCalledOnce();

    const updater = onTree.mock.calls[0][0] as (t: Group) => Group;
    const frozen = Object.freeze({ ...baseNode });
    const result = updater(frozen as Group);
    // New tree returned
    expect(result.op).toBe("or");
    // Original node unchanged
    expect(baseNode.op).toBe("and");
  });

  it("clicking AND connector when already and is a no-op (op stays and)", () => {
    const onTree = vi.fn();
    render(
      <GroupNode
        node={baseNode}
        entity="object"
        reg={reg}
        depth={0}
        onTree={onTree}
        newRule={newRule}
        newGroup={newGroup}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /^and$/i }));
    expect(onTree).toHaveBeenCalledOnce();
    const updater = onTree.mock.calls[0][0] as (t: Group) => Group;
    const result = updater(baseNode);
    expect(result.op).toBe("and");
  });

  it("'+ Condition' calls onTree; applying the updater adds a third rule", () => {
    const onTree = vi.fn();
    render(
      <GroupNode
        node={baseNode}
        entity="object"
        reg={reg}
        depth={0}
        onTree={onTree}
        newRule={newRule}
        newGroup={newGroup}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /^condition$/i }));
    expect(onTree).toHaveBeenCalledOnce();
    const updater = onTree.mock.calls[0][0] as (t: Group) => Group;
    const result = updater(baseNode);
    expect(result.rules).toHaveLength(3);
    expect(result.rules[2]).toMatchObject({ id: "rN" });
  });

  it("removing a rule calls onTree; applying the updater drops it", () => {
    const onTree = vi.fn();
    render(
      <GroupNode
        node={baseNode}
        entity="object"
        reg={reg}
        depth={0}
        onTree={onTree}
        newRule={newRule}
        newGroup={newGroup}
      />
    );
    // RuleChips renders "Remove condition" button for each rule
    const removeBtns = screen.getAllByRole("button", { name: /remove condition/i });
    expect(removeBtns).toHaveLength(2);
    fireEvent.click(removeBtns[0]); // remove ruleA
    expect(onTree).toHaveBeenCalledOnce();
    const updater = onTree.mock.calls[0][0] as (t: Group) => Group;
    const result = updater(baseNode);
    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]).toMatchObject({ id: "rB" });
  });

  it("a nested group child renders a .qb-group--nested element", () => {
    const nodeWithNestedGroup: Group = {
      id: "g",
      op: "and",
      rules: [ruleA, { id: "gC", op: "or", rules: [ruleB] }],
    };
    const { container } = render(
      <GroupNode
        node={nodeWithNestedGroup}
        entity="object"
        reg={reg}
        depth={0}
        onTree={() => {}}
        newRule={newRule}
        newGroup={newGroup}
      />
    );
    expect(container.querySelector(".qb-group--nested")).not.toBeNull();
  });

  it("'+ Group' calls onTree; applying the updater adds a nested group", () => {
    const onTree = vi.fn();
    render(
      <GroupNode
        node={baseNode}
        entity="object"
        reg={reg}
        depth={0}
        onTree={onTree}
        newRule={newRule}
        newGroup={newGroup}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /^group$/i }));
    expect(onTree).toHaveBeenCalledOnce();
    const updater = onTree.mock.calls[0][0] as (t: Group) => Group;
    const result = updater(baseNode);
    expect(result.rules).toHaveLength(3);
    const added = result.rules[2] as Group;
    expect(added.op).toBe("or");
    expect(Array.isArray(added.rules)).toBe(true);
  });
});
