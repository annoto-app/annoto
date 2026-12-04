/** File names for an export: safe on every file system, and usable inside an Obsidian `[[link]]`. */

/** Characters past this are cut: paths stay well under the 255-byte name limit. */
export const MAX_NAME_LENGTH = 100;

// Forbidden on Windows/macOS (\ / : * ? " < > |) or meaningful inside a wikilink (# ^ [ ] |).
const UNSAFE = /[\\/:*?"<>|#^[\]]/g;
// eslint-disable-next-line no-control-regex -- control characters are what this strips
const CONTROL = /[\u0000-\u001f\u007f]/g;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** `title` as a file name (no extension): `fallback` when nothing usable is left. */
export function safeFileName(title: string, fallback = 'Untitled'): string {
  const cleaned = title
    .normalize('NFC')
    .replace(CONTROL, ' ')
    .replace(UNSAFE, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim();
  const capped = Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join('').replace(/[. ]+$/, '');
  if (!capped) return fallback;
  return WINDOWS_RESERVED.test(capped) ? `${capped}-` : capped;
}

/** Hands out names unique in one folder, ignoring case (macOS and Windows do): `Notes`, `Notes 2`, `Notes 3`. */
export function nameClaimer(): (name: string) => string {
  const taken = new Set<string>();
  return (name) => {
    let candidate = name;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${name} ${n}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  };
}

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/tiff': 'tiff',
  'image/svg+xml': 'svg', 'image/heic': 'heic', 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'video/webm': 'webm',
};

/**
 * A saved file's name in the export: its own name (link-safe, no spaces) plus the start of its id, so
 * two files called `image.png` never overwrite each other or a file already in the folder.
 */
export function attachmentFileName(file: { id: string; name: string; mime: string }): string {
  const dot = file.name.lastIndexOf('.');
  const nameExt = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : '';
  const hasExt = /^[a-z0-9]{1,5}$/.test(nameExt);
  const stem = hasExt ? file.name.slice(0, dot) : file.name;
  const slug = safeFileName(stem, 'file').replace(/[()]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'file';
  const subtype = file.mime.split(';')[0].trim().toLowerCase();
  const fromMime = EXTENSIONS[subtype] ?? (/^[a-z0-9]{1,5}$/.test(subtype.split('/')[1] ?? '') ? subtype.split('/')[1] : 'bin');
  return `${slug}-${file.id.slice(0, 8)}.${hasExt ? nameExt : fromMime}`;
}
