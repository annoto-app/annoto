import type { ReactElement } from 'react';
import { SquareArrowOutUpRight } from 'lucide-react';
import type { AnnotoObject } from '../../types/domain';
import { useLayout } from '../../stores/NavContext';
import { MoreMenu } from '../ui/MoreMenu';
import { showToast } from '../toast/toastStore';
import { objectLabel } from '../../lib/objectLabel';
import { useObjectMenuItems, type Feedback } from '../object-view/useObjectMenuItems';

/** A list of objects has no status line of its own: a copied link says so in a toast, as in the sidebar. */
const toastFeedback: Feedback = (ok, text) => void showToast({ key: 'copy-link', text, tone: ok ? 'done' : 'error' });

/** The "…" at the end of an object's row: the same menu as the object's sidebar row. Right-click opens it too. */
export function ObjectRefMenu({ object }: { object: AnnotoObject }): ReactElement {
  const { openInNewTab } = useLayout();
  const { favorite, copyLink, trash } = useObjectMenuItems(object, toastFeedback);
  return (
    <MoreMenu
      size="sm"
      label={`More for ${objectLabel(object.title)}`}
      items={[
        { id: 'new-tab', label: 'Open in new tab', icon: <SquareArrowOutUpRight />, onSelect: () => openInNewTab({ kind: 'object', objectId: object.id }) },
        favorite,
        copyLink,
        trash,
      ]}
    />
  );
}
