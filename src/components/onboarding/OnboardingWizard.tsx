import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../ui/Button';
import { AppLogo } from '../ui/AppLogo';
import { crossfade, still } from '../../lib/motion/motion';
import { DsIcon } from '../../lib/icons/DsIcon';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { useKeymap } from '../../lib/keymap/keymap';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useListenSelector } from '../../stores/ListenContext';
import { addStarterTypes, STARTERS, type StarterId } from '../../lib/onboarding/onboarding';
import { todayIso } from '../../lib/date/day';
import { shortcutParts } from '../settings/keys';
import { KeyCapture } from '../settings/KeyCapture';
import { ModelRow, Permissions } from '../settings/RecordingSection';

const STEPS = ['welcome', 'types', 'capture', 'connect', 'done'] as const;
const LAST = STEPS.length - 1;
const DEFAULT_PICKS: StarterId[] = ['project', 'person'];

/** Staggered entrance: the step's n-th piece rises after the ones above it (onboarding.css). */
const nth = (i: number): CSSProperties => ({ '--i': i }) as CSSProperties;

let steps = 0;
/** Steps slide in the way the person moves; where the webview has view transitions, the card morphs between sizes. */
function transition(dir: 'fwd' | 'back', apply: () => void): void {
  if (still()) { apply(); return; }
  const root = document.documentElement;
  root.dataset.onbDir = dir;
  // The direction goes with its transition: a later one (the theme's) is not a step. A step taken before this one is
  // over has set its own by then.
  const step = ++steps;
  crossfade(() => flushSync(apply), () => { if (step === steps) delete root.dataset.onbDir; });
}

function Caps({ parts, big }: { parts: string[]; big?: boolean }): ReactElement {
  return <span className={big ? 'onb-caps onb-caps--big' : 'onb-caps'}>{parts.map((k, i) => <kbd key={`${k}${i}`} style={nth(i)}>{k}</kbd>)}</span>;
}

function Welcome({ start, elsewhere }: { start: () => void; elsewhere: () => void }): ReactElement {
  const chips = [{ name: 'Page', icon: 'file-text', color: 'slate' }, ...STARTERS.slice(0, 3), { name: 'Daily note', icon: 'calendar', color: 'red' }];
  return (
    <>
      <div className="onb-logo" style={nth(0)} aria-hidden="true"><AppLogo className="onb-logo__mark" /></div>
      <h1 className="onb-title" style={nth(1)} tabIndex={-1}>Welcome to Annoto</h1>
      <p className="onb-lede" style={nth(2)}>Notes, tasks and meetings as objects that link to each other. Everything stays on this computer.</p>
      <ul className="onb-chips" style={nth(3)} aria-label="Kinds of objects">
        {chips.map((c, i) => (
          <li key={c.name} className="onb-chip" style={{ ...nth(i), '--_c': `var(--type-${c.color}-solid)`, '--_s': `var(--type-${c.color}-soft)` } as CSSProperties}>
            <span className="onb-chip__ic">{resolveTypeIcon(c.icon)}</span>{c.name}
          </li>
        ))}
      </ul>
      <div className="onb-choice" style={nth(4)}>
        <Button size="lg" onClick={start} trailingIcon={<DsIcon name="ArrowR" />}>Start fresh</Button>
        <Button size="lg" variant="ghost" onClick={elsewhere}>I have notes on another device</Button>
      </div>
    </>
  );
}

function Types({ picks, toggle }: { picks: StarterId[]; toggle: (id: StarterId) => void }): ReactElement {
  return (
    <>
      <h1 className="onb-title" style={nth(0)} tabIndex={-1}>What do you keep track of?</h1>
      <p className="onb-lede" style={nth(1)}>Each becomes a type with its own properties. Pages and daily notes are already here.</p>
      <div className="onb-types" style={nth(2)}>
        {STARTERS.map((s, i) => {
          const on = picks.includes(s.id);
          return (
            <button key={s.id} type="button" className="onb-type" aria-pressed={on} onClick={() => toggle(s.id)}
              style={{ ...nth(i), '--_c': `var(--type-${s.color}-solid)`, '--_s': `var(--type-${s.color}-soft)` } as CSSProperties}>
              <span className="onb-type__ic">{resolveTypeIcon(s.icon)}</span>
              <span className="onb-type__t">{s.label}</span>
              <span className="onb-type__h">{s.hint}</span>
              <span className="onb-type__check" aria-hidden="true"><DsIcon name="Check" size={12} /></span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Capture(): ReactElement {
  const keysOf = useKeymap();
  const inbox = useWorkspaceSelector((s) => s.inboxObjects);
  // What was in the Inbox before this step: the first new one is the capture just made.
  const [before] = useState(() => new Set(inbox.map((o) => o.id)));
  const landed = inbox.find((o) => !before.has(o.id));
  return (
    <>
      <h1 className="onb-title" style={nth(0)} tabIndex={-1}>Capture from anywhere</h1>
      <p className="onb-lede" style={nth(1)}>Press the shortcut in any app, type a thought, press Return. It waits in your Inbox until you file it.</p>
      <div className="onb-stage" style={nth(2)}><Caps big parts={shortcutParts('launcher', keysOf('launcher'))} /></div>
      <ul className="setup-list onb-list" style={nth(3)}><KeyCapture id="launcher" about="Click to change it" /></ul>
      <div className="onb-live" style={nth(4)} aria-live="polite">
        {landed ? (
          <div className="onb-landed">
            <span className="onb-landed__ic" aria-hidden="true"><DsIcon name="Check" size={14} /></span>
            <span className="onb-landed__t">{landed.title}</span>
            <span className="onb-landed__s">Landed in your Inbox</span>
          </div>
        ) : <p className="onb-wait"><span className="onb-wait__dot" aria-hidden="true" />Try it now: waiting for your first capture</p>}
      </div>
    </>
  );
}

function Connect(): ReactElement {
  const supported = useListenSelector((s) => s.supported);
  const model = useListenSelector((s) => s.model);
  const retryModel = useListenSelector((s) => s.retryModel);
  return (
    <>
      <h1 className="onb-title" style={nth(0)} tabIndex={-1}>Meetings and AI</h1>
      <p className="onb-lede" style={nth(1)}>Both optional. Set them up now or later in Settings.</p>
      <section className="onb-sec" style={nth(2)}>
        <h2 className="onb-sec__t">Meeting recording</h2>
        {supported ? (
          <>
            <p className="onb-sec__s">Annoto writes down your meetings on this computer. No audio or text leaves it.</p>
            <ul className="setup-list onb-list">
              <ModelRow name="Speech model" about="Downloads once, in the background" model={model} queued="" retry={() => void retryModel()} />
            </ul>
            <Permissions busy={false} />
          </>
        ) : <p className="onb-sec__s">Not available on this computer.</p>}
      </section>
      <section className="onb-sec" style={nth(3)}>
        <h2 className="onb-sec__t">Your AI</h2>
        <p className="onb-sec__s">Let your own AI fill the Home with who is waiting on you. Add an account in Settings › Home whenever you like.</p>
      </section>
    </>
  );
}

function Done(): ReactElement {
  const keysOf = useKeymap();
  const tips: [string[], string][] = [[['[', ']'], 'A task, in any note'], [['[', '['], 'Link another note'], [shortcutParts('search', keysOf('search')), 'Find or create anything']];
  return (
    <>
      <div className="onb-done" style={nth(0)} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="28" height="28"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </div>
      <h1 className="onb-title" style={nth(1)} tabIndex={-1}>You're set</h1>
      <p className="onb-lede" style={nth(2)}>Three moves to start with. Every shortcut is in Settings › Keyboard.</p>
      <ul className="onb-tips">
        {tips.map(([keys, what], i) => (
          <li key={what} className="onb-tip" style={nth(3 + i)}><Caps parts={keys} /><span>{what}</span></li>
        ))}
      </ul>
    </>
  );
}

/** The first-launch wizard (desktop, empty workspace): five skippable steps, each doing something real. */
export function OnboardingWizard({ onDone }: { onDone: () => void }): ReactElement {
  const { openTarget } = useNav();
  const ws = useWorkspaceStoreApi();
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState<StarterId[]>(DEFAULT_PICKS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);

  // Each step's heading takes focus, so a screen reader announces where the person is.
  useEffect(() => { card.current?.querySelector<HTMLElement>('h1')?.focus(); }, [step]);
  // The slide direction lives on <html> only while a step changes hands.
  useEffect(() => () => { delete document.documentElement.dataset.onbDir; }, []);

  const go = (to: number) => transition(to > step ? 'fwd' : 'back', () => { setError(null); setStep(to); });
  const finish = (target: Parameters<typeof openTarget>[0]) => { onDone(); openTarget(target); };
  const toggle = (id: StarterId) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function next() {
    if (STEPS[step] !== 'types') { go(step + 1); return; }
    setBusy(true);
    try {
      await addStarterTypes(ws, picks);
      go(step + 1);
    } catch (e) {
      setError(`Couldn't create the types: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const body: Record<(typeof STEPS)[number], ReactNode> = {
    welcome: <Welcome start={() => go(1)} elsewhere={() => finish({ kind: 'settings', section: 'sync' })} />,
    types: <Types picks={picks} toggle={toggle} />,
    capture: <Capture />,
    connect: <Connect />,
    done: <Done />,
  };

  return (
    <div className="onb" role="dialog" aria-modal="true" aria-label="Set up Annoto">
      <div className="onb-aurora" aria-hidden="true"><span /><span /></div>
      {step < LAST ? <Button className="onb-skip" variant="ghost" size="sm" onClick={() => finish({ kind: 'home' })}>Skip setup</Button> : null}
      <div className="onb-card" ref={card}>
        <div className="onb-pips" style={{ '--step': step } as CSSProperties} aria-label={`Step ${step + 1} of ${STEPS.length}`} role="img">
          {STEPS.map((s, i) => <span key={s} className={i < step ? 'onb-pip onb-pip--past' : 'onb-pip'} />)}
          <span className="onb-pips__now" />
        </div>
        <div key={step} className={`onb-step onb-step--${STEPS[step]}`}>{body[STEPS[step]]}</div>
        {error ? <p className="onb-error" role="alert">{error}</p> : null}
        {step > 0 ? (
          <div className="onb-foot">
            <Button variant="ghost" onClick={() => go(step - 1)} disabled={busy}>Back</Button>
            {step < LAST
              ? <Button onClick={() => void next()} disabled={busy} trailingIcon={<DsIcon name="ArrowR" />}>Continue</Button>
              : <Button size="lg" onClick={() => finish({ kind: 'day', date: todayIso() })} trailingIcon={<DsIcon name="ArrowR" />}>Open today's note</Button>}
          </div>
        ) : null}
      </div>
    </div>
  );
}
