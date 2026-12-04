import { invoke } from '@tauri-apps/api/core';
import type { ExportSink } from './exportRun';

/** The desktop app's side of an export (src-tauri/src/export.rs): native dialogs, writes inside the chosen folder. */
export interface ExportBridge {
  /** Save dialog for one note: the chosen file's name, null when cancelled. */
  chooseFile(suggestedName: string): Promise<string | null>;
  /** Folder dialog: makes `folderName` in the chosen folder (numbered when taken) and returns its full path, null when cancelled. */
  chooseFolder(folderName: string): Promise<string | null>;
  sink: ExportSink;
  /** Shows the export (or `path` inside it) in the file manager. */
  reveal(path?: string): Promise<void>;
}

export const desktopExport: ExportBridge = {
  chooseFile: (name) => invoke<string | null>('export_choose_file', { name }),
  chooseFolder: (name) => invoke<string | null>('export_choose_folder', { name }),
  sink: { write: (path, content) => invoke<void>('export_write', { path, ...content }) },
  reveal: (path) => invoke<void>('export_reveal', { path: path ?? null }),
};

/** Tauri rejects with a plain string; anything else with an Error. */
export function exportErrorText(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}
