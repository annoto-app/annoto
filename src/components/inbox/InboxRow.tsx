import type { ReactElement, ReactNode } from 'react';
import { AudioLines } from 'lucide-react';
import { FileText, Image, Link } from '../../lib/icons/ui';
import { relativeTime } from '../../lib/date/relativeTime';
import { linkParts } from '../../lib/webLink';
import { openExternal } from '../../lib/openExternal';
import { objectLabel } from '../../lib/objectLabel';
import type { AnnotoObject } from '../../types/domain';
import { shortcutLabel } from '../settings/keys';
import { Button } from '../ui/Button';
import { Kbd } from '../ui/Kbd';
import type { PickerMode } from './FilingPicker';

/** What a capture is, from its title: an address, a file's name, or words. */
function captureKind(title: string): { Icon: typeof FileText | typeof AudioLines; label: string } {
  if (linkParts(title)) return { Icon: Link, label: 'Link' };
  if (/\.(png|jpe?g|gif|webp|avif|heic|svg|tiff?)$/i.test(title)) return { Icon: Image, label: 'Image' };
  if (/\.(mp3|m4a|wav|ogg|aac|flac|webm)$/i.test(title)) return { Icon: AudioLines, label: 'Audio' };
  return { Icon: FileText, label: 'Quick capture' };
}

/** The capture's words. A link shows its site, and opens in the browser. */
function CaptureText({ title }: { title: string }): ReactElement {
  const link = linkParts(title);
  if (!link) return <span className="ibx-item__t">{objectLabel(title)}</span>;
  return (
    <a className="ibx-item__t ibx-item__link" href={title} draggable={false} onClick={(e) => { e.preventDefault(); openExternal(title); }}>
      {link.site}<span>{link.rest}</span>
    </a>
  );
}

interface Props {
  item: AnnotoObject;
  focused: boolean;
  /** The list its picker shows, while it has one. */
  open: PickerMode | null;
  onFocus: () => void;
  onOpen: (mode: PickerMode) => void;
  onArchive: () => void;
  /** The picker: right after the buttons, which it is placed against. */
  children?: ReactNode;
}

export function InboxRow({ item, focused, open, onFocus, onOpen, onArchive, children }: Props): ReactElement {
  const { Icon, label } = captureKind(item.title);
  return (
    <div
      data-move={item.id}
      className={focused ? 'ibx-item ibx-item--focus' : 'ibx-item'}
      tabIndex={0}
      onFocus={onFocus}
      onMouseMove={() => { if (!focused) onFocus(); }}
    >
      <span className="ibx-item__ic" style={{ color: 'var(--type-slate-solid)', background: 'var(--type-slate-soft)' }}>
        <Icon size={15} aria-hidden="true" />
      </span>

      <span className="ibx-item__body">
        <CaptureText title={item.title} />
        <span className="ibx-item__meta">{relativeTime(item.createdAt)} · {label}</span>
      </span>

      {/* Triage actions */}
      <span className="ibx-item__acts">
        <Button variant="ghost" size="sm" aria-haspopup="dialog" aria-expanded={open === 'type'} onClick={() => onOpen('type')}>
          File as… <Kbd size="sm">{shortcutLabel('inboxType')}</Kbd>
        </Button>
        <Button variant="ghost" size="sm" aria-haspopup="dialog" aria-expanded={open === 'link'} onClick={() => onOpen('link')}>
          Link <Kbd size="sm">{shortcutLabel('inboxLink')}</Kbd>
        </Button>
        <Button variant="ghost" size="sm" onClick={onArchive}>
          Archive <Kbd size="sm">{shortcutLabel('inboxArchive')}</Kbd>
        </Button>
      </span>
      {children}
    </div>
  );
}
