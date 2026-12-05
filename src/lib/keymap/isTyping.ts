/** Whether a key event's target takes text: a page's single-key shortcuts (←, →, T…) leave it alone then. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  const tag = el?.tagName?.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(el?.closest?.('[contenteditable]'));
}
