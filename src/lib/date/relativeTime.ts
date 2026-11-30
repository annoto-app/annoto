/**
 * Returns a human-readable relative time string for an ISO 8601 timestamp.
 *
 * @param iso  - ISO 8601 date string (e.g. from AnnotoObject.createdAt)
 * @param now  - Reference point for the calculation; defaults to Date.now()
 *              (inject for deterministic tests)
 */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const diffMs = now.getTime() - new Date(iso).getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  if (diffSec < 60) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay === 1) return 'Yesterday';
  return `${diffDay}d ago`;
}
