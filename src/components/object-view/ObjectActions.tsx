import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Copy, FileDown, Handshake, History, LayoutTemplate, Repeat2 } from 'lucide-react';
import { openVersionHistory } from '../history/historyStore';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { IconButton } from '../ui/IconButton';
import { MoreMenu, type MoreMenuItem } from '../ui/MoreMenu';
import { DsIcon } from '../../lib/icons/DsIcon';
import { Check } from '../../lib/icons/ui';
import { comboOf, keysFor, useKeymap } from '../../lib/keymap/keymap';
import { shortcutLabel } from '../settings/keys';
import { useObjectMenuItems } from './useObjectMenuItems';
import { useFindPromises } from '../home/useFindPromises';
import { useWritingModel } from '../../hooks/useWritingModel';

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
  const { openTarget } = useNav();
  // Where this computer has the writing model and there is a Home to put them on, as in ⌘K.
  const findPromisesIn = useFindPromises();
  const canFind = useWritingModel() && findPromisesIn !== null;
  useKeymap(); // the menu's ⌘L hint follows Settings › Keyboard
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flash = useCallback((ok: boolean, text: string) => {
    clearTimeout(timer.current);
    setStatus({ ok, text });
    timer.current = setTimeout(() => setStatus(null), STATUS_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Moved to Trash first: the open editor then unmounts on a missing object and drops its last save.
  const shared = useObjectMenuItems(object, flash, () => openTarget({ kind: 'home' }));
  const { starred, starLabel, copy: copyLink } = shared;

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
    shared.favorite,
    { ...shared.copyLink, hint: shortcutLabel('copyLink') },
    {
      id: 'duplicate',
      label: 'Duplicate',
      icon: <Copy />,
      onSelect: () => void duplicateObject(object.id).then((id) => { if (id) openTarget({ kind: 'object', objectId: id }); }),
    },
    { id: 'convert', label: 'Convert type…', icon: <Repeat2 />, onSelect: onConvert },
    ...(onSaveAsTemplate ? [{ id: 'template', label: 'Save as template', icon: <LayoutTemplate />, onSelect: onSaveAsTemplate }] : []),
    ...(onExport ? [{ id: 'export', label: 'Export as Markdown…', icon: <FileDown />, onSelect: onExport }] : []),
    ...(canFind ? [{ id: 'promises', label: 'Find promises', icon: <Handshake />, onSelect: () => void findPromisesIn?.(object.id) }] : []),
    { id: 'history', label: 'Version history…', icon: <History />, onSelect: () => openVersionHistory(object.id) },
    shared.trash,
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
