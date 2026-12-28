/** A short, made-up meeting for `?preview`: silent audio with lines, to read a recording as it plays. */
import { RECORDING_BARS } from '../lib/media/shape';
import type { Moment, Line, Source } from '../lib/listen/types';

const SAID: [number, Source, string][] = [
  [0, 'mic', 'Morning. Shall we start from the navigation?'],
  [5, 'system', 'Yes. I moved Pricing next to Product, and the blog now lives under Resources.'],
  [14, 'mic', 'Good. Does the menu still open on hover?'],
  [19, 'system', 'Only on click. On hover it kept opening by mistake when people reached for the search.'],
  [29, 'mic', 'Makes sense. What about the phone?'],
  [33, 'system', 'One long list, no second level. Everything is two taps away at most.'],
  [42, 'system', 'I would like Sam to check the old blog addresses before we freeze.'],
  [50, 'mic', 'I will ask today. Sam has the list of redirects.'],
  [56, 'system', 'Then the headline is the last open point. I need it by Friday.'],
  [65, 'mic', 'You will have it. Anything that worries you?'],
  [70, 'system', 'The pricing page. Nobody has decided on the yearly plan yet.'],
  [78, 'mic', 'I will bring it up at the budget review.'],
];

export const SAMPLE_SECONDS = 84;
export const sampleLines: Line[] = SAID.map(([at, source, text]) => ({ at, source, text }));

/** How it would sound: words, with a pause after each turn. */
const CHARS_PER_S = 14;
export const samplePeaks: number[] = Array.from({ length: RECORDING_BARS }, (_, i) => {
  const second = (i * SAMPLE_SECONDS) / RECORDING_BARS;
  const [at, , text] = SAID.findLast(([from]) => from <= second)!;
  return second - at > text.length / CHARS_PER_S ? 0.02 : 0.3 + 0.7 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.61));
});

export const sampleMoments: Moment[] = [
  { at: '00:05', title: 'Navigation', line: 'Pricing sits next to Product, and the blog moves under Resources.' },
  { at: '00:42', title: 'Old addresses', line: 'Sam checks the redirects before the freeze.' },
  { at: '01:10', title: 'Yearly plan', line: 'Still to decide: it goes to the budget review.' },
];

const RATE = 4000;
const HEADER = 44;

/** A silent mono 8-bit WAV: small, and every browser plays it. */
export function silentWav(seconds: number): Blob {
  const size = seconds * RATE;
  const bytes = new Uint8Array(HEADER + size).fill(128, HEADER);
  const view = new DataView(bytes.buffer);
  const tag = (at: number, text: string) => { for (let i = 0; i < text.length; i++) bytes[at + i] = text.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, HEADER - 8 + size, true); tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  tag(36, 'data'); view.setUint32(40, size, true);
  return new Blob([bytes], { type: 'audio/wav' });
}
