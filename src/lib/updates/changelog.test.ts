import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { compareVersions, loadReleases, parseChangelog, releasesSince } from './changelog';
import { APP_VERSION } from './news';

const FILE = `# Changelog

## [Unreleased]

### Added

- Not out yet.

## [0.10.0] — 2026-12-20

**Faster.** It opens
at once.

**Nothing to do to update.** Go on.

### Added

- **Dark mode**: see
  [Themes](docs/themes.md#dark) or [the site](https://example.com/a).
- Second.

### Fixed

- A crash.

## [0.9.1] — 2026-12-10

### Fixed

- Older.

## [0.1.0-alpha.1] — 2026-06-30

First.
`;

describe('the changelog as data', () => {
  it('reads each numbered release: its opening, and its changes by kind', () => {
    const [latest, ...rest] = parseChangelog(FILE);
    expect(latest).toEqual({
      version: '0.10.0',
      date: '2026-12-20',
      intro: ['**Faster.** It opens at once.'],
      groups: [
        { kind: 'Added', items: ['**Dark mode**: see [Themes](https://github.com/annoto-app/annoto/blob/v0.10.0/docs/themes.md#dark) or [the site](https://example.com/a).', 'Second.'] },
        { kind: 'Fixed', items: ['A crash.'] },
      ],
    });
    expect(rest.map((r) => r.version)).toEqual(['0.9.1']);
  });

  it('compares versions as numbers', () => {
    expect(compareVersions('0.10.0', '0.9.1')).toBeGreaterThan(0);
    expect(compareVersions('0.5.2', '0.5.2')).toBe(0);
  });

  it('tells the versions skipped on the way, or this one alone when the last is not known', () => {
    const all = parseChangelog(FILE);
    expect(releasesSince(all, '0.9.0', '0.10.0').map((r) => r.version)).toEqual(['0.10.0', '0.9.1']);
    expect(releasesSince(all, '0.9.1', '0.10.0').map((r) => r.version)).toEqual(['0.10.0']);
    expect(releasesSince(all, null, '0.10.0').map((r) => r.version)).toEqual(['0.10.0']);
  });

  it('has a section for the version that ships, or What\'s new would have nothing to say', async () => {
    const shipped = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
    expect(APP_VERSION).toBe(shipped);
    const [latest] = releasesSince(await loadReleases(), null, shipped);
    expect(latest?.groups.length).toBeGreaterThan(0);
  });
});
