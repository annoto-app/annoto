import type { ReactElement } from 'react';
import { useHistoryNav } from '../../stores/NavContext';
import { ChevronLeft } from '../../lib/icons/ui';

/** Back to the page under this one, at the start of a phone's bar. */
export function PhoneBack(): ReactElement | null {
  const { canGoBack, goBack } = useHistoryNav();
  return canGoBack ? <button type="button" className="app-topbar__back" aria-label="Back" onClick={goBack}><ChevronLeft size={26} /></button> : null;
}
