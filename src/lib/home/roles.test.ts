import { describe, expect, it } from 'vitest';
import { testAccount } from '../ai/testAccount';
import { askData, feed, NOW } from './fixtures';
import { LOCAL_SOURCE } from './promises';
import { byRole, roleNames } from './roles';
import { waitingRows } from './waiting';

const account = (id: string, role: string | null) => testAccount({ id, role });
const ask = (id: string, source: string, who: string, askedAt: string) => feed(id, askData({ askedAt }), { source, who });
const rows = waitingRows([
  ask('a', 'gmail', 'Noor', '2026-10-01T08:00:00.000Z'),
  ask('b', 'slack@s1', 'Priya', '2026-10-02T08:00:00.000Z'),
  ask('c', LOCAL_SOURCE, 'Sam', '2026-10-03T08:00:00.000Z'),
  ask('d', 'gmail', 'Tom', '2026-10-04T08:00:00.000Z'),
], NOW);
const names = (accounts: ReturnType<typeof account>[], of = rows) => byRole(of, accounts).map((g) => [g.label, g.rows.map((r) => r.who)]);

describe('byRole', () => {
  it('is one list, in its own order, until two accounts have different roles', () => {
    const all = ['Noor', 'Priya', 'Sam', 'Tom'];
    for (const accounts of [[], [account('main', 'Work')], [account('main', null), account('s1', null)], [account('main', 'Work'), account('s1', 'Work')]]) {
      expect(names(accounts).map(([, who]) => who)).toEqual([all]);
    }
  });

  it('puts Work and Personal first, then the other roles, and last what has none; the order inside stays', () => {
    expect(names([account('s1', 'Volunteering'), account('main', 'Personal')])).toEqual([['Personal', ['Noor', 'Tom']], ['Volunteering', ['Priya']], ['Other', ['Sam']]]);
    expect(names([account('main', null), account('s1', 'Work')])).toEqual([['Work', ['Priya']], ['Other', ['Noor', 'Sam', 'Tom']]]);
  });

  it('keeps a person in one row: under the role of their first ask that has one', () => {
    const sam = waitingRows([
      ask('note', LOCAL_SOURCE, 'Sam', '2026-10-01T08:00:00.000Z'),
      ask('chat', 'slack@s1', 'Sam', '2026-10-02T08:00:00.000Z'),
      ask('mail', 'gmail', 'Sam', '2026-10-03T08:00:00.000Z'),
    ], NOW);
    expect(names([account('main', 'Personal'), account('s1', 'Work')], sam)).toEqual([['Work', ['Sam']]]);
  });

  it('puts what an account of another computer brought last', () => {
    const far = waitingRows([ask('x', 'gmail@far', 'Ada', '2026-10-01T08:00:00.000Z')], NOW);
    expect(names([account('main', 'Personal'), account('s1', 'Work')], far)).toEqual([['Other', ['Ada']]]);
  });
});

it('roleNames: the two offered to everyone, then what the accounts already have, once each', () => {
  expect(roleNames([account('a', 'Volunteering'), account('b', 'Work'), account('c', null), account('d', 'Volunteering')])).toEqual(['Work', 'Personal', 'Volunteering']);
});
