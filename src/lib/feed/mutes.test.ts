import { describe, expect, it } from 'vitest';
import { isMuted, mutedForClients, muteKey, sameWords, suggestMute, withoutMuted, type FeedMute } from './mutes';
import { askData, feed, projectData } from '../home/fixtures';

const mute = (over: Partial<FeedMute>): FeedMute => ({
  id: 'm1', scope: 'similar', who: 'Jordan Reyes', source: 'slack', title: 'Join the Friday lunch poll', createdAt: '2026-12-01T09:00:00Z', ...over,
});

describe('mutes', () => {
  it('similar: the same person about the same thing, from any source', () => {
    const mutes = [mute({})];
    expect(isMuted({ source: 'gmail', who: 'jordan reyes', title: 'Answer the Friday lunch poll' }, mutes)).toBe(true);
    expect(isMuted({ source: 'slack', who: 'Jordan Reyes', title: 'Review the Q1 budget draft' }, mutes)).toBe(false);
    expect(isMuted({ source: 'slack', who: 'Noor Haddad', title: 'Join the Friday lunch poll' }, mutes)).toBe(false);
  });

  it('person: everything from them in that source only', () => {
    const mutes = [mute({ scope: 'person' })];
    expect(isMuted({ source: 'slack', who: 'Jordan Reyes', title: 'Review the Q1 budget draft' }, mutes)).toBe(true);
    expect(isMuted({ source: 'gmail', who: 'Jordan Reyes', title: 'Review the Q1 budget draft' }, mutes)).toBe(false);
    expect(isMuted({ source: 'slack@b2', who: 'Jordan Reyes', title: 'Review the Q1 budget draft' }, mutes)).toBe(true); // every account that reads it
  });

  it('a row with no one is never muted', () => {
    expect(isMuted({ source: 'slack', who: null, title: 'Join the Friday lunch poll' }, [mute({})])).toBe(false);
  });

  it('withoutMuted keeps tasks and projects, drops muted threads', () => {
    const ask = feed('a', askData(), { who: 'Jordan Reyes', title: 'Join the Friday lunch poll' });
    const other = feed('b', askData(), { who: 'Jordan Reyes', title: 'Review the Q1 budget draft' });
    const project = feed('p', projectData(), { who: 'Jordan Reyes', title: 'Join the Friday lunch poll' });
    expect(withoutMuted([ask, other, project], [mute({})]).map((i) => i.id)).toEqual(['b', 'p']);
    expect(withoutMuted([ask, other], [])).toEqual([ask, other]);
  });

  it('sameWords needs half the words in common', () => {
    expect(sameWords('Send Sara the draft by Friday', 'Send the draft to Sara')).toBe(true);
    expect(sameWords('Send Sara the draft', 'Book the flight to Lisbon')).toBe(false);
  });

  it('clients read who + about, or who + source', () => {
    expect(mutedForClients([mute({}), mute({ id: 'm2', scope: 'person' })])).toEqual([
      { who: 'Jordan Reyes', about: 'Join the Friday lunch poll' },
      { who: 'Jordan Reyes', source: 'slack' },
    ]);
    // Another account's subject lines stay with it.
    expect(mutedForClients([mute({}), mute({ id: 'm2', scope: 'person' })], (source) => source === 'gmail@b2')).toEqual([]);
  });
});

describe('suggestMute', () => {
  const NOW = new Date('2026-12-02T09:00:00Z');
  const again = mute({ id: 'm2', who: 'jordan  reyes', title: 'Read the release digest', createdAt: '2026-12-02T08:00:00Z' });

  it('offers someone with two rows from one source marked Not relevant, by the latest', () => {
    expect(suggestMute([mute({})], [], NOW)).toBeNull();
    expect(suggestMute([mute({}), again], [], NOW)).toEqual({ who: 'jordan  reyes', source: 'slack', title: 'Read the release digest', times: 2 });
  });

  it('never from two sources, the person\'s own notes, someone already muted there or declined, or long ago', () => {
    expect(suggestMute([mute({}), { ...again, source: 'gmail' }], [], NOW)).toBeNull();
    expect(suggestMute([mute({ source: 'annoto' }), { ...again, source: 'annoto' }], [], NOW)).toBeNull();
    expect(suggestMute([mute({}), again, mute({ id: 'm3', scope: 'person' })], [], NOW)).toBeNull();
    expect(suggestMute([mute({}), again], [muteKey(again)], NOW)).toBeNull();
    expect(suggestMute([mute({}), again], [], new Date('2027-01-10T09:00:00Z'))).toBeNull();
  });
});
