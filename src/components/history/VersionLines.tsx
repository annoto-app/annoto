import type { CSSProperties, ReactElement } from 'react';
import type { DiffRow, DocLine } from '../../lib/history/versionDiff';

/** A list item's mark: a bullet, its number, a to-do's box. */
function Marker({ line }: { line: DocLine }): ReactElement | null {
  if (line.kind === 'bullet') return <span className="vh-line__mark" aria-hidden="true">•</span>;
  if (line.kind === 'number') return <span className="vh-line__mark" aria-hidden="true">{line.level}.</span>;
  if (line.kind === 'task') {
    return <span className="vh-line__box" data-done={line.done ? 'true' : 'false'} role="img" aria-label={line.done ? 'Done' : 'To do'} />;
  }
  return null;
}

function Text({ row }: { row: DiffRow }): ReactElement {
  if (row.op !== 'changed') return <>{row.line.text}</>;
  return (
    <>
      {row.parts.map((part, i) => (part.op === 'added' ? <ins key={i}>{part.text}</ins> : part.op === 'removed' ? <del key={i}>{part.text}</del> : <span key={i}>{part.text}</span>))}
    </>
  );
}

const SPOKEN: Partial<Record<DiffRow['op'], string>> = { added: 'Added: ', removed: 'Removed: ' };

/** A version as readable lines; in a comparison, the lines added and removed since, and the words changed in a line. */
export function VersionLines({ rows }: { rows: readonly DiffRow[] }): ReactElement {
  return (
    <div className="vh-lines">
      {rows.map((row, i) => {
        const { line } = row;
        const cls = `vh-line vh-line--${line.kind}${line.kind === 'heading' ? ` vh-line--h${line.level}` : ''} vh-line--${row.op}`;
        if (line.kind === 'rule') return <hr key={i} className={cls} />;
        return (
          <div key={i} className={cls} style={{ '--_depth': line.depth } as CSSProperties} data-done={line.done ? 'true' : undefined}>
            <Marker line={line} />
            <span className="vh-line__text">
              {SPOKEN[row.op] ? <span className="vh-sr">{SPOKEN[row.op]}</span> : null}
              <Text row={row} />
            </span>
          </div>
        );
      })}
    </div>
  );
}
