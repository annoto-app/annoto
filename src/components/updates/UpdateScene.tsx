import { useEffect, useLayoutEffect, useRef, type HTMLAttributes, type ReactElement, type Ref } from 'react';
import { AppLogo } from '../ui/AppLogo';
import { APP_VERSION } from '../../lib/updates/news';
import { unfoldFrom } from './fold';

/** Circles around the mark's dot, a tone apart. */
export function UpdateRings(): ReactElement {
  return <div className="upd-rings" aria-hidden="true"><i /><i /><i /></div>;
}

interface UpdateSceneProps extends HTMLAttributes<HTMLDivElement> {
  version: string;
  line: string;
  ref?: Ref<HTMLDivElement>;
}

/**
 * The update's own page, over everything. It is the last thing the old version draws and the first the new one does,
 * so the restart between them reads as one move.
 */
function UpdateScene({ version, line, ...rest }: UpdateSceneProps): ReactElement {
  return (
    <div className="upd" data-tauri-drag-region="" {...rest}>
      <UpdateRings />
      <AppLogo className="upd-mark" />
      <div className="upd__words" role="status">
        <p className="upd__title">Annoto {version}</p>
        <p className="upd__line">{line}</p>
      </div>
    </div>
  );
}

/** The person chose to restart: the page grows out of the sidebar's logo. `onCovered`: it fills the window. */
export function UpdateDeparture({ version, onCovered }: { version: string; onCovered: () => void }): ReactElement {
  const page = useRef<HTMLDivElement>(null);
  const covered = useRef(onCovered);
  useEffect(() => { covered.current = onCovered; });
  useLayoutEffect(() => unfoldFrom(page.current!, document.querySelector('.app-ws__logo'), () => covered.current()), []);
  // Keys stay on the page: the app's shortcuts wait on window, and none should act on notes nobody sees.
  useEffect(() => page.current?.focus(), []);
  return (
    <UpdateScene
      ref={page}
      version={version}
      line="Restarting…"
      tabIndex={-1}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Tab') e.preventDefault(); }}
    />
  );
}

/** The first page after the restart, while Annoto opens. What's new takes it from there. */
export function UpdateArrival({ ref }: { ref?: Ref<HTMLDivElement> }): ReactElement {
  return <UpdateScene ref={ref} version={APP_VERSION} line="Opening your notes…" />;
}
