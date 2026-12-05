import { defineConfig } from 'vitest/config';

// Wall-clock checks (*.perf.test.ts) run apart, one file at a time: `npm run test:perf` (`--mode perf`). Inside the
// parallel suite a busy computer, not the code, would decide their time.
const PERF = '**/*.perf.test.ts';

export default defineConfig(({ mode }) => ({
  test: {
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    coverage: { provider: 'v8', reporter: ['text', 'json-summary'] },
    exclude: ['**/node_modules/**', '**/dist/**', '.claude/worktrees/**', ...(mode === 'perf' ? [] : [PERF])],
    ...(mode === 'perf'
      ? { include: [PERF], environment: 'node', fileParallelism: false }
      : {
          projects: [
            { extends: true, test: { name: 'dom', include: ['**/*.test.tsx'], environment: 'jsdom' } },
            // Logic tests skip building a DOM, a third of the suite's setup time; one that needs it starts with
            // `// @vitest-environment jsdom`.
            { extends: true, test: { name: 'node', include: ['**/*.test.ts'], environment: 'node' } },
          ],
        }),
  },
}));
