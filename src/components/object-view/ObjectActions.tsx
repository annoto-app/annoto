import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Copy, FileDown, History, LayoutTemplate, Repeat2 } from 'lucide-react';
import { openVersionHistory } from '../history/historyStore';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { IconButton } from '../ui/IconButton';
import { MoreMenu, type MoreMenuItem } from '../ui/MoreMenu';
import { DsIcon } from '../../lib/icons/DsIcon';
import { Check, Link, Trash2 } from '../../lib/icons/ui';
import { comboOf, keysFor, useKeymap } from '../../lib/keymap/keymap';
import { shortcutLabel } from '../settings/keys';
import { copyObjectLink } from '../../lib/editor/objectLink';

/** How long "Link copied" stays in the top bar. */
const STATUS_MS = 1600;

interface Props {
  object: AnnotoObject;
  /** Opens the Convert type dialog (ObjectView owns it). */
  onConvert: () => void;
  /** Saves the object as a template of its type. */
  onSaveAsTemplate?: () => void;
  /** Exports the object as Markdown; left out where export isn't available (the web build). */
  onExport?: () => void;
}

/** The object top bar's actions: the favorite star, the More menu, and ⌘L to copy a link (#27, #28, #29). */
export function ObjectActions({ object, onConvert, onSaveAsTemplate, onExport }: Props): ReactElement {
  const toggleFavorite = useWorkspaceSelector((s) => s.toggleFavorite);
  const duplicateObject = useWorkspaceSelector((s) => s.duplicateObject);
  const deleteObject = useWorkspaceSelector((s) => s.deleteObject);
  const { openTarget } = useNav();
  useKeymap(); // the menu's ⌘L hint follows Settings › Keyboard
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const starred = object.favoritePosition != null;
  const starLabel = starred ? 'Remove from favorites' : 'Add to favorites';

  const flash = useCallback((ok: boolean, text: string) => {
    clearTimeout(timer.current);
    setStatus({ ok, text });
    timer.current = setTimeout(() => setStatus(null), STATUS_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copyLink = useCallback(() => {
    copyObjectLink(object.id, object.title).then(
      () => flash(true, 'Link copied'),
      () => flash(false, 'Could not copy the link'),
    );
  }, [object.id, object.title, flash]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (comboOf(e) !== keysFor('copyLink')) return;
      e.preventDefault();
      copyLink();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [copyLink]);

  // No "Open in new tab": a tab per target, so on the open object it would only select this tab (⌘-click in the
  // sidebar or ⌘↵ in search open one).
  const items: MoreMenuItem[] = [
    { id: 'favorite', label: starLabel, icon: <DsIcon name="Star" />, onSelect: () => void toggleFavorite(object.id) },
    { id: 'copy-link', label: 'Copy link', icon: <Link />, hint: shortcutLabel('copyLink'), onSelect: copyLink },
    {
      id: 'duplicate',
      label: 'Duplicate',
      icon: <Copy />,
      onSelect: () => void duplicateObject(object.id).then((id) => { if (id) openTarget({ kind: 'object', objectId: id }); }),
    },
    { id: 'convert', label: 'Convert type…', icon: <Repeat2 />, onSelect: onConvert },
    ...(onSaveAsTemplate ? [{ id: 'template', label: 'Save as template', icon: <LayoutTemplate />, onSelect: onSaveAsTemplate }] : []),
    ...(onExport ? [{ id: 'export', label: 'Export as Markdown…', icon: <FileDown />, onSelect: onExport }] : []),
    { id: 'history', label: 'Version history…', icon: <History />, onSelect: () => openVersionHistory(object.id) },
    {
      id: 'delete',
      label: 'Delete',
      icon: <Trash2 />,
      danger: true,
      separated: true,
      // Deleted first: the open editor then unmounts on a missing object and drops its last save.
      onSelect: () => void deleteObject(object.id).then(() => openTarget({ kind: 'home' })),
    },
  ];

  return (
    <>
      <span className="obj-actions__status" data-ok={status?.ok ?? true} role="status">
        {status ? <span className="obj-actions__msg">{status.ok ? <Check size={14} aria-hidden="true" /> : null}{status.text}</span> : null}
      </span>
      <IconButton label={starLabel} active={starred} onClick={() => void toggleFavorite(object.id)}>
        <DsIcon name="Star" fill={starred ? 'currentColor' : 'none'} />
      </IconButton>
      <MoreMenu items={items} />
    </>
  );
}
