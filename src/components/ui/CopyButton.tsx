import React, { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { Check } from '../../lib/icons/ui';
import { Button, type ButtonProps } from './Button';

/** How long the tick stays: long enough to see, then the button is ready again. */
const TICK_MS = 1500;

if (typeof document !== 'undefined' && !document.getElementById('annoto-copy-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-copy-css';
  s.textContent = `
.an-copy__tick { display: inline-flex; color: var(--status-success); }
.an-copy__tick path { stroke-dasharray: 23; animation: an-copy-draw var(--dur-base) var(--ease-out); } /* 23 ≈ length of the Check glyph */
.an-copy__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@keyframes an-copy-draw { from { stroke-dashoffset: 23; } }
@media (prefers-reduced-motion: reduce) { .an-copy__tick path { animation: none; } }
`;
  document.head.appendChild(s);
}

export interface CopyButtonProps extends Omit<ButtonProps, 'onClick' | 'leadingIcon'> {
  /** What goes on the clipboard; a function when it is work to make. */
  text: string | (() => string);
  /** What a screen reader hears once it is there. @default "Copied" */
  said?: string;
  /** The clipboard refused: say how to copy it by hand. */
  onFail: () => void;
  /** A copy went through, so an earlier failure is over. */
  onCopied?: () => void;
}

/** A button that copies, and says so in place: its icon turns into a tick for a moment. Its words and width stay. */
export function CopyButton({ text, said = 'Copied', onFail, onCopied, variant = 'secondary', children = 'Copy', ...rest }: CopyButtonProps): React.ReactElement {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(): Promise<void> {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(typeof text === 'function' ? text() : text);
    } catch {
      setCopied(false);
      onFail();
      return;
    }
    setCopied(true);
    onCopied?.();
    timer.current = setTimeout(() => setCopied(false), TICK_MS);
  }

  return (
    <>
      <Button {...rest} variant={variant} onClick={() => void copy()}
        leadingIcon={copied ? <span className="an-copy__tick"><Check aria-hidden="true" /></span> : <Copy aria-hidden="true" />}>
        {children}
      </Button>
      <span className="an-copy__sr" role="status">{copied ? said : ''}</span>
    </>
  );
}
