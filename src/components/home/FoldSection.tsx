import { useId, type ReactElement, type ReactNode, type Ref } from 'react';
import { ChevronDown } from '../../lib/icons/ui';
import { homeFolds, type HomeSectionId } from '../../lib/home/prefs';
import { Rolling } from '../ui/Rolling';
import { ListMotion } from '../ui/ListMotion';

interface Props {
  /** Also the heading's id (`home-<id>`), where the sentence at the top leads. */
  id: HomeSectionId;
  title: string;
  count: number;
  /** What sits at the end of the heading's line; gone while the section is folded. */
  end?: ReactNode;
  /** What its rows are, in order: when it changes they slide, and the sections below follow. */
  order: string;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
}

/** A section of the Home: its title folds it to one line and back, and this device remembers. */
export function FoldSection({ id, title, count, end, order, children, ref }: Props): ReactElement {
  const folded = homeFolds[id].use();
  const body = useId();
  return (
    <section ref={ref} className="home-sec" data-move={`section-${id}`} aria-labelledby={`home-${id}`}>
      <ListMotion order={`${folded}|${order}`} />
      <div className="home-sec__h">
        <h2 id={`home-${id}`} className="home-sec__title" tabIndex={-1}>
          <button type="button" className="home-sec__fold" aria-expanded={!folded} aria-controls={body} onClick={() => homeFolds[id].set(!folded)}>
            {title}{count > 0 ? <span className="home-sec__count"><Rolling value={count} /></span> : null}
            <ChevronDown size={14} className="home-sec__chev" aria-hidden="true" />
          </button>
        </h2>
        {folded ? null : end}
      </div>
      {/* Not Collapse: it clips what leaves its box, and the last row's ⋯ menu does. */}
      <div id={body}>{folded ? null : children}</div>
    </section>
  );
}
