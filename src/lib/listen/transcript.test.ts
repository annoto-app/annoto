import { describe, it, expect } from 'vitest';
import { isBackchannel, partText, recordingBlock, turnParagraphs, turns } from './transcript';

describe('transcript', () => {
  it('one paragraph per line, in time order, with the clock time and who spoke', () => {
    const at = new Date(2026, 9, 19, 10, 0, 30);
    const blocks = turnParagraphs([{ source: 'system', text: 'Samples on Friday.', at: 95 }, { source: 'mic', text: 'Hello everyone.', at: 2 }], at);
    expect(blocks.map((b) => [b.type, JSON.stringify(b).match(/"text":"([^"]*)"/g)?.map((t) => t.slice(8, -1)).join('')])).toEqual([
      ['paragraph', '10:00 You: Hello everyone.'], ['paragraph', '10:02 Others: Samples on Friday.'],
    ]);
  });

  it('consecutive lines of one side within a minute read as one turn', () => {
    const at = new Date(2026, 9, 19, 10, 0, 0);
    const lines = [
      { source: 'mic' as const, text: 'Hi.', at: 0 },
      { source: 'mic' as const, text: 'How are you?', at: 5 },
      { source: 'system' as const, text: 'Fine.', at: 8 },
      { source: 'mic' as const, text: 'Good.', at: 10 },
      { source: 'mic' as const, text: 'Later on.', at: 75 },
    ];
    const text = (b: ReturnType<typeof turnParagraphs>[number]) => JSON.stringify(b).match(/"text":"([^"]*)"/g)?.map((t) => t.slice(8, -1)).join('');
    expect(turnParagraphs(lines, at).map(text)).toEqual([
      '10:00 You: Hi. How are you?', '10:00 Others: Fine.', '10:00 You: Good.', '10:01 You: Later on.',
    ]);
  });

  it('a long stretch of one side is cut into turns of at most a minute, each with its time', () => {
    const lines = [0, 20, 40, 60, 80, 100, 120, 140].map((at) => ({ source: 'system' as const, text: `Line ${at}.`, at }));
    expect(turns(lines).map((t) => [t.at, t.texts.length])).toEqual([[0, 3], [60, 3], [120, 2]]);
  });

  it('a line that is only a backchannel is noise; a short real answer is not', () => {
    for (const noise of ['Yeah.', 'Sì, sì.', 'Ok.', 'Mmh.', 'Va bene.', 'yeah, okay']) expect(isBackchannel(noise), noise).toBe(true);
    for (const real of ['Sì, mandalo giovedì.', "I don't know", 'Ok, venerdì.', 'No, aspetta.']) expect(isBackchannel(real), real).toBe(false);
  });

  it('no lines, no transcript', () => {
    expect(turnParagraphs([], new Date())).toEqual([]);
  });

  it('the summary engine reads lines with their minutes and seconds', () => {
    expect(partText([{ source: 'mic', text: 'Hi.', at: 65 }, { source: 'system', text: 'Here we are.', at: 3601 }])).toBe('01:05 You: Hi.\n60:01 Others: Here we are.');
  });

  it('a recording block holds its notices, then the transcript, and keeps the raw lines', () => {
    const lines = [{ source: 'mic' as const, text: 'Hi.', at: 0 }];
    const block = recordingBlock({ recordingId: 'r1', attachmentId: null, duration: 7300, peaks: [0.2, 1], startedAt: new Date(2026, 9, 19, 10).toISOString(), lines, notices: ['The audio was too long to attach.'] });
    expect(block.type).toBe('meetingRecording');
    expect(block.attrs).toMatchObject({ recordingId: 'r1', attachmentId: null, title: '', duration: 7300, lines, summary: null, moments: null });
    expect(block.content?.map((p) => p.content?.map((t) => t.text).join(''))).toEqual(['The audio was too long to attach.', '10:00 You: Hi.']);
  });
});
