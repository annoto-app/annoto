import { useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from '../../lib/icons/ui';
import { lastInputWasKeyboard } from '../../lib/inputModality';
import { IconButton } from '../ui/IconButton';
import { Rolling } from '../ui/Rolling';

interface Props {
  count: number;
  onClear: () => void;
  /** The actions, as `many-bar__act` buttons. */
  children: ReactNode;
}

/** What can be done with the selected rows, floating at the bottom of the view it is written in. */
export function SelectionBar({ count, onClear, children }: Props): ReactElement {
  const [here, setHere] = useState<HTMLElement | null>(null);
  // Raised by a key, it is simply there.
  const [still] = useState(lastInputWasKeyboard);
  const view = here && (here.closest('.app-view') ?? document.body);
  return (
    <>
      <span ref={setHere} hidden />
      {view ? createPortal(
        <div className="many-bar" role="toolbar" aria-label="Selected to-dos" data-still={still || undefined}>
          <span className="many-bar__n"><Rolling value={count} /><span className="many-bar__word"> selected</span></span>
          {children}
          <IconButton size="sm" label="Clear selection" shortcut="Esc" onClick={onClear}><X size={15} /></IconButton>
        </div>,
        view,
      ) : null}
    </>
  );
}
