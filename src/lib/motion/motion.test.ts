// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crossfade, growFrom, play, slideFrom, slideTo, still } from './motion';

const box = (left: number, top: number, width = 100, height = 20) => new DOMRect(left, top, width, height);
let reduced = false;
const animate = vi.fn((_frames: Keyframe[], _timing: KeyframeAnimationOptions) => ({}) as Animation);

beforeEach(() => {
  reduced = false;
  animate.mockClear();
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduced-motion') && reduced, media: q })) as unknown as typeof window.matchMedia;
  document.documentElement.style.setProperty('--motion-move', '200ms cubic-bezier(0.45, 0, 0.25, 1)');
  document.documentElement.style.setProperty('--motion-exit', '.14s cubic-bezier(0.22, 1, 0.36, 1)');
});
afterEach(() => { document.documentElement.removeAttribute('style'); });

function el(at: DOMRect): HTMLElement {
  const e = document.createElement('div');
  e.animate = animate as unknown as Element['animate'];
  e.getBoundingClientRect = () => at;
  return e;
}

describe('play', () => {
  it('takes its duration and curve from the tokens', () => {
    play(el(box(0, 0)), [{ opacity: 0 }, { opacity: 1 }], 'move');
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: 200, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' });
    play(el(box(0, 0)), [{ opacity: 1 }, { opacity: 0 }], 'exit');
    expect(animate.mock.calls[1][1]).toMatchObject({ duration: 140 });
  });

  it('does nothing where the webview has no animate, or the token is missing', () => {
    expect(play(document.createElement('div'), [], 'move')).toBeNull();
    expect(play(el(box(0, 0)), [], 'settle')).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('slideFrom', () => {
  it('starts where the element was, at the size it had, and ends as it is', () => {
    slideFrom(el(box(200, 40, 50, 20)), box(100, 40, 100, 20), 'move');
    const [from, to] = animate.mock.calls[0][0];
    expect(from.transform).toBe('translate(-100px, 0px) scale(2, 1)');
    expect(to.transform).toBe('none');
  });

  it('stays put when the place is the same', () => {
    expect(slideFrom(el(box(10, 10)), box(10.2, 10), 'move')).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });

  it('does not move under Reduce Motion', () => {
    reduced = true;
    expect(still()).toBe(true);
    expect(slideFrom(el(box(200, 0)), box(0, 0), 'move')).toBeNull();
  });
});

describe('growFrom', () => {
  it('goes from one size and place to the other, never by stretching', () => {
    growFrom(el(box(200, 40, 300, 42)), box(340, 62, 20, 20), 'move');
    const [from, to] = animate.mock.calls[0][0];
    expect(from).toMatchObject({ width: '20px', height: '20px', translate: '140px 22px', overflow: 'clip' });
    expect(to).toMatchObject({ width: '300px', height: '42px', translate: '0px 0px' });
    expect(from.transform).toBeUndefined();
  });

  it('is simply the new shape under Reduce Motion', () => {
    reduced = true;
    expect(growFrom(el(box(0, 0, 300, 42)), box(0, 0, 20, 20), 'move')).toBeNull();
  });
});

describe('slideTo', () => {
  it('ends drawn at the place, and stays there', () => {
    slideTo(el(box(100, 100, 400, 200)), box(20, 40, 100, 50), 'move');
    const [frames, timing] = animate.mock.calls[0];
    expect(frames[0].transform).toBe('none');
    expect(frames[1].transform).toBe('translate(-80px, -60px) scale(0.25, 0.25)');
    expect(timing).toMatchObject({ fill: 'forwards' });
  });

  it('halfway through another motion, starts from where it is on screen', () => {
    const e = el(box(0, 0));
    const boxes = [box(50, 0), box(100, 0)]; // seen, then laid out once that motion is cancelled
    e.getBoundingClientRect = () => boxes.shift()!;
    const cancel = vi.fn();
    e.getAnimations = () => [{ cancel } as unknown as Animation];
    slideTo(e, box(0, 0), 'move');
    expect(cancel).toHaveBeenCalledOnce();
    expect(animate.mock.calls[0][0][0].transform).toBe('translate(-50px, 0px) scale(1, 1)');
  });
});

describe('crossfade', () => {
  it('changes at once where there are no view transitions', () => {
    const change = vi.fn();
    crossfade(change);
    expect(change).toHaveBeenCalledOnce();
  });

  it('hands the change to the view transition, and says when it is over', async () => {
    const change = vi.fn();
    const done = vi.fn();
    const start = vi.fn((cb: () => void) => { cb(); return { ready: Promise.reject(new Error('skipped')), finished: Promise.resolve() }; });
    Object.assign(document, { startViewTransition: start });
    crossfade(change, done);
    expect(start).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
    delete (document as { startViewTransition?: unknown }).startViewTransition;
  });
});
