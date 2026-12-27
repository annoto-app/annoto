import type { ReactElement } from 'react';
import { byRole } from '../../lib/home/roles';
import type { PersonRow } from '../../lib/home/waiting';
import { useFeedSelector } from '../../stores/FeedContext';
import { Groups } from './Groups';
import { Person, type PersonProps } from './PersonRow';

interface Props extends Omit<PersonProps, 'row'> {
  rows: PersonRow[];
  /** Those on screen, when not all are: the headings go by all of them, so "more people" never brings one to a list without. */
  shown?: PersonRow[];
}

/** One row per person, under the role of the account they wrote to when the accounts have different ones. */
export function People({ rows, shown = rows, ...person }: Props): ReactElement {
  const accounts = useFeedSelector((s) => s.accounts);
  return (
    <div className="home-people">
      <Groups groups={byRole(shown, accounts)} headed={byRole(rows, accounts).length > 1}>
        {(row) => <Person key={row.key} row={row} {...person} />}
      </Groups>
    </div>
  );
}
