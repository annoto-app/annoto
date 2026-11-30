import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Check } from '../../lib/icons/ui';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Button } from '../ui/Button';
import { useListenSelector } from '../../stores/ListenContext';
import type { ModelState } from '../../lib/listen/types';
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

export function ModelRow({ name, about, model, queued, retry }: { name: string; about: string; model: ModelState; queued: string; retry: () => void }): ReactElement {
  switch (model.state) {
    case 'ready':
      return <Row tone="ok" name={name} about={about}><State>Ready</State></Row>;
    case 'downloading': {
      const percent = Math.floor(model.progress * 100);
      const bar = (
        <span className="setup-row__bar" role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span style={{ transform: `scaleX(${model.progress})` }} />
        </span>
      );
      return <Row tone="busy" name={name} about={about} extra={bar}><State>{`${percent}%`}</State></Row>;
    }
    case 'missing':
      return <Row tone="idle" name={name} about={`${about}${queued}`}><State>waiting</State></Row>;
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
        <ModelRow name="Summary model" about="Qwen3.5-2B by Qwen, Apache-2.0 · 1.3 GB" model={summaryModel} queued=" · after the speech model" retry={retry} />
      </ul>
      <Permissions busy={busy} />
      <h3 className="settings__sub">Check</h3>
      <RecordingCheck busy={busy} />
      {coming ? <p className="settings__text setup-note">You can record already: what isn't ready yet is done when you stop.</p> : null}
    </>
  );
}
