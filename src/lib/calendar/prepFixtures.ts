import type { ProseMirrorJSON } from '../../types/domain';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import { wikilinkNodeJSON } from '../editor/wikilink';
import { ensureMeetingType, peopleDefOf } from './meetingNotes';

/** Test-only: a workspace with people, their earlier meetings and to-dos, for meeting prep. */

export const PREP_DAY = '2026-10-19';

const text = (t: string): ProseMirrorJSON => ({ type: 'text', text: t });
const para = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'paragraph', content });
export const todos = (...items: [string, 'open' | 'done'][]): ProseMirrorJSON => ({
  type: 'taskList',
  content: items.map(([t, state]) => ({ type: 'taskItem', attrs: { id: `t-${t.replace(/\W+/g, '-')}`, state, checked: state === 'done' }, content: [para(text(t))] })),
});
const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });

export async function seedPrep(ws: WorkspaceStore) {
  const st = () => ws.getState();
  const meeting = await ensureMeetingType(ws);
  const personType = await st().createType({ name: 'Person' });
  await st().updateType(personType, { properties: [{ id: 'email', name: 'Email', kind: 'text' }] });
  const person = async (title: string, email?: string) => {
    const id = await st().createObjectTitled(title, personType);
    if (email) await st().setPropertyValue(id, 'email', email);
    return id;
  };
  const ada = await person('Ada Lovelace', 'Ada@Example.com ');
  const grace = await person('Grace Hopper');

  const dateId = meeting.properties.find((p) => p.kind === 'date')!.id;
  const peopleId = peopleDefOf(meeting, st().objectTypes)!.id;
  const note = async (title: string, day: string, people: string[], body?: ProseMirrorJSON) => {
    const id = await st().createObjectTitled(title, meeting.id);
    await st().setPropertyValue(id, dateId, day);
    await st().setPropertyValue(id, peopleId, people);
    if (body) await st().saveDoc(id, body);
    return id;
  };
  const kickoff = await note('Kickoff', '2026-10-01', [ada], doc(para(text('Met for the first time.'))));
  const weekly = await note('Weekly sync', '2026-10-12', [ada, grace], doc(
    { type: 'meetingRecording', attrs: { recordingId: 'r1', summary: 'Ship on Friday. Ada writes the release notes.' } },
    { type: 'decision', attrs: { name: 'Pricing', options: [{ id: 'a', title: 'Flat' }, { id: 'b', title: 'Tiered' }], chosen: 'b', why: '' } },
    { type: 'decision', attrs: { name: 'Venue', options: [{ id: 'a', title: 'Office' }], chosen: null, why: '' } },
    todos(['Draft the release notes', 'open'], ['Book the room', 'done']),
  ));
  // Newest earlier meeting, with neither a summary nor a decision: "Last time" skips it.
  const standup = await note('Standup', '2026-10-15', [grace], doc(para(text('Quick round.'))));
  const retro = await note('Retro', '2026-10-26', [ada], doc(para(wikilinkNodeJSON(ada, 'Ada Lovelace'))));
  const own = await note('Weekly sync', PREP_DAY, [ada], doc(todos(['Agenda for today', 'open'])));

  const pageType = st().pageTypeId;
  const roadmap = await st().createObjectTitled('Roadmap', pageType);
  await st().saveDoc(roadmap, doc(para(text('Owner: '), wikilinkNodeJSON(ada, 'Ada Lovelace'))));
  const errands = await st().createObjectTitled('Errands', pageType);
  await st().saveDoc(errands, doc(todos(['Send Ada the slides', 'open'], ['Call Grace', 'open'], ['Ask Bob about it', 'open'])));
  await st().loadTasks();
  return { meeting, personType, ada, grace, kickoff, weekly, standup, retro, own, roadmap, errands };
}
