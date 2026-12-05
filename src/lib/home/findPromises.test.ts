import { afterEach, describe, expect, it, vi } from 'vitest';
import { notePromiseText, promisesAfterSummary, summaryText, type AfterSummaryDeps } from './findPromises';
import type { PromiseNote } from './promises';

const NOTE: PromiseNote = { id: 'm1', title: 'Budget call', day: '2026-12-03', people: ['Sara Lindqvist'] };
const SUMMARY = { summary: ' You send Sara the draft by Friday. ', key_moments: [{ at: '01:10', title: 'Draft', line: 'Sara needs the draft.' }] };

function deps(over: Partial<AfterSummaryDeps> = {}): AfterSummaryDeps {
  return { note: vi.fn(() => NOTE), find: vi.fn(async () => []), propose: vi.fn(async () => {}), ...over };
}

describe('promises after a meeting summary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('the summary and its key moments are what the model reads', () => {
    expect(summaryText(SUMMARY)).toBe('You send Sara the draft by Friday.\nDraft: Sara needs the draft.');
  });

  it('a note reads as its text, and a recording in it as its summary and moments, never its transcript', () => {
    const doc = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Waiting for Marco’s answer on the quote.' }] },
      { type: 'meetingRecording', attrs: { summary: 'You send Sara the draft.', moments: [{ at: '00:10', title: 'Draft' }] }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Others: hello hello' }] }] },
      { type: 'meetingRecording', attrs: { summary: null, moments: null } },
    ] };
    expect(notePromiseText(doc)).toBe('Waiting for Marco’s answer on the quote.\nYou send Sara the draft.\nDraft');
  });

  it('what the model finds in the note goes to the Home', async () => {
    const found = [{ direction: 'mine' as const, who: 'Sara', what: 'Send the draft', due: '2026-12-05', quote: null }];
    const d = deps({ find: vi.fn(async () => found) });
    await promisesAfterSummary(d, 'm1', SUMMARY);
    expect(d.find).toHaveBeenCalledWith('You send Sara the draft by Friday.\nDraft: Sara needs the draft.', NOTE);
    expect(d.propose).toHaveBeenCalledWith(NOTE, found);
  });

  it('a gone note or an empty summary asks nothing', async () => {
    const gone = deps({ note: () => null });
    await promisesAfterSummary(gone, 'm1', SUMMARY);
    const empty = deps();
    await promisesAfterSummary(empty, 'm1', { summary: ' ', key_moments: [] });
    expect(gone.find).not.toHaveBeenCalled();
    expect(empty.find).not.toHaveBeenCalled();
  });

  it('a busy model leaves the Home as it was, with a line in the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const d = deps({ find: vi.fn(async () => { throw new Error('The writing model is busy.'); }) });
    await expect(promisesAfterSummary(d, 'm1', SUMMARY)).resolves.toBeUndefined();
    expect(d.propose).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('promises'), expect.any(Error));
  });
});
