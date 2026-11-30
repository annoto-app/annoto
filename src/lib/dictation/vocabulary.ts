import { useSyncExternalStore } from 'react';
import type { AnnotoObject } from '../../types/domain';

/**
 * Dictation's vocabulary: the person's dictionary (names and terms the speech model gets wrong),
 * kept on this device like the other settings, and names taken from the workspace.
 */
const STORE_KEY = 'annoto.dictation.words';
/** The writing pass's prompt stays short (src-tauri/src/listen/tidy.rs keeps 80). */
const MAX_NAMES = 60;
const MAX_TITLE_WORDS = 3;

const listeners = new Set<() => void>();
let cache: string[] | null = null;

function read(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((w): w is string => typeof w === 'string' && w.trim() !== '') : [];
  } catch {
    return [];
  }
}

export function dictionaryWords(): string[] {
  cache ??= read();
  return cache;
}

function save(next: string[]): void {
  cache = next;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    // ponytail: storage full or blocked — the words still apply until the app closes.
  }
  listeners.forEach((l) => l());
}

/** Adds `word` (trimmed), unless it is already there in any case. Returns whether it was added. */
export function addDictionaryWord(word: string): boolean {
  const w = word.trim().replace(/\s+/g, ' ');
  if (!w || dictionaryWords().some((x) => x.toLowerCase() === w.toLowerCase())) return false;
  save([...dictionaryWords(), w]);
  return true;
}

export function removeDictionaryWord(word: string): void {
  save(dictionaryWords().filter((w) => w !== word));
}

export function useDictionary(): string[] {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, dictionaryWords);
}

/** Tests only: forget what was read. */
export function resetDictionaryCache(): void {
  cache = null;
}

/** A title that reads as a name: up to three words, each starting with a capital or a digit ("Tobias Quellmann", "Acme 2"). */
const isNameLike = (title: string): boolean => {
  const words = title.trim().split(/\s+/);
  return words.length <= MAX_TITLE_WORDS && words.every((w) => /^[\p{Lu}\d]/u.test(w));
};

/**
 * Names from the workspace for the speech model's slips: titles that read as names (people,
 * projects, places), most recently changed first; not daily notes or the Inbox.
 * ponytail: a casing heuristic, not a people type — Annoto's types are the person's own.
 */
export function workspaceNames(objects: AnnotoObject[], dailyTypeId: string | null): string[] {
  return objects
    .filter((o) => !o.inbox && o.typeId !== dailyTypeId && o.title && isNameLike(o.title))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_NAMES)
    .map((o) => o.title.trim());
}
