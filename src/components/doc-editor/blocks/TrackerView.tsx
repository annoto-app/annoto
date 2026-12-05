import { Minus, Plus } from '../../../lib/icons/ui';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { asBlockColor, asBlockIcon, clampGoal, pipValue } from '../../../lib/editor/blocks/blockModel';
import { BlockHead } from './BlockIcon';
import { Input } from '../../ui/Input';
import { tint } from './blockGlyphs';

/** Count toward a goal: tap a pip or step with − / +. Turns green at the goal. */
export function TrackerView({ node, updateAttributes }: NodeViewProps) {
  const color = asBlockColor(node.attrs.color, 'blue');
  const goal = clampGoal(Number(node.attrs.goal));
  const value = Math.max(0, Math.round(Number(node.attrs.value) || 0));
  const reached = value >= goal;
  const setValue = (v: number) => updateAttributes({ value: Math.max(0, v) });
  const goalField = (
    <label className="bk-pop__field">
      <span className="bk-pop__lbl">Goal</span>
      <Input size="sm" type="number" min={1} max={24} value={goal} aria-label="Goal"
        onChange={(e) => updateAttributes({ goal: clampGoal(Number(e.target.value)) })} />
    </label>
  );
  return (
    <NodeViewWrapper className="bk" style={tint(color)} data-tracker="">
      <BlockHead kind="Tracker" name={String(node.attrs.name ?? '')} icon={asBlockIcon(node.attrs.icon, 'drop')}
        color={color} onChange={updateAttributes} extra={goalField}>
        <span className="bk__meta">
          {reached ? <span className="bk-goal">Goal reached</span> : <span>{goal - value} to go</span>}
        </span>
      </BlockHead>
      <div className={`bk__b bk-tr${reached ? ' is-goal' : ''}`} contentEditable={false}>
        <div className="bk-tr__pips">
          {Array.from({ length: goal }, (_, i) => (
            <button key={i} type="button" className={`bk-pip${i < value ? ' on' : ''}`} aria-label={`Set to ${i + 1}`}
              onClick={() => setValue(pipValue(value, i))} />
          ))}
        </div>
        <div className="bk-step">
          <button type="button" aria-label="Decrease" disabled={value === 0} onClick={() => setValue(value - 1)}><Minus aria-hidden="true" /></button>
          <span className="bk-step__v">{value}/{goal}</span>
          <button type="button" aria-label="Increase" onClick={() => setValue(value + 1)}><Plus aria-hidden="true" /></button>
        </div>
      </div>
    </NodeViewWrapper>
  );
}
