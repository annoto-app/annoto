import { flushSync } from 'react-dom';
import { isPhone } from '../../hooks/usePhone';
import { still } from './motion';

let turns = 0;

/**
 * A page of a phone turns: the new one slides in over the old, or slides away from the one under it (styles/phone.css,
 * `data-turn`). The browser holds a picture of the old page, so `change` runs a frame later. At once where there are
 * no view transitions, with Reduce Motion, and on a computer.
 */
export function turnPage(way: 'push' | 'pop', change: () => void): void {
  if (!document.startViewTransition || still() || !isPhone()) { change(); return; }
  const root = document.documentElement;
  const turn = ++turns;
  root.dataset.turn = way;
  const run = document.startViewTransition(() => flushSync(change));
  // `finished` also settles when the next turn cuts this one short; `ready` then rejects, which is no error.
  run.ready.catch(() => {});
  void run.finished.finally(() => { if (turn === turns) delete root.dataset.turn; }).catch(() => {});
}
