import { useEffect, type ReactElement } from 'react';
import { CircleAlert } from 'lucide-react';
import { Check, X } from '../../lib/icons/ui';
import { desktopExport, exportErrorText, type ExportBridge } from '../../lib/export/desktop';
import { showExportNotice, useExportNotice } from './noticeStore';

/** A finished export stays this long; an error stays until dismissed. */
export const NOTICE_MS = 6000;

/** The toast after "Export as Markdown": the file it wrote (with Show), or why it couldn't. */
export function ExportNotice({ bridge = desktopExport }: { bridge?: ExportBridge }): ReactElement | null {
  const notice = useExportNotice((s) => s.notice);

  useEffect(() => {
    if (notice?.tone !== 'done') return;
    const id = setTimeout(() => showExportNotice(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [notice]);

  if (!notice) return null;
  const isError = notice.tone === 'error';
  return (
    <div className={`export-toast${isError ? ' export-toast--error' : ''}`} role={isError ? 'alert' : 'status'}>
      {isError ? <CircleAlert size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
      <span className="export-toast__text">{notice.text}</span>
      {notice.reveal ? (
        <button type="button" className="export-toast__btn" onClick={() => void bridge.reveal(notice.reveal).catch((e: unknown) => showExportNotice({ tone: 'error', text: `Couldn't show the file: ${exportErrorText(e)}` }))}>Show</button>
      ) : null}
      <button type="button" className="export-toast__close" aria-label="Dismiss" onClick={() => showExportNotice(null)}><X size={14} /></button>
    </div>
  );
}
