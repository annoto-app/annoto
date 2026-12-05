/** Paths inside an imported folder: relative, `/` between names, as src-tauri/src/import.rs lists them. */

export const NOTE_FILE = /\.(md|markdown)$/i;

export const dirOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** `png` for `a/shot.PNG`; '' when the name has none (`Mr. Smith` has none). */
export const extOf = (path: string): string => (/\.([a-z0-9]{1,6})$/i.exec(path)?.[1] ?? '').toLowerCase();
/** The name without its extension: `Daily/2026-12-04.md` → `2026-12-04`. */
export const stemOf = (path: string): string => baseName(path).replace(/\.[a-z0-9]{1,6}$/i, '');

/** `rel` from the folder `dir`, `.` and `..` worked out; a leading `/` starts at the top. Null when it leaves the folder. */
export function joinPath(dir: string, rel: string): string | null {
  const parts = rel.startsWith('/') ? [] : dir.split('/').filter(Boolean);
  for (const name of rel.split('/')) {
    if (!name || name === '.') continue;
    if (name === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(name);
  }
  return parts.length ? parts.join('/') : null;
}

const MEDIA: Record<string, { mime: string; node: 'image' | 'audioNote' }> = {
  png: { mime: 'image/png', node: 'image' },
  jpg: { mime: 'image/jpeg', node: 'image' },
  jpeg: { mime: 'image/jpeg', node: 'image' },
  gif: { mime: 'image/gif', node: 'image' },
  webp: { mime: 'image/webp', node: 'image' },
  avif: { mime: 'image/avif', node: 'image' },
  bmp: { mime: 'image/bmp', node: 'image' },
  svg: { mime: 'image/svg+xml', node: 'image' },
  heic: { mime: 'image/heic', node: 'image' },
  tif: { mime: 'image/tiff', node: 'image' },
  tiff: { mime: 'image/tiff', node: 'image' },
  mp3: { mime: 'audio/mpeg', node: 'audioNote' },
  m4a: { mime: 'audio/mp4', node: 'audioNote' },
  aac: { mime: 'audio/aac', node: 'audioNote' },
  wav: { mime: 'audio/wav', node: 'audioNote' },
  ogg: { mime: 'audio/ogg', node: 'audioNote' },
  opus: { mime: 'audio/ogg', node: 'audioNote' },
  flac: { mime: 'audio/flac', node: 'audioNote' },
  // Annoto records audio notes as WebM, and its export names them so.
  webm: { mime: 'audio/webm', node: 'audioNote' },
};

/** Files a vault often links that a note can't show: kept as their name. */
const OTHER_FILES = new Set(['pdf', 'mp4', 'mov', 'm4v', 'mkv', 'avi', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'zip', 'csv', 'txt', 'canvas', 'excalidraw']);

/** A link target that names a file, not a note: `pic.png`, `doc.pdf#page=2`. */
export function isFileTarget(target: string): boolean {
  const ext = extOf(target.replace(/[#|^].*$/, ''));
  return Object.hasOwn(MEDIA, ext) || OTHER_FILES.has(ext);
}

/** The block a file becomes in a note (an image, an audio note), or null for files a note can't show (PDF, video). */
export function mediaOf(path: string): { mime: string; node: 'image' | 'audioNote' } | null {
  const ext = extOf(path);
  return Object.hasOwn(MEDIA, ext) ? MEDIA[ext] : null;
}
