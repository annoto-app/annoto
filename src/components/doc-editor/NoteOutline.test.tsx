import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ProseMirrorJSON } from '../../types/domain';
import { DocEditor } from './DocEditor';

const heading = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });
const LONG = doc(heading(2, 'Where'), para('a'), heading(2, 'Agenda'), heading(3, 'Day one'), para('b'), heading(2, 'Budget'), para('c'));

/** Layout jsdom doesn't do: a 1000px pane, a 600px text column, headings at these tops. */
let paneWidth = 1000;
const tops: Record<string, number> = {};
beforeEach(() => {
  paneWidth = 1000;
  Object.assign(tops, { Where: 100, Agenda: 250, 'Day one': 400, Budget: 900 });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('app-scroll') ? paneWidth : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('app-scroll') ? 1000 : 0;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const right = this.classList.contains('doc-editor') ? 600 : 0;
    const inMap = this.classList.contains('doc-map__line') ? [...this.parentElement!.children].indexOf(this) * 10 : 0;
    const top = /^H[1-3]$/.test(this.tagName) ? tops[this.textContent ?? ''] ?? 0 : inMap;
    return { left: 0, right, top, bottom: top, width: right, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
});
const realScrollIntoView = Element.prototype.scrollIntoView;
afterEach(() => { vi.restoreAllMocks(); Element.prototype.scrollIntoView = realScrollIntoView; });

function renderNote(content: ProseMirrorJSON) {
  return render(
    <div className="app-scroll">
      <DocEditor objectId="o1" doc={content} onChange={() => {}} outline />
    </div>,
  );
}

describe('NoteOutline', () => {
  it('lists the headings beside a long note and marks the section being read as you scroll', async () => {
    const { container } = renderNote(LONG);
    const nav = await screen.findByRole('navigation', { name: 'Outline' });
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Where', 'Agenda', 'Day one', 'Budget']);
    // Reading line at 30% of the pane (300px): Agenda is the last heading above it.
    await waitFor(() => expect(within(nav).getByRole('button', { name: 'Agenda' })).toHaveAttribute('aria-current', 'location'));

    Object.assign(tops, { Where: -700, Agenda: -550, 'Day one': -400, Budget: 100 });
    fireEvent.scroll(container.querySelector('.app-scroll')!);
    await waitFor(() => expect(within(nav).getByRole('button', { name: 'Budget' })).toHaveAttribute('aria-current', 'location'));
    expect(within(nav).getByRole('button', { name: 'Agenda' })).not.toHaveAttribute('aria-current');
  });

  it('one marker moves to the section being read, and hides above the first', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('doc-outline__item') ? ['Where', 'Agenda', 'Day one', 'Budget'].indexOf(this.textContent ?? '') * 30 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(28);
    const { container } = renderNote(LONG);
    await screen.findByRole('navigation', { name: 'Outline' });
    const marker = container.querySelector<HTMLElement>('.doc-outline__marker')!;
    await waitFor(() => expect(marker).toHaveClass('is-on'));
    expect([marker.style.translate, marker.style.height]).toEqual(['0px 30px', '28px']); // Agenda

    Object.assign(tops, { Where: -700, Agenda: -550, 'Day one': -400, Budget: 100 });
    fireEvent.scroll(container.querySelector('.app-scroll')!);
    await waitFor(() => expect(marker.style.translate).toBe('0px 90px'));

    Object.assign(tops, { Where: 500, Agenda: 650, 'Day one': 800, Budget: 1300 });
    fireEvent.scroll(container.querySelector('.app-scroll')!);
    await waitFor(() => expect(marker).not.toHaveClass('is-on'));
  });

  it('a heading in the outline scrolls the note to it and puts the cursor there', async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this.textContent ?? ''); });
    renderNote(LONG);
    fireEvent.click(await screen.findByRole('button', { name: 'Budget' }));
    expect(scrolled).toEqual(['Budget']);
    await waitFor(() => expect(document.getSelection()?.anchorNode?.parentElement?.closest('h2')?.textContent).toBe('Budget'));
    expect(screen.getByRole('button', { name: 'Budget' })).toHaveAttribute('aria-current', 'location');
  });

  it('the heading you click stays marked: on the way there, and when short sections below it are in sight too', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const { container } = renderNote(LONG);
    const pane = container.querySelector('.app-scroll')!;
    const marked = () => container.querySelector('.doc-outline [aria-current]')?.textContent;
    const scrollTo = async (at: Record<string, number>) => {
      Object.assign(tops, at);
      fireEvent.scroll(pane);
      await act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
    };
    await waitFor(() => expect(marked()).toBe('Agenda'));

    fireEvent.click(screen.getByRole('button', { name: 'Budget' }));
    await scrollTo({ Where: 0, Agenda: 150, 'Day one': 290, Budget: 800 }); // the smooth scroll is on its way
    expect(marked()).toBe('Budget');

    fireEvent.click(screen.getByRole('button', { name: 'Agenda' }));
    await scrollTo({ Where: -120, Agenda: 24, 'Day one': 90, Budget: 160 }); // there: Budget is above the reading line too
    expect(marked()).toBe('Agenda');

    await scrollTo({ Where: -170, Agenda: -26, 'Day one': 40, Budget: 110 }); // scrolled on, past it
    expect(marked()).toBe('Budget');
  });

  it('a scroll of your own on the way to a heading lets go of it', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const { container } = renderNote(LONG);
    const pane = container.querySelector('.app-scroll')!;
    fireEvent.click(await screen.findByRole('button', { name: 'Budget' }));
    fireEvent.wheel(pane);
    fireEvent.scroll(pane);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Agenda' })).toHaveAttribute('aria-current', 'location'));
  });

  it('a click elsewhere in the window lets go too, such as on the count that goes down to the references', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const { container } = renderNote(LONG);
    fireEvent.click(await screen.findByRole('button', { name: 'Budget' }));
    fireEvent.pointerDown(document.body);
    fireEvent.scroll(container.querySelector('.app-scroll')!);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Agenda' })).toHaveAttribute('aria-current', 'location'));
  });

  it('never marks a heading hidden in a folded section', async () => {
    const { container } = renderNote(LONG);
    await waitFor(() => expect(container.querySelector('.doc-outline [aria-current]')).toHaveTextContent('Agenda'));
    // Not laid out, a hidden heading measures 0: that must not read as above the line.
    Object.assign(tops, { Agenda: 250, 'Day one': 0, Budget: 400 });
    fireEvent.click(container.querySelectorAll('.fold-toggle')[1]);
    fireEvent.scroll(container.querySelector('.app-scroll')!);
    await act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
    expect(container.querySelector('.doc-outline [aria-current]')).toHaveTextContent('Agenda');
  });

  it('at the end of the note the last heading in sight is marked', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(3000);
    const { container } = renderNote(LONG);
    const pane = container.querySelector('.app-scroll')!;
    pane.scrollTop = 2000;
    Object.assign(tops, { Where: -300, Agenda: 100, 'Day one': 500, Budget: 800 }); // Budget can't come any higher
    fireEvent.scroll(pane);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Budget' })).toHaveAttribute('aria-current', 'location'));
  });

  it('stays out of a short note', async () => {
    renderNote(doc(heading(2, 'Where'), para('a'), heading(2, 'Agenda'), { type: 'heading', attrs: { level: 2 } }));
    await screen.findByText('Agenda', { selector: 'h2' });
    expect(screen.queryByRole('navigation', { name: 'Outline' })).toBeNull();
  });
});

describe('NoteOutline with no room for words', () => {
  /** The map's lines are 10px apart. */
  const lineAt = (i: number) => ({ clientY: i * 10, button: 0, pointerId: 1 });
  beforeEach(() => {
    paneWidth = 700; // 100px beside the text
  });

  it('is a map: a line per block, the headings as buttons, the section being read marked', async () => {
    const { container } = renderNote(LONG);
    const nav = await screen.findByRole('navigation', { name: 'Outline' });
    expect(within(nav).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Where', 'Agenda', 'Day one', 'Budget']);
    expect(container.querySelectorAll('.doc-map__line')).toHaveLength(7);
    await waitFor(() => expect(within(nav).getByRole('button', { name: 'Agenda' })).toHaveAttribute('aria-current', 'location'));
  });

  it('says the heading under the pointer, and a click goes to it with the cursor', async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this.textContent ?? ''); });
    const { container } = renderNote(LONG);
    await screen.findByRole('navigation', { name: 'Outline' });
    const strip = container.querySelector('.doc-map__lines')!;
    fireEvent.pointerMove(strip, lineAt(5));
    expect(container.querySelector('.doc-map__label')).toHaveTextContent('Budget');
    fireEvent.pointerDown(strip, lineAt(5));
    fireEvent.pointerUp(strip, lineAt(5));
    expect(scrolled).toEqual(['Budget']);
    fireEvent.pointerLeave(strip);
    expect(container.querySelector('.doc-map__label')).toBeNull();
  });

  it('a drag runs through the note, and does not count as a click', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
    const { container } = renderNote(LONG);
    await screen.findByRole('navigation', { name: 'Outline' });
    const strip = container.querySelector('.doc-map__lines')!;
    const pane = container.querySelector('.app-scroll')!;
    fireEvent.pointerDown(strip, lineAt(0));
    fireEvent.pointerMove(strip, lineAt(2));
    expect(pane.scrollTop).toBe(250 - 24); // Agenda, below the bar
    fireEvent.pointerMove(strip, lineAt(2.5));
    expect(pane.scrollTop).toBe((250 + 400) / 2 - 24); // halfway to Day one
    fireEvent.pointerUp(strip, lineAt(2.5));
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('works from the keyboard', async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this.textContent ?? ''); });
    renderNote(LONG);
    fireEvent.click(await screen.findByRole('button', { name: 'Day one' }), { detail: 0 });
    expect(scrolled).toEqual(['Day one']);
  });
});
