import { useState } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { asBlockColor, asBlockIcon, hostOf, normalizeUrl } from '../../../lib/editor/blocks/blockModel';
import { BlockIcon } from './BlockIcon';
import { tint } from './blockGlyphs';

/**
 * A URL as a card: source, title, description. ponytail: no remote fetch — the
 * webview can't read other origins without a Tauri HTTP plugin; the title starts
 * as the domain and title/description are typed. Add the fetch with that plugin.
 */
export function LinkPreviewView({ node, updateAttributes }: NodeViewProps) {
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const url = String(node.attrs.url ?? '');
  const color = asBlockColor(node.attrs.color, 'blue');

  if (!url) {
    const commit = () => {
      const u = normalizeUrl(draft);
      if (!u) return setInvalid(true);
      updateAttributes({ url: u, title: hostOf(u) });
    };
    return (
      <NodeViewWrapper className="bk" data-link-preview="">
        <div className="bk-lp bk-lp--empty" contentEditable={false}>
          <input autoFocus className="bk-lp__url" value={draft} aria-label="Link URL" aria-invalid={invalid}
            placeholder="Paste a link and press Enter"
            onChange={(e) => { setDraft(e.target.value); setInvalid(false); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
          {invalid && <span className="bk-lp__err">That doesn’t look like a web link.</span>}
        </div>
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper className="bk" style={tint(color)} data-link-preview="">
      <div className="bk-lp" contentEditable={false}>
        <div className="bk-lp__main">
          <div className="bk-lp__src">
            <BlockIcon small icon={asBlockIcon(node.attrs.icon, 'globe')} color={color} onChange={updateAttributes} />
            <span className="bk-lp__dom" data-tooltip={url}>{hostOf(url)}</span>
          </div>
          <input className="bk-lp__t" value={String(node.attrs.title ?? '')} aria-label="Link title" placeholder="Title"
            onChange={(e) => updateAttributes({ title: e.target.value })} />
          <input className="bk-lp__d" value={String(node.attrs.desc ?? '')} aria-label="Link description"
            placeholder="Add a description" onChange={(e) => updateAttributes({ desc: e.target.value })} />
        </div>
      </div>
    </NodeViewWrapper>
  );
}
