// What the version history says about a version besides when it was saved.
import type { VersionReason } from '../db/VersionRepo';

export const REASONS: Record<VersionReason, string | null> = {
  edit: null,
  merge: 'Before a sync merge',
  import: 'Before an import',
  restore: 'Before a restore',
  ai: 'Before your AI changed it',
};

/** Who saved a version: this device, or another one by the start of its id (as the sync banners say it). */
export function deviceLabel(device: string, own: string | null): string {
  return device === '' || device === own ? 'This device' : `Another device (${device.slice(0, 6)})`;
}
