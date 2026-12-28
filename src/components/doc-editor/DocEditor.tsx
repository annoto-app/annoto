import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactElement } from 'react';
import { TextSelection } from '@tiptap/pm/state';
import { useEditor, EditorContent } from '@tiptap/react';
import type { AnnotoObject, ObjectTemplate, ObjectType, ProseMirrorJSON } from '../../types/domain';
import { templateSlashItems } from '../../lib/editor/slashItems';
import { templateVars } from '../../lib/editor/template';
import { richDocExtensions } from '../../lib/editor/extensions';
import { fromEditorDoc, toEditorDoc } from '../../lib/editor/unknownContent';
import { createSlashCommand } from './SlashCommand';
import { createWikiLinkSuggestion } from './WikiLinkSuggestion';
import { createTagSuggestion } from './TagSuggestion';
import type { TagRow } from '../../lib/tags/suggest';
import { createDateSuggestion } from './DateSuggestion';
import { DatePillClick } from './DatePillClick';
import { SelectionBar, type SelectionRange } from './SelectionBar';
import { PhoneTools } from './PhoneTools';
import { RewriteReviewBar } from './RewriteReviewBar';
import { rewriteReview, RewriteReviewMarks } from '../../lib/editor/rewriteReview';
import { isPhone, useIsPhone } from '../../hooks/usePhone';
import { useWritingModel } from '../../hooks/useWritingModel';
import { REWRITE_COMBO } from '../../lib/ai/rewrite';
import { BlockToolbar } from './BlockToolbar';
import { BlockHandle } from '../../lib/editor/blockHandle';
import { NoteOutline } from './NoteOutline';
import { TableBar } from './TableBar';
import { FindBar } from './FindBar';
import { FindInDoc } from '../../lib/editor/findInDoc';
import { Folding } from '../../lib/editor/folding';
import { comboOf } from '../../lib/keymap/keymap';
import { APPEND_BLOCKS_EVENT, UPDATE_RECORDING_EVENT, type AppendBlocks, type UpdateRecording } from '../../lib/editor/appendBlocks';
import { takeFocusOnOpen } from '../../lib/editor/focusOnOpen';
import { lineStart, REVEAL_EVENT, Revealed, takePendingReveal, tint, todoLineEnd, type Reveal, type RevealRequest } from '../../lib/editor/reveal';

const DEBOUNCE_MS = 300;
const DEFAULT_PLACEHOLDER = 'Type, or press / for commands';
const PHONE_PLACEHOLDER = 'Type, or tap + for blocks';
/** Find in note: fixed, as in every app (keymap.ts keeps it from the changeable shortcuts). */
const FIND_COMBO = 'Mod+KeyF';

export interface DocEditorProps {
  /** The object this editor is editing. Captured at mount so saves always land on
   * the right object even if a debounced/unmount-flush fires after navigation. */
  objectId: string;
  /** The single ProseMirror document for this object. */
  doc: ProseMirrorJSON;
  /** Debounced (300ms) on every edit + flushed on blur/unmount. Receives the
   * editor's own `objectId` (NOT the currently-active one), and `base`: the doc this
   * editor loaded or last sent, so a save can merge with a doc a sync wrote meanwhile. */
  onChange: (objectId: string, doc: ProseMirrorJSON, base: ProseMirrorJSON) => void;
  placeholder?: string;
  /** `[[` autocomplete search; omit to disable the wikilink suggestion. */
  onSearchObjects?: (query: string) => Promise<AnnotoObject[]>;
  /** Create an object from a "create as <type>" choice; resolve to its id. */
  onCreateObject?: (title: string, typeId: string) => Promise<string>;
  /** Types offered as create rows — build with `createTypeOptions`. */
  createTypes?: ObjectType[];
  /** Every workspace type — tints result rows with their type's icon/colour. */
  objectTypes?: ObjectType[];
  /** The doc's type's templates — offered as `/Template: <name>`. */
  templates?: ObjectTemplate[];
  /** Fills an inserted template's {{title}} and {{date}} (a daily note's day; else today). */
  templateContext?: { title: string; date?: string };
  /** Show the note's headings beside the text when it is long and there is room (an object's note). */
  outline?: boolean;
  /** The view's main note: ⌘F finds in it. */
  findable?: boolean;
  /** `#` autocomplete: the tag rows for what was typed. Omit (with `onTag`) where there is no object to tag. */
  onSuggestTags?: (typed: string) => TagRow[];
  /** Tag the object being edited, from the `#` menu. */
  onTag?: (name: string) => void;
}

/**
 * Single-document editor. One `useEditor` over `richDocExtensions` editing one
 * PM document — native block structure (no per-row records). `onChange` is
 * debounced and flushed on blur/unmount. Pure component: store wiring (load /
 * save / toggleTodo / derived data) lands in Phase 2b.
 */
export function DocEditor({ objectId, doc, onChange, placeholder, onSearchObjects, onCreateObject, createTypes, objectTypes, templates, templateContext, outline, findable = false, onSuggestTags, onTag }: DocEditorProps): ReactElement {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bind to the object this editor was MOUNTED for; never re-read it. A flush after
  // navigation must still attribute the save to this object, not the active one.
  const idRef = useRef(objectId);
  // The doc as stored when this editor mounted, then as it last sent it (the store's merge base).
  const baseRef = useRef(doc);
  // What a newer Annoto wrote and this one does not know waits in placeholders, and goes back unchanged on save.
  const [content] = useState(() => toEditorDoc(doc));
  const send = (editorJson: ProseMirrorJSON) => {
    const json = fromEditorDoc(editorJson);
    const base = baseRef.current;
    baseRef.current = json;
    onChangeRef.current(idRef.current, json, base);
  };
  // Keep the latest callbacks in refs so the imperative editor (and its suggestion
  // plugins) are created once, never re-created on each render. The refs are read
  // only at interaction/flush time (always post-commit), so updating them in an
  // effect rather than during render is correct.
  const onChangeRef = useRef(onChange);
  const searchRef = useRef(onSearchObjects);
  const createRef = useRef(onCreateObject);
  const typesRef = useRef(createTypes);
  const allTypesRef = useRef(objectTypes);
  const templatesRef = useRef(templates);
  const templateContextRef = useRef(templateContext);
  const suggestTagsRef = useRef(onSuggestTags);
  const tagRef = useRef(onTag);
  useEffect(() => {
    onChangeRef.current = onChange;
    searchRef.current = onSearchObjects;
    createRef.current = onCreateObject;
    typesRef.current = createTypes;
    allTypesRef.current = objectTypes;
    templatesRef.current = templates;
    templateContextRef.current = templateContext;
    suggestTagsRef.current = onSuggestTags;
    tagRef.current = onTag;
  });

  const editor = useEditor({
    extensions: [
      ...richDocExtensions(placeholder ?? (isPhone() ? PHONE_PLACEHOLDER : DEFAULT_PLACEHOLDER)),
      // eslint-disable-next-line react-hooks/refs
      createSlashCommand(() => templateSlashItems(templatesRef.current ?? [], () =>
        templateVars(templateContextRef.current?.title ?? '', templateContextRef.current?.date))),
      // The closures read latest-callback refs when the suggestion fires (post-mount), not during render.
      // eslint-disable-next-line react-hooks/refs
      createWikiLinkSuggestion({
        onSearchObjects: (q) => searchRef.current?.(q) ?? Promise.resolve([]),
        onCreateObject: (t, typeId) => createRef.current?.(t, typeId) ?? Promise.resolve(''),
        getCreateTypes: () => typesRef.current ?? [],
        getTypes: () => allTypesRef.current ?? [],
      }),
      // Same menu on `@` — link an existing object or create one. Two instances
      // rather than one multi-char trigger: TipTap Suggestion takes a single char.
      // eslint-disable-next-line react-hooks/refs
      createWikiLinkSuggestion({
        char: '@',
        name: 'atLinkSuggestion',
        onSearchObjects: (q) => searchRef.current?.(q) ?? Promise.resolve([]),
        onCreateObject: (t, typeId) => createRef.current?.(t, typeId) ?? Promise.resolve(''),
        getCreateTypes: () => typesRef.current ?? [],
        getTypes: () => allTypesRef.current ?? [],
      }),
      createDateSuggestion(),
      DatePillClick,
      BlockHandle,
      FindInDoc,
      Revealed,
      RewriteReviewMarks,
      // Which headings are folded is this device's, per note (never the note's content).
      Folding.configure({ noteId: objectId }),
      // eslint-disable-next-line react-hooks/refs
      createTagSuggestion({
        getRows: (q) => (suggestTagsRef.current && tagRef.current ? suggestTagsRef.current(q) : null),
        onTag: (name) => tagRef.current?.(name),
      }),
    ],
    content,
    onUpdate: ({ editor: ed, transaction }) => {
      // Attr normalization (id/state stamping on legacy taskItems) must not
      // schedule a save by itself — otherwise merely OPENING a legacy doc
      // persists a rewrite. Real edits still capture the stamped attrs because
      // the JSON is read lazily when the debounce fires.
      if (transaction.getMeta('annotoNormalize')) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null; // saved: nothing pending for a blur or unmount to flush
        send(ed.getJSON() as ProseMirrorJSON);
      }, DEBOUNCE_MS);
    },
    onBlur: ({ editor: ed }) => {
      // Only a pending edit is flushed: a save without one would write this editor's copy over a newer version
      // a sync brought in meanwhile.
      if (!timer.current) return;
      clearTimeout(timer.current);
      timer.current = null;
      send(ed.getJSON() as ProseMirrorJSON);
    },
  });

  // Right-click on a text selection opens the formatting bar for that range (same as
  // clicking its chip); anywhere else, or with Shift, the system menu stays.
  const [barFor, setBarFor] = useState<SelectionRange | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const phone = useIsPhone();
  const onContextMenu = (e: MouseEvent) => {
    if (!editor || phone || e.shiftKey || !editor.isEditable) return;
    if ((e.target as HTMLElement).closest('[data-node-view-wrapper]')) return; // cards keep their own menus
    const hit = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
    const { from, to, empty } = editor.state.selection;
    if (empty || !hit || hit.pos < from || hit.pos > to) return;
    e.preventDefault();
    setBarFor({ from, to });
  };
  // ⌘J on a text selection opens the bar on Rewrite; on a text just rewritten, on that text again.
  const canRewrite = useWritingModel();
  const rewriteAgain = (): boolean => {
    const last = editor && rewriteReview(editor.state);
    if (!last) return false;
    editor.chain().focus().setTextSelection(last).run();
    const { from, to } = editor.state.selection;
    setBarFor({ from, to, rewrite: true });
    return true;
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (!editor || !canRewrite || comboOf(e.nativeEvent) !== REWRITE_COMBO || !(e.target as Element).closest('.ProseMirror')) return;
    const { from, to, empty } = editor.state.selection;
    if (empty && rewriteAgain()) { e.preventDefault(); return; }
    if (empty || !(editor.state.selection instanceof TextSelection)) return;
    e.preventDefault();
    setBarFor({ from, to, rewrite: true });
  };
  // The bar belongs to the range it was opened for — drop it once the selection moves.
  useEffect(() => {
    if (!editor || !barFor) return;
    const onSel = () => {
      const { from, to } = editor.state.selection;
      if (from !== barFor.from || to !== barFor.to) setBarFor(null);
    };
    editor.on('selectionUpdate', onSel);
    return () => { editor.off('selectionUpdate', onSel); };
  }, [editor, barFor]);

  // Blocks sent to this note (a meeting's transcript) go into this document, saved like an edit.
  useEffect(() => {
    if (!editor) return;
    const onAppend = (e: Event) => {
      const detail = (e as CustomEvent<AppendBlocks>).detail;
      if (detail.handled || detail.objectId !== idRef.current) return;
      detail.handled = true;
      // Annoto's write, not the person's edit: ⌘Z for a typo must not take the recording away.
      editor.chain().command(({ tr }) => { tr.setMeta('addToHistory', false); return true; }).insertContentAt(editor.state.doc.content.size, detail.blocks).run();
    };
    document.addEventListener(APPEND_BLOCKS_EVENT, onAppend);
    return () => document.removeEventListener(APPEND_BLOCKS_EVENT, onAppend);
  }, [editor]);

  // A place to show: a to-do (its reminder was clicked), the caret at the end of its line; or a line of text (Ask's),
  // tinted for a moment. Now, or as soon as this note opens.
  useEffect(() => {
    if (!editor) return;
    const reveal = (what: Reveal): boolean => {
      const at = 'taskId' in what ? todoLineEnd(editor.state.doc, what.taskId) : lineStart(editor.state.doc, what.line);
      if (at === null) return false;
      editor.chain().focus().setTextSelection(at).scrollIntoView().run();
      if ('line' in what) tint(editor, at);
      return true;
    };
    const onReveal = (e: Event) => {
      const detail = (e as CustomEvent<RevealRequest>).detail;
      if (detail.handled || detail.objectId !== idRef.current) return;
      detail.handled = reveal(detail.what);
    };
    const waiting = takePendingReveal(idRef.current);
    if (waiting) reveal(waiting);
    document.addEventListener(REVEAL_EVENT, onReveal);
    return () => document.removeEventListener(REVEAL_EVENT, onReveal);
  }, [editor]);

  useEffect(() => {
    if (editor && takeFocusOnOpen(idRef.current)) editor.commands.focus('start');
  }, [editor]);

  // A recording block's new attrs (its summary) go onto the block in this document.
  useEffect(() => {
    if (!editor) return;
    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<UpdateRecording>).detail;
      if (detail.handled || detail.objectId !== idRef.current) return;
      let at = -1;
      editor.state.doc.descendants((node, pos) => {
        if (at < 0 && node.type.name === 'meetingRecording' && node.attrs.recordingId === detail.recordingId) at = pos;
        return at < 0;
      });
      if (at < 0) return;
      detail.handled = true;
      editor.commands.command(({ tr }) => {
        const node = tr.doc.nodeAt(at);
        if (node) tr.setNodeMarkup(at, undefined, { ...node.attrs, ...detail.attrs }).setMeta('addToHistory', false);
        return true;
      });
    };
    document.addEventListener(UPDATE_RECORDING_EVENT, onUpdate);
    return () => document.removeEventListener(UPDATE_RECORDING_EVENT, onUpdate);
  }, [editor]);

  // ⌘F opens Find in note; again while open, it selects the query. null: closed. On window, so it works from the
  // title or a property too; a dialog (the search palette) keeps its own keys.
  const [find, setFindOpen] = useState<number | null>(null);
  useEffect(() => {
    if (!findable || !editor) return;
    const onKey = (e: KeyboardEvent) => {
      if (comboOf(e) !== FIND_COMBO || (e.target as Element | null)?.closest?.('[role="dialog"]')) return;
      e.preventDefault();
      setFindOpen((n) => (n ?? 0) + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [findable, editor]);

  // Flush any pending debounced change on unmount.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        if (editor) send(editor.getJSON() as ProseMirrorJSON);
      }
    },
    [editor],
  );

  return (
    <div ref={wrapRef} className="doc-editor" data-testid="doc-editor" onContextMenu={onContextMenu} onKeyDown={onKeyDown}>
      {editor && find !== null && <FindBar editor={editor} focusSignal={find} onClose={() => setFindOpen(null)} />}
      <EditorContent editor={editor} />
      {editor && (phone ? <PhoneTools editor={editor} /> : <SelectionBar editor={editor} openFor={barFor} onOpen={setBarFor} />)}
      {editor && <RewriteReviewBar editor={editor} container={wrapRef} onAgain={rewriteAgain} />}
      {editor && <BlockToolbar editor={editor} container={wrapRef} />}
      {editor && outline && <NoteOutline editor={editor} container={wrapRef} />}
      {editor && <TableBar editor={editor} container={wrapRef} />}
    </div>
  );
}
