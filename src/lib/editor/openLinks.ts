import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { openExternal } from '../openExternal';

/** What a note may open: a web page, a mail, a call. A note can come from an import or from an AI. */
const OPENS = /^(https?|mailto|tel):/i;
/** A press that moves farther than this selects the link's words. */
const DRAG_MIN_PX = 4;

/** A click on a link opens it. In an editable page the browser only puts the caret there. */
export const OpenLinks = Extension.create({
  name: 'openLinks',
  addProseMirrorPlugins() {
    let pressed = { x: 0, y: 0 };
    return [
      new Plugin({
        key: new PluginKey('openLinks'),
        props: {
          handleDOMEvents: {
            mousedown(_view, event) {
              pressed = { x: event.clientX, y: event.clientY };
              return false;
            },
            click(_view, event) {
              const link = event.target instanceof Element ? event.target.closest('a') : null;
              if (!link) return false;
              event.preventDefault(); // where the note is only read, the browser would follow it in this window
              const href = link.getAttribute('href') ?? '';
              const isSelecting = event.shiftKey || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > DRAG_MIN_PX;
              // The second click of a double-click opens nothing more.
              if (isSelecting || event.detail > 1 || !OPENS.test(href)) return false;
              openExternal(href);
              return true;
            },
          },
        },
      }),
    ];
  },
});
