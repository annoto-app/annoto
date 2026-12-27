import { accountsAnswer } from './accounts';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { seedPreview } from './seed';
import { importAnswer } from './importVault';
import { seedRefs } from './seedRefs';
import { seedSyncVault, syncAnswer } from './syncVault';
import { meaningAlike, meaningEmbed, meaningModel, meaningSearch } from './previewMeaning';
import { APP_VERSION } from '../lib/updates/news';
import { offersUpdate, previewDownload, previewNews, previewRestart, type PreviewChannel } from './updatePreview';

/**
 * Dev-only: `index.html?preview` runs the whole app in a plain browser — real components,
 * real CSS, synthetic data — so every screen can be looked at without the Tauri shell.
 * SQL goes to the dev server (vite.preview.ts); the rest of the Rust side is stubbed with
 * quiet, plausible answers. Never part of a build: main.tsx imports it behind import.meta.env.DEV.
 */

type Args = Record<string, unknown> | undefined;

async function sql(op: 'execute' | 'select', args: Args): Promise<unknown> {
  const res = await fetch('/__preview/sql', { method: 'POST', body: JSON.stringify({ op, query: args?.query, values: args?.values }) });
  const body = (await res.json()) as { ok: boolean; out?: unknown; error?: string };
  if (!body.ok) throw new Error(body.error);
  return body.out;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** An ICS UTC stamp `days` from today at local `h:m`. */
function icsAt(days: number, h: number, m: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(h, m, 0, 0);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
}

function calendarIcs(): string {
  const ev = (uid: string, days: number, h: number, m: number, mins: number, summary: string, extra = '') => {
    const end = new Date(); end.setDate(end.getDate() + days); end.setHours(h, m + mins, 0, 0);
    return [
      'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${icsAt(0, 8, 0)}`, `DTSTART:${icsAt(days, h, m)}`,
      `DTEND:${icsAt(days, end.getHours(), end.getMinutes())}`, `SUMMARY:${summary}`, extra, 'END:VEVENT',
    ].filter(Boolean).join('\r\n');
  };
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Annoto preview//EN',
    ev('e1', 0, 10, 0, 30, 'Design sync', 'LOCATION:https://meet.google.com/abc-defg-hij\r\nATTENDEE;CN=Ada Lovelace:mailto:ada@example.com\r\nATTENDEE;CN=Sam Lee:mailto:sam@example.com'),
    ev('e2', 0, 14, 30, 45, '1:1 with Sam Lee', 'ATTENDEE;CN=Sam Lee:mailto:sam@example.com'),
    ev('e3', 0, 17, 0, 60, 'Website relaunch review', 'LOCATION:Room 4'),
    ev('e4', 1, 9, 30, 30, 'Weekly planning', 'LOCATION:https://meet.google.com/xyz-abcd-efg'),
    ev('e5', 2, 12, 0, 60, 'Lunch with Maya'),
    // Earlier this week: the Weekly review's meetings.
    ev('e6', -2, 11, 0, 30, 'Budget review', 'ATTENDEE;CN=Maya Chen:mailto:maya@example.com\r\nATTENDEE;CN=Sam Lee:mailto:sam@example.com'),
    ev('e7', -3, 16, 0, 45, 'Design critique', 'ATTENDEE;CN=Ada Lovelace:mailto:ada@example.com'),
    'END:VCALENDAR',
  ].join('\r\n');
}

/** A second calendar, in its own color: an evening and an all-day event. */
function personalIcs(): string {
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; };
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Annoto preview//EN',
    'BEGIN:VEVENT', 'UID:p1', `DTSTAMP:${icsAt(0, 8, 0)}`, `DTSTART:${icsAt(1, 18, 30)}`, `DTEND:${icsAt(1, 19, 30)}`, 'SUMMARY:Choir practice', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:p2', `DTSTAMP:${icsAt(0, 8, 0)}`, `DTSTART;VALUE=DATE:${day(3)}`, `DTEND;VALUE=DATE:${day(5)}`, 'SUMMARY:Visit to Porto', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

const params = new URLSearchParams(location.search);
let seeded = false;

const CALENDARS = [
  { id: 'cal-work', name: 'Work', color: 'blue', host: 'calendar.example.com', address: null },
  { id: 'cal-home', name: 'Personal', color: 'green', host: 'calendar.example.com', address: null },
];

function answer(cmd: string, args: Args): unknown {
  const account = accountsAnswer(cmd, args);
  if (account !== undefined) return account;
  switch (cmd) {
    case 'plugin:sql|load': return args?.db;
    case 'plugin:sql|execute': return sql('execute', args);
    // ?preview&newerdata: once seeded, the database reads as written by a newer Annoto (the refusal screen).
    case 'plugin:sql|select':
      return seeded && params.has('newerdata') && args?.query === 'PRAGMA user_version' ? [{ user_version: 999 }] : sql('select', args);
    case 'calendars_list': return CALENDARS;
    case 'calendar_fetch': return args?.id === 'cal-home' ? personalIcs() : calendarIcs();
    case 'ai_settings_get': case 'ai_regenerate_tokens':
      return { endpoint: 'http://127.0.0.1:47821/mcp', fullToken: 'preview-full-token', intervalMin: 60 };
    case 'listen_check':
      return { supported: true, model: { state: 'ready' }, summaryModel: { state: 'ready', engine: { name: 'Qwen3.5-4B', bytes: 2_740_937_888, memory: 3_400_000_000, gpu: true, ram: 17_179_869_184, reason: 'gpu' } }, permissions: { mic: 'granted', call: 'askable' } };
    case 'listen_status': return { running: false };
    // Dictation: its lines are played from the page (plugin:event|emit, "dictation", session 1).
    case 'dictation_start': return 1;
    case 'dictation_tidy': return { text: String(args?.text ?? ''), note: null };
    case 'dictation_edit': return String(args?.text ?? '');
    case 'dictation_can_type': return true;
    // Ask your notes: no model in the preview; the sentence holding most of the question's words stands in.
    case 'notes_ask': {
      const notes = (args?.notes ?? []) as { title: string; text: string }[];
      // The Weekly review's recap: the first line of its first sections stands in for the paragraph.
      if (String(args?.question ?? '').startsWith('Recap my week')) {
        return { text: notes.slice(0, 3).map((n) => `${n.title}: ${n.text.split('\n')[0].replace(/^- /, '')}.`).join(' '), sources: [] };
      }
      const words = String(args?.question ?? '').toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 3);
      const best = notes.flatMap((n, i) => n.text.split(/(?<=[.!?])\s+|\n/).map((text) => ({ i, text, hits: words.filter((w) => text.toLowerCase().includes(w)).length })))
        .sort((a, b) => b.hits - a.hits)[0];
      return best ? { text: best.text, sources: [best.i] } : { text: '', sources: [] };
    }
    // Search by meaning (previewMeaning.ts).
    case 'meaning_model': return meaningModel(params.get('meaning'));
    case 'meaning_embed': return meaningEmbed(args as Parameters<typeof meaningEmbed>[0], params.get('meaning'));
    case 'meaning_search': return meaningSearch(String(args?.question ?? ''), Number(args?.limit), (query) => sql('select', { query }));
    case 'meaning_alike': return meaningAlike(String(args?.objectId ?? ''), Number(args?.limit), (query) => sql('select', { query }));
    case 'plugin:app|version': return '0.0.0-preview';
    // ?preview&update offers this same version as if the preview were older; its restart is a reload (updatePreview.ts).
    case 'update_check': return offersUpdate() ? APP_VERSION : null;
    case 'update_download': return previewDownload(args?.onProgress as PreviewChannel);
    case 'update_restart': return previewRestart();
    // ?preview&sync (syncVault.ts); `&host=` names the server, for a long one.
    case 'sync_config_get': return params.has('sync') ? { url: `https://${params.get('host') ?? 'notes.example.org'}` } : null;
    case 'sync_request': return syncAnswer(String(args?.path), (args?.body ?? null) as string | null);
    // Markdown export: the dialogs answer as if the person chose, writes go nowhere (`&slowexport` shows the progress).
    case 'export_choose_file': return args?.name ?? null;
    case 'export_choose_folder': return `~/Documents/${String(args?.name ?? '')}`;
    case 'export_write': {
      // Kept on the page (window.__annotoExport) so a preview run can read what an export would write.
      const files = ((globalThis as { __annotoExport?: Record<string, unknown> }).__annotoExport ??= {});
      files[String(args?.path)] = args?.text ?? args?.base64;
      return new URLSearchParams(location.search).has('slowexport') ? new Promise((done) => setTimeout(done, 250)) : null;
    }
    default: return cmd.startsWith('import_') ? importAnswer(cmd, args) : null;
  }
}

export async function installAppPreview(): Promise<void> {
  previewNews();
  document.documentElement.classList.add('app-preview');
  mockWindows('main');
  mockIPC((cmd, args) => answer(cmd, args as Args), { shouldMockEvents: true });
  // The preview stands in for the desktop webview: isTauri() must say so, or App boots the web (sync) build.
  (globalThis as { isTauri?: boolean }).isTauri = true;
  // `?preview&fresh` on a just-started dev server: a first-run workspace (no synthetic seed).
  if (!new URLSearchParams(location.search).has('fresh')) await seedPreview();
  // `?preview&refs`: object lists like a grown vault's (seedRefs.ts), on top of the sample workspace.
  if (params.has('refs')) await seedRefs();
  if (params.has('sync')) await seedSyncVault();
  seeded = true;
}
