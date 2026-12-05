// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { appendToNote, updateRecording } from './appendToNote';

const line = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  const note = await ws.getState().createObjectTitled('Sync', pageTypeId);
  await ws.getState().saveDoc(note, { type: 'doc', content: [line('My notes')] });
  return { ws, repos, note };
}

describe('appendToNote', () => {
  it('adds the blocks at the end of a closed note and refreshes any editor of it', async () => {
    const { ws, repos, note } = await setup();
    const version = ws.getState().docReplacedVersion;
    await appendToNote(ws, (id) => repos.objectDocs.get(id), note, [line('Transcript')]);
    expect((await repos.objectDocs.get(note))?.content?.map((b) => b.content?.[0]?.text)).toEqual(['My notes', 'Transcript']);
    expect(ws.getState().docReplacedVersion).toBe(version + 1);
  });

  it('refuses a note that was deleted', async () => {
    const { ws, repos, note } = await setup();
    await ws.getState().deleteObject(note);
    await expect(appendToNote(ws, (id) => repos.objectDocs.get(id), note, [line('Transcript')])).rejects.toThrow('The note was deleted');
  });

  it('fails when the save did not keep the blocks', async () => {
    const { ws, note } = await setup();
    await expect(appendToNote(ws, async () => null, note, [line('Transcript')])).rejects.toThrow('The note could not be saved');
  });

  it('sets a recording block\'s attrs in a closed note', async () => {
    const { ws, repos, note } = await setup();
    const block = { type: 'meetingRecording', attrs: { recordingId: 'r1', summary: null }, content: [line('10:00 You: Hi.')] };
    await appendToNote(ws, (id) => repos.objectDocs.get(id), note, [block]);
    await updateRecording(ws, (id) => repos.objectDocs.get(id), note, 'r1', { summary: 'Done.' });
    const saved = (await repos.objectDocs.get(note))?.content?.find((b) => b.type === 'meetingRecording');
    expect(saved?.attrs).toMatchObject({ recordingId: 'r1', summary: 'Done.' });
    expect(saved?.content?.[0]?.content?.[0]?.text).toBe('10:00 You: Hi.');
  });

  it('refuses a recording that is no longer in the note', async () => {
    const { ws, repos, note } = await setup();
    await expect(updateRecording(ws, (id) => repos.objectDocs.get(id), note, 'gone', { summary: 'x' })).rejects.toThrow('The recording is no longer in the note');
  });
});
