import { useEffect, useState, type ReactElement } from 'react';
import { addAccount, cancelSignIn, checkProvider } from '../../../lib/ai/client';
import { PROVIDER_NAME } from '../../../lib/ai/accounts';
import { MAIN } from '../../../lib/feed/source';
import { openExternal } from '../../../lib/openExternal';
import { useFeedStoreApi } from '../../../stores/FeedContext';
import { Button } from '../../ui/Button';
import { Dialog, useDialog } from '../../ui/Dialog';
import { SettingRow, StatusMark } from '../SettingRow';
import { ChevronRight } from '../../../lib/icons/ui';
import { CommandForm } from './CommandForm';

/** The tool behind each provider, and where its maker offers it. */
const TOOL = {
  claude: { name: 'Claude Code', about: 'With your Claude plan, through Claude Code', get: 'https://claude.com/product/claude-code' },
  chatgpt: { name: 'Codex', about: 'With your ChatGPT plan, through Codex', get: 'https://developers.openai.com/codex/cli' },
} as const;
type Known = keyof typeof TOOL;

type Step =
  | { at: 'pick' }
  | { at: 'checking' | 'missing'; provider: Known }
  /** `email`: who the tool is already signed in as, when no account uses that sign-in yet. */
  | { at: 'choose'; provider: Known; email: string | null }
  | { at: 'signing'; provider: Known; browser: boolean }
  | { at: 'command' };

/** Adding an account: pick the AI, then use the sign-in it has or sign in as someone else in the browser. */
export function AddAccount({ onClose }: { onClose(): void }): ReactElement {
  const feed = useFeedStoreApi();
  const control = useDialog(onClose);
  const [step, setStep] = useState<Step>({ at: 'pick' });
  const [error, setError] = useState<string | null>(null);
  // Closed some other way than Cancel: the sign-in must not stay open behind it, or finish unseen.
  useEffect(() => () => void cancelSignIn(), []);
  const failed = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const check = async (provider: Known) => {
    setError(null);
    setStep({ at: 'checking', provider });
    try {
      const found = await checkProvider(provider);
      const used = feed.getState().accounts.some((a) => a.provider === provider && !a.ownLogin);
      setStep(found.installed ? { at: 'choose', provider, email: used ? null : found.email } : { at: 'missing', provider });
    } catch (e) {
      failed(e);
      setStep({ at: 'pick' });
    }
  };
  const add = async (provider: Known, email: string | null, ownLogin: boolean) => {
    setError(null);
    setStep({ at: 'signing', provider, browser: ownLogin });
    try {
      const made = await addAccount(provider, ownLogin);
      const { accounts, setAccounts, refreshNow, takeOver } = feed.getState();
      // Plain rows with no first account here are from an AI connected by hand: from the same places, they would be listed twice.
      if (!accounts.some((a) => a.id === MAIN)) await takeOver(made.id, made.connectors.filter((c) => c.on && c.ready).map((c) => c.source));
      setAccounts([...accounts, made]);
      void refreshNow(made.id);
      control.close();
    } catch (e) {
      if (String(e) !== 'Cancelled') failed(e);
      setStep({ at: 'choose', provider, email });
    }
  };

  const title = step.at === 'pick' ? 'Add an account' : step.at === 'command' ? 'Another AI' : PROVIDER_NAME[step.provider];
  return (
    <Dialog control={control} title={title} dismissible={step.at !== 'signing'}>
      {step.at === 'pick' ? (
        <ul className="setup-list acc-pick">
          {(['claude', 'chatgpt'] as const).map((p) => (
            <SettingRow key={p} name={PROVIDER_NAME[p]} about={TOOL[p].about} onClick={() => void check(p)} label={PROVIDER_NAME[p]}><ChevronRight size={14} className="setup-row__chev" /></SettingRow>
          ))}
          <SettingRow name="Another AI" about="For experts: a command you write, for any tool that can use MCP servers" onClick={() => setStep({ at: 'command' })} label="Another AI"><ChevronRight size={14} className="setup-row__chev" /></SettingRow>
        </ul>
      ) : null}
      {step.at === 'checking' ? <p className="acc-step" role="status"><StatusMark tone="busy" />Looking for {TOOL[step.provider].name}…</p> : null}
      {step.at === 'missing' ? (
        <>
          <p className="settings__text">Annoto reads through {TOOL[step.provider].name}, a free app by the makers of {PROVIDER_NAME[step.provider]}. It is not on this computer yet: install it, then come back here.</p>
          <div className="setup-row__actions">
            <Button variant="primary" size="sm" onClick={() => openExternal(TOOL[step.provider].get)}>Get {TOOL[step.provider].name} ↗</Button>
            <Button variant="secondary" size="sm" onClick={() => void check(step.provider)}>I installed it</Button>
          </div>
        </>
      ) : null}
      {step.at === 'choose' ? (
        <>
          <p className="settings__text">
            {step.email ? <>This computer is already signed in as <b>{step.email}</b>.</> : `Sign in on ${PROVIDER_NAME[step.provider]}’s own page, in your browser. Annoto never sees your password.`}
          </p>
          <div className="setup-row__actions">
            {step.email ? <Button variant="primary" size="sm" onClick={() => void add(step.provider, step.email, false)}>Use this account</Button> : null}
            <Button variant={step.email ? 'secondary' : 'primary'} size="sm" onClick={() => void add(step.provider, step.email, true)}>{step.email ? 'Sign in as someone else' : 'Sign in in the browser'}</Button>
          </div>
        </>
      ) : null}
      {step.at === 'signing' ? (
        <>
          <p className="acc-step" role="status"><StatusMark tone="busy" />{step.browser ? 'Finish signing in in your browser…' : 'Looking at what is connected…'}</p>
          {step.browser ? (
            <>
              <p className="settings__text">Check which account the page shows before you agree: your browser may be signed in as someone else.</p>
              <Button variant="secondary" size="sm" onClick={() => void cancelSignIn()}>Cancel</Button>
            </>
          ) : null}
        </>
      ) : null}
      {step.at === 'command' ? <CommandForm onDone={control.close} /> : null}
      {error ? <p className="settings__error" role="alert">{error}</p> : null}
    </Dialog>
  );
}
