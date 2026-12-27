import type { ProseMirrorJSON } from '../../types/domain';
import { docPlainText } from '../editor/doc';
import { textChunks } from '../ai/ask';

/*
 * A note cut into the pieces search by meaning compares (docs/search-by-meaning.md): a paragraph, a list item or a
 * table row each, a long one at its sentences, with the heading it stands under. Small on purpose: one vector for a
 * whole section blurs its subjects, and an answer in the middle of a long note is then found half as often.
 */

/** Neighbours this short together are one piece: "milk", "eggs". */
const SHORT = 90;
/** A note's gist: its title and its start. */
const GIST_CHARS = 600;

export interface NotePiece {
  heading: string;
  text: string;
}

/** A block's lines. A recording's summary, moments and turns are lines too; docPlainText runs them together. */
function linesOf(block: ProseMirrorJSON): string[] {
  if (block.type !== 'meetingRecording') return textChunks(docPlainText({ type: 'doc', content: [block] }));
  const { summary, moments } = block.attrs ?? {};
  const told = Array.isArray(moments) ? (moments as { title?: string; line?: string }[]).map((m) => [m?.title, m?.line].filter(Boolean).join(': ')) : [];
  return textChunks([summary, ...told, docPlainText({ type: 'doc', content: block.content ?? [] })].filter(Boolean).join('\n'));
}

export function notePieces(doc: ProseMirrorJSON): NotePiece[] {
  let heading = '';
  return (doc.content ?? []).reduce<NotePiece[]>((pieces, block) => {
    const lines = linesOf(block);
    if (block.type === 'heading') {
      heading = lines.join(' ');
      return pieces;
    }
    return lines.reduce((out, text) => {
      const last = out.at(-1);
      return last && last.heading === heading && last.text.length + text.length < SHORT
        ? [...out.slice(0, -1), { heading, text: `${last.text}\n${text}` }]
        : [...out, { heading, text }];
    }, pieces);
  }, []);
}

/** What the model reads for a piece, and for the note as a whole. */
export const pieceText = ({ heading, text }: NotePiece): string => (heading ? `${heading}\n${text}` : text);
export const noteGist = (title: string, doc: ProseMirrorJSON): string => `${title}\n${docPlainText(doc)}`.trim().slice(0, GIST_CHARS);
