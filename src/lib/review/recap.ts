// The Weekly review's recap (docs/weekly-review.md#recap): the week, as the writing model on this computer reads it.
// It goes through notes_ask (src-tauri/src/listen/ask.rs), which answers a question from given notes: the review's
// sections are the "notes" and the recap is the question.
// ponytail: that prompt answers questions; a recap that reads like an answer would want a prompt of its own in Rust.
import type { TaskItem } from '../tasks/types';
import type { TaskReview } from './week';

/** What notes_ask takes at most (ask.rs MAX_NOTES, MAX_NOTE), with room for the headings. */
const MAX_NOTES = 8;
const NOTE_CHARS = 1400;
/** A list longer than this names its first ones and counts the rest. */
const LIST_ITEMS = 20;

export interface RecapMeeting {
  title: string;
  /** 'Tue 10:00', or 'Tue' for a meeting without a time. */
  when: string;
  summary: string | null;
}

export interface RecapInput {
  /** 'Nov 30 – Dec 6, 2026' */
  range: string;
  tasks: TaskReview;
  meetings: RecapMeeting[];
  people: string[];
  created: string[];
  edited: { title: string; days: number }[];
  /** The week's promises (lib/review/promises), each as a phrase: "Send the headcount to Maya Chen, due Dec 7". */
  promises?: { open: string[]; kept: string[]; owed: string[] };
}

export interface RecapNote {
  title: string;
  text: string;
}

/** The recap asked for: one paragraph, in the words of the week. */
export function recapQuestion(range: string): string {
  return `Recap my week of ${range} in one short paragraph of three or four sentences, not a list: what got done, what the meetings decided, which promises were kept, and what is still open or overdue.`;
}

const todo = (t: TaskItem, times = 1): string => `- ${t.text} (in ${t.sourceTitle}${times > 1 ? `, done ${times} times` : ''})`;

function capped(lines: string[]): string[] {
  return lines.length > LIST_ITEMS ? [...lines.slice(0, LIST_ITEMS), `- and ${lines.length - LIST_ITEMS} more`] : lines;
}

/** `lines` under `title`, in as many notes of at most NOTE_CHARS as they need; a line too long is cut. */
function pack(title: string, lines: string[]): RecapNote[] {
  const notes: RecapNote[] = [];
  let text = '';
  for (const line of lines.map((l) => l.slice(0, NOTE_CHARS))) {
    if (text && text.length + 1 + line.length > NOTE_CHARS) {
      notes.push({ title, text });
      text = '';
    }
    text = text ? `${text}\n${line}` : line;
  }
  return text ? [...notes, { title, text }] : notes;
}

/** The week's sections as the model's notes, the to-dos, meetings and promises first; at most MAX_NOTES, empty ones left out. */
export function recapNotes(input: RecapInput): RecapNote[] {
  const { tasks } = input;
  const sections: [string, string[]][] = [
    ['To-dos done this week', capped(tasks.done.map((d) => todo(d.task, d.times)))],
    ['Overdue to-dos of this week', capped(tasks.overdue.map((t) => todo(t)))],
    ['To-dos still open this week', capped(tasks.open.map((t) => todo(t)))],
    ['Meetings this week', input.meetings.map((m) => `- ${m.when}: ${m.title}${m.summary ? `. Summary: ${m.summary}` : ''}`)],
    ['Promises', capped([
      ...(input.promises?.open ?? []).map((p) => `- Still mine to keep: ${p}`),
      ...(input.promises?.kept ?? []).map((p) => `- Kept: ${p}`),
      ...(input.promises?.owed ?? []).map((p) => `- Still owed to me: ${p}`),
    ])],
    ['People met this week', input.people.length ? [input.people.join(', ')] : []],
    ['Notes', capped([
      ...input.created.map((t) => `- New: ${t}`),
      ...input.edited.map((n) => `- Edited on ${n.days} ${n.days === 1 ? 'day' : 'days'}: ${n.title}`),
    ])],
  ];
  return sections.flatMap(([title, lines]) => pack(title, lines)).slice(0, MAX_NOTES);
}
