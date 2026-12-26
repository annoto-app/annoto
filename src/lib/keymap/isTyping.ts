/** Whether a key event's target takes text: a page's single-key shortcuts (←, →, T…) leave it alone then. A to-do's box,
 *  where the focus stays after a tick, does not. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  const tag = el?.tagName?.toLowerCase();
  if (tag === 'input' && (el as HTMLInputElement).type === 'checkbox') return false;
  return tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(el?.closest?.('[contenteditable]'));
}
