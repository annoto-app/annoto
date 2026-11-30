import { shortDate } from './date/day';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Display form of an object title. Daily notes are keyed by an ISO title
 * ('2026-09-21') — readable as 'Mon, Sep 21' everywhere it's shown; the raw
 * ISO stays the stored title/key. Empty → 'Untitled'.
 *
 * ponytail: ISO-shaped title ⇒ treated as a day, whatever its type. A page a
 * user literally titles "2026-09-21" reads as a date too; pass the type in if
 * that ever matters.
 */
export function objectLabel(title: string | null | undefined): string {
  if (!title) return 'Untitled';
  return ISO_DAY.test(title) ? shortDate(title) : title;
}

const IRREGULAR: Record<string, string> = { person: 'people', child: 'children', man: 'men', woman: 'women' };

/** A type's name for a group of its objects: 'Book' → 'Books', 'Person' → 'People'.
 *  ponytail: common English rules only; a type named in another language keeps a plain -s. */
export function pluralLabel(name: string): string {
  const irregular = IRREGULAR[name.toLowerCase()];
  if (irregular) return name[0] + irregular.slice(1);
  if (/[^aeiou]y$/i.test(name)) return name.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/i.test(name)) return name + 'es';
  return name + 's';
}
