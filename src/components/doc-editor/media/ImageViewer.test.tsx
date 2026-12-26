import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ImageViewer } from './ImageViewer';

/** A note with images of these sizes, as the editor draws them. */
function note(...images: { alt: string; width: number; height: number }[]): HTMLImageElement[] {
  const doc = document.createElement('div');
  doc.className = 'ProseMirror';
  document.body.append(doc);
  return images.map(({ alt, width, height }) => {
    const img = document.createElement('img');
    img.className = 'media-image';
    img.alt = alt;
    img.src = `blob:${alt}`;
    Object.defineProperties(img, { naturalWidth: { value: width }, naturalHeight: { value: height } });
    doc.append(img);
    return img;
  });
}
const SMALL = { width: 200, height: 100 };

beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); Element.prototype.scrollTo = vi.fn() as unknown as Element['scrollTo']; });
afterEach(() => { document.querySelectorAll('.ProseMirror').forEach((n) => n.remove()); });

describe('ImageViewer', () => {
  it('shows the image, and leaves its place in the note empty until it is back', () => {
    const [one] = note({ alt: 'Sketch', ...SMALL });
    const { unmount } = render(<ImageViewer from={one} onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Image: Sketch' })).toHaveFocus();
    expect(one).toHaveClass('media-image--out');
    unmount();
    expect(one).not.toHaveClass('media-image--out');
  });

  it('goes through the images of the note with the arrows, and stops at the ends', () => {
    const [one] = note({ alt: 'One', ...SMALL }, { alt: 'Two', ...SMALL });
    render(<ImageViewer from={one} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('status')).toHaveTextContent('1 of 2');
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(screen.getByRole('status')).toHaveTextContent('1 of 2');
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog', { name: 'Image: Two' })).toBeInTheDocument();
    expect(one).not.toHaveClass('media-image--out');
  });

  it.each([['Escape'], [' ']])('closes with %j', (key) => {
    const onClose = vi.fn();
    const [one] = note({ alt: 'One', ...SMALL });
    render(<ImageViewer from={one} onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('flies back before it closes, and gives the page back at once', () => {
    const ends: (() => void)[] = [];
    document.documentElement.style.setProperty('--motion-exit', '140ms linear');
    Element.prototype.animate = vi.fn(() => ({ addEventListener: (type: string, end: () => void) => { if (type === 'finish') ends.push(end); } }) as unknown as Animation);
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    const onClose = vi.fn();
    const [one] = note({ alt: 'One', ...SMALL });
    render(<ImageViewer from={one} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(button).toHaveFocus();
    act(() => ends.at(-1)!());
    expect(onClose).toHaveBeenCalledOnce();
    delete (Element.prototype as { animate?: unknown }).animate;
    document.documentElement.removeAttribute('style');
    button.remove();
  });

  it('gives the focus back to its button, which is there to take it while the image is still on its way', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/blocks.css'), 'utf8');
    const rule = css.match(/\.media-image--out \+ \.media-frame__open \{([^}]*)\}/)![1];
    expect(rule).not.toMatch(/visibility|display/); // the browser gives no focus to what is hidden
  });

  it('keeps its keys and its right-click from the note it is written in', () => {
    const [onKeyDown, onContextMenu] = [vi.fn(), vi.fn()];
    const [one] = note({ alt: 'One', ...SMALL });
    render(<div onKeyDown={onKeyDown} onContextMenu={onContextMenu}><ImageViewer from={one} onClose={() => {}} /></div>);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    fireEvent.contextMenu(screen.getByRole('dialog'));
    expect(onKeyDown).not.toHaveBeenCalled();
    expect(onContextMenu).not.toHaveBeenCalled();
  });

  it('offers the actual size only for an image larger than the window', () => {
    const [small, large] = note({ alt: 'Small', ...SMALL }, { alt: 'Large', width: 4000, height: 3000 });
    const { unmount } = render(<ImageViewer from={small} onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Actual size' })).toBeNull();
    unmount();
    render(<ImageViewer from={large} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actual size' }));
    expect(screen.getByRole('button', { name: 'Fit to window' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('img', { name: 'Large' }));
    expect(screen.getByRole('button', { name: 'Actual size' })).toBeInTheDocument();
  });
});
