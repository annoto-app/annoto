// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { lastInputWasKeyboard } from './inputModality';

describe('inputModality', () => {
  it('follows the last input, on <html data-input> too, and a modifier alone is not a key', () => {
    fireEvent.pointerDown(window);
    expect(lastInputWasKeyboard()).toBe(false);
    expect(document.documentElement.dataset.input).toBe('pointer');

    fireEvent.keyDown(window, { key: 'Shift' }); // Shift held for a Shift-click
    expect(document.documentElement.dataset.input).toBe('pointer');

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(lastInputWasKeyboard()).toBe(true);
    expect(document.documentElement.dataset.input).toBe('keyboard');
  });
});
