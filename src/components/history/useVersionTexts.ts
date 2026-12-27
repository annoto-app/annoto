import { useEffect, useRef, useState } from 'react';
import type { ProseMirrorJSON } from '../../types/domain';
import type { DocVersion } from '../../lib/db/VersionRepo';
import { parseDoc } from '../../lib/editor/docShape';
import { docLines, type DocLine } from '../../lib/history/versionDiff';
import { changeSize, nearestFirst, type Change } from '../../lib/history/timeline';

/** How many versions, nearest the cursor, are read before they are asked for. A note keeps at most 50
 *  (VERSIONS_PER_NOTE), so today that is all of them; a longer history is read as the cursor gets near. */
const READ_AHEAD = 60;

/** A version once read: its doc and lines, or why it can't be shown. */
export type VersionText = { doc: ProseMirrorJSON; lines: DocLine[] } | { error: string };

const UNREADABLE = "This version can't be read.";

async function read(versionText: (id: number) => Promise<string | null>, id: number): Promise<VersionText> {
  try {
    const text = await versionText(id);
    if (text === null) return { error: 'This version is gone.' };
    const doc = parseDoc(text);
    return doc ? { doc, lines: docLines(doc) } : { error: UNREADABLE };
  } catch (e) {
    console.warn('[annoto] reading a version failed:', e);
    return { error: UNREADABLE };
  }
}

/**
 * The versions' texts, read ahead of the cursor one at a time, and how much changed at each against the one before
 * it. `versions` is oldest first; `at` is the version under the cursor (its length for the note as it is now), which
 * is read at once. Everything is kept by the version's id, so a late answer can't land under another date.
 */
export function useVersionTexts(
  versions: readonly DocVersion[],
  current: readonly DocLine[],
  at: number,
  versionText: (id: number) => Promise<string | null>,
): { texts: ReadonlyMap<number, VersionText>; changes: ReadonlyMap<number, Change> } {
  const [texts, setTexts] = useState<ReadonlyMap<number, VersionText>>(new Map());
  /** By step: 1 to versions.length, the last one being the note as it is now. */
  const [changes, setChanges] = useState<ReadonlyMap<number, Change>>(new Map());
  const pending = useRef(new Set<number>());

  useEffect(() => {
    const load = (id: number) => {
      if (pending.current.has(id)) return;
      pending.current.add(id);
      void read(versionText, id).then((text) => {
        pending.current.delete(id);
        setTexts((m) => new Map(m).set(id, text));
      });
    };
    const shown = versions[Math.min(at, versions.length - 1)];
    if (!shown) return;
    if (!texts.has(shown.id)) {
      load(shown.id);
      return;
    }
    if (pending.current.size) return;
    const next = nearestFirst(versions.length, Math.min(at, versions.length - 1), READ_AHEAD).find((i) => !texts.has(versions[i].id));
    if (next === undefined) return;
    // After the frame that shows what was asked for.
    const timer = setTimeout(() => load(versions[next].id));
    return () => clearTimeout(timer);
  }, [versions, at, texts, versionText]);

  useEffect(() => {
    const timer = setTimeout(() => setChanges((known) => {
      const found = new Map(known);
      const linesAt = (step: number): readonly DocLine[] | null => {
        if (step === versions.length) return current;
        const text = texts.get(versions[step].id);
        return text && 'lines' in text ? text.lines : null;
      };
      for (let step = 1; step <= versions.length; step++) {
        if (found.has(step)) continue;
        const [before, after] = [linesAt(step - 1), linesAt(step)];
        if (before && after) found.set(step, changeSize(before, after));
      }
      return found.size === known.size ? known : found;
    }));
    return () => clearTimeout(timer);
  }, [versions, current, texts]);

  return { texts, changes };
}
