import { invoke } from '@tauri-apps/api/core';
import type { ImportSource } from './plan';

/** The desktop app's side of an import (src-tauri/src/import.rs): native dialogs, reads inside what was chosen. */
export interface ImportBridge {
  /** Folder dialog: the folder's notes and files, null when cancelled. */
  chooseFolder(): Promise<ImportSource | null>;
  /** File dialog for one note, null when cancelled. */
  chooseFile(): Promise<ImportSource | null>;
}

interface Listing {
  label: string;
  files: { path: string; size: number }[];
  single: boolean;
}

const sourceOf = (listing: Listing | null): ImportSource | null =>
  listing && {
    ...listing,
    readTexts: (paths) => invoke<(string | null)[]>('import_read_texts', { paths }),
    readFile: (path) => invoke<string | null>('import_read_file', { path }),
  };

export const desktopImport: ImportBridge = {
  chooseFolder: async () => sourceOf(await invoke<Listing | null>('import_choose_folder')),
  chooseFile: async () => sourceOf(await invoke<Listing | null>('import_choose_file')),
};
