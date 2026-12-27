import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { formatCombo, isMac } from '../keymap/keymap';
import { dropGaps, moveBlockTo, type Gap } from './blockMove';
import { blockAtHeight, elementAt, handleSpot, linesNow, targetAt, type Lines, type Target } from './blockHandleGeometry';
import { selectBlock } from './blockOps';

// The six dots beside the block under the pointer: drag to move it, click to select it. Plain DOM on <body>,
// outside React and outside the editor, so hovering dispatches nothing and typing costs one comparison.
// A mouse convenience: Alt+Up / Alt+Down stay the keyboard way, so the handle is not a tab stop.

const DRAG_AFTER = 4;
/** How far into the margin the pointer still counts as beside the text. */
const MARGIN = 64;
const EDGE = 48;
const MAX_SPEED = 16;
/** An audio note while it records or saves: a move builds the block anew, and what it was recording is lost. */
const BUSY = '.audio-note--rec, .audio-note--busy';
const WORDS: Record<string, string> = { table: 'Table', image: 'Image', audioNote: 'Audio note', meetingRecording: 'Recording', horizontalRule: 'Divider' };
const DOTS = [4, 9, 14].map((y) => `<circle cx="3" cy="${y}" r="1.4"/><circle cx="9" cy="${y}" r="1.4"/>`).join('');

function element(tag: string, className: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

const place = (el: HTMLElement, style: Partial<Record<'left' | 'top' | 'width' | 'height', number>>): void => {
  for (const [key, px] of Object.entries(style)) el.style.setProperty(key, `${px}px`);
};

/** Names the keys, honestly: in a list they move the whole list. */
function describe(handle: HTMLElement, node: PMNode): void {
  const up = formatCombo('Alt+ArrowUp', isMac());
  const down = formatCombo('Alt+ArrowDown', isMac());
  const keys = node.type.name.endsWith('Item') ? `${up} ${down} moves the whole list` : `${up} ${down}`;
  const label = `Drag to move · ${keys}`;
  handle.dataset.tooltip = label;
  handle.setAttribute('aria-label', label);
}

/** A click: the block is selected, with the toolbar when it is one the toolbar works on. */
function select(view: EditorView, state: EditorState, pos: number): void {
  if (state.doc.resolve(pos).depth === 0) selectBlock(state, pos, view.dispatch);
  else view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
  view.focus();
}

interface Drag {
  gaps: Gap[];
  lines: Lines | null;
  line: HTMLElement;
  veil: HTMLElement;
  ghost: HTMLElement;
  target: Target | null;
  frame: number;
}

class BlockHandleView {
  private view: EditorView;
  private handle = element('button', 'block-handle') as HTMLButtonElement;
  /** The block the handle stands beside. */
  private pos: number | null = null;
  private press: { x: number; y: number } | null = null;
  private drag: Drag | null = null;
  private pointer = { x: 0, y: 0, target: null as Node | null };
  private frame = 0;

  constructor(view: EditorView) {
    this.view = view;
    this.handle.type = 'button';
    this.handle.tabIndex = -1;
    this.handle.innerHTML = `<svg viewBox="0 0 12 18" width="12" height="18" fill="currentColor" aria-hidden="true">${DOTS}</svg>`;
    this.handle.addEventListener('pointerdown', this.onDown);
    this.handle.addEventListener('pointermove', this.onDragMove);
    this.handle.addEventListener('pointerup', this.onUp);
    this.handle.addEventListener('pointercancel', this.cancel);
    this.handle.addEventListener('lostpointercapture', this.cancel);
    document.addEventListener('pointermove', this.onHover, { passive: true });
    document.addEventListener('scroll', this.onScroll, { passive: true, capture: true });
  }

  update(view: EditorView, prev: EditorState): void {
    this.view = view;
    // Typing, a sync or an AI edit: what was measured no longer holds.
    if (view.state.doc === prev.doc) return;
    this.cancel();
    this.hide();
  }

  destroy(): void {
    this.cancel();
    this.hide();
    cancelAnimationFrame(this.frame);
    document.removeEventListener('pointermove', this.onHover);
    document.removeEventListener('scroll', this.onScroll, { capture: true });
  }

  private pane(): HTMLElement {
    return this.view.dom.closest<HTMLElement>('.app-scroll') ?? document.documentElement;
  }

  private onHover = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return this.hide();
    this.pointer = { x: e.clientX, y: e.clientY, target: e.target as Node };
    this.schedule();
  };

  private onScroll = (): void => {
    if (this.handle.isConnected && !this.press) this.schedule();
  };

  private schedule(): void {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.press) this.follow();
    });
  }

  private follow(): void {
    const { x, y, target } = this.pointer;
    const text = this.view.dom.getBoundingClientRect();
    const beside = x >= text.left - MARGIN && x <= text.right && y >= text.top && y <= text.bottom;
    const here = target === this.handle || this.handle.contains(target) || this.pane().contains(target);
    if (!this.view.editable || !beside || !here) return this.hide();
    // Between two blocks the last one keeps its handle.
    const pos = blockAtHeight(this.view, y) ?? this.pos;
    if (pos !== null) this.show(pos);
  }

  private show(pos: number): void {
    const node = this.view.state.doc.nodeAt(pos);
    const spot = node && !elementAt(this.view, pos)?.querySelector(BUSY) && handleSpot(this.view, pos);
    const pane = this.pane().getBoundingClientRect();
    // No room in the margin (narrow window), or the line is scrolled out of sight.
    if (!spot || spot.left < pane.left + 2 || spot.top < pane.top || spot.top > pane.bottom - 22) return this.hide();
    this.pos = pos;
    describe(this.handle, node);
    place(this.handle, spot);
    if (!this.handle.isConnected) document.body.append(this.handle);
  }

  private hide(): void {
    if (this.press) return;
    this.pos = null;
    this.handle.remove();
  }

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.pos === null) return;
    e.preventDefault(); // no text selection, and the caret keeps the focus
    this.handle.setPointerCapture(e.pointerId);
    this.press = { x: e.clientX, y: e.clientY };
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('blur', this.cancel);
  };

  private onDragMove = (e: PointerEvent): void => {
    if (!this.press) return;
    this.pointer = { x: e.clientX, y: e.clientY, target: this.handle };
    if (!this.drag && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > DRAG_AFTER) this.lift();
  };

  private lift(): void {
    const node = this.view.state.doc.nodeAt(this.pos!)!;
    const ghost = element('div', 'block-ghost');
    ghost.textContent = node.textBetween(0, node.content.size, ' ').trim().slice(0, 140) || (WORDS[node.type.name] ?? 'Block');
    const line = element('div', 'block-drop-line');
    const veil = element('div', 'block-veil');
    document.body.append(veil, line, ghost);
    document.documentElement.classList.add('is-block-dragging');
    this.drag = { gaps: dropGaps(this.view.state.doc, this.pos!), lines: null, line, veil, ghost, target: null, frame: 0 };
    this.tick();
  }

  /** Once a frame while dragging: scroll near the edges, then draw where things stand. */
  private tick = (): void => {
    const drag = this.drag!;
    this.autoscroll();
    const { x, y } = this.pointer;
    const source = elementAt(this.view, this.pos!)!.getBoundingClientRect();
    drag.target = this.aim(drag, source);
    drag.line.hidden = !drag.target;
    if (drag.target) place(drag.line, { left: drag.target.left, top: drag.target.top - 1, width: drag.target.width });
    place(drag.veil, { left: source.left, top: source.top, width: source.width, height: source.height });
    place(drag.ghost, { left: x + 16, top: y + 10 });
    drag.frame = requestAnimationFrame(this.tick);
  };

  private autoscroll(): void {
    const pane = this.pane();
    const box = pane.getBoundingClientRect();
    const { y } = this.pointer;
    const up = Math.max(box.top, 0) + EDGE - y;
    const down = y - (Math.min(box.bottom, window.innerHeight) - EDGE);
    const speed = (depth: number) => Math.min(MAX_SPEED, Math.ceil(depth / 4));
    if (up > 0) pane.scrollTop -= speed(up);
    else if (down > 0) pane.scrollTop += speed(down);
  }

  /** Nowhere outside the note's pane or the window, nowhere over the block itself, nowhere it already is. */
  private aim(drag: Drag, source: DOMRect): Target | null {
    const { x, y } = this.pointer;
    const pane = this.pane().getBoundingClientRect();
    if (x < Math.max(pane.left, 0) || x > Math.min(pane.right, window.innerWidth) || y < 0 || y > window.innerHeight) return null;
    if (y >= source.top && y <= source.bottom && x >= source.left - MARGIN) return null;
    drag.lines = linesNow(this.view, drag.gaps, drag.lines);
    const target = targetAt(drag.lines.all, x, y);
    const end = this.pos! + this.view.state.doc.nodeAt(this.pos!)!.nodeSize;
    return target && target.at !== this.pos && target.at !== end ? target : null;
  }

  private onUp = (e: PointerEvent): void => {
    if (!this.press) return;
    const { pos, drag } = this;
    this.pointer = { x: e.clientX, y: e.clientY, target: this.handle };
    // Where the release happened, not where the last frame drew the line.
    const target = drag && this.aim(drag, elementAt(this.view, pos!)!.getBoundingClientRect());
    this.cancel();
    if (!drag) return select(this.view, this.view.state, pos!);
    if (target && moveBlockTo(this.view.state, pos!, target.at, this.view.dispatch)) this.view.focus();
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.drag) return;
    e.preventDefault();
    e.stopPropagation(); // Esc closes the drag, nothing around it
    this.cancel();
  };

  /** Ends the press or the drag, leaving the note as it was. Safe to call twice. */
  private cancel = (): void => {
    const { drag } = this;
    this.press = null;
    this.drag = null;
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('blur', this.cancel);
    if (!drag) return;
    cancelAnimationFrame(drag.frame);
    for (const el of [drag.line, drag.veil, drag.ghost]) el.remove();
    document.documentElement.classList.remove('is-block-dragging');
    this.pos = null;
    this.handle.remove();
  };
}

export const BlockHandle = Extension.create({
  name: 'blockHandle',
  addProseMirrorPlugins() {
    return [new Plugin({ view: (view) => new BlockHandleView(view) })];
  },
});
