// The window opens before the word index is up to date (lib/db/searchCatchUp.ts): behind a locked screen the system may
// suspend the page for hours in the middle of that work.
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { SqlClient } from './lib/db/SqlClient';

vi.mock('@tauri-apps/api/core', async (original) => ({
  ...(await original<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: async (cmd: string) => ({ calendars_list: [], listen_check: {}, listen_status: {} })[cmd] ?? null,
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {}, emit: async () => {}, emitTo: async () => {} }));
vi.mock('./lib/db/tauriClient', async () => {
  const { createTestClient } = await import('./lib/db/testClient');
  const { runMigrations } = await import('./lib/db/migrations');
  const { createRepos } = await import('./lib/db/index');
  return {
    createTauriClient: async (): Promise<SqlClient> => {
      const db = createTestClient();
      await runMigrations(db);
      const repos = createRepos(db);
      const typeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
      await repos.objects.create({ typeId, title: 'Harbor plan' });
      return { ...db, execute: (sql, params) => (/INTO search_index/.test(sql) ? new Promise(() => {}) : db.execute(sql, params)) };
    },
  };
});

vi.stubGlobal('Worker', class { postMessage() {} addEventListener() {} terminate() {} }); // the calendars' parser

it('the desktop window opens while the word index is still being written', async () => {
  localStorage.setItem('annoto.onboarded', '1');
  const { default: App } = await import('./App');
  render(<App />);
  expect(await screen.findByRole('button', { name: /search/i }, { timeout: 10_000 })).toBeInTheDocument();
}, 20_000);
