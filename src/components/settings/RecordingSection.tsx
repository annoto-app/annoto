import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Check } from '../../lib/icons/ui';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Button } from '../ui/Button';
import { useListenSelector } from '../../stores/ListenContext';
import type { ModelState, SummaryEngine, SummaryModelState } from '../../lib/listen/types';
import { RecordingCheck } from './RecordingCheck';
import { SettingRow } from './SettingRow';

const PRIVACY = 'x-apple.systempreferences:com.apple.preference.security?';
const MIC_SETTINGS = `${PRIVACY}Privacy_Microphone`;
const CALL_SETTINGS = `${PRIVACY}Privacy_ScreenCapture`;
/** How often the page reads the microphone again while it waits on System Settings. */
const RECHECK_MS = 2000;

type Tone = 'ok' | 'busy' | 'todo' | 'idle';

/** A setup row with its status circle (settings spec §4). */
function Row({ tone, name, about, children, extra }: { tone: Tone; name: string; about: ReactNode; children?: ReactNode; extra?: ReactNode }): ReactElement {
  const mark = <span className={`setup-row__mark setup-row__mark--${tone}`} aria-hidden="true">{tone === 'ok' ? <Check /> : tone === 'todo' ? '!' : null}</span>;
  return <SettingRow lead={mark} name={name} about={about} extra={extra}>{children}</SettingRow>;
}

const State = ({ children }: { children: ReactNode }) => <span className="setup-row__state">{children}</span>;

/** Bytes as the settings show sizes: "2.7 GB". */
const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`;
/** A computer's memory as it is sold: "16 GB". */
const ramGb = (bytes: number): string => `${Math.round(bytes / 2 ** 30)} GB`;

/** Why this computer runs the summary model it does. */
function why(engine: SummaryEngine): string {
  switch (engine.reason) {
    case 'gpu': return `The larger model, as this computer has a graphics chip and ${ramGb(engine.ram)} of memory`;
    case 'low-memory': return `The smaller model, as the larger one needs 16 GB of memory and this computer has ${ramGb(engine.ram)}`;
    case 'no-gpu': return 'The smaller model, as this computer has no graphics chip Annoto can use';
  }
}

function Bar({ label, progress }: { label: string; progress: number }): ReactElement {
  return (
    <span className="setup-row__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(progress * 100)}>
      <span style={{ transform: `scaleX(${progress})` }} />
    </span>
  );
}

interface ModelRowProps {
  name: string;
  about: string;
  model: ModelState;
  queued: string;
  retry: () => void;
  /** The download's size, to say how much of it has come. */
  bytes?: number;
  /** Lines under `about`. */
  notes?: string[];
}

const Lines = ({ notes }: { notes: string[] }) => <>{notes.map((n) => <span key={n} className="setup-row__line">{n}</span>)}</>;

export function ModelRow({ name, about, model, queued, retry, bytes, notes = [] }: ModelRowProps): ReactElement {
  const extra = (more?: ReactNode) => (notes.length || more ? <><Lines notes={notes} />{more}</> : undefined);
  switch (model.state) {
    case 'ready':
      return <Row tone="ok" name={name} about={about} extra={extra()}><State>Ready</State></Row>;
    case 'downloading': {
      const percent = Math.floor(model.progress * 100);
      const done = bytes ? ` · ${(model.progress * bytes / 1e9).toFixed(1)} of ${gb(bytes)}` : '';
      return <Row tone="busy" name={name} about={about} extra={extra(<Bar label={name} progress={model.progress} />)}><State>{`${percent}%${done}`}</State></Row>;
    }
    case 'missing':
      return <Row tone="idle" name={name} about={`${about}${queued}`} extra={extra()}><State>waiting</State></Row>;
    case 'failed':
      return (
        <Row tone="todo" name={name} about={model.message}>
          <Button variant="ghost" size="sm" onClick={retry}>Try again</Button>
        </Row>
      );
    case 'unavailable':
      return <Row tone="idle" name={name} about="Summaries are not available on this computer" />;
  }
}

/** Dictation's writing pass always runs the smaller model: the larger takes seconds a sentence. */
const DICTATION_MODEL = 'Qwen3.5-2B';

/** What the summary row says under its model: why this one and what it takes, or how the larger one is coming. */
function summaryNotes({ state, engine, upgrade }: SummaryModelState): string[] {
  if (!engine) return [];
  if (!upgrade) {
    const takes = `${why(engine)} · about ${gb(engine.memory)} of ${engine.reason === 'no-gpu' ? 'memory' : 'it'} while it writes`;
    return engine.reason === 'gpu' ? [takes, `Dictation keeps ${DICTATION_MODEL}: it answers faster`] : [takes];
  }
  const larger = `${upgrade.name} (${gb(upgrade.bytes)}) for the graphics chip`;
  if (state !== 'ready') return [`Then ${larger}`];
  switch (upgrade.state) {
    case 'downloading': return [`Getting ${upgrade.name} for the graphics chip: ${Math.floor(upgrade.progress * 100)}% of ${gb(upgrade.bytes)} · ${engine.name} writes until then`];
    case 'failed': return [`Couldn't get ${upgrade.name} (${upgrade.message}) · ${engine.name} writes meanwhile`];
    default: return [`Next: ${larger} · ${engine.name} writes until then`];
  }
}

/** The summary model: which one this computer runs and why, what it takes, and its download. */
export function SummaryModelRow({ model, retry }: { model: SummaryModelState; retry: () => void }): ReactElement {
  const { engine, upgrade } = model;
  const about = engine ? `${engine.name} by Qwen, Apache-2.0 · ${gb(engine.bytes)}` : 'Writes the summaries on this computer';
  const notes = summaryNotes(model);
  if (model.state === 'ready' && upgrade?.state === 'downloading') {
    return <Row tone="ok" name="Summary model" about={about} extra={<><Lines notes={notes} /><Bar label={upgrade.name} progress={upgrade.progress} /></>}><State>Ready</State></Row>;
  }
  if (model.state === 'ready' && upgrade?.state === 'failed') {
    return <Row tone="ok" name="Summary model" about={about} extra={<Lines notes={notes} />}><Button variant="ghost" size="sm" onClick={retry}>Try again</Button></Row>;
  }
  return <ModelRow name="Summary model" about={about} model={model} queued=" · after the speech model" retry={retry} bytes={engine?.bytes} notes={notes} />;
}

/** The microphone and call audio (macOS): allowed, to ask, or turned off in System Settings. */
export function Permissions({ busy }: { busy: boolean }): ReactElement | null {
  const permissions = useListenSelector((s) => s.permissions);
  const callAudio = useListenSelector((s) => s.callAudio);
  const runCheck = useListenSelector((s) => s.runCheck);
  const recheck = useListenSelector((s) => s.recheck);
  const setCallAudio = useListenSelector((s) => s.setCallAudio);
  const askMicAgain = useListenSelector((s) => s.askMicAgain);
  const [micError, setMicError] = useState<string | null>(null);
  // An answer given in System Settings (or in macOS's own prompt) may not bring the window back
  // into focus: while the microphone waits on one, read it again now and then.
  const micPending = permissions.mic === 'undetermined' || permissions.mic === 'denied';
  useEffect(() => {
    if (!micPending) return;
    const id = setInterval(() => void recheck().catch(() => {}), RECHECK_MS);
    return () => clearInterval(id);
  }, [micPending, recheck]);
  if (permissions.mic === 'none') return null;
  const settings = (url: string, then?: () => void) => (
    <Button variant="ghost" size="sm" onClick={() => { void openUrl(url); then?.(); }}>Open System Settings</Button>
  );
  const allow = (sources: 'mic' | 'call') => <Button variant="primary" size="sm" disabled={busy} onClick={() => void runCheck(sources, 1)}>Allow</Button>;

  const mic = {
    granted: <Row tone="ok" name="Microphone" about="Your voice"><State>Allowed</State></Row>,
    undetermined: <Row tone="todo" name="Microphone" about="Your voice">{allow('mic')}</Row>,
    denied: (
      <Row tone="todo" name="Microphone" about={micError ?? 'Off in System Settings, or allowed for an earlier build of Annoto'}>
        <Button variant="primary" size="sm" disabled={busy}
          onClick={() => { setMicError(null); void askMicAgain().catch((e: unknown) => setMicError(e instanceof Error ? e.message : String(e))); }}>
          Ask again
        </Button>
        {settings(MIC_SETTINGS)}
      </Row>
    ),
    restricted: <Row tone="idle" name="Microphone" about="Not allowed on this Mac" />,
  }[permissions.mic];

  const callAbout = 'The others in Meet, Zoom or Teams';
  let call: ReactElement | null = null;
  if (permissions.call === 'unavailable') call = <Row tone="idle" name="Call audio" about="Needs macOS 14.6 or later" />;
  else if (permissions.call === 'askable') {
    call = {
      never: <Row tone="todo" name="Call audio" about={`${callAbout} · macOS asks once`}>{allow('call')}</Row>,
      asked: <Row tone="idle" name="Call audio" about={`${callAbout} · asked — Test checks it`}><State>Asked</State></Row>,
      heard: <Row tone="ok" name="Call audio" about={callAbout}><State>Allowed</State></Row>,
      silent: <Row tone="todo" name="Call audio" about="The last call was silent — allow Annoto under Screen & System Audio Recording">{settings(CALL_SETTINGS, () => setCallAudio('asked'))}</Row>,
    }[callAudio];
  }

  return (
    <>
      <h3 className="settings__sub">Permissions</h3>
      <ul className="setup-list">{mic}{call}</ul>
    </>
  );
}

/** Settings › Meeting recording (settings spec §4): the models, the permissions, a 5-second test. */
export function RecordingSection(): ReactElement {
  const model = useListenSelector((s) => s.model);
  const summaryModel = useListenSelector((s) => s.summaryModel);
  const retryModel = useListenSelector((s) => s.retryModel);
  const recheck = useListenSelector((s) => s.recheck);
  // The page may open after System Settings changed something: read the permissions now.
  useEffect(() => { void recheck().catch(() => {}); }, [recheck]);
  const status = useListenSelector((s) => s.status);
  const checking = useListenSelector((s) => !!s.check && !s.check.done);
  const busy = status !== 'idle' || checking;
  const retry = () => void retryModel();
  const coming = [model, summaryModel].some((m) => m.state !== 'ready' && m.state !== 'unavailable');
  return (
    <>
      <h2 className="settings__title">Meeting recording</h2>
      <p className="settings__text">Annoto transcribes and summarizes your meetings on this computer — no audio or text leaves it. Set up once.</p>
      <h3 className="settings__sub">Models</h3>
      <ul className="setup-list">
        <ModelRow name="Speech model" about="Parakeet by NVIDIA, CC BY 4.0 · 670 MB · 25 languages" model={model} queued="" retry={retry} />
        <SummaryModelRow model={summaryModel} retry={retry} />
      </ul>
      <Permissions busy={busy} />
      <h3 className="settings__sub">Check</h3>
      <RecordingCheck busy={busy} />
      {coming ? <p className="settings__text setup-note">You can record already: what isn't ready yet is done when you stop.</p> : null}
    </>
  );
}
