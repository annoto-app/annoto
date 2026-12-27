import type { ReactElement } from 'react';

interface Props<T> {
  groups: { label: string; rows: T[] }[];
  /** One group alone needs no heading: 'Unsorted' over every row says nothing. */
  headed: boolean;
  children: (row: T) => ReactElement;
}

/** A section's rows under quiet headings (Work, Personal, …). */
export function Groups<T>({ groups, headed, children }: Props<T>): ReactElement {
  return (
    <>
      {groups.map(({ label, rows }) => (
        <div key={label} className="home-pgroup">
          {headed ? <p className="home-pgroup__label">{label}</p> : null}
          <ul className="home-list" aria-label={headed ? label : undefined}>{rows.map(children)}</ul>
        </div>
      ))}
    </>
  );
}
