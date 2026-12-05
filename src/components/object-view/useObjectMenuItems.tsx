import { useCallback } from 'react';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { MoreMenuItem } from '../ui/MoreMenu';
import { DsIcon } from '../../lib/icons/DsIcon';
import { Link, Trash2 } from '../../lib/icons/ui';
import { copyObjectLink } from '../../lib/editor/objectLink';

/** Says how an action went: the top bar flashes it, the sidebar shows a toast. */
export type Feedback = (ok: boolean, text: string) => void;

export interface ObjectMenuItems {
  favorite: MoreMenuItem;
  copyLink: MoreMenuItem;
  trash: MoreMenuItem;
  /** Copies the link now (⌘L in the top bar). */
  copy: () => void;
  starred: boolean;
  starLabel: string;
}

/**
 * The actions every menu of an object shares (the top bar's More, a sidebar row's More), so they read and
 * behave the same in both: favorite, copy link, move to Trash (its Undo is the shared TrashToast).
 */
export function useObjectMenuItems(object: AnnotoObject, feedback: Feedback, afterTrash?: () => void): ObjectMenuItems {
  const toggleFavorite = useWorkspaceSelector((s) => s.toggleFavorite);
  const deleteObject = useWorkspaceSelector((s) => s.deleteObject);
  const starred = object.favoritePosition != null;
  const starLabel = starred ? 'Remove from favorites' : 'Add to favorites';

  const copy = useCallback(() => {
    copyObjectLink(object.id, object.title).then(
      () => feedback(true, 'Link copied'),
      () => feedback(false, 'Could not copy the link'),
    );
  }, [object.id, object.title, feedback]);

  return {
    favorite: { id: 'favorite', label: starLabel, icon: <DsIcon name="Star" />, onSelect: () => void toggleFavorite(object.id) },
    copyLink: { id: 'copy-link', label: 'Copy link', icon: <Link />, onSelect: copy },
    trash: {
      id: 'trash',
      label: 'Move to Trash',
      icon: <Trash2 />,
      danger: true,
      separated: true,
      onSelect: () => void deleteObject(object.id).then(() => afterTrash?.()),
    },
    copy,
    starred,
    starLabel,
  };
}
