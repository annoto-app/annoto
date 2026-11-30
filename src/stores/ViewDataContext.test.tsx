import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ObjectViewDataProvider, useObjectViewData } from './ViewDataContext';
import type { ObjectViewData } from './useViewData';

const stub: ObjectViewData = {
  kind: 'object', objectId: 'o1', doc: null, docVersion: 0,
  backlinks: [], incomingRelations: [], objectTags: [], contextualSections: [],
};

function Child() {
  const d = useObjectViewData();
  return <span data-testid="oid">{d.objectId}</span>;
}

describe('ObjectViewDataContext', () => {
  it('provides object view data to descendants', () => {
    render(<ObjectViewDataProvider value={stub}><Child /></ObjectViewDataProvider>);
    expect(screen.getByTestId('oid').textContent).toBe('o1');
  });
});
