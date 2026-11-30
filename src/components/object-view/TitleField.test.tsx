import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TitleField } from './TitleField';

describe('TitleField', () => {
  it('renders the title as a real level-1 heading for the a11y outline', () => {
    render(<TitleField objectId="o1" value="Roadmap" onCommit={() => {}} />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveAttribute('aria-label', 'Title');
    expect(heading.textContent).toBe('Roadmap');
  });

  it('commits the edited text on blur', () => {
    const onCommit = vi.fn();
    render(<TitleField objectId="o1" value="" onCommit={onCommit} />);
    const heading = screen.getByRole('heading', { level: 1 });
    heading.textContent = 'New name';
    fireEvent.blur(heading);
    expect(onCommit).toHaveBeenCalledWith('New name');
  });

  it('flags the empty state so the placeholder shows, and clears it once text exists', () => {
    const { rerender } = render(<TitleField objectId="o1" value="" onCommit={() => {}} />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveAttribute('data-empty');
    rerender(<TitleField objectId="o1" value="Filled" onCommit={() => {}} />);
    expect(heading).not.toHaveAttribute('data-empty');
  });

  it('an untitled object opens with the caret in its title; a titled one does not', () => {
    const { rerender } = render(<TitleField objectId="o1" value="Roadmap" onCommit={() => {}} />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(document.activeElement).not.toBe(heading);
    rerender(<TitleField objectId="o2" value="" onCommit={() => {}} />);
    expect(document.activeElement).toBe(heading);
  });

  it('Enter moves the caret on to the body', () => {
    render(<main className="app-view"><TitleField objectId="o1" value="Roadmap" onCommit={() => {}} /><div className="ProseMirror" contentEditable tabIndex={0} data-testid="body" /></main>);
    fireEvent.keyDown(screen.getByRole('heading', { level: 1 }), { key: 'Enter' });
    expect(document.activeElement).toBe(screen.getByTestId('body'));
  });
});
