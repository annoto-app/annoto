// Which input the person used last: a key, or the pointer. Surfaces opened or closed from the keyboard
// appear and go at once (a shortcut used a hundred times a day must not wait on a fade); the pointer gets the motion.

let keyboard = false;

if (typeof window !== 'undefined') {
  // Capture phase, so the flag is set before any handler that opens or closes something runs.
  window.addEventListener('keydown', (e) => { if (!isModifierOnly(e)) keyboard = true; }, true);
  window.addEventListener('pointerdown', () => { keyboard = false; }, true);
}

/** A held Shift or ⌘ before a click is still a click. */
function isModifierOnly(e: KeyboardEvent): boolean {
  return e.key === 'Shift' || e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt';
}

/** True when the last thing the person did was press a key (not a modifier alone) rather than the pointer. */
export function lastInputWasKeyboard(): boolean {
  return keyboard;
}
