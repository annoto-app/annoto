// Pure (no React): the data layer fills a missing type icon with this. Every key must be one
// typeIcon.tsx draws (typeIcon.test checks).

/**
 * Name stems → glyph, for a type saved without an icon (a Person made from a meeting, an
 * older custom type). Stems match the start of any word, English or Italian, so singular
 * and plural both land. First match wins: keep the specific stems above the broad ones.
 */
const NAME_GUESSES: [RegExp, string][] = [
  [/^(person|people|persona|persone|contatt|contact|client|cliente|clienti|customer|team)/, 'user'],
  [/^(meeting|riunion|incontr|call|event)/, 'clock'],
  [/^(task|todo|compit|attivit)/, 'square-check'],
  [/^(project|progett)/, 'box'],
  [/^(book|libr|lettur|reading|course|cors|stud)/, 'book'],
  [/^(ide[ae]|insight|spunt|brainstorm)/, 'sparkle'],
  [/^(recipe|ricett|cucin)/, 'hash'],
  [/^(trip|travel|viagg|vacanz|place|luog|posto|location)/, 'pin'],
  [/^(goal|obiettiv|habit|abitudin|favorit|preferit)/, 'star'],
  [/^(link|bookmark|segnalibr|web|sito|siti|site|resource|risors)/, 'globe'],
  [/^(quote|citazion)/, 'quote'],
  [/^(code|codic|snippet)/, 'code'],
  [/^(home|casa)/, 'home'],
  [/^(photo|foto|image|immagin)/, 'image'],
  [/^(list|elench|checklist)/, 'list'],
  [/^(calendar|agenda|daily|giorn|diar|journal)/, 'calendar'],
  [/^(page|pagin|note|nota|doc|article|articol)/, 'file-text'],
];

/** A glyph for a type named `name`, or null when its name says nothing we know. */
export function guessTypeIcon(name: string): string | null {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const [stem, key] of NAME_GUESSES) if (words.some((w) => stem.test(w))) return key;
  return null;
}
