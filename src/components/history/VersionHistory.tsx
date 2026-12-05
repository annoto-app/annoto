import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { History } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useRunningSync } from '../../stores/syncController';
import type { DocVersion, VersionReason } from '../../lib/db/VersionRepo';
import { parseDoc } from '../../lib/editor/docShape';
import { docToMarkdown } from '../../lib/export/markdown';
import { diffLines, docLines, type DiffRow, type DocLine } from '../../lib/history/versionDiff';
import { objectLabel } from '../../lib/objectLabel';
import { dayLabel, timeLabel, whenLabel } from '../../lib/history/versionTime';
import { Check, X } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Tabs } from '../ui/Tabs';
import { closeVersionHistory, useVersionHistory } from './historyStore';
import { showToast } from '../toast/toastStore';
import { VersionLines } from './VersionLines';

/** How long "Copied" stays. */
const STATUS_MS = 1600;

const REASONS: Record<VersionReason, string | null> = {
  edit: null,
  merge: 'Before a sync merge',
  import: 'Before an import',
  restore: 'Before a restore',
};

/** Who saved a version: this device, or another one by the start of its id (as the sync banners say it). */
function deviceLabel(device: string, own: string | null): string {
  return device === '' || device === own ? 'This device' : `Another device (${device.slice(0, 6)})`;
}

type Selected = 'current' | number;

/** The note's history: the versions kept on this device, each compared with the note as it is now. Restore puts one
 *  back (the note as it is goes to the history first), Copy text takes its words as Markdown. */
function VersionHistoryDialog({ objectId }: { objectId: string }): ReactElement {
  const listVersions = useWorkspaceSelector((s) => s.listVersions);
  const versionText = useWorkspaceSelector((s) => s.versionText);
  const restoreVersion = useWorkspaceSelector((s) => s.restoreVersion);
  const getDoc = useWorkspaceSelector((s) => s.getDoc);
  const objects = useWorkspaceSelector((s) => s.objects);
  const own = useRunningSync()?.deviceId ?? null;
  const title = objectLabel(objects.find((o) => o.id === objectId)?.title ?? '');

  const [versions, setVersions] = useState<DocVersion[] | null>(null);
  const [current, setCurrent] = useState<DocLine[]>([]);
  const [selected, setSelected] = useState<Selected>('current');
  const [texts, setTexts] = useState<ReadonlyMap<number, string | Error>>(new Map());
  const [mode, setMode] = useState<'changes' | 'version'>('changes');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(statusTimer.current), []);

  useEffect(() => {
    let live = true;
    Promise.all([listVersions(objectId), getDoc(objectId)]).then(
      ([list, doc]) => {
        if (!live) return;
        setVersions(list);
        setCurrent(docLines(doc));
        if (list.length) setSelected(list[0].id);
      },
      (e: unknown) => live && setStatus({ ok: false, text: `Couldn't read the history: ${String(e)}` }),
    );
    return () => { live = false; };
  }, [objectId, listVersions, getDoc]);

  // A version's text is read when it is first shown.
  useEffect(() => {
    if (selected === 'current' || texts.has(selected)) return;
    let live = true;
    versionText(selected).then(
      (text) => live && setTexts((m) => new Map(m).set(selected, text ?? new Error('This version is gone.'))),
      (e: unknown) => live && setTexts((m) => new Map(m).set(selected, e instanceof Error ? e : new Error(String(e)))),
    );
    return () => { live = false; };
  }, [selected, texts, versionText]);

  const version = selected === 'current' ? null : versions?.find((v) => v.id === selected) ?? null;
  const text = selected === 'current' ? undefined : texts.get(selected);
  const doc = useMemo(() => (typeof text === 'string' ? parseDoc(text) : null), [text]);
  const rows: DiffRow[] = useMemo(() => {
    if (selected === 'current') return current.map((line) => ({ op: 'same', line }));
    if (!doc) return [];
    const lines = docLines(doc);
    return mode === 'changes' ? diffLines(lines, current) : lines.map((line) => ({ op: 'same', line }));
  }, [selected, doc, current, mode]);

  const flash = useCallback((ok: boolean, message: string) => {
    clearTimeout(statusTimer.current);
    setStatus({ ok, text: message });
    statusTimer.current = setTimeout(() => setStatus(null), STATUS_MS);
  }, []);

  const order: Selected[] = useMemo(() => ['current', ...(versions ?? []).map((v) => v.id)], [versions]);
  const listRef = useRef<HTMLDivElement>(null);
  // Up and Down walk the list wherever focus is (WebKit gives a clicked button no focus), but scroll the preview there.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if ((e.target as HTMLElement | null)?.closest?.('.vh-preview')) return;
      e.preventDefault();
      setSelected((s) => {
        const at = order.indexOf(s);
        return order[Math.min(Math.max(at + (e.key === 'ArrowDown' ? 1 : -1), 0), order.length - 1)] ?? s;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [order]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);

  const copy = async () => {
    if (!doc) return;
    const byId = new Map(objects.map((o) => [o.id, o.title]));
    const markdown = docToMarkdown(doc, {
      link: (id, label) => label || (id ? byId.get(id) ?? '' : ''),
      file: () => null,
      collectionName: () => null,
    });
    try {
      await navigator.clipboard.writeText(markdown);
      flash(true, 'Copied');
    } catch {
      flash(false, "Couldn't copy the text");
    }
  };

  const restore = async () => {
    if (!version || typeof text !== 'string' || busy) return;
    setBusy(true);
    try {
      const previous = await restoreVersion(objectId, text);
      showToast({
        key: 'version-restore',
        tone: 'done',
        text: `Restored the version from ${whenLabel(version.savedAt)}`,
        ...(previous !== null && {
          action: {
            label: 'Undo',
            run: () => void restoreVersion(objectId, previous).catch((e: unknown) => console.warn('[annoto] undoing a restore failed:', e)),
          },
        }),
      });
      closeVersionHistory();
    } catch (e) {
      setBusy(false);
      setStatus({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const overlayRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(overlayRef, { onEscape: closeVersionHistory });

  const groups = groupByDay(versions ?? []);
  return (
    <div className="app-overlay vh-overlay" onClick={closeVersionHistory}>
      <div className="vh" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={overlayRef} onClick={(e) => e.stopPropagation()}>
        <header className="vh__head">
          <History size={18} aria-hidden="true" className="vh__icon" />
          <h2 id={titleId} className="vh__title">Version history</h2>
          <span className="vh__note">{title}</span>
          <IconButton label="Close" onClick={closeVersionHistory}><X size={16} /></IconButton>
        </header>
        <div className="vh__body">
          <div className="vh__list" role="listbox" aria-label="Versions" ref={listRef}>
            <Row selected={selected === 'current'} onSelect={() => setSelected('current')} when="Now" label="Current version" />
            {groups.map(([day, list]) => (
              <div key={day} role="group" aria-label={day}>
                <div className="vh__day" aria-hidden="true">{day}</div>
                {list.map((v) => (
                  <Row
                    key={v.id}
                    selected={selected === v.id}
                    onSelect={() => setSelected(v.id)}
                    when={timeLabel(v.savedAt)}
                    label={deviceLabel(v.device, own)}
                    reason={REASONS[v.reason]}
                  />
                ))}
              </div>
            ))}
            {versions?.length === 0 ? (
              <p className="vh__empty">No earlier versions yet. Annoto keeps one when you come back to a note after a pause, and before a sync merge, an import or a restore changes it.</p>
            ) : null}
          </div>
          <section className="vh-preview" aria-label="Preview" tabIndex={0}>
            {selected === 'current' ? null : (
              <div className="vh-preview__bar">
                <Tabs
                  variant="segmented"
                  value={mode}
                  onChange={(id) => setMode(id as 'changes' | 'version')}
                  tabs={[{ id: 'changes', label: 'Changes since' }, { id: 'version', label: 'This version' }]}
                />
                {mode === 'changes' ? (
                  <span className="vh-preview__legend"><ins>Added</ins><del>Removed</del><span>since this version</span></span>
                ) : null}
              </div>
            )}
            {text instanceof Error ? <p className="vh-preview__empty" role="alert">{text.message}</p>
              : selected !== 'current' && text === undefined ? null
              : selected !== 'current' && !doc ? <p className="vh-preview__empty" role="alert">This version can't be read.</p>
              : rows.length === 0 ? <p className="vh-preview__empty">This version is empty.</p>
              : mode === 'changes' && selected !== 'current' && rows.every((r) => r.op === 'same') ? (
                <><p className="vh-preview__same">No changes in the text since this version.</p><VersionLines rows={rows} /></>
              ) : <VersionLines rows={rows} />}
          </section>
        </div>
        <footer className="vh__foot">
          <span className="vh__local">Versions stay on this device. They don't sync.</span>
          <span className="vh__status" data-ok={status?.ok ?? true} role="status">
            {status ? <>{status.ok ? <Check size={14} aria-hidden="true" /> : null}{status.text}</> : null}
          </span>
          {version ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => void copy()} disabled={!doc}>Copy text</Button>
              <Button size="sm" onClick={() => void restore()} disabled={!doc || busy}>Restore this version</Button>
            </>
          ) : null}
        </footer>
      </div>
    </div>
  );
}

function groupByDay(versions: readonly DocVersion[]): [string, DocVersion[]][] {
  const groups = new Map<string, DocVersion[]>();
  for (const v of versions) {
    const day = dayLabel(v.savedAt);
    const list = groups.get(day) ?? [];
    list.push(v);
    groups.set(day, list);
  }
  return [...groups];
}

interface RowProps {
  selected: boolean;
  onSelect: () => void;
  when: string;
  label: string;
  reason?: string | null;
}

function Row({ selected, onSelect, when, label, reason }: RowProps): ReactElement {
  return (
    <button type="button" role="option" aria-selected={selected} className="vh-row" onClick={onSelect}>
      <span className="vh-row__when">{when}</span>
      <span className="vh-row__who">{label}</span>
      {reason ? <span className="vh-row__why">{reason}</span> : null}
    </button>
  );
}

/** The open history, over the whole window (historyStore). */
export function VersionHistory(): ReactElement | null {
  const objectId = useVersionHistory((s) => s.objectId);
  return objectId ? <VersionHistoryDialog key={objectId} objectId={objectId} /> : null;
}
