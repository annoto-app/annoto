import type { Plugin } from 'vite';
import type { IncomingMessage } from 'node:http';

/**
 * Dev-only: `index.html?preview` runs the whole app in a plain browser (see src/preview/).
 * The webview's SQL plugin calls land here and run on one in-memory SQLite database that
 * lives as long as the dev server, so a preview starts empty and fills with synthetic data.
 */
export function previewSql(): Plugin {
  return {
    name: 'annoto-preview-sql',
    apply: 'serve',
    async configureServer(server) {
      const { default: Database } = await import('better-sqlite3');
      const db = new Database(':memory:');
      db.pragma('foreign_keys = ON');
      // sqlx binds booleans; better-sqlite3 binds only numbers, strings, bigints, buffers and null.
      const bind = (v: unknown) => (typeof v === 'boolean' ? Number(v) : v === undefined ? null : v);
      // The tauri client numbers placeholders ($1, $2…) in order; SQLite takes them back as `?`.
      const plain = (sql: string) => sql.replace(/\$\d+/g, '?');

      server.middlewares.use('/__preview/sql', (req, res) => {
        void readJson(req).then((body) => {
          const { op, query, values = [] } = body as { op: 'execute' | 'select'; query: string; values?: unknown[] };
          try {
            let out: unknown;
            if (op === 'select') out = db.prepare(plain(query)).all(...values.map(bind));
            else if (values.length === 0) { db.exec(query); out = [0, 0]; } // migrations send several statements at once
            else { const r = db.prepare(plain(query)).run(...values.map(bind)); out = [r.changes, Number(r.lastInsertRowid)]; }
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ ok: true, out }));
          } catch (e) {
            res.statusCode = 500;
            res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));
          }
        });
      });
    },
  };
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
