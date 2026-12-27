import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { History, List } from 'lucide-react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useRunningSync } from '../../stores/syncController';
import type { DocVersion } from '../../lib/db/VersionRepo';
import { docToMarkdown } from '../../lib/export/markdown';
import { diffLines, docLines, type DiffRow, type DocLine } from '../../lib/history/versionDiff';
import { changeShort, changeText } from '../../lib/history/timeline';
import { deviceLabel, REASONS } from '../../lib/history/versionFacts';
import { objectLabel } from '../../lib/objectLabel';
import { dayLabel, timeLabel, whenLabel } from '../../lib/history/versionTime';
import { Button } from '../ui/Button';
import { CopyButton } from '../ui/CopyButton';
import { EmptyState } from '../ui/EmptyState';
import { Dialog, useDialog } from '../ui/Dialog';
import { Popover } from '../ui/Popover';
import { Tabs } from '../ui/Tabs';
import { closeVersionHistory, useVersionHistory } from './historyStore';
import { showToast } from '../toast/toastStore';
import { VersionLines } from './VersionLines';
import { VersionList } from './VersionList';
import { VersionTimeline } from './VersionTimeline';
import { useVersionTexts } from './useVersionTexts';

/** How long a failure stays beside the buttons. */
const STATUS_MS = 4000;
/** From this many versions, a date in the middle of the timeline has room. */
const MIDDLE_MARK_FROM = 4;

const NONE: DocVersion[] = [];

/** The dates under the timeline: where it starts, its middle when that is another day, and Now. */
function marksOf(versions: readonly DocVersion[]): { step: number; label: string }[] {
  const last = versions.length;
  const first = dayLabel(versions[0].savedAt);
  const step = Math.round(last / 2);
  const middle = last >= MIDDLE_MARK_FROM ? dayLabel(versions[step].savedAt) : first;
  const newest = dayLabel(versions[last - 1].savedAt);
  return [{ step: 0, label: first }, ...(middle !== first && middle !== newest ? [{ step, label: middle }] : []), { step: last, label: 'Now' }];
}

/** The note's history: a timeline of the versions kept on this device, each compared with the note as it is now.
 *  Restore puts one back (the note as it is goes to the history first), Copy text takes its words as Markdown. */
function VersionHistoryDialog({ objectId }: { objectId: string }): ReactElement {
  const listVersions = useWorkspaceSelector((s) => s.listVersions);
  const versionText = useWorkspaceSelector((s) => s.versionText);
  const restoreVersion = useWorkspaceSelector((s) => s.restoreVersion);
  const getDoc = useWorkspaceSelector((s) => s.getDoc);
  const objects = useWorkspaceSelector((s) => s.objects);
  const own = useRunningSync()?.deviceId ?? null;
  const dialog = useDialog(closeVersionHistory);
  const title = objectLabel(objects.find((o) => o.id === objectId)?.title ?? '');

  /** Oldest first, as the timeline draws them. */
  const [history, setHistory] = useState<{ versions: DocVersion[]; current: DocLine[] } | null>(null);
  /** The step chosen; null: the newest version. */
  const [step, setStep] = useState<number | null>(null);
  const [mode, setMode] = useState<'changes' | 'version'>('changes');
  const [listOpen, setListOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(statusTimer.current), []);

  useEffect(() => {
    let live = true;
    Promise.all([listVersions(objectId), getDoc(objectId)]).then(
      ([list, doc]) => live && setHistory({ versions: [...list].reverse(), current: docLines(doc) }),
      (e: unknown) => live && setStatus(`Couldn't read the history: ${String(e)}`),
    );
    return () => { live = false; };
  }, [objectId, listVersions, getDoc]);

  const versions = history?.versions ?? NONE;
  const current = history?.current;
  const last = versions.length;
  const at = step ?? Math.max(last - 1, 0);
  const version = versions[at] ?? null; // null: the note as it is now
  const { texts, changes } = useVersionTexts(versions, current ?? [], at, versionText);
  const text = version ? texts.get(version.id) : undefined;
  const read = text && 'doc' in text ? text : null;

  const rows: DiffRow[] = useMemo(() => {
    const lines = version ? read?.lines : current;
    if (!lines) return [];
    if (version && mode === 'changes') return diffLines(lines, current ?? []);
    return lines.map((line) => ({ op: 'same', line }));
  }, [version, read, current, mode]);
  const broken = useMemo(
    () => new Set(versions.flatMap((v, i) => { const t = texts.get(v.id); return t && 'error' in t ? [i] : []; })),
    [versions, texts],
  );

  const change = changes.get(at);
  const when = version ? `${dayLabel(version.savedAt)}, ${timeLabel(version.savedAt)}` : 'Now';
  const size = broken.has(at) ? "can't be read" : at === 0 && version ? 'the oldest version' : change ? changeText(change) : null;
  const facts = [
    version ? deviceLabel(version.device, own) : 'The note as it is',
    version ? REASONS[version.reason] : null,
    at === 0 && version ? 'Oldest version' : change ? changeShort(change) : null,
  ].filter(Boolean).join(' · ');
  const compared = !!version && mode === 'changes' && !!read;
  const unchanged = compared && rows.every((r) => r.op === 'same');

  // The timeline takes the focus once the versions are in, so the keys work at once.
  const track = useRef<HTMLDivElement>(null);
  const hasVersions = last > 0;
  useEffect(() => {
    if (hasVersions) track.current?.focus({ preventScroll: true });
  }, [hasVersions]);

  const listAnchor = useRef<HTMLSpanElement>(null);
  const closeList = (refocus: boolean) => {
    setListOpen(false);
    if (refocus) listAnchor.current?.querySelector('button')?.focus();
  };
  const pickFromList = (chosen: number) => {
    setStep(chosen);
    setListOpen(false);
    track.current?.focus({ preventScroll: true });
  };

  const say = useCallback((failure: string) => {
    clearTimeout(statusTimer.current);
    setStatus(failure);
    statusTimer.current = setTimeout(() => setStatus(null), STATUS_MS);
  }, []);

  const asMarkdown = (): string => {
    if (!read) return '';
    const byId = new Map(objects.map((o) => [o.id, o.title]));
    return docToMarkdown(read.doc, {
      link: (id, label) => label || (id ? byId.get(id) ?? '' : ''),
      file: () => null,
      collectionName: () => null,
    });
  };

  const restore = async () => {
    if (!version || !read || busy) return;
    setBusy(true);
    try {
      const previous = await restoreVersion(objectId, JSON.stringify(read.doc));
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
      dialog.close();
    } catch (e) {
      setBusy(false);
      setStatus(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Dialog
      control={dialog}
      size="lg"
      className="vh"
      bodyClassName="vh__body"
      icon={<History />}
      title="Version history"
      meta={title}
      footer={
        <>
          <span className="an-dialog__note">Versions stay on this device. They don't sync.</span>
          <span className="vh__status" role="alert">{status}</span>
          {hasVersions ? (
            // Off, not gone, on the note as it is: the footer keeps its height, so the timeline doesn't move mid-drag.
            <span className="vh__actions">
              <CopyButton text={asMarkdown} disabled={!read} onFail={() => say("Couldn't copy the text")}>Copy text</CopyButton>
              <Button onClick={() => void restore()} disabled={!read || busy}>Restore this version</Button>
            </span>
          ) : null}
        </>
      }
    >
      {hasVersions ? (
        <div className="vh-at">
          <div className="vh-at__what">
            <p className="vh-at__when">{when}</p>
            <p className="vh-at__facts">{facts}</p>
          </div>
          <span className="vh-at__all" ref={listAnchor} data-popover-root>
            <Button variant="ghost" size="sm" leadingIcon={<List aria-hidden="true" />} aria-haspopup="dialog" aria-expanded={listOpen}
              onClick={() => setListOpen((open) => !open)}>
              All versions
            </Button>
            {listOpen ? (
              <Popover label="All versions" align="end" onClose={closeList}>
                <VersionList versions={versions} value={at} own={own} onPick={pickFromList} onClose={() => closeList(true)} />
              </Popover>
            ) : null}
          </span>
          <div className="vh-at__mode" data-off={version ? undefined : true}>
            <Tabs
              variant="segmented"
              value={mode}
              onChange={(id) => setMode(id as 'changes' | 'version')}
              tabs={[{ id: 'changes', label: 'Changes since' }, { id: 'version', label: 'This version' }]}
            />
            {/* Said here, not above the text, so the text holds still from one version to the next. */}
            {unchanged ? <span className="vh-at__legend">No changes in the text since this version.</span>
              : mode === 'changes' ? <span className="vh-at__legend"><ins>Added</ins><del>Removed</del><span>since this version</span></span>
              : null}
          </div>
        </div>
      ) : history ? (
        <EmptyState className="vh__empty" icon={<History />} title="No earlier versions yet"
          hint="Annoto keeps one when you come back to a note after a pause, and before a sync merge, an import, a restore or your AI changes it." />
      ) : null}
      <section className="vh-preview" aria-label="Preview" tabIndex={0} aria-busy={!history || (!!version && !text)}>
        {/* Nothing until this version's own text is in: never another's under its date. */}
        {!history || (version && !text) ? null
          : text && 'error' in text ? <p className="vh-preview__empty" role="alert">{text.error}</p>
          : rows.length === 0 ? <p className="vh-preview__empty">This version is empty</p>
          // Keyed by version, so the marked words fade in again at each step; the scroll stays.
          : <VersionLines key={`${at}-${mode}`} rows={rows} />}
      </section>
      {hasVersions ? (
        <VersionTimeline
          ref={track}
          last={last}
          value={at}
          onChange={setStep}
          valueText={[when, version ? null : 'the note as it is', size].filter(Boolean).join(', ')}
          changes={changes}
          broken={broken}
          marks={marksOf(versions)}
        />
      ) : null}
    </Dialog>
  );
}

/** The open history, over the whole window (historyStore). */
export function VersionHistory(): ReactElement | null {
  const objectId = useVersionHistory((s) => s.objectId);
  return objectId ? <VersionHistoryDialog key={objectId} objectId={objectId} /> : null;
}
