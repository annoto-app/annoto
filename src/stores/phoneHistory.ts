import { targetKey } from '../lib/nav/target';
import { turnPage } from '../lib/motion/pages';
import { todayIso } from '../lib/date/day';
import { under, type Tabs } from './phoneNav';
import { activeTab, type LayoutStore } from './useLayoutStore';

/**
 * A phone's own Back (the swipe from the edge, Android's button) works through the browser's history, so on a phone
 * each step in the app is an entry there. An entry holds only a number: the pages it stands for stay in memory, and
 * nothing of a note reaches the address bar or the history.
 */
interface Keeper {
  /** Whether the browser's Back shows the page the app's Back would. */
  leadsBack(): boolean;
  /** Runs a change without a new entry: the one in front stands for the new page. */
  inPlace(change: () => void): void;
}
let keeper: Keeper | null = null;
/** The app's own Back asked for the entry that is coming: that page turn is ours to draw. A swipe draws its own. */
let ours = false;

const inFront = (s: Tabs): string => { const t = activeTab(s); return t ? `${t.id}|${t.back.length}|${targetKey(t.target)}` : ''; };

/** Keeps the browser's history in step with the app's, until the returned function is called. `onBack` hears of each return. */
export function keepHistory(store: LayoutStore, onBack: () => void = () => {}): () => void {
  const session = Math.random().toString(36).slice(2); // entries of the page before a reload are not ours to read
  let steps: Tabs[] = [store.getState()];
  let at = 0;
  let quiet = false;
  const entry = () => ({ annoto: session, at });
  history.replaceState(entry(), '');

  const inPlace = (change: () => void) => {
    quiet = true;
    try { change(); } finally { quiet = false; }
    steps = [...steps.slice(0, at), store.getState()];
    history.replaceState(entry(), '');
  };
  const off = store.subscribe((now, before) => {
    if (quiet || (now.tabs === before.tabs && now.activeTabId === before.activeTabId)) return;
    if (inFront(now) === inFront(before)) { steps = steps.map((s, i) => (i === at ? now : s)); return; }
    at += 1;
    steps = [...steps.slice(0, at), now];
    history.pushState(entry(), '');
  });
  const onPop = ({ state }: PopStateEvent) => {
    const drawn = ours;
    ours = false;
    const known = state?.annoto === session ? steps[state.at] : undefined;
    const go = () => {
      if (!known) { at = 0; inPlace(() => store.getState().goBack()); return; }
      at = state.at;
      quiet = true;
      try { store.setState({ tabs: known.tabs, activeTabId: known.activeTabId }); } finally { quiet = false; }
    };
    if (drawn) turnPage('pop', go); else go();
    onBack();
  };
  window.addEventListener('popstate', onPop);
  keeper = {
    leadsBack: () => {
      const now = store.getState();
      const tab = activeTab(now);
      return at > 0 && !!tab && inFront(steps[at - 1]) === inFront({ activeTabId: tab.id, tabs: [under(tab, todayIso())] });
    },
    inPlace,
  };
  return () => { off(); window.removeEventListener('popstate', onPop); keeper = null; };
}

/** The app's Back on a phone. */
export function pageBack(store: LayoutStore): void {
  if (keeper?.leadsBack()) { ours = true; history.back(); return; }
  const back = () => store.getState().goBack();
  turnPage('pop', () => (keeper ? keeper.inPlace(back) : back()));
}
