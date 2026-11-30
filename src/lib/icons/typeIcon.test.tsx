import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { resolveTypeIcon, TYPE_ICON_KEYS } from './typeIcon';
import { guessTypeIcon } from './guessTypeIcon';

describe('resolveTypeIcon', () => {
  it('renders a Lucide glyph (svg) for a known key', () => {
    const { container } = render(<>{resolveTypeIcon('calendar')}</>);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('resolves the legacy "check-square" key to a glyph, not its raw text', () => {
    const { container } = render(<span>{resolveTypeIcon('check-square')}</span>);
    expect(container.querySelector('svg')).toBeInTheDocument();
    expect(container.textContent).toBe('');
  });

  it('renders a user emoji string verbatim (no svg)', () => {
    const { container } = render(<span>{resolveTypeIcon('🦊')}</span>);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).toBe('🦊');
  });

  it('falls back to FileText svg for null/empty', () => {
    const { container: a } = render(<>{resolveTypeIcon(null)}</>);
    expect(a.querySelector('svg')).toBeInTheDocument();
    const { container: b } = render(<>{resolveTypeIcon('')}</>);
    expect(b.querySelector('svg')).toBeInTheDocument();
  });

  it('honours a custom fallback key', () => {
    const { container } = render(<>{resolveTypeIcon(undefined, 'calendar')}</>);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  // Issue #41 — legacy DBs keep emoji in the icon column (e.g. Page='📄', Daily
  // Note='📅') while fresh seeds use kebab keys ('file-text', 'calendar'). Both
  // representations must resolve to the SAME builtin glyph so identical types do
  // not drift visually across DB ages.
  it('normalizes a legacy builtin emoji to the same glyph as its kebab key', () => {
    const svgOf = (icon: string) => {
      const { container } = render(<>{resolveTypeIcon(icon)}</>);
      return container.querySelector('svg')?.outerHTML ?? null;
    };
    expect(svgOf('📄')).not.toBeNull();
    expect(svgOf('📄')).toBe(svgOf('file-text'));
    expect(svgOf('📅')).toBe(svgOf('calendar'));
  });
});

describe('guessTypeIcon', () => {
  it('reads an icon from common type names, English or Italian, singular or plural', () => {
    expect(guessTypeIcon('Person')).toBe('user');
    expect(guessTypeIcon('People')).toBe('user');
    expect(guessTypeIcon('Persone')).toBe('user');
    expect(guessTypeIcon('Projects')).toBe('box');
    expect(guessTypeIcon('Ricette')).toBe('hash');
    expect(guessTypeIcon('Meeting')).toBe('clock');
    expect(guessTypeIcon('Idee')).toBe('sparkle');
  });

  it('every guess is a glyph the picker offers', () => {
    for (const n of ['Person', 'Ricette', 'Idea', 'Viaggi', 'Libri', 'Clienti', 'Meeting', 'Task', 'Siti', 'Diario', 'Pagine']) {
      expect(TYPE_ICON_KEYS).toContain(guessTypeIcon(n));
    }
  });

  it('has no guess for a name it does not know', () => {
    expect(guessTypeIcon('Zorblax')).toBeNull();
  });
});

describe('resolveTypeIcon with unknown keys', () => {
  it('renders a glyph, not the raw word, for an unknown icon key', () => {
    const { container } = render(<span>{resolveTypeIcon('banana-split')}</span>);
    expect(container.querySelector('svg')).toBeInTheDocument();
    expect(container.textContent).toBe('');
  });

  it('offers the design system glyphs, and draws keys an older picker stored', () => {
    expect(TYPE_ICON_KEYS).toEqual(expect.arrayContaining(['file-text', 'calendar', 'clock', 'box', 'user', 'book', 'square-check', 'sparkle']));
    const { container } = render(<span>{resolveTypeIcon('map-pin')}</span>);
    expect(container.querySelector('svg.ds-icon')).toBeInTheDocument();
  });
});
