import type { ProseMirrorJSON } from '../../types/domain';

export function paragraph(text: string, href?: string): ProseMirrorJSON {
  return { type: 'paragraph', content: [{ type: 'text', text, ...(href ? { marks: [{ type: 'link', attrs: { href } }] } : {}) }] };
}

/** A saved image or sound as a note's block. */
export function mediaBlock(kind: 'image' | 'audio', attachmentId: string, sound: { duration?: number; peaks?: number[] | null } = {}): ProseMirrorJSON {
  return kind === 'image'
    ? { type: 'image', attrs: { attachmentId, title: '', caption: '', alt: '' } }
    : { type: 'audioNote', attrs: { attachmentId, title: '', caption: '', duration: sound.duration ?? 0, peaks: sound.peaks ?? null } };
}
