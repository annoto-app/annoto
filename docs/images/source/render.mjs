// Renders readme-art.html into docs/images/*.webp at 2x.
// Needs `npm ci` (fonts come from node_modules), Google Chrome and cwebp.
// Usage: node docs/images/source/render.mjs   (CHROME=/path/to/chrome to override)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SIZES = { hero: [1200, 660], daily: [600, 440], meeting: [600, 440], launcher: [600, 440], dictation: [600, 440] };
const tmp = mkdtempSync(join(tmpdir(), 'readme-art-'));

try {
  for (const [view, [w, h]] of Object.entries(SIZES)) {
    for (const theme of ['light', 'dark']) {
      const png = join(tmp, `${view}-${theme}.png`);
      const url = `${pathToFileURL(join(here, 'readme-art.html'))}?v=${view}&theme=${theme}`;
      execFileSync(chrome, [
        '--headless=new', '--hide-scrollbars', '--allow-file-access-from-files',
        '--force-device-scale-factor=2', '--default-background-color=00000000',
        '--virtual-time-budget=3000', `--window-size=${w},${h}`, `--screenshot=${png}`, url,
      ], { stdio: 'ignore' });
      execFileSync('cwebp', ['-quiet', '-q', '88', '-alpha_q', '100', png, '-o', join(here, '..', `${view}-${theme}.webp`)]);
      console.log(`${view}-${theme}.webp`);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
