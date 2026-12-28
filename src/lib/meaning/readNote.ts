import type { Repos } from '../db/index';
import type { NoteText } from '../../stores/useMeaningStore';
import { noteGist, notePieces } from './pieces';

/** A note as search by meaning reads it: "Budget call (Meeting)", its pieces and its gist. null: it is gone.
 *  ponytail: a link reads as it was last saved, not by its target's new name; the next edit of the note catches up. */
export async function readNote(repos: Repos, objectId: string): Promise<NoteText | null> {
  const [object, doc, types] = await Promise.all([repos.objects.findById(objectId), repos.objectDocs.get(objectId), repos.objectTypes.findAll()]);
  if (!object) return null;
  const content = doc ?? { type: 'doc', content: [] };
  const objectType = types.find((t) => t.id === object.typeId);
  const type = objectType?.name;
  const pieces = notePieces(content);
  // Nothing written, not even a title: nothing to find it by, and its type is not about anything.
  const title = object.title || pieces.length ? [object.title, type && `(${type})`].filter(Boolean).join(' ') : '';
  return { title, pieces, gist: noteGist(object.title, content, objectType?.templates) };
}
