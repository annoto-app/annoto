import { describe, it, expect } from 'vitest';
import type { PropertyDef } from '../../types/domain';
import { computeDefaultMapping, compatibleSources, droppedSources, applyConversion } from './typeConversion';

const author: PropertyDef = { id: 'o1', name: 'Author', kind: 'text' };
const pages: PropertyDef = { id: 'o2', name: 'Pages', kind: 'number' };
const note: PropertyDef = { id: 'o3', name: 'Note', kind: 'text' };

const nAuthor: PropertyDef = { id: 'n1', name: 'author', kind: 'text' };   // ci match to Author
const nCount: PropertyDef = { id: 'n2', name: 'Count', kind: 'number' };   // no same-name source
const nPagesText: PropertyDef = { id: 'n3', name: 'Pages', kind: 'text' }; // name matches Pages but kind differs

describe('typeConversion', () => {
  it('computeDefaultMapping matches by name (ci) + kind only when a value is present', () => {
    const m = computeDefaultMapping([author, pages], [nAuthor, nCount], { o1: 'Asimov', o2: 320 });
    expect(m).toEqual({ n1: 'o1', n2: null });
  });

  it('computeDefaultMapping yields null when the matching old prop has no value', () => {
    expect(computeDefaultMapping([author], [nAuthor], {})).toEqual({ n1: null });
  });

  it('computeDefaultMapping does not match on a kind mismatch', () => {
    expect(computeDefaultMapping([pages], [nPagesText], { o2: 320 })).toEqual({ n3: null });
  });

  it('compatibleSources returns only same-kind old props', () => {
    expect(compatibleSources(nAuthor, [author, pages, note]).map((p) => p.id)).toEqual(['o1', 'o3']);
  });

  it('droppedSources lists old props with a value not referenced by the mapping', () => {
    const dropped = droppedSources({ n1: 'o1', n2: null }, [author, pages, note], { o1: 'Asimov', o2: 320, o3: 'hi' });
    expect(dropped.map((p) => p.id)).toEqual(['o2', 'o3']);
  });

  it('applyConversion carries same-kind mapped values keyed by new ids, dropping empties/unmapped', () => {
    const out = applyConversion({ n1: 'o1', n2: null }, [author, pages], [nAuthor, nCount], { o1: 'Asimov', o2: 320 });
    expect(out).toEqual({ n1: 'Asimov' });
  });

  it('applyConversion defensively skips a kind-mismatched mapping', () => {
    expect(applyConversion({ n3: 'o2' }, [pages], [nPagesText], { o2: 320 })).toEqual({});
  });
});
