import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ExportBridge } from '../../lib/export/desktop';
import { ExportNotice, NOTICE_MS } from './ExportNotice';
import { showExportNotice, useExportNotice } from './noticeStore';

const bridge = (reveal = vi.fn().mockResolvedValue(undefined)): ExportBridge => ({
  chooseFile: vi.fn(), chooseFolder: vi.fn(), sink: { write: vi.fn() }, reveal,
});

describe('ExportNotice', () => {
  beforeEach(() => { vi.useFakeTimers(); useExportNotice.setState({ notice: null }); });
  afterEach(() => vi.useRealTimers());

  it('shows nothing until an export finishes', () => {
    const { container } = render(<ExportNotice bridge={bridge()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says what it wrote, reveals it on Show, then goes away', () => {
    const reveal = vi.fn().mockResolvedValue(undefined);
    render(<ExportNotice bridge={bridge(reveal)} />);
    act(() => showExportNotice({ tone: 'done', text: 'Exported “Dune.md”.', reveal: 'Dune.md' }));
    expect(screen.getByRole('status')).toHaveTextContent('Exported “Dune.md”.');
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(reveal).toHaveBeenCalledWith('Dune.md');
    act(() => vi.advanceTimersByTime(NOTICE_MS));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps an error until dismissed', () => {
    render(<ExportNotice bridge={bridge()} />);
    act(() => showExportNotice({ tone: 'error', text: "Couldn't export: disk full" }));
    act(() => vi.advanceTimersByTime(NOTICE_MS * 2));
    expect(screen.getByRole('alert')).toHaveTextContent('disk full');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('turns a failed Show into an error', async () => {
    render(<ExportNotice bridge={bridge(vi.fn().mockRejectedValue('gone'))} />);
    act(() => showExportNotice({ tone: 'done', text: 'Exported “a.md”.', reveal: 'a.md' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Show' })); });
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't show the file: gone");
  });
});
