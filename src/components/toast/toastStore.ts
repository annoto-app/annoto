import { create } from 'zustand';
import { formatCombo, isMac } from '../../lib/keymap/keymap';

/** How long a toast stays when the caller doesn't say. */
export const TOAST_MS = 6000;

/** The undo keys as this computer writes them (⌘Z on a Mac, Ctrl+Z elsewhere), for an Undo action's hint. */
export const undoKeyHint = (): string => formatCombo('Mod+KeyZ', isMac());
/** Toasts on screen at once; a new one past this pushes the oldest out. */
export const MAX_TOASTS = 3;

/** done: a check; error: an alert icon, read out at once; info: text only. */
export type ToastTone = 'done' | 'error' | 'info';

export interface ToastAction {
  label: string;
  /** A shortcut that does the same, shown in the button ("⌘Z"). */
  hint?: string;
  run: () => void;
}

export interface ToastInput {
  text: string;
  tone?: ToastTone;
  action?: ToastAction;
  /** Milliseconds on screen; null stays until dismissed (an error the person should read). */
  duration?: number | null;
  /** A new toast with the same key takes the old one's place: one Undo per place in the app. */
  key?: string;
  /** Told once when the toast leaves, whichever way it leaves. */
  onClose?: () => void;
}

export interface Toast extends ToastInput {
  id: string;
  tone: ToastTone;
  duration: number | null;
}

interface ToastState {
  toasts: Toast[];
}

/** The toasts on screen, oldest first. <Toaster /> shows them. */
export const useToasts = create<ToastState>(() => ({ toasts: [] }));

let nextId = 0;

/** Takes these toasts off and tells each it closed. */
function remove(gone: (t: Toast) => boolean): Toast[] {
  const { toasts } = useToasts.getState();
  const leaving = toasts.filter(gone);
  if (leaving.length === 0) return [];
  useToasts.setState({ toasts: toasts.filter((t) => !gone(t)) });
  leaving.forEach((t) => t.onClose?.());
  return leaving;
}

/** Shows a toast; resolves to its id for dismissToast / runToastAction. */
export function showToast(input: ToastInput): string {
  const toast: Toast = { ...input, id: `toast-${++nextId}`, tone: input.tone ?? 'info', duration: input.duration === undefined ? TOAST_MS : input.duration };
  if (input.key !== undefined) remove((t) => t.key === input.key);
  const toasts = [...useToasts.getState().toasts, toast];
  const overflow = new Set(toasts.slice(0, Math.max(0, toasts.length - MAX_TOASTS)).map((t) => t.id));
  useToasts.setState({ toasts });
  remove((t) => overflow.has(t.id));
  return toast.id;
}

export function dismissToast(id: string): void {
  remove((t) => t.id === id);
}

/** Runs the toast's action if it is still on screen (⌘Z for an Undo toast), then takes it off. */
export function runToastAction(id: string): boolean {
  const toast = useToasts.getState().toasts.find((t) => t.id === id);
  if (!toast?.action) return false;
  // The action first: an onClose that tidies up must not take away what the action needs.
  toast.action.run();
  dismissToast(id);
  return true;
}
