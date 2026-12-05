/** Separators people put between a title's parts ("Finance · Budgeting", "Work / Hiring"). */
const PREFIX_SEPARATOR = /^(.*\S)(\s+[·/›>|]\s+)(\S.*)$/;

/** A title as its shared lead and its own last part: "Finance · Budgeting" → ["Finance · ", "Budgeting"]. Null when
 *  it has no separator. ponytail: the last separator wins; no attempt to find a prefix shared with the rows around. */
export function splitTitlePrefix(title: string): [string, string] | null {
  const m = PREFIX_SEPARATOR.exec(title);
  return m ? [m[1] + m[2], m[3]] : null;
}
