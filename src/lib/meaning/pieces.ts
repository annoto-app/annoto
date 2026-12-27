import type { ProseMirrorJSON, TemplateSet } from '../../types/domain';
import { docPlainText } from '../editor/doc';
import { ownText } from '../editor/ownText';

/*
 * A note cut into the pieces search by meaning compares (docs/search-by-meaning.md): a paragraph, a list item or a
 * table row each, a long one at its sentences, with the heading it stands under. Small on purpose: one vector for a
 * whole section blurs its subjects, and an answer in the middle of a long note is then found half as often.
 */

/** A longer line is cut at its sentences. */
const CHUNK_CHARS = 300;
/** Neighbours this short together are one piece: "milk", "eggs". */
const SHORT = 90;
/** A note's gist: its title and its start. */
const GIST_CHARS = 600;

export interface NotePiece {
  heading: string;
  text: string;
}

/** A text's lines, those over about CHUNK_CHARS cut at a sentence where it can be. */
function textChunks(body: string): string[] {
  return body.split('\n').map((l) => l.trim()).filter(Boolean).flatMap((line) => {
    if (line.length <= CHUNK_CHARS) return [line];
    const sentences = line.match(/[^.!?]+[.!?]*\s*/g) ?? [line];
    return sentences.reduce<string[]>((out, s) => {
      const last = out.at(-1);
      return last !== undefined && last.length + s.length <= CHUNK_CHARS ? [...out.slice(0, -1), last + s] : [...out, s];
    }, []).map((c) => c.trim().slice(0, CHUNK_CHARS * 2)).filter(Boolean);
  });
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
export const noteGist = (title: string, doc: ProseMirrorJSON, templates?: TemplateSet | null): string => `${title}\n${ownText(doc, templates)}`.trim().slice(0, GIST_CHARS);
