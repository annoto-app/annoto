import { useObjectViewData } from '../../stores/ViewDataContext';
import { useNav } from '../../stores/NavContext';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { EmptyState } from '../ui/EmptyState';
import { Search } from '../../lib/icons/ui';

/** Per-type contextual collections, run against the current object ($self-bound),
 *  shown as compact titled lists of the matched objects. */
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
            <div className="contextual-section__items">
              {results.map((o) => (
                <ObjectRefChip
                  key={o.id}
                  objectId={o.id}
                  object={o}
                  onSelect={(id) => openTarget({ kind: 'object', objectId: id })}
                />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
