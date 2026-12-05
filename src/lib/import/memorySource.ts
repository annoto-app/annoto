import type { ImportSource } from './plan';

/** For tests (as testClient.ts is for the database): a folder in memory, text files as text, `{ base64 }` for the rest. */
export function memorySource(files: Record<string, string | { base64: string }>, label = '/vault'): ImportSource & { reads: string[] } {
  const reads: string[] = [];
  return {
    label,
    single: false,
    reads,
    files: Object.entries(files).map(([path, f]) => ({ path, size: typeof f === 'string' ? f.length : f.base64.length })),
    readTexts: async (paths) => paths.map((p) => { reads.push(p); const f = files[p]; return typeof f === 'string' ? f : null; }),
    readFile: async (p) => { reads.push(p); const f = files[p]; return f && typeof f !== 'string' ? f.base64 : null; },
  };
}
