import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';
import { Input } from '../ui/Input';
import { Tag } from '../ui/Tag';
import { Check } from '../../lib/icons/ui';
import { useListenSelector } from '../../stores/ListenContext';
import { useNav } from '../../stores/NavContext';
import { addDictionaryWord, removeDictionaryWord, useDictionary } from '../../lib/dictation/vocabulary';
import { canType, setAnywhere, useAnywhereOn } from '../../lib/dictation/anywhere';
import type { ModelState } from '../../lib/listen/types';
import { KeyCapture } from './KeyCapture';
import { SettingRow } from './SettingRow';
import { isMac, isWindows } from './keys';

const ACCESSIBILITY = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';
/** How often the page asks again while it waits on System Settings. */
const RECHECK_MS = 2000;
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Where the two models stand, in a word: dictation needs both (they come with meeting recording). */
function readiness(speech: ModelState, writing: ModelState): { ok: boolean; line: string } {
  if (speech.state === 'ready' && writing.state === 'ready') return { ok: true, line: 'Speech and writing run on this computer: nothing you say leaves it' };
  const busy = [speech, writing].find((m) => m.state === 'downloading');
  if (busy?.state === 'downloading') return { ok: false, line: `Downloading the models (${Math.floor(busy.progress * 100)}%)` };
  if (speech.state === 'ready') return { ok: false, line: 'Works now; the text is cleaned up once the writing model is there' };
  return { ok: false, line: 'Waiting for the speech model' };
}

function Status(): ReactElement {
  const speech = useListenSelector((s) => s.model);
  const writing = useListenSelector((s) => s.summaryModel);
  const mic = useListenSelector((s) => s.permissions.mic);
  const { openTarget } = useNav();
  const { ok, line } = readiness(speech, writing);
  const micOff = mic === 'denied' || mic === 'restricted';
  const good = ok && !micOff;
  const mark = <span className={`setup-row__mark setup-row__mark--${good ? 'ok' : 'todo'}`} aria-hidden="true">{good ? <Check /> : '!'}</span>;
  return (
    <SettingRow lead={mark} name={good ? 'Ready' : 'Getting ready'} about={micOff ? "Annoto isn't allowed to use the microphone" : line}>
      {good ? null : <Button variant="ghost" size="sm" onClick={() => openTarget({ kind: 'settings', section: 'recording' })}>Models and microphone</Button>}
    </SettingRow>
  );
}

/** Whether Annoto may type into other apps; asks again every few seconds while the answer is no. */
function useCanType(active: boolean): boolean | null {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    const check = () => canType(false).then((v) => { if (live) setAllowed(v); }, () => { if (live) setAllowed(false); });
    void check();
    const t = setInterval(() => void check(), RECHECK_MS);
    return () => { live = false; clearInterval(t); };
  }, [active]);
  return allowed;
}

function Anywhere(): ReactElement {
  const on = useAnywhereOn();
  const [error, setError] = useState<string | null>(null);
  const allowed = useCanType(on);
  const toggle = (next: boolean) => {
    setError(null);
    setAnywhere(next).catch((e: unknown) => setError(message(e)));
  };
  const allow = () => {
    void canType(true);
    void openUrl(ACCESSIBILITY).catch(() => {});
  };
  return (
    <>
      <SettingRow name="Dictate in any app" about={error ? <span role="alert">{error}</span> : 'The same shortcut types into the app in front: casual in chat apps, full sentences in mail, notes elsewhere'}>
        <Switch checked={on} onChange={(e) => toggle(e.target.checked)} aria-label="Dictate in any app" />
      </SettingRow>
      {on && allowed === false ? (
        <SettingRow lead={<span className="setup-row__mark setup-row__mark--todo" aria-hidden="true">!</span>} name="Let Annoto type for you"
          about="Without it the text is copied for you to paste. Allow Annoto under Accessibility in System Settings">
          <Button variant="secondary" size="sm" onClick={allow}>Allow</Button>
        </SettingRow>
      ) : null}
    </>
  );
}

function Dictionary(): ReactElement {
  const words = useDictionary();
  const [draft, setDraft] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (addDictionaryWord(draft)) setDraft('');
  };
  return (
    <>
      <SettingRow name="Your words" about="Names and terms the speech model gets wrong, written as they should be. Names of people and projects from your notes count too">
        <form className="dictionary__add" onSubmit={add}>
          <Input size="sm" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a word" aria-label="Add a word" />
          <Button type="submit" variant="secondary" size="sm" disabled={!draft.trim()}>Add</Button>
        </form>
      </SettingRow>
      {words.length ? (
        <li className="dictionary__words">
          {words.map((w) => <Tag key={w} label={w} hash={false} onRemove={() => removeDictionaryWord(w)} removeLabel={`Remove ${w}`} />)}
        </li>
      ) : null}
    </>
  );
}

/** Settings › Dictation: whether it is ready, its shortcut, dictation in any app, the person's words. */
export function DictationSection(): ReactElement {
  return (
    <>
      <h2 className="settings__title">Dictation</h2>
      <p className="settings__text">Hold the shortcut, speak, let go: the words are cleaned up and typed where the caret is, or added to the Inbox. A tap keeps listening until the next press. With text selected, say how to change it.</p>
      <ul className="setup-list">
        <Status />
        <KeyCapture id="dictate" about="Hold to talk. Esc drops it" />
        {/* ponytail: typing into other apps is macOS and Windows only (src-tauri/src/anywhere.rs). */}
        {isMac() || isWindows() ? <Anywhere /> : null}
      </ul>
      <h3 className="settings__sub">Dictionary</h3>
      <ul className="setup-list">
        <Dictionary />
      </ul>
    </>
  );
}
