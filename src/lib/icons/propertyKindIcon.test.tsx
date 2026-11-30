import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { propertyKindIcon } from './propertyKindIcon';
import type { PropertyKind } from '../../types/domain';

describe('propertyKindIcon', () => {
  it('renders an svg glyph for every property kind', () => {
    const kinds: PropertyKind[] = ['text', 'number', 'date', 'checkbox', 'label', 'object'];
    for (const k of kinds) {
      const { container } = render(<>{propertyKindIcon(k)}</>);
      expect(container.querySelector('svg')).toBeInTheDocument();
    }
  });
});
