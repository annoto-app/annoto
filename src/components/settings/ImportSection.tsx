import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Check } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { SettingRow } from './SettingRow';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { desktopImport, type ImportBridge } from '../../lib/import/desktop';
import { planImport, type ImportPlan, type ImportSource, type ImportWarning, type WarningKind } from '../../lib/import/plan';
import type { DuplicateMode, ImportSummary } from '../../lib/import/importRun';
import { previewOf, type ImportPreview } from '../../lib/import/preview';
import { exportErrorText } from '../../lib/export/desktop';

type Step =
  | { kind: 'idle' }
  | { kind: 'reading'; done: number; total: number }
  | { kind: 'preview'; plan: ImportPlan; source: ImportSource }
  | { kind: 'importing'; done: number; total: number }
  | { kind: 'done'; summary: ImportSummary; warnings: ImportWarning[] }
  | { kind: 'error'; message: string };

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** `n` with the words that agree with it: `say(1, 'link stays', 'links stay')`. */
const say = (n: number, one: string, many: string): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** What each kind of warning means for the notes, said once for all of its notes. */
const WARNING_TEXT: Record<WarningKind, (n: number) => string> = {
  unreadable: (n) => `${say(n, "note couldn't", "notes couldn't")} be read (not text, or over 5 MB) and stay out.`,
  frontMatter: (n) => `${say(n, 'note has', 'notes have')} front matter lines Annoto couldn't read. The rest comes over.`,
  missingLink: (n) => `${say(n, 'link points', 'links point')} to a note that isn't in the folder or in Annoto, and stays as text.`,
  missingFile: (n) => `${say(n, 'file a note shows is', 'files the notes show are')} missing or over 25 MB, and stay as text.`,
  otherFile: (n) => `${say(n, 'link points', 'links point')} to a file a note can't show, like a PDF or a video, and stays as text.`,
  propertyText: (n) => `${say(n, "value doesn't", "values don't")} fit its property and goes to a “(text)” property beside it.`,
  propertyList: (n) => `${say(n, 'page or day has', 'pages and days have')} properties, which they can't hold: they open the text as a list.`,
};
/** Paths shown under a warning before "and N more". */
const SHOWN_PATHS = 50;

function Mark({ tone }: { tone: 'ok' | 'busy' | 'todo' | 'idle' }): ReactElement {
  return <span className={`setup-row__mark setup-row__mark--${tone}`} aria-hidden="true">{tone === 'ok' ? <Check /> : tone === 'todo' ? '!' : null}</span>;
}

function Bar({ done, total, label }: { done: number; total: number; label: string }): ReactElement {
  const share = total ? done / total : 0;
  return (
    <span className="setup-row__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(share * 100)}>
      <span style={{ transform: `scaleX(${share})` }} />
    </span>
  );
}

/** Warnings by kind: what happened, then the notes it happened in, folded. */
function Warnings({ warnings }: { warnings: ImportWarning[] }): ReactElement | null {
  if (!warnings.length) return null;
  const groups = new Map<WarningKind, ImportWarning[]>();
  for (const w of warnings) groups.set(w.kind, [...(groups.get(w.kind) ?? []), w]);
  return (
    <>
      <h3 className="settings__sub">What comes over differently</h3>
      <ul className="import-warnings">
        {[...groups].map(([kind, list]) => (
          <li key={kind}>
            <details>
              <summary>{WARNING_TEXT[kind](list.length)}</summary>
              <ul className="import-warnings__paths">
                {list.slice(0, SHOWN_PATHS).map((w, i) => <li key={i}>{w.path}{w.detail ? <span> · {w.detail}</span> : null}</li>)}
                {list.length > SHOWN_PATHS ? <li>and {(list.length - SHOWN_PATHS).toLocaleString()} more</li> : null}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}

interface PreviewProps {
  plan: ImportPlan;
  p: ImportPreview;
  mode: DuplicateMode;
  onMode: (m: DuplicateMode) => void;
}

function Preview({ plan, p, mode, onMode }: PreviewProps): ReactElement {
  const facts = [
    p.days ? `${say(p.days, 'daily note goes to its day', 'daily notes go to their days')}.` : '',
    p.addedToDays ? `${say(p.addedToDays, 'daily note adds its text', 'daily notes add their text')} to the end of its day.` : '',
    p.files ? `${say(p.files, 'image or audio file is', 'images and audio files are')} copied into Annoto.` : '',
    p.newTypes.length ? `New ${p.newTypes.length === 1 ? 'type' : 'types'}: ${p.newTypes.join(', ')}.` : '',
    p.newProperties ? `${say(p.newProperties, 'new property comes', 'new properties come')} from the front matter.` : '',
  ].filter(Boolean);
  return (
    <>
      {facts.length ? <ul className="import-facts">{facts.map((f) => <li key={f}>{f}</li>)}</ul> : null}
      {p.duplicates ? (
        <fieldset className="import-dupes">
          <legend className="settings__sub">Already in Annoto</legend>
          <p className="settings__text">
            {say(p.duplicates, 'note has', 'notes have')} the type and title of an object you have, or came from an Annoto export of it.
          </p>
          <div className="settings__seg" role="radiogroup" aria-label="Notes already in Annoto">
            <label className="settings__seg-opt"><input type="radio" name="import-dupes" checked={mode === 'skip'} onChange={() => onMode('skip')} />Leave them</label>
            <label className="settings__seg-opt"><input type="radio" name="import-dupes" checked={mode === 'copy'} onChange={() => onMode('copy')} />Import copies</label>
          </div>
        </fieldset>
      ) : null}
      <Warnings warnings={plan.warnings} />
    </>
  );
}

/** Settings › Import: a folder of Markdown notes (an Obsidian vault, an Annoto export) or one note, with a preview first. */
export function ImportSection({ bridge = desktopImport }: { bridge?: ImportBridge }): ReactElement {
  const store = useWorkspaceStoreApi();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [mode, setMode] = useState<DuplicateMode>('skip');
  const abort = useRef<AbortController | null>(null);

  async function choose(pick: () => Promise<ImportSource | null>): Promise<void> {
    try {
      const source = await pick();
      if (!source) return;
      abort.current = new AbortController();
      setMode('skip');
      setStep({ kind: 'reading', done: 0, total: 0 });
      const plan = await planImport(source, store.getState().importWorkspace(), { signal: abort.current.signal, onProgress: (p) => setStep({ kind: 'reading', ...p }) });
      setStep({ kind: 'preview', plan, source });
    } catch (e) {
      setStep(e instanceof DOMException && e.name === 'AbortError' ? { kind: 'idle' } : { kind: 'error', message: exportErrorText(e) });
    }
  }

  async function start(plan: ImportPlan, source: ImportSource, total: number): Promise<void> {
    abort.current = new AbortController();
    setStep({ kind: 'importing', done: 0, total });
    try {
      const summary = await store.getState().importNotes(plan, source, mode, { signal: abort.current.signal, onProgress: (p) => setStep({ kind: 'importing', ...p }) });
      setStep({ kind: 'done', summary, warnings: [...plan.warnings, ...summary.warnings] });
    } catch (e) {
      setStep({ kind: 'error', message: exportErrorText(e) });
    }
  }

  const pickers = (again: boolean) => (
    <>
      <Button variant="secondary" size="sm" onClick={() => void choose(bridge.chooseFile)}>{again ? 'Another note…' : 'One note…'}</Button>
      <Button variant={again ? 'secondary' : 'primary'} size="sm" onClick={() => void choose(bridge.chooseFolder)}>{again ? 'Another folder…' : 'Choose folder…'}</Button>
    </>
  );
  const stop = <Button variant="ghost" size="sm" onClick={() => abort.current?.abort()}>Cancel</Button>;
  let row: ReactNode;
  let below: ReactNode = null;
  switch (step.kind) {
    case 'idle':
      row = <SettingRow lead={<Mark tone="idle" />} name="Import Markdown" about="A folder of notes, an Obsidian vault or an Annoto export">{pickers(false)}</SettingRow>;
      break;
    case 'reading':
      row = <SettingRow lead={<Mark tone="busy" />} name="Reading notes…" about={step.total ? `${Math.floor((step.done / step.total) * 100)}%` : 'Listing the folder'} extra={<Bar {...step} label="Reading notes" />}>{stop}</SettingRow>;
      break;
    case 'preview': {
      const { plan, source } = step;
      const p = previewOf(plan, mode);
      row = (
        <SettingRow lead={<Mark tone="idle" />} name={p.notes ? `Ready to import ${count(p.notes, 'note')}` : 'Nothing new to import'} about={<span className="export-path">{plan.label}</span>}>
          <Button variant="ghost" size="sm" onClick={() => setStep({ kind: 'idle' })}>Cancel</Button>
          <Button variant="primary" size="sm" disabled={!p.notes && !p.addedToDays} autoFocus onClick={() => void start(plan, source, p.notes + p.addedToDays)}>Import</Button>
        </SettingRow>
      );
      below = <Preview plan={plan} p={p} mode={mode} onMode={setMode} />;
      break;
    }
    case 'importing':
      row = <SettingRow lead={<Mark tone="busy" />} name="Importing…" about={`${step.done.toLocaleString()} of ${count(step.total, 'note')}`} extra={<Bar {...step} label="Import" />}>{stop}</SettingRow>;
      break;
    case 'done': {
      const { notes, files, addedToDays, skipped, cancelled } = step.summary;
      const lines = [
        addedToDays ? `${say(addedToDays, 'day got', 'days got')} text added at the end.` : '',
        skipped ? `${say(skipped, 'note was already in Annoto and stayed as it was', 'notes were already in Annoto and stayed as they were')}.` : '',
        cancelled ? 'Cancelled: the notes imported until then stay.' : '',
      ].filter(Boolean);
      row = (
        <SettingRow lead={<Mark tone={cancelled ? 'todo' : 'ok'} />} name={`Imported ${count(notes, 'note')}${files ? ` and ${count(files, 'file')}` : ''}`}
          about={lines.length ? lines.join(' ') : 'Find them in the sidebar under their type.'}>
          {pickers(true)}
        </SettingRow>
      );
      below = <Warnings warnings={step.warnings} />;
      break;
    }
    case 'error':
      row = <SettingRow lead={<Mark tone="todo" />} name="Couldn't import" about={step.message}>{pickers(true)}</SettingRow>;
      break;
  }

  return (
    <>
      <h2 className="settings__title">Import</h2>
      <p className="settings__text">
        Bring in notes written elsewhere as Markdown. Front matter becomes properties, #tags become tags, [[links]] link
        the imported notes, and images come along. The folder itself is only read.
      </p>
      <ul className="setup-list">{row}</ul>
      {below}
    </>
  );
}
