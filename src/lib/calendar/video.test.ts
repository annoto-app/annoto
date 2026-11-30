import { describe, it, expect } from 'vitest';
import { videoLink } from './video';

const none = { conference: null, url: null, location: null, description: null };

describe('videoLink', () => {
  it("prefers Google's conference link over links in the description", () => {
    expect(videoLink({ ...none, conference: 'https://meet.google.com/abc-defg-hij', description: 'Or https://acme.zoom.us/j/123' })).toBe('https://meet.google.com/abc-defg-hij');
  });

  it('finds Zoom and Teams meeting links in the text', () => {
    expect(videoLink({ ...none, description: 'Join: https://acme.zoom.us/j/123?pwd=x.' })).toBe('https://acme.zoom.us/j/123?pwd=x');
    expect(videoLink({ ...none, location: 'https://teams.microsoft.com/l/meetup-join/abc' })).toBe('https://teams.microsoft.com/l/meetup-join/abc');
  });

  it('ignores http links and links to other sites', () => {
    expect(videoLink({ ...none, conference: 'http://meet.google.com/x' })).toBeNull();
    expect(videoLink({ ...none, description: 'https://example.com/j/1 and https://acme.zoom.us/webinar' })).toBeNull();
  });
});
