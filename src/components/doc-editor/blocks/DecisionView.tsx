import { useRef, type KeyboardEvent } from 'react';
import { Check, Plus, X } from '../../../lib/icons/ui';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { newId } from '../../../lib/db/ids';
import {
  asBlockColor, asBlockIcon, editLine, insertLine, parseOptions, removeOption, updateOption, type DecisionOption,
} from '../../../lib/editor/blocks/blockModel';
import { BlockHead } from './BlockIcon';
import { tint } from './blockGlyphs';
import { Button } from '../../ui/Button';

type Side = 'pros' | 'cons';

/** Options with pros and cons; choose one, note why, reopen if needed. */
export function DecisionView({ node, updateAttributes }: NodeViewProps) {
  const color = asBlockColor(node.attrs.color, 'violet');
  const options = parseOptions(node.attrs.options);
  const chosen = (node.attrs.chosen as string | null) ?? null;
  const root = useRef<HTMLDivElement>(null);
  const setOptions = (next: DecisionOption[]) => updateAttributes({ options: next });

  // Focus a line input after the list re-renders (Enter adds, Backspace removes).
  const focusLine = (optId: string, side: Side, i: number) =>
    requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>(`[data-line="${optId}:${side}:${i}"]`)?.focus());

  const onLineKey = (e: KeyboardEvent<HTMLInputElement>, o: DecisionOption, side: Side, i: number) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      setOptions(updateOption(options, o.id, { [side]: insertLine(o[side], i) }));
      focusLine(o.id, side, i + 1);
    } else if (e.key === 'Backspace' && o[side][i] === '' && o[side].length > 1) {
      e.preventDefault();
      setOptions(updateOption(options, o.id, { [side]: editLine(o[side], i, null) }));
      focusLine(o.id, side, Math.max(0, i - 1));
    }
  };

  const lines = (o: DecisionOption, side: Side) =>
    o[side].map((text, i) => (
      <li key={`${side}${i}`} className={side === 'pros' ? 'pro' : 'con'}>
        <span className="s" aria-hidden="true">{side === 'pros' ? '+' : '−'}</span>
        <input data-line={`${o.id}:${side}:${i}`} value={text} aria-label={side === 'pros' ? 'Pro' : 'Con'}
          placeholder={side === 'pros' ? 'Add a pro' : 'Add a con'}
          onChange={(e) => setOptions(updateOption(options, o.id, { [side]: editLine(o[side], i, e.target.value) }))}
          onKeyDown={(e) => onLineKey(e, o, side, i)} />
      </li>
    ));

  return (
    <NodeViewWrapper className="bk" style={tint(color)} data-decision="">
      <div ref={root}>
        <BlockHead kind="Decision" name={String(node.attrs.name ?? '')} icon={asBlockIcon(node.attrs.icon, 'scale')}
          color={color} onChange={updateAttributes}>
          {chosen
            ? <span className="bk-pill bk-pill--ok"><Check aria-hidden="true" /> Decided</span>
            : <span className="bk-pill bk-pill--open">Open · {options.length} options</span>}
        </BlockHead>
        <div className="bk__b" contentEditable={false}>
          <div className="bk-dc">
            {options.map((o) => {
              const isChosen = chosen === o.id;
              return (
                <div key={o.id} className={`bk-opt${isChosen ? ' is-chosen' : ''}${chosen && !isChosen ? ' is-dim' : ''}`}>
                  <div className="bk-opt__h">
                    <input className="bk-opt__t" value={o.title} aria-label="Option title" placeholder="Option"
                      onChange={(e) => setOptions(updateOption(options, o.id, { title: e.target.value }))} />
                    {isChosen && <span className="bk-pill bk-pill--ok"><Check aria-hidden="true" /> Chosen</span>}
                    {!chosen && options.length > 1 && (
                      <button type="button" className="bk-x" aria-label={`Remove ${o.title || 'option'}`}
                        onClick={() => setOptions(removeOption(options, o.id))}><X aria-hidden="true" /></button>
                    )}
                  </div>
                  <ul className="bk-opt__l">{lines(o, 'pros')}{lines(o, 'cons')}</ul>
                  {!chosen && (
                    <Button variant="secondary" size="sm" className="bk-opt__btn" onClick={() => updateAttributes({ chosen: o.id })}>Choose this</Button>
                  )}
                </div>
              );
            })}
            {!chosen && (
              <button type="button" className="bk-opt bk-opt--add"
                onClick={() => setOptions([...options, { id: newId(), title: `Option ${String.fromCharCode(65 + options.length)}`, pros: [''], cons: [''] }])}>
                <Plus aria-hidden="true" /> Add option
              </button>
            )}
          </div>
          {chosen && (
            <div className="bk-dc__foot">
              <span>Why:</span>
              <input className="bk-dc__why" value={String(node.attrs.why ?? '')} aria-label="Why"
                placeholder="Add the reason, for future you" onChange={(e) => updateAttributes({ why: e.target.value })} />
              <button type="button" className="bk-link-btn" onClick={() => updateAttributes({ chosen: null })}>Reopen</button>
            </div>
          )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}
