import React from "react";
import { X } from "lucide-react";
import { opsForKind, opNeedsValue, opLabel } from "../../../lib/collections/ops";
import { defaultValue } from "../../../lib/collections/registry";
import { SELF, SELF_TITLE, isSelfValue } from "../../../lib/collections/selfFilter";
import type { Rule, PropMeta, SourceDef } from "../../../lib/collections/types";

export interface RuleChipsProps {
  rule: Rule;
  entity: SourceDef["entity"];
  reg: Record<string, PropMeta>;
  /** When in a contextual (owner-scoped) collection, expose "This object"/"Its title" ($self) values. */
  selfEnabled?: boolean;
  onChange: (next: Rule) => void;
  onRemove: () => void;
}

/**
 * The $self sentinel that fits a single-value rule of this prop, or undefined.
 * object/relation → the host object's id ($self); text → the host title ($self.title).
 * Multi-value ops (any/none) take arrays, so $self doesn't apply there.
 */
function selfValueFor(kind: PropMeta["kind"], cmp: Rule["cmp"]): string | undefined {
  if (kind === "text") return SELF_TITLE;
  if (kind === "object") return SELF;
  if (kind === "relation" && (cmp === "is" || cmp === "is_not")) return SELF;
  return undefined;
}

/** Display label for the value chip — exported for ReadChips reuse (T5). */
export function ruleValueLabel(rule: Rule, reg: Record<string, PropMeta>): string {
  const meta = reg[rule.prop];
  const v = rule.value;
  if (isSelfValue(v)) return v === SELF_TITLE ? "Its title" : "This object";
  if (v == null || v === undefined) return "…";

  if (rule.cmp === "between") {
    const arr = v as [number, number];
    return `${arr[0]}–${arr[1]}`;
  }
  const labelFor = (x: string) => meta.optionLabels?.[x] ?? x;
  if (rule.cmp === "any" || rule.cmp === "none") {
    const arr = v as string[];
    return arr.length ? arr.map(labelFor).join(", ") : "…";
  }
  if (meta.kind === "date") return String(v);
  if (meta.kind === "number") return String(v);
  if (typeof v === "boolean") return v ? "checked" : "unchecked";
  if (typeof v === "string" && (meta.kind === "text")) return `"${v}"`;
  return labelFor(String(v));
}

function defForProp(rule: Rule, prop: string, reg: Record<string, PropMeta>): Rule {
  const meta = reg[prop];
  const ops = opsForKind(meta.kind);
  const cmp = ops[0].op;
  const value = defaultValue(meta, cmp);
  return { id: rule.id, prop, cmp, value };
}

/**
 * One filter condition rendered as native selects + inputs (kit `.q-rule`).
 * No nested popovers — the prop/operator/value controls are native `<select>`s
 * and inputs so the row works inside the Filter popover without clipping.
 */
export function RuleChips({ rule, entity: _entity, reg, selfEnabled, onChange, onRemove }: RuleChipsProps): React.ReactElement {
  const meta = reg[rule.prop];
  const setProp = (prop: string) => onChange(defForProp(rule, prop, reg));

  // The rule's property may no longer exist for the current source/scope (e.g. after
  // switching to a type that lacks it). Render a property picker instead of crashing.
  if (!meta) {
    return (
      <div className="q-rule">
        <select className="q-select" aria-label="Property" value="" onChange={(e) => setProp(e.target.value)}>
          <option value="" disabled>Select a property…</option>
          {Object.keys(reg).map((k) => (
            <option key={k} value={k}>{reg[k].label}</option>
          ))}
        </select>
        <button className="qb-rule__x" aria-label="Remove condition" type="button" onClick={onRemove}>
          <X size={12} />
        </button>
      </div>
    );
  }

  const ops = opsForKind(meta.kind);
  const selfVal = selfEnabled ? selfValueFor(meta.kind, rule.cmp) : undefined;

  const setCmp = (cmp: Rule["cmp"]) =>
    onChange({ ...rule, cmp, value: defaultValue(reg[rule.prop], cmp) });
  const setVal = (value: unknown) => onChange({ ...rule, value });

  const needsValue = opNeedsValue(rule.cmp);
  const isSelf = isSelfValue(rule.value);

  const valueControl = (): React.ReactNode => {
    if (isSelf) return null; // value comes from $self; hide the normal control

    // label / relation: checkbox list for any/none, single select otherwise
    if (meta.kind === "label" || meta.kind === "relation") {
      const options = meta.options ?? [];
      if (rule.cmp === "any" || rule.cmp === "none") {
        const arr = (rule.value as string[]) ?? [];
        return (
          <div className="q-vals">
            {options.map((o) => (
              <label key={o} className="q-val">
                <input
                  type="checkbox"
                  checked={arr.includes(o)}
                  onChange={() => setVal(arr.includes(o) ? arr.filter((x) => x !== o) : [...arr, o])}
                />
                {meta.optionLabels?.[o] ?? o}
              </label>
            ))}
          </div>
        );
      }
      return (
        <select className="q-select" aria-label="Value" value={(rule.value as string) ?? ""} onChange={(e) => setVal(e.target.value)}>
          {options.length === 0 && <option value="">(no options)</option>}
          {options.map((o) => (
            <option key={o} value={o}>{meta.optionLabels?.[o] ?? o}</option>
          ))}
        </select>
      );
    }

    // number
    if (meta.kind === "number") {
      if (rule.cmp === "between") {
        const arr = (rule.value as [number, number]) ?? [0, 100];
        return (
          <span className="q-nums">
            <input className="q-in q-in--num" aria-label="Min" type="number" value={arr[0]} onChange={(e) => setVal([Number(e.target.value), arr[1]])} />
            <span>–</span>
            <input className="q-in q-in--num" aria-label="Max" type="number" value={arr[1]} onChange={(e) => setVal([arr[0], Number(e.target.value)])} />
          </span>
        );
      }
      return (
        <input className="q-in q-in--num" aria-label="Value" type="number" value={(rule.value as number) ?? 0} onChange={(e) => setVal(Number(e.target.value))} />
      );
    }

    // date
    if (meta.kind === "date") {
      return (
        <input className="q-in" aria-label="Value" type="date" value={(rule.value as string) ?? ""} onChange={(e) => setVal(e.target.value)} />
      );
    }

    // tags / object — select from options, else free text
    if (meta.kind === "tags" || meta.kind === "object") {
      const options = meta.options;
      if (options && options.length) {
        return (
          <select className="q-select" aria-label="Value" value={(rule.value as string) ?? ""} onChange={(e) => setVal(e.target.value)}>
            {options.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        );
      }
      return (
        <input className="q-in" aria-label="Value" type="text" value={(rule.value as string) ?? ""} placeholder="value…" onChange={(e) => setVal(e.target.value)} />
      );
    }

    // text (default)
    return (
      <input className="q-in" aria-label="Value" type="text" value={(rule.value as string) ?? ""} placeholder="text…" onChange={(e) => setVal(e.target.value)} />
    );
  };

  return (
    <div className="q-rule">
      <select className="q-select" aria-label="Property" value={rule.prop} onChange={(e) => setProp(e.target.value)}>
        {Object.keys(reg).map((k) => (
          <option key={k} value={k}>{reg[k].label}</option>
        ))}
      </select>

      <select className="q-select" aria-label="Operator" value={rule.cmp} onChange={(e) => setCmp(e.target.value as Rule["cmp"])}>
        {ops.map((o) => (
          <option key={o.op} value={o.op}>{opLabel(o.op)}</option>
        ))}
      </select>

      {needsValue && (
        <>
          {selfVal && (
            <label className="q-val">
              <input
                type="checkbox"
                checked={isSelf}
                onChange={(e) => setVal(e.target.checked ? selfVal : defaultValue(meta, rule.cmp))}
              />
              {selfVal === SELF_TITLE ? "Its title" : "This object"}
            </label>
          )}
          {valueControl()}
        </>
      )}

      <button className="qb-rule__x" aria-label="Remove condition" type="button" onClick={onRemove}>
        <X size={12} />
      </button>
    </div>
  );
}
