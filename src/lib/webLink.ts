/** Whether `text` is one web address and nothing else. */
export function isWebLink(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text);
}

/** A web address to read: its site without `www.`, and what comes after it; null when it is no address. */
export function linkParts(text: string): { site: string; rest: string } | null {
  const url = isWebLink(text) && URL.canParse(text) ? new URL(text) : null;
  if (!url) return null;
  const rest = (url.pathname + url.search + url.hash).replace(/\/$/, '');
  try {
    return { site: url.host.replace(/^www\./, ''), rest: decodeURI(rest) };
  } catch {
    return { site: url.host.replace(/^www\./, ''), rest }; // a stray % in it
  }
}
