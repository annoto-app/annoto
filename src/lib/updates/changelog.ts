/**
 * CHANGELOG.md as data, for What's new. The file ships inside the app, so its notes are there with no network and
 * always belong to the version that runs.
 */

export interface ChangeGroup {
  /** Added, Changed, Fixed, Removed: the heading as the file has it. */
  kind: string;
  /** Inline Markdown, one entry each. */
  items: string[];
}

export interface Release {
  version: string;
  /** The day it came out, YYYY-MM-DD. */
  date: string;
  /** The paragraphs before the first heading, inline Markdown. */
  intro: string[];
  groups: ChangeGroup[];
}

/** Numbered releases only: the alphas before 0.2 and what is not out yet stay in the file. */
const RELEASE = /^## \[(\d+\.\d+\.\d+)\] — (\d{4}-\d{2}-\d{2})$/;
/** Written for someone about to update; whoever reads it here has. "Update every device" stays: there may be others. */
const BEFORE_UPDATING = /^\*\*Nothing to do to update/;

const unwrap = (block: string) => block.replace(/\s*\n\s*/g, ' ').trim();

function readBody(body: string, version: string): Pick<Release, 'intro' | 'groups'> {
  // Links in the file are relative to the repository; from the app they open that version's page.
  const absolute = body.replace(/\]\((?!https?:|mailto:|#)([^)\s]+)\)/g, `](https://github.com/annoto-app/annoto/blob/v${version}/$1)`);
  const [intro, ...sections] = absolute.split(/^### /m);
  return {
    intro: intro.split(/\n{2,}/).map(unwrap).filter((p) => p && !BEFORE_UPDATING.test(p)),
    groups: sections.map((section) => {
      const [kind, ...lines] = section.split('\n');
      return { kind: kind.trim(), items: lines.join('\n').split(/^- /m).map(unwrap).filter(Boolean) };
    }).filter((g) => g.items.length > 0),
  };
}

/** Newest first, as in the file. */
export function parseChangelog(text: string): Release[] {
  return text.split(/^(?=## )/m).flatMap((section) => {
    const [heading, ...body] = section.split('\n');
    const [, version, date] = RELEASE.exec(heading.trim()) ?? [];
    return version ? [{ version, date, ...readBody(body.join('\n'), version) }] : [];
  });
}

/** Below zero when `a` is the older version. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** What is new in `current` for someone who had `from`; without it, `current` alone. */
export function releasesSince(releases: Release[], from: string | null, current: string): Release[] {
  return releases.filter(({ version }) =>
    from === null ? version === current : compareVersions(version, from) > 0 && compareVersions(version, current) <= 0);
}

/** Read when asked for: the file is as large as a small library, and most starts never show it. */
export async function loadReleases(): Promise<Release[]> {
  const { default: text } = await import('../../../CHANGELOG.md?raw');
  return parseChangelog(text);
}
