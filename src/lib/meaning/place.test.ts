import { describe, expect, it } from 'vitest';
import type { Near } from './client';
import { placesFor } from './place';

const near = (scores: Record<string, number>): Near[] => Object.entries(scores).map(([objectId, score]) => ({ objectId, score, pieces: [] })).sort((a, b) => b.score - a.score);
const places = new Set(['web', 'kitchen', 'offsite']);
const ask = (rows: Record<string, Record<string, number>>) => Object.fromEntries(placesFor(new Map(Object.entries(rows).map(([t, s]) => [t, near(s)])), places));

describe('placesFor', () => {
  it('gives the place that stands out, and passes over notes that are no place', () => {
    expect(ask({ 'Move the sink': { 'a-day': 0.7, kitchen: 0.45, web: 0.2, offsite: 0.2 }, 'Fix the footer': { web: 0.45, kitchen: 0.2, offsite: 0.2 } })).toEqual({ 'Move the sink': 'kitchen', 'Fix the footer': 'web' });
  });

  it('says nothing when two are as near, or none is near', () => {
    expect(ask({ 'Buy stamps': { web: 0.3, kitchen: 0.28, offsite: 0.1 }, 'Call Tom': { web: 0.15, kitchen: 0.02, offsite: 0.01 } })).toEqual({});
  });

  it('does not let a note that is near everything take what only leans its way', () => {
    const leaning = Object.fromEntries(['a', 'b', 'c', 'd'].map((t) => [t, { offsite: 0.38, web: 0.28, kitchen: 0.26 }]));
    expect(ask(leaning)).toEqual({});
    expect(ask({ ...leaning, 'Book the farmhouse': { offsite: 0.6, web: 0.28, kitchen: 0.26 } })).toEqual({ 'Book the farmhouse': 'offsite' });
  });

  it('has nothing to say about nothing', () => {
    expect(placesFor(new Map(), places).size).toBe(0);
    expect(ask({ a: {} })).toEqual({});
  });
});
