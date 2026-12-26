import { dateSuggestionItems, repeatSuggestionItems } from '../doc-editor/DateSuggestion';
import { parseRule, type RepeatRule } from '../../lib/tasks/repeat';
import { splitTime } from '../../lib/tasks/time';

export interface TodoLine {
  text: string;
  date: string | null;
  time: string | null;
  rule: RepeatRule | null;
}

/**
 * A to-do typed on one line, on the Home and on the Tasks page, with a day, a time or a repeat after a '!' at its end:
 * "Call Maya !tomorrow 9am", "Water the plants !every monday". It reads the '!' as the editor's menu does, taking its
 * first pick ('!tom' is Tomorrow); one that names no day stays part of the text.
 */
export function parseTodoLine(line: string, today: string): TodoLine {
  const text = line.trim();
  const plain: TodoLine = { text, date: null, time: null, rule: null };
  const at = text.lastIndexOf(' !');
  const typed = text.slice(at + 2);
  if (at < 1 || !typed.trim()) return plain;
  const { rest, time } = splitTime(typed);
  const words = text.slice(0, at).trim();
  if (!rest.trim()) return time ? { text: words, date: today, time, rule: null } : plain;
  const pick = dateSuggestionItems(rest.trim(), today)[0] ?? repeatSuggestionItems(rest, today)[0];
  return pick ? { text: words, date: pick.date, time, rule: parseRule(pick.repeat) } : plain;
}
