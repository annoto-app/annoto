import type { AnnotoObject } from '../../types/domain';
import { shortDate } from '../../lib/date/day';
import type { RecapInput } from '../../lib/review/recap';
import type { NoteInput } from '../../lib/review/note';
import type { WeekReview } from './useWeekReview';
import type { WeekPromises } from '../../lib/review/promises';
import type { FeedItem } from '../../lib/feed/types';

type TitleOf = (id: string) => string;

/** Titles by id, for the few objects the review names. */
export function titleLookup(objects: AnnotoObject[]): TitleOf {
  return (id) => objects.find((o) => o.id === id)?.title || 'Untitled';
}

const summaryOf = (review: WeekReview, noteId: string | null): string | null => (noteId ? review.summaries[noteId] ?? null : null);

/** A promise as the recap reads it: what, to or from whom, and when it is due. */
const promisePhrase = (i: FeedItem, to: boolean): string =>
  `${i.title}${i.who ? ` ${to ? 'to' : 'from'} ${i.who}` : ''}${i.due ? `, due ${shortDate(i.due)}` : ''}`;

/** The review as the recap reads it: names instead of ids, each meeting with its summary, and the week's promises. */
export function recapInput(review: WeekReview, range: string, title: TitleOf, promises: WeekPromises | null = null): RecapInput {
  return {
    promises: promises ? {
      open: promises.open.map((i) => promisePhrase(i, true)),
      kept: promises.kept.map((i) => promisePhrase(i, true)),
      owed: promises.owed.map((i) => promisePhrase(i, false)),
    } : undefined,
    range,
    tasks: review.tasks,
    meetings: review.meetings.map((m) => ({
      title: m.title,
      when: `${shortDate(m.day).split(',')[0]}${m.time ? ` ${m.time.slice(0, 5)}` : ''}`,
      summary: summaryOf(review, m.noteId),
    })),
    people: review.people.map((p) => title(p.personId)),
    created: review.notes.created.map((o) => o.title || 'Untitled'),
    edited: review.notes.edited.map((n) => ({ title: n.object.title || 'Untitled', days: n.days })),
  };
}

/** The review as its note holds it: ids for the links, with their titles; and the recap, when one was written. */
export function noteInput(review: WeekReview, start: string, title: TitleOf, recap: string | null): NoteInput {
  return {
    start,
    tasks: review.tasks,
    meetings: review.meetings.map((m) => ({ title: m.title, day: m.day, time: m.time, noteId: m.noteId, summary: summaryOf(review, m.noteId) })),
    people: review.people.map((p) => ({ id: p.personId, title: title(p.personId), meetings: p.meetings })),
    created: review.notes.created.map((o) => ({ id: o.id, title: o.title })),
    edited: review.notes.edited.map((n) => ({ id: n.object.id, title: n.object.title, days: n.days })),
    recap,
  };
}
