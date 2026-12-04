import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { Check } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { SettingRow } from './SettingRow';
import { shortcutLabel } from './keys';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { todayIso } from '../../lib/date/day';
import { desktopExport, exportErrorText, type ExportBridge } from '../../lib/export/desktop';
import { ATTACHMENTS_FOLDER, exportWorkspace, type ExportSummary } from '../../lib/export/exportRun';
import { safeFileName } from '../../lib/export/fileNames';
import { missingFilesText, workspaceSource } from '../export/useExportObject';

type Run =
  | { kind: 'idle' }
  | { kind: 'running'; done: number; total: number }
  | { kind: 'done'; folder: string; summary: ExportSummary }
  | { kind: 'error'; message: string };

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The folders an export makes, with how many notes each gets: what the person is about to write. */
function useFolders(): { name: string; notes: number }[] {
  const objects = useWorkspaceSelector((s) => s.objects);
  const types = useWorkspaceSelector((s) => s.objectTypes);
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of objects) counts.set(o.typeId, (counts.get(o.typeId) ?? 0) + 1);
    return types
      .filter((t) => counts.has(t.id))
      .map((t) => ({ name: safeFileName(t.name, 'Objects'), notes: counts.get(t.id)! }))
      .sort((a, b) => b.notes - a.notes || a.name.localeCompare(b.name));
  }, [objects, types]);
}

function Mark({ tone }: { tone: 'ok' | 'busy' | 'todo' | 'idle' }): ReactElement {
  return <span className={`setup-row__mark setup-row__mark--${tone}`} aria-hidden="true">{tone === 'ok' ? <Check /> : tone === 'todo' ? '!' : null}</span>;
}

/** Settings › Export (issue #32): everything as plain Markdown, in a folder the person chooses. */
export function ExportSection({ bridge = desktopExport }: { bridge?: ExportBridge }): ReactElement {
  const store = useWorkspaceStoreApi();
  const folders = useFolders();
  const total = useWorkspaceSelector((s) => s.objects.length);
  const [run, setRun] = useState<Run>({ kind: 'idle' });
  const folderName = `Annoto export ${todayIso()}`;

  async function start(): Promise<void> {
    try {
      const folder = await bridge.chooseFolder(folderName);
      if (!folder) return;
      setRun({ kind: 'running', done: 0, total });
      const summary = await exportWorkspace(workspaceSource(store.getState()), bridge.sink, (p) => setRun({ kind: 'running', ...p }));
      setRun({ kind: 'done', folder, summary });
    } catch (e) {
      setRun({ kind: 'error', message: exportErrorText(e) });
    }
  }

  const exportButton = (label: string) => (
    <Button variant={run.kind === 'done' ? 'ghost' : 'primary'} size="sm" disabled={run.kind === 'running'} onClick={() => void start()}>{label}</Button>
  );
  let row: ReactNode;
  switch (run.kind) {
    case 'idle':
      row = <SettingRow lead={<Mark tone="idle" />} name="Export everything" about={`${plural(total, 'object')}, one Markdown file each`}>{exportButton('Export…')}</SettingRow>;
      break;
    case 'running': {
      const share = run.total ? run.done / run.total : 0;
      const bar = (
        <span className="setup-row__bar" role="progressbar" aria-label="Export" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(share * 100)}>
          <span style={{ transform: `scaleX(${share})` }} />
        </span>
      );
      row = <SettingRow lead={<Mark tone="busy" />} name="Exporting…" about={`${run.done} of ${plural(run.total, 'note')}`} extra={bar}>{exportButton('Exporting…')}</SettingRow>;
      break;
    }
    case 'done': {
      const { notes, files } = run.summary;
      const about = (
        <>
          <span className="export-path">{run.folder}</span>
          {missingFilesText(run.summary) ? <span className="setup-row__line">{missingFilesText(run.summary)}</span> : null}
        </>
      );
      row = (
        <SettingRow lead={<Mark tone="ok" />} name={`Exported ${plural(notes, 'note')}${files ? ` and ${plural(files, 'file')}` : ''}`} about={about}>
          <Button variant="secondary" size="sm" onClick={() => void bridge.reveal().catch((e: unknown) => setRun({ kind: 'error', message: exportErrorText(e) }))}>Show folder</Button>
          {exportButton('Export again')}
        </SettingRow>
      );
      break;
    }
    case 'error':
      row = <SettingRow lead={<Mark tone="todo" />} name="Couldn't export" about={run.message}>{exportButton('Try again')}</SettingRow>;
      break;
  }

  return (
    <>
      <h2 className="settings__title">Export</h2>
      <p className="settings__text">Your notes as plain Markdown files. They open in Obsidian or any text editor, and stay yours wherever you take them.</p>
      <ul className="setup-list">{row}</ul>
      <h3 className="settings__sub">What you get</h3>
      <div className="export-tree" aria-label="Folders the export makes">
        <span className="export-tree__root">{folderName}/</span>
        {folders.map((f) => (
          <span key={f.name} className="export-tree__row"><span>{f.name}/</span><span className="export-tree__n">{plural(f.notes, 'note')}</span></span>
        ))}
        <span className="export-tree__row"><span>{ATTACHMENTS_FOLDER}/</span><span className="export-tree__n">images and audio</span></span>
      </div>
      <p className="settings__text export-hint">
        Each note keeps its type, tags, dates and properties at the top, links as [[Title]] and to-dos as checkboxes.
        To export one object, choose Export as Markdown in its menu or find it with {shortcutLabel('search')}.
      </p>
    </>
  );
}
