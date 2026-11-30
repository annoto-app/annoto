import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { RuleChips, ruleValueLabel } from "./RuleChips";
import { SELF, SELF_TITLE } from "../../../lib/collections/selfFilter";
import type { Rule, PropMeta } from "../../../lib/collections/types";

const reg: Record<string, PropMeta> = {
  status: { id: "status", label: "Status", kind: "label", options: ["Todo", "Done"] },
  rank: { id: "rank", label: "Rank", kind: "number" },
  proj: { id: "proj", label: "Project", kind: "object" },
  name: { id: "name", label: "Name", kind: "text" },
};

const baseRule: Rule = { id: "r", prop: "status", cmp: "is", value: "Todo" };

describe("RuleChips", () => {
  it("renders property / operator / value selects reflecting the rule", () => {
    render(<RuleChips rule={baseRule} entity="object" reg={reg} onChange={() => {}} onRemove={() => {}} />);
    expect(screen.getByLabelText("Property")).toHaveValue("status");
    expect(screen.getByLabelText("Operator")).toHaveValue("is");
    expect(screen.getByLabelText("Value")).toHaveValue("Todo");
  });

  it("changing the operator calls onChange with the new cmp + defaulted value", () => {
    const onChange = vi.fn();
    render(<RuleChips rule={baseRule} entity="object" reg={reg} onChange={onChange} onRemove={() => {}} />);
    fireEvent.change(screen.getByLabelText("Operator"), { target: { value: "is_not" } });
    expect(onChange).toHaveBeenCalledOnce();
    const next = onChange.mock.calls[0][0] as Rule;
    expect(next.cmp).toBe("is_not");
    expect(next.prop).toBe("status");
    expect(next.value).toBe("Todo"); // defaultValue for label = first option
  });

  it("changing the property to Rank calls onChange with prop:rank + number default + number op", () => {
    const onChange = vi.fn();
    render(<RuleChips rule={baseRule} entity="object" reg={reg} onChange={onChange} onRemove={() => {}} />);
    fireEvent.change(screen.getByLabelText("Property"), { target: { value: "rank" } });
    expect(onChange).toHaveBeenCalledOnce();
    const next = onChange.mock.calls[0][0] as Rule;
    expect(next.prop).toBe("rank");
    expect(next.cmp).toBe("eq"); // first op for number
    expect(next.value).toBe(50); // defaultValue for number + eq
    expect(next.id).toBe("r");
  });

  it("does not render a value control when opNeedsValue is false (cmp=empty)", () => {
    render(
      <RuleChips
        rule={{ id: "r", prop: "status", cmp: "empty", value: undefined }}
        entity="object"
        reg={reg}
        onChange={() => {}}
        onRemove={() => {}}
      />
    );
    expect(screen.getByLabelText("Property")).toBeInTheDocument();
    expect(screen.getByLabelText("Operator")).toHaveValue("empty");
    expect(screen.queryByLabelText("Value")).toBeNull();
  });

  it("renders a property picker (no crash) when the rule prop is not in the registry", () => {
    // e.g. after switching source so the rule's prop no longer exists in reg
    const stale: Rule = { id: "r", prop: "gone", cmp: "is", value: "x" };
    render(<RuleChips rule={stale} entity="object" reg={reg} onChange={() => {}} onRemove={() => {}} />);
    expect(screen.getByLabelText("Property")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /remove condition/i })).toBeInTheDocument();
  });

  it("remove button calls onRemove", () => {
    const onRemove = vi.fn();
    render(<RuleChips rule={baseRule} entity="object" reg={reg} onChange={() => {}} onRemove={onRemove} />);
    fireEvent.click(screen.getByRole("button", { name: /remove condition/i }));
    expect(onRemove).toHaveBeenCalledOnce();
  });
});

describe("RuleChips — $self affordance (contextual collections)", () => {
  const objRule: Rule = { id: "r", prop: "proj", cmp: "has", value: "" };
  const textRule: Rule = { id: "r", prop: "name", cmp: "contains", value: "" };

  it("offers 'This object' for an object-kind value when selfEnabled, setting value to $self", () => {
    const onChange = vi.fn();
    render(<RuleChips rule={objRule} entity="object" reg={reg} selfEnabled onChange={onChange} onRemove={() => {}} />);
    fireEvent.click(screen.getByLabelText(/this object/i));
    expect(onChange).toHaveBeenCalledOnce();
    expect((onChange.mock.calls[0][0] as Rule).value).toBe(SELF);
  });

  it("offers 'Its title' for a text-kind value when selfEnabled, setting value to $self.title", () => {
    const onChange = vi.fn();
    render(<RuleChips rule={textRule} entity="object" reg={reg} selfEnabled onChange={onChange} onRemove={() => {}} />);
    fireEvent.click(screen.getByLabelText(/its title/i));
    expect(onChange).toHaveBeenCalledOnce();
    expect((onChange.mock.calls[0][0] as Rule).value).toBe(SELF_TITLE);
  });

  it("does NOT offer a $self option when selfEnabled is absent", () => {
    render(<RuleChips rule={objRule} entity="object" reg={reg} onChange={() => {}} onRemove={() => {}} />);
    expect(screen.queryByLabelText(/this object/i)).toBeNull();
  });

  it("ruleValueLabel renders $self sentinels as friendly labels", () => {
    expect(ruleValueLabel({ ...objRule, value: SELF }, reg)).toBe("This object");
    expect(ruleValueLabel({ ...textRule, value: SELF_TITLE }, reg)).toBe("Its title");
  });
});
