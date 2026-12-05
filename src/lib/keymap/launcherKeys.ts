import { invoke } from '@tauri-apps/api/core';
import { isDefault, keysFor, setKeys, toAccelerator } from './keymap';

/** Moves the launcher's global shortcut (Rust: launcher_set_shortcut); rejects when another app holds it. fn lets go of it (fnKey.ts opens the launcher). */
export async function applyLauncherKeys(combo: string): Promise<void> {
  await invoke('launcher_set_shortcut', { accelerator: toAccelerator(combo) });
}

/** At start Rust registers the default: the person's own combo, if any, takes its place. */
export async function restoreLauncherKeys(): Promise<void> {
  if (isDefault('launcher')) return;
  try {
    await applyLauncherKeys(keysFor('launcher'));
  } catch (e) {
    // Taken since it was chosen: the default stays registered, so say what works.
    console.warn('Launcher shortcut unavailable, back to the default:', e);
    setKeys('launcher', null);
  }
}

/** While Settings listens for the launcher's new keys, the current ones must reach the page. */
export async function suspendLauncherKeys(suspended: boolean): Promise<void> {
  await invoke('launcher_suspend_shortcut', { suspended });
}
