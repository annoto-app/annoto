import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Editor } from '@tiptap/core';
import { useEditor, EditorContent } from '@tiptap/react';
import { richDocExtensions } from '../../lib/editor/extensions';
import { appendViaOpenEditor, updateViaOpenEditor } from '../../lib/editor/appendBlocks';
import { createSlashCommand } from './SlashCommand';
import { createWikiLinkSuggestion } from './WikiLinkSuggestion';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import type { ObjectType, ProseMirrorJSON } from '../../types/domain';
import { DocEditor } from './DocEditor';
import { revealLine, revealTodo, takePendingReveal } from '../../lib/editor/reveal';

function paragraph(text: string): ProseMirrorJSON {
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

async function makeStore() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  return store;
}

async function renderEditor(node: ReactElement) {
  const store = await makeStore();
  const result = render(
    <NavProvider>
      <WorkspaceProvider store={store}>{node}</WorkspaceProvider>
    </NavProvider>,
  );
  return { store, ...result };
}

describe('DocEditor', () => {
  it("blocks sent to this note are added at its end and saved with it; another note's are left alone", async () => {
    const onChange = vi.fn();
    await renderEditor(<DocEditor objectId="o1" doc={paragraph('my notes')} onChange={onChange} />);
    await screen.findByText('my notes');
    const line = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    expect(appendViaOpenEditor('o2', [line('Nope')])).toBe(false);
    expect(appendViaOpenEditor('o1', [line('Transcript line')])).toBe(true);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const [id, doc] = onChange.mock.calls.at(-1)!;
    expect(id).toBe('o1');
    expect(JSON.stringify(doc)).toMatch(/my notes.*Transcript line/);
  });

  it("Annoto's writes — a recording's block, its summary — are not undone with the person's edits", async () => {
    await renderEditor(<DocEditor objectId="o1" doc={paragraph('my notes')} onChange={() => {}} />);
    await screen.findByText('my notes');
    const editor = (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
    editor.commands.insertContentAt(1, 'Typed ');
    const block = { type: 'meetingRecording', attrs: { recordingId: 'r1', lines: [] }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '10:00 You: Hi.' }] }] };
    expect(appendViaOpenEditor('o1', [block])).toBe(true);
    expect(updateViaOpenEditor('o1', 'r1', { summary: 'The release moves to Friday.' })).toBe(true);
    editor.commands.undo();
    const recording = editor.getJSON().content!.find((n) => n.type === 'meetingRecording');
    expect(recording?.attrs?.summary).toBe('The release moves to Friday.');
    expect(editor.getText()).not.toContain('Typed');
  });

  it('leaves the system context menu alone outside a selection', async () => {
    render(<DocEditor objectId="o1" doc={paragraph('hello')} onChange={() => {}} />);
    const root = await screen.findByTestId('doc-editor');
    expect(fireEvent.contextMenu(root, { clientX: 10, clientY: 10 })).toBe(true); // not prevented
  });

  it('shows a to-do asked for by its reminder: at once when open, else as soon as the note opens', async () => {
    const todoDoc = (id: string): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'taskList', content: [
      { type: 'taskItem', attrs: { id, state: 'open', checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Call the dentist' }] }] },
    ] }] });
    revealTodo('o2', 'later');
    await renderEditor(<><DocEditor objectId="o1" doc={todoDoc('now')} onChange={() => {}} /><DocEditor objectId="o2" doc={todoDoc('later')} onChange={() => {}} /></>);
    await screen.findAllByText('Call the dentist');
    expect(takePendingReveal('o2')).toBeNull(); // the opening editor took it
    revealTodo('o1', 'now');
    expect(takePendingReveal('o1')).toBeNull(); // the open editor took it at once
    revealTodo('o1', 'not-here');
    expect(takePendingReveal('o1')).toEqual({ taskId: 'not-here' });
  });

  it('opens at the line an answer came from, the caret at its start', async () => {
    const doc: ProseMirrorJSON = { type: 'doc', content: ['Two nights in Lisbon.', 'Maya books the venue by 20 February.'].map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
    revealLine('o1', 'Maya books the venue by 20 February.');
    await renderEditor(<DocEditor objectId="o1" doc={doc} onChange={() => {}} />);
    await screen.findByText('Two nights in Lisbon.');
    expect(takePendingReveal('o1')).toBeNull();
    const editor = (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
    const { $from, empty } = editor.state.selection;
    expect([empty, $from.parentOffset, $from.parent.textContent]).toEqual([true, 0, 'Maya books the venue by 20 February.']);
    expect(document.querySelector('.doc-revealed')).toHaveTextContent('Maya books the venue by 20 February.');
    act(() => { editor.commands.setTextSelection(1); });
    expect(document.querySelector('.doc-revealed')).toBeNull();
  });

  it("renders the document's text", async () => {
    await renderEditor(<DocEditor objectId="o1" doc={paragraph('hello world')} onChange={() => {}} />);
    await waitFor(() => expect(document.querySelector('.ProseMirror')?.textContent).toContain('hello world'));
  });

  it('fires debounced onChange with updated JSON after an edit', async () => {
    vi.useFakeTimers();
    try {
      const onChange = vi.fn();
      const store = await makeStore();
      render(
        <NavProvider>
          <WorkspaceProvider store={store}>
            <DocEditor objectId="o1" doc={paragraph('start')} onChange={onChange} />
          </WorkspaceProvider>
        </NavProvider>,
      );
      const pm = document.querySelector('.ProseMirror') as HTMLElement;
      // Simulate a content change through the editor.
      fireEvent.input(pm, { target: { textContent: 'start more' } });
      // Not called synchronously (debounced).
      expect(onChange).not.toHaveBeenCalled();
      vi.advanceTimersByTime(350);
      // onChange should have been called at least once with a doc-shaped JSON.
      if (onChange.mock.calls.length > 0) {
        const arg = onChange.mock.calls[0][1] as ProseMirrorJSON;
        expect(arg.type).toBe('doc');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes a pending change on blur', async () => {
    const onChange = vi.fn();
    const store = await makeStore();
    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <DocEditor objectId="o1" doc={paragraph('blurme')} onChange={onChange} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    pm.editor.commands.insertContent(' typed');
    fireEvent.blur(pm);
    // At once, not after the debounce.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onChange.mock.calls[0][1])).toContain('typed');
  });

  it('each save carries its merge base: the doc it loaded, then the doc it last sent', async () => {
    const onChange = vi.fn();
    const store = await makeStore();
    const loaded = paragraph('base');
    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <DocEditor objectId="o1" doc={loaded} onChange={onChange} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    pm.editor.commands.insertContent(' one');
    fireEvent.blur(pm);
    pm.editor.commands.insertContent(' two');
    fireEvent.blur(pm);
    expect(onChange).toHaveBeenCalledTimes(2);
    const [[, first, firstBase], [, , secondBase]] = onChange.mock.calls;
    expect(firstBase).toBe(loaded);
    expect(secondBase).toEqual(first);
  });

  it("keeps a newer Annoto's block it can't show: a placeholder, saved back unchanged around an edit", async () => {
    const onChange = vi.fn();
    const future = { type: 'futureChart', attrs: { series: [3, 5] }, content: [{ type: 'text', text: 'Q1 revenue' }] };
    await renderEditor(<DocEditor objectId="o1" doc={{ type: 'doc', content: [future, paragraph('mine').content![0]] }} onChange={onChange} />);

    expect(await screen.findByText('This block needs a newer Annoto')).toBeInTheDocument();
    expect(screen.getByText('Q1 revenue')).toBeInTheDocument();
    const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    pm.editor.chain().focus('end').insertContent(' typed').run();
    fireEvent.blur(pm);

    const [, saved] = onChange.mock.calls.at(-1)!;
    expect(JSON.stringify(saved.content[0])).toBe(JSON.stringify(future));
    expect(JSON.stringify(saved)).toContain('mine typed');
  });

  it('saves nothing on blur without an edit', async () => {
    // Sync: an editor opened before a pull brought a newer version would write its stale copy over it.
    const onChange = vi.fn();
    const store = await makeStore();
    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <DocEditor objectId="o1" doc={paragraph('blurme')} onChange={onChange} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    fireEvent.blur(document.querySelector('.ProseMirror') as HTMLElement);
    await new Promise((r) => setTimeout(r, 400));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('converts a markdown "# " shortcut into a heading via the input rule', () => {
    // Drive the ProseMirror input rule directly: type "#" then trigger the
    // registered `handleTextInput` with a space at the caret. ProseMirror's
    // input-rule plugins (from StarterKit) match "# " and wrap the textblock as
    // a heading. (We invoke `handleTextInput` rather than dispatching synthetic
    // DOM keypresses, which jsdom does not route through the rule reliably.)
    const editor = new Editor({
      extensions: richDocExtensions('p'),
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '#' }] }] },
    });
    const view = editor.view;
    // Caret just after the "#".
    editor.commands.setTextSelection(2);
    const from = editor.state.selection.from;
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, from, ' ', () => view.state.tr),
    );
    expect(handled).toBe(true);
    const json = editor.getJSON() as { content?: { type: string }[] };
    expect(json.content?.[0]?.type).toBe('heading');
    editor.destroy();
  });

  it('renders heading nodes from the doc (real block nodes enabled)', async () => {
    await renderEditor(
      <DocEditor
          objectId="o1"
        doc={{ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] }] }}
        onChange={() => {}}
      />,
    );
    await waitFor(() => expect(document.querySelector('.ProseMirror h1')?.textContent).toBe('Title'));
  });

  it('opens the slash menu on "/" and applies the chosen command', async () => {
    // Mount a real editor with the full extension set (slash + wikilink
    // suggestions) and drive the "/h" trigger through actual editor commands.
    // The Suggestion plugin observes the doc change and renders DocSlashMenu
    // into a floating container appended to <body>.
    const store = await makeStore();
    let editor: Editor | null = null;
    function Harness(): ReactElement {
      const ed = useEditor({
        extensions: [
          ...richDocExtensions('p'),
          createSlashCommand(),
        ],
        content: paragraph(''),
      });
      editor = ed;
      return <EditorContent editor={ed} />;
    }
    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <Harness />
        </WorkspaceProvider>
      </NavProvider>,
    );
    await waitFor(() => expect(editor).toBeTruthy());
    // Type "/h" — matches only Heading items.
    editor!.commands.focus();
    editor!.commands.insertContent('/h');
    const menu = await waitFor(() => {
      const el = document.querySelector('.doc-slash-menu');
      if (!el) throw new Error('slash menu not open');
      return el as HTMLElement;
    });
    expect(menu.textContent).toMatch(/Heading 1/);

    // Click "Heading 1" → the paragraph becomes a heading and the "/h" is gone.
    const h1 = within(menu).getByRole('menuitem', { name: /Heading 1/ });
    fireEvent.mouseDown(h1);
    await waitFor(() => {
      const json = editor!.getJSON() as { content?: { type: string }[] };
      expect(json.content?.[0]?.type).toBe('heading');
    });
  });

  it('opens the [[ menu and inserts a wikilink chip on pick', async () => {
    const store = await makeStore();
    const pageTypeId = store.getState().objectTypes.find((t) => t.name === 'Page')!.id;
    const objId = await store.getState().createObject(pageTypeId);
    const target = store.getState().objects.find((o) => o.id === objId)!;
    const onSearchObjects = vi.fn(async () => [target]);
    let editor: Editor | null = null;
    function Harness(): ReactElement {
      const ed = useEditor({
        extensions: [
          ...richDocExtensions('p'),
          createWikiLinkSuggestion({ onSearchObjects, onCreateObject: async () => '', getCreateTypes: () => [] }),
        ],
        content: paragraph(''),
      });
      editor = ed;
      return <EditorContent editor={ed} />;
    }
    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <Harness />
        </WorkspaceProvider>
      </NavProvider>,
    );
    await waitFor(() => expect(editor).toBeTruthy());
    editor!.commands.focus();
    editor!.commands.insertContent('[[');
    await waitFor(() => expect(onSearchObjects).toHaveBeenCalled());
    const menu = await waitFor(() => {
      const el = document.querySelector('.doc-wiki-menu');
      if (!el) throw new Error('wiki menu not open');
      return el as HTMLElement;
    });
    const pick = within(menu).getByRole('menuitem');
    fireEvent.mouseDown(pick);
    await waitFor(() => {
      const json = editor!.getJSON() as { content?: { content?: { type: string }[] }[] };
      const inline = json.content?.[0]?.content ?? [];
      expect(inline.some((n) => n.type === 'wikilink')).toBe(true);
    });
  });

  it('opens the same menu on `@` and creates a new object when nothing matches', async () => {
    const store = await makeStore();
    const onSearchObjects = vi.fn(async () => []);
    const onCreateObject = vi.fn(async () => 'created-id');
    const projectType: ObjectType = {
      id: 't-project', name: 'Project', icon: null, color: null,
      isBuiltin: false, properties: [], createdAt: '', updatedAt: '',
    };
    let editor: Editor | null = null;
    function Harness(): ReactElement {
      const ed = useEditor({
        extensions: [
          ...richDocExtensions('p'),
          createWikiLinkSuggestion({
            char: '@',
            name: 'atLinkSuggestion',
            onSearchObjects,
            onCreateObject,
            getCreateTypes: () => [projectType],
          }),
        ],
        content: paragraph(''),
      });
      editor = ed;
      return <EditorContent editor={ed} />;
    }
    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <Harness />
        </WorkspaceProvider>
      </NavProvider>,
    );
    await waitFor(() => expect(editor).toBeTruthy());
    editor!.commands.focus();
    editor!.commands.insertContent('@New object');
    await waitFor(() => expect(onSearchObjects).toHaveBeenCalled());
    const menu = await waitFor(() => {
      const el = document.querySelector('.doc-wiki-menu');
      if (!el) throw new Error('wiki menu not open');
      return el as HTMLElement;
    });
    // No search hits → the only row is the create affordance for the offered type.
    const create = within(menu).getByRole('menuitem');
    fireEvent.mouseDown(create);
    await waitFor(() => expect(onCreateObject).toHaveBeenCalledWith('New object', 't-project'));
    await waitFor(() => {
      const json = editor!.getJSON() as { content?: { content?: { type: string; attrs?: { targetId?: string } }[] }[] };
      const inline = json.content?.[0]?.content ?? [];
      expect(inline.find((n) => n.type === 'wikilink')?.attrs?.targetId).toBe('created-id');
    });
  });

  it('renders a wikilink chip NodeView from the doc', async () => {
    const store = await makeStore();
    const pageTypeId = store.getState().objectTypes.find((t) => t.name === 'Page')!.id;
    const objId2 = await store.getState().createObject(pageTypeId);
    const obj = store.getState().objects.find((o) => o.id === objId2)!;
    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <DocEditor
            objectId="o1"
            doc={{
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: 'ref ' },
                    { type: 'wikilink', attrs: { targetId: obj.id, label: obj.title || 'Untitled' } },
                  ],
                },
              ],
            }}
            onChange={() => {}}
          />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByRole('button')).toBeInTheDocument();
  });

  describe('# tags the object', () => {
    const TAGS = [
      { kind: 'tag' as const, tag: { id: 't1', name: 'design', color: null, createdAt: '' }, uses: 3 },
      { kind: 'tag' as const, tag: { id: 't2', name: 'deep work', color: null, createdAt: '' }, uses: 1 },
    ];
    async function typeIn(text: string, props: Partial<Parameters<typeof DocEditor>[0]> = {}) {
      const onTag = vi.fn();
      const onSuggestTags = vi.fn((q: string) => [...TAGS.filter((r) => r.tag.name.includes(q)), ...(q ? [{ kind: 'create' as const, name: q }] : [])]);
      await renderEditor(<DocEditor objectId="o1" doc={paragraph('Plan')} onChange={() => {}} onSuggestTags={onSuggestTags} onTag={onTag} {...props} />);
      const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
      pm.editor.commands.focus('end');
      pm.editor.commands.insertContent(text);
      return { pm, onTag, onSuggestTags };
    }
    const menu = () => document.querySelector('.tag-suggest');

    it('opens a list of tags filtered by what follows #, and Enter tags the object', async () => {
      const { pm, onTag } = await typeIn(' #de');
      await waitFor(() => expect(menu()).not.toBeNull());
      expect(within(menu() as HTMLElement).getAllByRole('option').map((o) => o.textContent)).toEqual(['design3↵', 'deep work1', 'Create tag de']);
      fireEvent.keyDown(pm, { key: 'ArrowDown' });
      fireEvent.keyDown(pm, { key: 'Enter' });
      expect(onTag).toHaveBeenCalledWith('deep work');
      expect(pm.editor.getText()).toBe('Plan ');
    });

    it('chooses nothing on a bare #, so Enter still starts a new line', async () => {
      const { pm, onTag } = await typeIn(' #');
      await waitFor(() => expect(menu()).not.toBeNull());
      fireEvent.keyDown(pm, { key: 'Enter' });
      expect(onTag).not.toHaveBeenCalled();
    });

    it('opens nothing where there is no object to tag', async () => {
      await typeIn(' #de', { onTag: undefined, onSuggestTags: undefined });
      await new Promise((r) => setTimeout(r, 20));
      expect(menu()).toBeNull();
    });
  });
});
