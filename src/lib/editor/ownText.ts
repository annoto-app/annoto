import type { ProseMirrorJSON, TemplateSet } from '../../types/domain';
import { docPlainText } from './doc';
import { DAILY_TEMPLATES } from './template';

const linesOf = (block: ProseMirrorJSON): string[] => docPlainText({ type: 'doc', content: [block] }).split('\n').map((l) => l.trim()).filter(Boolean);

/**
 * What the person wrote in a note, a line each. Left out: its headings ("Agenda", "Next steps") and the lines its type's
 * templates put there. They say how the note is laid out, not what it is about, and make every daily note look alike.
 * ponytail: a template changed since still shows in the notes made from it, but for Annoto's own daily ones.
 */
export function ownText(doc: ProseMirrorJSON, templates?: TemplateSet | null): string {
  const given = [DAILY_TEMPLATES, templates].flatMap((set) => set?.templates ?? []).flatMap((t) => (t.doc.content ?? []).flatMap(linesOf));
  const whole = new Set(given);
  // "Win:" is filled in on its line.
  const labels = given.filter((l) => l.endsWith(':'));
  return (doc.content ?? [])
    .filter((block) => block.type !== 'heading')
    .flatMap(linesOf)
    .filter((l) => !whole.has(l))
    .map((l) => { const label = labels.find((x) => l.startsWith(x)); return label ? l.slice(label.length).trim() : l; })
    .join('\n');
}
