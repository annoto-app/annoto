import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import type { LauncherHit, LauncherReply } from '../lib/launcher/bridge';

/** Dev-only: `launcher.html?preview` renders the launcher in a plain browser with fake
 *  objects, so its layout can be checked without Tauri (no native glass, of course). */
const OBJECTS: LauncherHit[] = [
  { objectId: 'p1', title: 'Quarterly planning', type: { name: 'Project', icon: 'box', color: 'orange' } },
  { objectId: 'p2', title: 'Ada Lovelace', type: { name: 'Person', icon: 'user', color: 'violet' } },
  { objectId: 'p3', title: 'The Pragmatic Programmer', type: { name: 'Book', icon: 'book', color: 'amber' } },
  { objectId: 'p4', title: 'Planning notes', type: { name: 'Page', icon: 'file-text', color: null } },
];

type Internals = { invoke(cmd: string, args?: unknown, options?: unknown): Promise<unknown> };

/** Play the main window: answer launcher://request with a launcher://reply. */
function answer(payload: string): void {
  const req = JSON.parse(payload) as { id: number; op: string; q?: string };
  const q = (req.q ?? '').trim().toLowerCase();
  const reply: LauncherReply = req.op === 'search'
    ? { id: req.id, results: q ? OBJECTS.filter((o) => o.title.toLowerCase().includes(q)) : [] }
    : { id: req.id, ok: true };
  setTimeout(() => void emit('launcher://reply', reply), 20);
}

export function installPreview(): void {
  document.documentElement.classList.add('lx-preview');
  mockWindows('launcher');
  mockIPC(() => null, { shouldMockEvents: true });
  // The event mock handles listen/emit but silently drops emit_to, which the launcher uses.
  const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
  const mocked = internals.invoke;
  internals.invoke = async (cmd, args, options) => {
    const a = args as { event?: string; payload?: string } | undefined;
    if (cmd === 'plugin:event|emit_to' && a?.event === 'launcher://request' && a.payload) return answer(a.payload);
    return mocked(cmd, args, options);
  };
}
