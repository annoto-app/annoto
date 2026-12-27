// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { letGo, moveFrom, placesOf } from './places';

const ROW = 40;
let reduced = false;
const runs: { el: HTMLElement; frames: Keyframe[]; run: Animation }[] = [];
const cancel = vi.fn();

/** Rows stack 40px each; a box knows its place from its order in the list. */
function boxOf(el: HTMLElement): DOMRect {
  if (el.style.position === 'absolute') return new DOMRect(0, 0, 200, ROW);
  let top = 0;
  for (let at: Element = el; at !== document.body && at.parentElement; at = at.parentElement) {
    for (const kid of at.parentElement.children) { if (kid === at) break; if (!(kid as HTMLElement).style.position) top += Math.max(1, kid.querySelectorAll('li').length) * ROW; }
  }
  return new DOMRect(0, top, 200, Number(el.dataset.h ?? ROW));
}

beforeEach(() => {
  reduced = false; runs.length = 0; cancel.mockClear();
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduced-motion') && reduced, media: q })) as unknown as typeof window.matchMedia;
  for (const m of ['enter', 'exit', 'move', 'settle']) document.documentElement.style.setProperty(`--motion-${m}`, '200ms linear');
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return boxOf(this); });
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    const run = { cancel, onfinish: null } as unknown as Animation;
    runs.push({ el: this, frames, run });
    return run;
  } as unknown as Element['animate'];
});
afterEach(() => { vi.restoreAllMocks(); delete (HTMLElement.prototype as { animate?: unknown }).animate; document.documentElement.removeAttribute('style'); document.body.innerHTML = ''; });

const list = (...names: string[]): HTMLElement => {
  const ul = document.createElement('ul');
  document.body.append(ul);
  for (const n of names) { const li = document.createElement('li'); li.dataset.move = n; li.textContent = n; ul.append(li); }
  return ul;
};
const moved = () => Object.fromEntries(runs.filter((r) => r.frames[0].translate).map((r) => [r.el.dataset.move, r.frames[0].translate]));

describe('things that change place', () => {
  it('slide from where they were; what stays put does not move', () => {
    const ul = list('a', 'b', 'c');
    const was = placesOf(ul);
    ul.append(ul.children[1]); // a c b
    moveFrom(ul, was);
    expect(moved()).toEqual({ c: '0px 40px', b: '0px -40px' });
  });

  it('close the gap of a row that left, which fades out as a picture and is then gone', () => {
    const ul = list('a', 'b', 'c');
    const was = placesOf(ul);
    ul.children[0].remove();
    moveFrom(ul, was);
    expect(moved()).toEqual({ b: '0px 40px', c: '0px 40px' });
    const picture = ul.querySelector('[aria-hidden]') as HTMLElement;
    expect(picture.textContent).toBe('a');
    expect(picture.inert).toBe(true);
    expect(picture.dataset.move).toBeUndefined();
    runs.find((r) => r.el === picture)!.run.onfinish!({} as AnimationPlaybackEvent);
    expect(ul.children).toHaveLength(2);
  });

  it('are all measured before the first one sets off: a later measure costs a layout for every row', () => {
    const ul = list('a', 'b', 'c', 'd');
    const was = placesOf(ul);
    ul.append(ul.children[0]);
    const steps: string[] = [];
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => { steps.push('measure'); return 200; });
    const start = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = function (this: HTMLElement, ...args) { steps.push('start'); return start.apply(this, args); };
    moveFrom(ul, was);
    expect(steps.filter((s) => s === 'start')).toHaveLength(4);
    expect(steps.lastIndexOf('measure')).toBeLessThan(steps.indexOf('start'));
  });

  it('leave a picture that no lookup finds, from where it was swiped to and as faint as it was', () => {
    const ul = list('a');
    const row = ul.children[0] as HTMLElement;
    row.id = 'row'; row.dataset.homeRow = ''; row.innerHTML = '<button id="b" data-home-row="">x</button>';
    Object.assign(row.style, { translate: '80px 0', opacity: '0.4' });
    const was = placesOf(ul);
    row.remove();
    moveFrom(ul, was);
    expect(ul.querySelectorAll('[id], [data-home-row], [data-move]')).toHaveLength(0);
    const picture = ul.querySelector('[aria-hidden]') as HTMLElement;
    expect(picture.style.animation).toBe('none'); // its entrance does not run again
    expect(runs.find((r) => r.el === picture)!.frames[0].opacity).toBe('0.4');
  });

  it('draws a row that left once, when two lists report the same change', () => {
    const ul = list('a', 'b');
    const was = placesOf(ul);
    ul.children[0].remove();
    moveFrom(ul, was);
    moveFrom(ul, was);
    expect(ul.querySelectorAll('[aria-hidden]')).toHaveLength(1);
  });

  it('fade in when they are new, or were folded away before', () => {
    const ul = list('a', 'b');
    (ul.children[1] as HTMLElement).dataset.h = '0';
    const was = placesOf(ul);
    (ul.children[1] as HTMLElement).dataset.h = '40';
    const li = document.createElement('li'); li.dataset.move = 'new'; ul.append(li);
    moveFrom(ul, was);
    expect(runs.map((r) => [r.el.dataset.move, r.frames[0].opacity])).toEqual([['b', 0], ['new', 0]]);
  });

  it('wait to fade in until the others have made room', () => {
    const ul = list('a');
    const was = placesOf(ul);
    const li = document.createElement('li'); li.dataset.move = 'new'; ul.prepend(li);
    moveFrom(ul, was);
    expect(runs.find((r) => r.el === li)!.frames).toEqual([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }]);
  });

  it('inside a section that moves too, only do their own part', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const [first, second] = [list('a', 'b'), list('c')];
    first.dataset.move = 'first'; second.dataset.move = 'second';
    root.append(first, second);
    const was = placesOf(root);
    first.children[0].remove();
    moveFrom(root, was);
    expect(moved()).toEqual({ b: '0px 40px', second: '0px 40px' }); // c rides on its section
  });

  it('that show twice are two things: neither goes to the other\'s place', () => {
    const ul = list('a', 'b', 'a');
    const was = placesOf(ul);
    ul.children[1].remove(); // a a
    moveFrom(ul, was);
    expect(runs.filter((r) => r.frames[0].translate).map((r) => [r.el, r.frames[0].translate])).toEqual([[ul.children[2], '0px 40px']]); // [0] is the picture of b
  });

  it('take over from a run that is still going', () => {
    const ul = list('a', 'b');
    const was = placesOf(ul);
    ul.append(ul.children[0]);
    moveFrom(ul, was);
    moveFrom(ul, was);
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('under Reduce Motion do not move, and still fade', () => {
    reduced = true;
    const ul = list('a', 'b');
    const was = placesOf(ul);
    ul.children[0].remove();
    moveFrom(ul, was);
    expect(moved()).toEqual({});
    expect(runs).toHaveLength(1);
  });

  it('let go by a hand, settle from the hand and not from the old place', () => {
    const ul = list('a', 'b', 'c');
    const was = placesOf(ul);
    const done = vi.fn();
    letGo(ul.children[0] as HTMLElement, new DOMRect(300, 100, 200, ROW), true, done);
    expect(done).not.toHaveBeenCalled(); // the picture in the hand stays until the list has moved
    ul.append(ul.children[0]); // b c a
    moveFrom(ul, was);
    expect(done).toHaveBeenCalledOnce();
    expect(moved().a).toBe('300px 20px'); // from (300, 100) to (0, 80)
  });

  it('let go where nothing changes, or when no change comes, settle back', () => {
    vi.useFakeTimers();
    const ul = list('a');
    const done = vi.fn();
    letGo(ul.children[0] as HTMLElement, new DOMRect(50, 0, 200, ROW), false, done);
    expect(done).toHaveBeenCalledOnce();
    expect(moved().a).toBe('50px 0px');
    letGo(ul.children[0] as HTMLElement, new DOMRect(70, 0, 200, ROW), true, done);
    vi.advanceTimersByTime(500);
    expect(done).toHaveBeenCalledTimes(2);
    expect(moved().a).toBe('70px 0px');
    // Twice before the first change came: neither picture stays behind.
    const [first, second] = [vi.fn(), vi.fn()];
    letGo(ul.children[0] as HTMLElement, new DOMRect(70, 0, 200, ROW), true, first);
    letGo(ul.children[0] as HTMLElement, new DOMRect(90, 0, 200, ROW), true, second);
    expect(first).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(500);
    expect(second).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
