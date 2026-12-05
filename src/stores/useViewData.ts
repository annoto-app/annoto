import { useEffect, useState, useRef } from 'react';
import { useWorkspaceStoreApi, useWorkspaceSelector } from './WorkspaceContext';
import { targetKey, type ViewTarget } from '../lib/nav/target';
import type {
  AnnotoObject,
  ProseMirrorJSON,
  Backlink,
  IncomingRelation,
  Tag,
} from '../types/domain';
import type { ContextualSection } from './useWorkspaceStore';

export interface ObjectViewData {
  kind: 'object' | 'day';
  objectId: string | null;
  doc: ProseMirrorJSON | null;
  docVersion: number;
  backlinks: Backlink[];
  incomingRelations: IncomingRelation[];
  objectTags: Tag[];
  contextualSections: ContextualSection[];
}
export interface TagViewData { kind: 'tag'; tagObjects: AnnotoObject[] }
export interface PlainViewData { kind: 'calendar' | 'home' | 'tasks' | 'inbox' | 'trash' }
export type ViewData =
  | ObjectViewData
  | TagViewData
  | PlainViewData;

interface ObjectBundle {
  doc: ProseMirrorJSON | null;
  backlinks: Backlink[];
  incomingRelations: IncomingRelation[];
  objectTags: Tag[];
  contextualSections: ContextualSection[];
}

const EMPTY_BUNDLE: ObjectBundle = {
  doc: null,
  backlinks: [],
  incomingRelations: [],
  objectTags: [],
  contextualSections: [],
};

export function useViewData(target: ViewTarget): ViewData {
  const api = useWorkspaceStoreApi();
  const catalogVersion = useWorkspaceSelector((s) => s.catalogVersion);
  // Store-driven signal bumped by any action that replaces an object's doc out-of-band
  // (promoteTodo, captureToToday, inboxLinkTo). Drives the editor remount below.
  const docReplacedVersion = useWorkspaceSelector((s) => s.docReplacedVersion);

  const [bundle, setBundle] = useState<ObjectBundle>(EMPTY_BUNDLE);
  const [resolvedObjectId, setResolvedObjectId] = useState<string | null>(null);
  // docReplacedVersion that the CURRENTLY-loaded bundle reflects. The load effect
  // bumps this only AFTER the replaced doc is in state (see below), so the editor
  // remounts in phase with the fresh doc. Folding the RAW docReplacedVersion into
  // the key instead would remount synchronously at the store write — before the
  // async reload lands — leaving the editor mounted on stale content that never
  // refreshes (GH: capture-to-today / promoteTodo showed nothing).
  const [loadedReplacedVersion, setLoadedReplacedVersion] = useState(docReplacedVersion);
  const [tagObjects, setTagObjects] = useState<AnnotoObject[]>([]);

  // Editor remount key: changes only when an out-of-band replacement's fresh doc has
  // loaded. A keystroke save (saveDoc) leaves it untouched, so the editor keeps its
  // own state instead of remounting.
  const docVersion = loadedReplacedVersion;

  // Track the last successfully loaded objectId so we only reset the bundle
  // when the TARGET object actually changes — not on every catalogVersion bump
  // (which fires on every guarded store write, e.g. each keystroke save).
  const loadedObjectIdRef = useRef<string | null>(null);

  const key = targetKey(target);

  useEffect(() => {
    let cancelled = false;
    // Snapshot the replacement counter for THIS run; applied to loadedReplacedVersion
    // only after the (async) reload commits, so the remount key changes in phase with
    // the fresh doc rather than ahead of it.
    const replacedAtStart = docReplacedVersion;
    // The objects that bump replaced (null: any). A sync that changed another note's doc leaves this editor mounted.
    const replacedIds = api.getState().docReplacedIds;

    async function load() {
      if (target.kind === 'object' || target.kind === 'day') {
        const st = api.getState();
        const objectId =
          target.kind === 'object'
            ? target.objectId
            : (st.objects.find((o) => o.typeId === st.dailyNoteTypeId && o.title === target.date)?.id ?? null);

        if (!objectId) {
          // No daily note exists for this date — clear bundle and ref.
          if (!cancelled) {
            setBundle(EMPTY_BUNDLE);
            loadedObjectIdRef.current = null;
            setResolvedObjectId(null);
            setLoadedReplacedVersion(replacedAtStart);
          }
          return;
        }

        // Only clear the stale bundle when switching to a DIFFERENT object.
        // Skipping the reset on same-object refreshes prevents the editor from
        // unmounting/remounting (doc→null transient) on every catalogVersion bump.
        if (objectId !== loadedObjectIdRef.current) {
          setBundle(EMPTY_BUNDLE);
        }
        loadedObjectIdRef.current = objectId;

        const [doc, backlinks, incomingRelations, objectTags, contextualSections] =
          await Promise.all([
            st.getDoc(objectId),
            st.getBacklinks(objectId),
            st.getIncomingRelations(objectId),
            st.getObjectTags(objectId),
            st.getContextualSections(objectId),
          ]);

        if (!cancelled) {
          setResolvedObjectId(objectId);
          setBundle({ doc, backlinks, incomingRelations, objectTags, contextualSections });
          // Fresh doc is now in state — advance the remount key in the same batch so
          // an out-of-band replacement remounts the editor onto the loaded content.
          if (replacedIds === null || replacedIds.includes(objectId)) setLoadedReplacedVersion(replacedAtStart);
        }
        return;
      }

      const s = api.getState();

      if (target.kind === 'tag') {
        const objs = await s.getTagObjects(target.tagId);
        if (!cancelled) setTagObjects(objs);
        return;
      }
    }

    load();
    return () => { cancelled = true; };
  }, [key, catalogVersion, docReplacedVersion, api]); // eslint-disable-line react-hooks/exhaustive-deps

  if (target.kind === 'object' || target.kind === 'day') {
    return {
      kind: target.kind,
      objectId: target.kind === 'object' ? target.objectId : resolvedObjectId,
      doc: bundle.doc,
      docVersion,
      backlinks: bundle.backlinks,
      incomingRelations: bundle.incomingRelations,
      objectTags: bundle.objectTags,
      contextualSections: bundle.contextualSections,
    };
  }

  if (target.kind === 'tag') {
    return { kind: 'tag', tagObjects };
  }

  return { kind: target.kind } as PlainViewData;
}
