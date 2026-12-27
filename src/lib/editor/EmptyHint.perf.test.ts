// @vitest-environment jsdom
// A wall-clock check, run alone by `npm run test:perf` (CI too), as its neighbours.
import { expect, it } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { Editor } from '@tiptap/react';
import { EmptyHint } from './EmptyHint';
import { richDocExtensions } from './extensions';

it('keeps up with typing in a note of 5,000 lines, every tenth one empty', () => {
  const line = (i: number) => ({ type: 'paragraph', ...(i % 10 ? { content: [{ type: 'text', text: `Line ${i}` }] } : {}) });
  const editor = new Editor({ extensions: [...richDocExtensions('Write here')], content: { type: 'doc', content: [line(1), line(2)] } });
  const hint = editor.extensionManager.plugins.find((p) => (p as unknown as { key: string }).key.startsWith(`${EmptyHint.name}$`))!;
  const doc = editor.schema.nodeFromJSON({ type: 'doc', content: Array.from({ length: 5000 }, (_, i) => line(i + 1)) });
  let state = EditorState.create({ doc, plugins: [hint] });
  const started = performance.now();
  for (let i = 0; i < 100; i++) state = state.apply(state.tr.insertText('a', 3));
  // 20ms on a laptop; reading every line again at each letter takes 520ms.
  expect(performance.now() - started).toBeLessThan(250);
  editor.destroy();
});
