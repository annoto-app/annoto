import type { ReactElement } from 'react';
import type { ObjectTemplate, ProseMirrorJSON } from '../../types/domain';
import { docPlainText } from '../../lib/editor/doc';

/** More blocks than a sheet this small can show. */
const MAX_BLOCKS = 16;
const LISTS: Record<string, string> = { taskList: 'todo', bulletList: 'bullet', orderedList: 'bullet' };

const textOf = (node: ProseMirrorJSON): string => docPlainText({ type: 'doc', content: [node] });

function Block({ node }: { node: ProseMirrorJSON }): ReactElement {
  const list = LISTS[node.type ?? ''];
  if (list) return <>{(node.content ?? []).map((item, i) => <span key={i} className={`sheet__${list}`}>{textOf(item)}</span>)}</>;
  if (node.type === 'heading') return <span className="sheet__h">{textOf(node)}</span>;
  if (node.type === 'paragraph') return <span className={node.attrs?.variant === 'caption' ? 'sheet__caption' : 'sheet__p'}>{textOf(node)}</span>;
  return <span className="sheet__box">{textOf(node)}</span>;
}

/** The top of a template's page, in small: its title, then its text. For the eye only; the name beside it says which one it is. */
export function TemplatePreview({ template }: { template: ObjectTemplate }): ReactElement {
  return (
    <span className="sheet__paper" aria-hidden="true">
      {template.title ? <span className="sheet__title">{template.title}</span> : null}
      {(template.doc.content ?? []).slice(0, MAX_BLOCKS).map((node, i) => <Block key={i} node={node} />)}
    </span>
  );
}
