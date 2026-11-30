import { describe, it, expect } from 'vitest';
import { askProject } from './askProject';
import { askData, feed, projectData, taskData } from './fixtures';

const ultra = feed('orion-pro', projectData({ topTasks: [{ key: 'APP-2509', title: 'Order', status: 'blocked', due: null, url: null }] }), { title: 'Orion Pro' });

describe('askProject', () => {
  it('uses the project the AI named, with the known project\'s slug and spelling', () => {
    const ask = feed('a', askData({ projectName: 'orion pro' }));
    expect(askProject(ask, [ultra, ask])).toEqual({ id: 'orion-pro', name: 'Orion Pro' });
  });

  it('keeps a named project that the feed does not know', () => {
    const ask = feed('a', askData({ projectId: 'atlas', projectName: 'Atlas' }));
    expect(askProject(ask, [ask])).toEqual({ id: 'atlas', name: 'Atlas' });
  });

  it('links an ask to the project of a ClickUp task it mentions', () => {
    const t = feed('t', taskData({ key: 'APP-2610', projectId: 'nova', projectName: 'Nova' }));
    const ask = feed('a', askData({ related: ['APP-2610'] }));
    expect(askProject(ask, [t, ask])).toEqual({ id: 'nova', name: 'Nova' });
  });

  it('links an ask to the project whose top tasks hold the ref', () => {
    const ask = feed('a', askData({ related: ['APP-1', 'APP-2509'] }));
    expect(askProject(ask, [ultra, ask])).toEqual({ id: 'orion-pro', name: 'Orion Pro' });
  });

  it('is null when nothing ties the ask to a project, and for other kinds', () => {
    const ask = feed('a', askData({ related: ['APP-404'] }));
    expect(askProject(ask, [ultra, ask])).toBeNull();
    expect(askProject(ultra, [ultra])).toBeNull();
  });
});
