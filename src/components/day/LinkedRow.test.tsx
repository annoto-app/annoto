import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { Backlink } from '../../types/domain';
import { LinkedRow } from './LinkedRow';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  const a = await repos.objects.create({ typeId: pageTypeId, title: 'Dune' });
  const b = await repos.objects.create({ typeId: pageTypeId, title: 'Arrakis notes' });
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, a, b };
}

function backlink(sourceObjectId: string, ...snippets: string[]): Backlink {
  return { sourceObjectId, sourceObjectTitle: '', snippet: snippets[0] ?? '', snippets };
}

function mount(
  s: ReturnType<typeof createWorkspaceStore>,
  props: { backlinks: Backlink[]; onSelect: (id: string) => void },
) {
  return render(
    <WorkspaceProvider store={s}>
      <LinkedRow {...props} />
    </WorkspaceProvider>,
  );
}

describe('LinkedRow ("Referenced in this note")', () => {
  it('labels each quote with the section it sits under, when there is one', async () => {
    const { s, a } = await setup();
    const bl: Backlink = { ...backlink(a.id, 'call Dune', 'loose Dune'), sections: ['Focus', null] };
    mount(s, { backlinks: [bl], onSelect: () => {} });
    const quotes = screen.getAllByRole('button', { name: /Dune/ }).filter((b) => b.classList.contains('app-q'));
    expect(quotes[0].querySelector('.app-q__where')?.textContent).toBe('Focus');
    expect(quotes[1].querySelector('.app-q__where')).toBeNull();
  });

  it('renders null when the note references nothing', async () => {
    const { s } = await setup();
    const { container } = mount(s, { backlinks: [], onSelect: () => {} });
    expect(container.firstChild).toBeNull();
  });

  it('groups mentions by source object and shows a N× count for repeats', async () => {
    const { s, a, b } = await setup();
    mount(s, {
      backlinks: [
        backlink(a.id, 'started reading Dune tonight', 'the Dune worm chapter'),
        backlink(b.id, 'moved to the desert planet'),
      ],
      onSelect: () => {},
    });
    expect(screen.getByText('Referenced in this note')).toBeInTheDocument();
    // one group per source object, quotes nested under its header
    const headers = [...document.querySelectorAll('.app-cite__name')].map((n) => n.textContent);
    expect(headers).toEqual(['Dune', 'Arrakis notes']);
    expect(screen.getByText('2×')).toBeInTheDocument();
    expect(screen.getByText(/worm chapter/)).toBeInTheDocument();
    expect(screen.getByText(/desert planet/)).toBeInTheDocument();
  });

  it('highlights the object title inside the quote with a mark', async () => {
    const { s, a } = await setup();
    mount(s, { backlinks: [backlink(a.id, 'started reading Dune tonight')], onSelect: () => {} });
    const mark = document.querySelector('.app-q__mark');
    expect(mark?.textContent).toBe('Dune');
  });

  it('leaves the quote unmarked when the title does not occur in the snippet', async () => {
    const { s, a } = await setup();
    mount(s, { backlinks: [backlink(a.id, 'an unrelated phrase')], onSelect: () => {} });
    expect(screen.getByText('an unrelated phrase')).toBeInTheDocument();
    expect(document.querySelector('.app-q__mark')).toBeNull();
  });

  it('clicking the object header or a quote selects the object', async () => {
    const { s, a } = await setup();
    const onSelect = vi.fn();
    mount(s, { backlinks: [backlink(a.id, 'started reading Dune tonight')], onSelect });
    fireEvent.click(screen.getByRole('button', { name: /DunePage/ }));
    fireEvent.click(screen.getByRole('button', { name: /started reading/ }));
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect).toHaveBeenCalledWith(a.id);
  });
});
