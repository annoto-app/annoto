// When a version was saved, as the version history says it.
import { dateLabel, isoDayOf } from '../date/day';

/** '14:32' or '2:32 PM', as this computer writes times. */
export const timeLabel = (iso: string): string => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** 'Today', 'Yesterday', or the date. */
export function dayLabel(iso: string, now = new Date()): string {
  const day = isoDayOf(new Date(iso));
  const today = isoDayOf(now);
  if (day === today) return 'Today';
  if (day === isoDayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday';
  return dateLabel(day, today);
}

/** A version's time in a sentence: '14:32', 'yesterday, 14:32', 'Wed, Dec 2, 14:32'. */
export function whenLabel(iso: string, now = new Date()): string {
  const day = dayLabel(iso, now);
  return day === 'Today' ? timeLabel(iso) : `${day === 'Yesterday' ? 'yesterday' : day}, ${timeLabel(iso)}`;
}
