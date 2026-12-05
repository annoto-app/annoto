import { useObjectViewData } from '../../stores/ViewDataContext';
import { useNav } from '../../stores/NavContext';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { ObjectRefList } from '../object-chip/ObjectRefList';
import { EmptyState } from '../ui/EmptyState';
import { Search } from '../../lib/icons/ui';

/** Per-type contextual collections, run against the current object ($self-bound),
 *  shown as titled lists of object rows. */
export function ContextualQuerySections(): React.ReactElement | null {
  const { contextualSections: sections } = useObjectViewData();
  const { openTarget } = useNav();
  if (sections.length === 0) return null;

  return (
    <div className="contextual-sections">
      {sections.map(({ id, name, results }) => (
        <section key={id} className="contextual-section" aria-label={name}>
          <h2 className="app-h2">{name}</h2>
          {results.length === 0 ? (
            <EmptyState icon={<Search />} title="Nothing matches yet" />
          ) : (
            <ObjectRefList>
              {results.map((o) => (
                <li key={o.id}>
                  <ObjectRefChip objectId={o.id} object={o} variant="row" menu onSelect={(id) => openTarget({ kind: 'object', objectId: id })} />
                </li>
              ))}
            </ObjectRefList>
          )}
        </section>
      ))}
    </div>
  );
}
