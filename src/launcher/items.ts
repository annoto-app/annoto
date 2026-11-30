import type { LauncherHit } from '../lib/launcher/bridge';

export type Command = 'screenshot' | 'clipboard' | 'record';

export type Item =
  | { kind: 'capture'; text: string }
  | { kind: 'link'; url: string }
  | { kind: 'command'; command: Command; label: string; short: string }
  | { kind: 'open'; hit: LauncherHit };

const COMMANDS: { command: Command; label: string; short: string }[] = [
  { command: 'screenshot', label: 'Screenshot an area', short: 'Screenshot' },
  { command: 'clipboard', label: 'Image from clipboard', short: 'Clipboard' },
  { command: 'record', label: 'Record an audio note', short: 'Audio note' },
];

/** The verb shown next to the selected row (↵ …). */
export function actionVerb(item: Item): string {
  return item.kind === 'open' ? 'Open' : item.kind === 'link' ? 'Save' : item.kind === 'capture' ? 'Capture' : 'Run';
}

export function isWebLink(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text);
}

/** What the palette offers for a query: capture it (or save it as a link), the media
 *  commands whose name matches, then matching objects. */
export function launcherItems(query: string, hits: LauncherHit[]): Item[] {
  const q = query.trim();
  const lower = q.toLowerCase();
  const first: Item[] = !q ? [] : isWebLink(q) ? [{ kind: 'link', url: q }] : [{ kind: 'capture', text: q }];
  const commands: Item[] = COMMANDS.filter((c) => c.label.toLowerCase().includes(lower)).map((c) => ({ kind: 'command', ...c }));
  const opens = hits.map((hit): Item => ({ kind: 'open', hit }));
  // The exact title of an existing note means "take me there": Enter opens it instead of capturing a twin.
  const exact = q ? opens.findIndex((i) => i.kind === 'open' && i.hit.title.trim().toLowerCase() === lower) : -1;
  if (exact >= 0) return [opens[exact], ...first, ...commands, ...opens.filter((_, i) => i !== exact)];
  return [...first, ...commands, ...opens];
}
