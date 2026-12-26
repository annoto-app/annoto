import { useState, type ReactElement } from 'react';

if (typeof document !== 'undefined' && !document.getElementById('annoto-rolling-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-rolling-css';
  s.textContent = `
.an-roll { display: inline-block; font-variant-numeric: tabular-nums; }
.an-roll[data-from] { animation: an-roll var(--motion-enter); }
.an-roll[data-from="above"] { --_y: -45%; }
.an-roll[data-from="below"] { --_y: 45%; }
@keyframes an-roll { from { opacity: 0; translate: 0 var(--_y); } }
@media (prefers-reduced-motion: reduce) { .an-roll[data-from] { --_y: 0; } }
`;
  document.head.appendChild(s);
}

/** A count that says it changed: more comes up from below, less comes down from above. At first it is just there. */
export function Rolling({ value }: { value: number }): ReactElement {
  const [last, setLast] = useState<{ value: number; from?: 'above' | 'below' }>({ value });
  if (last.value !== value) setLast({ value, from: value > last.value ? 'below' : 'above' });
  // A new element for each number, so its entrance runs again.
  return <span key={value} className="an-roll" data-from={last.from}>{value}</span>;
}
