export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Same id on every device, so two devices creating one day's note converge on one row. */
export function dailyObjectId(dateIso: string): string {
  return `daily-${dateIso}`;
}
