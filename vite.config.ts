import { realpathSync } from 'node:fs'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import react from '@vitejs/plugin-react'
import { hoverNeedsMouse } from './vite.hover'
import { offline } from './vite.offline'
import { previewSql } from './vite.preview'

// https://vite.dev/config/
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), previewSql(), offline()],
  css: { postcss: { plugins: [hoverNeedsMouse()] } },
  // A git worktree links node_modules from the main checkout: let the dev server read it (fonts).
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), realpathSync('node_modules')] } },
  build: isSsrBuild
    // The self-hosted server (npm run build:server), bundled whole so it runs on plain Node.
    ? { outDir: 'dist-server', copyPublicDir: false }
    // Three pages: the app, the quick-actions launcher (src-tauri/src/launcher.rs) and dictation's
    // floating panel over other apps (src-tauri/src/anywhere.rs).
    : { rollupOptions: { input: { main: 'index.html', launcher: 'launcher.html', hud: 'dictation-hud.html' } } },
  ssr: { noExternal: true },
  // sqlite-wasm loads sqlite3.wasm from next to its own module (new URL(..., import.meta.url)); dev pre-bundling
  // would move the module away from the file.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  // The web database worker (src/lib/db/wasm/sqliteWorker.ts) imports sqlite-wasm as an ES module.
  worker: { format: 'es' },
}))
