const URL_RE = /https?:\/\/[^\s<>"'()]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

/** An https link to a known meeting host (spec 2026-10-19 §4.4). */
function isMeeting(u: URL): boolean {
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  const on = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  if (host === 'meet.google.com' || host === 'app.gather.town') return true;
  if (on('zoom.us')) return path.startsWith('/j/') || path.startsWith('/my/');
  if (host === 'teams.microsoft.com' || host === 'teams.live.com') return path.startsWith('/l/meetup-join/') || path.startsWith('/meet/');
  return on('webex.com') || on('whereby.com');
}

/** The meeting's video link: Google's conference first, then the URL, location and description. */
export function videoLink(fields: { conference: string | null; url: string | null; location: string | null; description: string | null }): string | null {
  for (const text of [fields.conference, fields.url, fields.location, fields.description]) {
    for (const raw of text?.match(URL_RE) ?? []) {
      const candidate = raw.replace(TRAILING_PUNCTUATION, '');
      try {
        if (new URL(candidate).protocol === 'https:' && isMeeting(new URL(candidate))) return candidate;
      } catch {
        // Not a link after all: keep looking.
      }
    }
  }
  return null;
}
