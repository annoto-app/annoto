import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { DocSlashMenu } from './DocSlashMenu';
import { searchSlash, slashMenu } from '../../lib/editor/slashItems';

const ctx = { templates: [], inTodo: false };

describe('DocSlashMenu', () => {
  it('shows the short top level, with groups closed', () => {
    render(<DocSlashMenu query="" items={slashMenu(ctx)} onSelect={() => {}} />);
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Text', 'Heading', 'List', 'Block', 'Link object[[']);
    expect(screen.getByRole('menuitem', { name: /Heading/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a group on hover and selects a child', () => {
    const onSelect = vi.fn();
    render(<DocSlashMenu query="" items={slashMenu(ctx)} onSelect={onSelect} />);
    fireEvent.mouseEnter(screen.getByRole('menuitem', { name: /Heading/ }));
    const sub = screen.getByRole('menu', { name: 'Heading' });
    fireEvent.mouseDown(within(sub).getByRole('menuitem', { name: /Heading 2/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: 'heading2' }));
  });

  it('opens the keyboard-active group when subIndex is set', () => {
    render(<DocSlashMenu query="" items={slashMenu(ctx)} activeIndex={2} subIndex={1} onSelect={() => {}} />);
    const sub = screen.getByRole('menu', { name: 'List' });
    expect(within(sub).getByRole('menuitem', { name: /Numbered list/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows what to type to make a block without the menu, at the end of its row', () => {
    render(<DocSlashMenu query="" items={slashMenu(ctx)} activeIndex={2} subIndex={0} onSelect={() => {}} />);
    const rows = within(screen.getByRole('menu', { name: 'List' })).getAllByRole('menuitem');
    expect(rows.map((b) => b.querySelector('kbd')?.textContent)).toEqual(['-', '1.', '[ ]']);
  });

  it('says when no block matches, except for a path or an address', () => {
    const { rerender } = render(<DocSlashMenu query="zzz" items={[]} onSelect={() => {}} />);
    expect(screen.getByRole('status')).toHaveTextContent('No block matches “zzz”');
    rerender(<DocSlashMenu query="etc/hosts" items={[]} onSelect={() => {}} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('labels flat search results with their group and markdown shortcut', () => {
    render(<DocSlashMenu query="quote" items={searchSlash('quote', ctx)} onSelect={() => {}} />);
    expect(screen.getByRole('menuitem', { name: /Quote/ }).textContent).toBe('QuoteBlock>');
  });
});
