import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CopyButton } from './CopyButton';

const writeText = vi.fn<(text: string) => Promise<void>>();
beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset().mockResolvedValue();
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const press = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy text' })); });
const tick = () => document.querySelector('.an-copy__tick');

describe('CopyButton', () => {
  it('copies, turns its icon into a tick for a moment, and keeps its words', async () => {
    render(<CopyButton text={() => 'the text'} onFail={() => {}}>Copy text</CopyButton>);
    expect(tick()).toBeNull();
    await press();
    expect(writeText).toHaveBeenCalledWith('the text');
    expect(tick()).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Copied');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(tick()).toBeNull();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('a second copy starts the moment again; a refused one shows no tick and says so', async () => {
    const onFail = vi.fn();
    render(<CopyButton text="x" onFail={onFail}>Copy text</CopyButton>);
    await press();
    act(() => { vi.advanceTimersByTime(1000); });
    await press();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(tick()).not.toBeNull();
    writeText.mockRejectedValue(new Error('denied'));
    await press();
    expect(tick()).toBeNull();
    expect(onFail).toHaveBeenCalledTimes(1);
  });
});
