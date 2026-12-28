// @vitest-environment jsdom
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { stubPhone } from '../hooks/testPhone';
import type { ViewTarget } from '../lib/nav/target';
import { keepHistory, pageBack } from './phoneHistory';
import { activeTarget, createLayoutStore } from './useLayoutStore';

const object = (objectId: string): ViewTarget => ({ kind: 'object', objectId });

function phoneApp(onBack?: () => void) {
  const store = createLayoutStore({ kind: 'browse' });
  onTestFinished(keepHistory(store, onBack));
  return { store, shown: () => activeTarget(store.getState()) };
}
/** The browser answers a Back a moment later. */
const returned = (run: () => void) => new Promise<void>((done) => { window.addEventListener('popstate', () => done(), { once: true }); run(); });

beforeEach(() => { stubPhone(true); });

describe("a phone's own Back", () => {
  it('shows the page under the one in front', async () => {
    const { store, shown } = phoneApp();
    store.getState().openTarget(object('o1'));
    store.getState().openTarget(object('o2'));
    await returned(() => history.back());
    expect(shown()).toEqual(object('o1'));
    await returned(() => history.back());
    expect(shown()).toEqual({ kind: 'browse' });
  });

  it('returns to the place it was in before', async () => {
    const { store, shown } = phoneApp();
    store.getState().openPlace('tasks');
    await returned(() => history.back());
    expect(shown()).toEqual({ kind: 'browse' });
  });

  it('says so, for what lies over the page to close', async () => {
    const onBack = vi.fn();
    const { store } = phoneApp(onBack);
    store.getState().openTarget(object('o1'));
    await returned(() => history.back());
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('writes nothing of a note in the address or the history', () => {
    const { store } = phoneApp();
    const address = location.href;
    store.getState().openTarget(object('o1'));
    expect(location.href).toBe(address);
    expect(JSON.stringify(history.state)).not.toContain('o1');
  });
});

describe("the app's Back", () => {
  it('uses the entry the browser holds, so the next swipe goes one further', async () => {
    const { store, shown } = phoneApp();
    store.getState().openTarget(object('o1'));
    store.getState().openTarget(object('o2'));
    await returned(() => pageBack(store));
    expect(shown()).toEqual(object('o1'));
    await returned(() => history.back());
    expect(shown()).toEqual({ kind: 'browse' });
  });

  it('works on a page that was restored, with no entry behind it', () => {
    const store = createLayoutStore(object('o1'));
    onTestFinished(keepHistory(store));
    pageBack(store);
    expect(activeTarget(store.getState())).toEqual({ kind: 'browse' });
  });
});
