/**
 * What the Home needs beyond the stores' objects: when each document was last edited
 * (body edits don't touch `objects.updated_at`) and which objects link to which.
 */
export interface Activity {
  docUpdatedAt: Record<string, string>;
  links: { sourceObjectId: string; targetObjectId: string }[];
}
