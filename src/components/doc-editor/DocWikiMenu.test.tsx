import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DocWikiMenu } from './DocWikiMenu';
import type { AnnotoObject, ObjectType } from '../../types/domain';

const type = (id: string, name: string): ObjectType => ({
  id, name, icon: null, color: null, isBuiltin: false, properties: [], createdAt: '', updatedAt: '',
});

const TYPES = [type('t-page', 'Page'), type('t-project', 'Project')];

describe('DocWikiMenu create rows', () => {
  it('offers one create row per type when nothing matches', () => {
    render(<DocWikiMenu query="New client" results={[]} types={TYPES} onPick={() => {}} onCreate={() => {}} />);
    expect(screen.getByRole('menuitem', { name: /Page "New client"/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Project "New client"/ })).toBeTruthy();
  });

  it('reports the picked type id, not just the title', () => {
    const onCreate = vi.fn();
    render(<DocWikiMenu query="Acme" results={[]} types={TYPES} onPick={() => {}} onCreate={onCreate} />);
    fireEvent.mouseDown(screen.getByRole('menuitem', { name: /Project "Acme"/ }));
    expect(onCreate).toHaveBeenCalledWith('Acme', 't-project');
  });

  it('marks the active create row so arrow keys have something to move', () => {
    render(<DocWikiMenu query="Acme" results={[]} types={TYPES} activeIndex={1} onPick={() => {}} onCreate={() => {}} />);
    expect(screen.getByRole('menuitem', { name: /Project "Acme"/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('menuitem', { name: /Page "Acme"/ }).getAttribute('aria-selected')).toBe('false');
  });

  it('renders nothing for an empty query — a bare `@` should not offer to create ""', () => {
    const { container } = render(<DocWikiMenu query="  " results={[]} types={TYPES} onPick={() => {}} onCreate={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it('labels each result with its type name', () => {
    const obj = { id: 'o1', title: 'Acme', typeId: 't-project' } as unknown as AnnotoObject;
    render(<DocWikiMenu query="Ac" results={[obj]} types={TYPES} allTypes={TYPES} onPick={() => {}} onCreate={() => {}} />);
    const row = screen.getByRole('menuitem');
    expect(row.textContent).toContain('Acme');
    expect(row.textContent).toContain('Project');
  });
});
