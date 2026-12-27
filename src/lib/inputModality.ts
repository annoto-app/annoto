// Which input the person used last: a key, or the pointer. Surfaces opened or closed from the keyboard
// appear and go at once (a shortcut used a hundred times a day must not wait on a fade); the pointer gets the motion.

let keyboard = false;

/** Also mirrored on <html data-input="keyboard|pointer">, so CSS can keep a menu's entrance for the pointer. */
function setKeyboard(next: boolean): void {
  if (next === keyboard && document.documentElement.dataset.input) return;
  keyboard = next;
  document.documentElement.dataset.input = next ? 'keyboard' : 'pointer';
}

if (typeof window !== 'undefined') {
  // Capture phase, so the flag is set before any handler that opens or closes something runs.
  window.addEventListener('keydown', (e) => { if (!isModifierOnly(e)) setKeyboard(true); }, true);
  window.addEventListener('pointerdown', () => setKeyboard(false), true);
}

/** A held Shift or ⌘ before a click is still a click. */
function isModifierOnly(e: KeyboardEvent): boolean {
  return e.key === 'Shift' || e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt';
}

/** For what the pointer does without pressing (resting on an edge), which neither listener sees. */
export function usedPointer(): void {
  setKeyboard(false);
}

/** True when the last thing the person did was press a key (not a modifier alone) rather than the pointer. */
export function lastInputWasKeyboard(): boolean {
  return keyboard;
}
