/** The first few of a list, or all of it when just one would be left out: its row takes no more room than "+1 more". */
export const fewOf = <T>(rows: T[], cap: number): T[] => (rows.length <= cap + 1 ? rows : rows.slice(0, cap));
