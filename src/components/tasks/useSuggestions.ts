import { useEffect, useMemo, useState } from 'react';
import type { Near } from '../../lib/meaning/client';
import { PLACE_REACH, placesFor } from '../../lib/meaning/place';
import { suggestTopic, type TopicIndex } from '../../lib/tasks/topics';
import type { TaskItem } from '../../lib/tasks/types';
import { useMeaningSelector } from '../../stores/MeaningContext';
import type { MeaningState } from '../../stores/useMeaningStore';

type Ask = MeaningState['near'];
type Found = ReadonlyMap<string, readonly Near[]>;

/** The most recent this many are asked about, at some 30 ms each. */
const MOST = 200;
/** What was near each to-do's text, while the index has the same number of notes: coming back to Tasks asks only for the
 *  new to-dos, and a note written since can be the answer for all of them. */
const answers = new WeakMap<Ask, { notes: number; known: Map<string, readonly Near[]> }>();

/** Asks for the ones not asked yet, one after the other; null when stopped. */
async function askAll(near: Ask, notes: number, texts: readonly string[], goOn: () => boolean): Promise<Found | null> {
  const last = answers.get(near);
  const known = last?.notes === notes ? last.known : new Map<string, readonly Near[]>();
  answers.set(near, { notes, known });
  for (const text of texts) {
    if (known.has(text)) continue;
    const found = await near(text, PLACE_REACH);
    if (!goOn()) return null;
    if (found === null) break; // the model does not answer: what is known will do, and the next visit asks again
    known.set(text, found);
  }
  // All that were ever asked, also those filed since: taking one offer does not change the others.
  return new Map(known);
}

/**
 * The note each to-do with no topic may belong to, by task id: from the titles at once, then by meaning when that is on
 * (docs/search-by-meaning.md). Those are shown together, once all are asked: how near a note is to all of them is part of
 * the answer.
 */
export function useSuggestions(loose: TaskItem[], index: TopicIndex): Map<string, string> {
  const near = useMeaningSelector((s) => s.near);
  const ready = useMeaningSelector((s) => s.model?.state === 'ready');
  const notes = useMeaningSelector((s) => s.size.notes);
  const [found, setFound] = useState<Found | null>(null);
  const byTitle = useMemo(() => new Map(loose.flatMap((t): [string, string][] => { const id = suggestTopic(t, index); return id ? [[t.taskId, id]] : []; })), [loose, index]);
  // As text, so the same to-dos listed again are the same question.
  const wanted = !ready ? '' : [...new Set([...loose].filter((t) => !byTitle.has(t.taskId)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).map((t) => t.text))].slice(0, MOST).join('\n');

  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void askAll(near, notes, wanted.split('\n'), () => live).then((all) => { if (live && all) setFound(all); });
    return () => { live = false; };
  }, [near, notes, wanted]);

  const byMeaning = useMemo(() => (found ? placesFor(found, index.places) : null), [found, index]);
  return new Map(loose.flatMap((t): [string, string][] => {
    const id = byTitle.get(t.taskId) ?? byMeaning?.get(t.text);
    return id ? [[t.taskId, id]] : [];
  }));
}
