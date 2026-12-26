import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
    const top = /^H[1-3]$/.test(this.tagName) ? tops[this.textContent ?? ''] ?? 0 : 0;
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
    expect([marker.style.translate, marker.style.height]).toEqual(['0 30px', '28px']); // Agenda

    Object.assign(tops, { Where: -700, Agenda: -550, 'Day one': -400, Budget: 100 });
    fireEvent.scroll(container.querySelector('.app-scroll')!);
    await waitFor(() => expect(marker.style.translate).toBe('0 90px'));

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

  it('stays out of a short note and of a pane with no room beside the text', async () => {
    const { unmount } = renderNote(doc(heading(2, 'Where'), para('a'), heading(2, 'Agenda'), { type: 'heading', attrs: { level: 2 } }));
    await screen.findByText('Agenda', { selector: 'h2' });
    expect(screen.queryByRole('navigation', { name: 'Outline' })).toBeNull();
    unmount();

    paneWidth = 700; // 100px beside the text
    renderNote(LONG);
    await screen.findByText('Budget', { selector: 'h2' });
    expect(screen.queryByRole('navigation', { name: 'Outline' })).toBeNull();
  });
});
