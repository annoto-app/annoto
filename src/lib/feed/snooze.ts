import type { FeedItem } from './types';

/** A snoozed ask comes back at this hour of the next morning, local time. */
const WAKE_HOUR = 8;

/** 8:00 tomorrow, local time, as an instant (ISO): when "Snooze until tomorrow" brings an ask back. */
export function nextMorning(now: Date): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, WAKE_HOUR).toISOString();
}

/** Whether the item is out of sight at `now`: it is still open, only snoozed until a later instant. */
export function isSnoozed(item: Pick<FeedItem, 'snoozedUntil'>, now: Date): boolean {
  return item.snoozedUntil !== null && Date.parse(item.snoozedUntil) > now.getTime();
}
