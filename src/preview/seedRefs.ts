import { createTauriClient } from '../lib/db/tauriClient';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from '../stores/useWorkspaceStore';
import { toNodes } from '../lib/mcp/blocks';
import { ensureMeetingType } from '../lib/calendar/meetingNotes';
import type { ProseMirrorJSON } from '../types/domain';

/** A day `n` from today, YYYY-MM-DD in local time. */
function day(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const AREAS = ['Finance · Investments', 'Finance · Property', 'Finance · Work', 'Finance · Tax efficiency', 'Finance · Budgeting'];

/**
 * `?preview&refs`: object lists the way a real vault grows them, added to the sample workspace once. A page of
 * embedded pages sharing a title prefix; a one-word title ("Plugins") that everyday text and a transcript use in
 * lower case; two meetings with the same title and the same notes. For looking at object rows and unlinked mentions.
 */
export async function seedRefs(): Promise<void> {
  const repos = createRepos(await createTauriClient());
  const types = await repos.objectTypes.findAll();
  const s = createWorkspaceStore(repos, types.find((t) => t.name === 'Page')!.id);
  const st = () => s.getState();
  await st().loadObjectTypes();
  await st().loadObjects();
  if (st().objects.some((o) => o.title === 'Plugins')) return; // already added on this server

  const page = st().pageTypeId;
  const make = (typeId: string, title: string) => st().createObject(typeId, title);
  for (const title of AREAS) await make(page, title);
  const areas = await make(page, 'Areas');
  const plugins = await make(page, 'Plugins');
  await st().loadObjects();
  const titles = new Map(st().objects.map((o) => [o.title.toLowerCase(), { id: o.id, title: o.title }]));
  const ctx = { today: day(0), findNote: (t: string) => titles.get(t.toLowerCase()) ?? null };
  const nodes = (blocks: unknown[]) => toNodes(blocks, ctx).nodes;
  const write = (id: string, blocks: unknown[]) => st().saveDoc(id, { type: 'doc', content: nodes(blocks) });

  await write(areas, [
    { type: 'paragraph', text: 'What I look after, one page each.' },
    { type: 'heading', level: 2, text: 'Areas' },
    ...AREAS.map((title) => ({ type: 'embed', title })),
  ]);
  await write(plugins, [{ type: 'paragraph', text: 'The plugin catalogue: what ships, what the community maintains, and how a plugin gets reviewed.' }]);

  await st().saveDaily(day(-3), { type: 'doc', content: nodes([
    { type: 'paragraph', text: 'missing plugins: radio, podcasts, lyrics' },
    { type: 'bullets', items: ['Add missing plugins like the equaliser, lyrics, and others', 'Docs live at https://example.com/docs/plugins/index'] },
  ]) });

  const meeting = await ensureMeetingType(s);
  const date = meeting.properties.find((p) => p.kind === 'date')!;
  const meetingNote = async (title: string, on: string, content: ProseMirrorJSON[]) => {
    const id = await make(meeting.id, title);
    await st().setPropertyValue(id, date.id, on);
    await st().saveDoc(id, { type: 'doc', content });
  };
  const review = () => nodes([
    { type: 'paragraph', text: 'Open points: double-trigger on the player, private repo access, Enabling Plugins.' },
    { type: 'paragraph', text: 'A new plugin should not require the end user to install it by hand from the Plugins section of the app.' },
  ]);
  await meetingNote('Weekly dev review', day(-7), review());
  await meetingNote('Weekly dev review', day(-14), review());
  const turn = (clock: string, who: string, text: string): ProseMirrorJSON => ({
    type: 'paragraph',
    content: [{ type: 'text', text: `${clock} ` }, { type: 'text', text: `${who}:`, marks: [{ type: 'bold' }] }, { type: 'text', text: ` ${text}` }],
  });
  await meetingNote('Community plugins pipeline', day(-5), [
    ...nodes([{ type: 'paragraph', text: 'How a community plugin goes from a pull request to the catalogue.' }]),
    {
      type: 'meetingRecording',
      attrs: { recordingId: 'preview-plugins', attachmentId: null, title: 'Community plugins pipeline', duration: 1240, peaks: null, startedAt: null, lines: null, summary: null, moments: null },
      content: [turn('15:43', 'You', 'Okay, where do I put it, in plugins?'), turn('15:44', 'Others', 'Under the Plugins folder, next to the others.')],
    },
  ]);
}
