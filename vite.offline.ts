import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

const SOURCE = new URL('./src/lib/offline/sw.js', import.meta.url)

/** The worker for one build: it changes with the page or any file, so browsers keep the new ones. */
export function offlineWorker(files: string[], page: string): string {
  const version = createHash('sha256').update(page).update(files.join()).digest('hex').slice(0, 12)
  return readFileSync(SOURCE, 'utf8').replace('__FILES__', () => JSON.stringify(['/', ...files])).replace('__VERSION__', version)
}

/** Writes /sw.js, which keeps every file of the build in the browser (src/lib/offline/sw.js). */
export const offline = (): Plugin => ({
  name: 'annoto-offline',
  apply: (_, { isSsrBuild }) => !isSsrBuild,
  enforce: 'post',
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !f.endsWith('.map')).sort().map((f) => `/${f}`)
    const page = bundle['index.html']
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: offlineWorker(files, page?.type === 'asset' ? String(page.source) : '') })
  },
})
