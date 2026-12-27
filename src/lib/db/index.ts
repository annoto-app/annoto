import type { SqlClient } from './SqlClient';
import { createObjectTypeRepo, type ObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo, type ObjectRepo } from './ObjectRepo';
import { createBlockRepo, type BlockRepo } from './BlockRepo';
import { createLinkRepo, type LinkRepo } from './LinkRepo';
import { createRelationRepo, type RelationRepo } from './RelationRepo';
import { createTagRepo, type TagRepo } from './TagRepo';
import { createSearchRepo, type SearchRepo } from './SearchRepo';
import { createObjectDocRepo, type ObjectDocRepo } from './ObjectDocRepo';
import { createCollectionDefRepo, type CollectionDefRepo } from './CollectionDefRepo';
import { createHabitRepo, type HabitRepo } from './HabitRepo';
import { createAttachmentRepo, type AttachmentRepo } from './AttachmentRepo';
import { createFeedRepo, type FeedRepo } from './FeedRepo';
import { createCalendarRepo, type CalendarRepo } from './CalendarRepo';
import { createConflictRepo, type ConflictRepo } from './ConflictRepo';
import { createTrashRepo, type TrashRepo } from './TrashRepo';
import { createVersionRepo, type VersionRepo } from './VersionRepo';
import { createAiChangeRepo, type AiChangeRepo } from './AiChangeRepo';
import { createMeaningRepo, type MeaningRepo } from './MeaningRepo';
import { createMentionIgnoreRepo, type MentionIgnoreRepo } from './MentionIgnoreRepo';

export interface Repos {
  objectTypes: ObjectTypeRepo;
  objects: ObjectRepo;
  blocks: BlockRepo;
  links: LinkRepo;
  relations: RelationRepo;
  tags: TagRepo;
  search: SearchRepo;
  objectDocs: ObjectDocRepo;
  collectionDefs: CollectionDefRepo;
  habits: HabitRepo;
  attachments: AttachmentRepo;
  feed: FeedRepo;
  calendar: CalendarRepo;
  conflicts: ConflictRepo;
  trash: TrashRepo;
  versions: VersionRepo;
  aiChanges: AiChangeRepo;
  mentionIgnores: MentionIgnoreRepo;
  meaning: MeaningRepo;
}

export function createRepos(db: SqlClient): Repos {
  return {
    objectTypes: createObjectTypeRepo(db),
    objects: createObjectRepo(db),
    blocks: createBlockRepo(db),
    links: createLinkRepo(db),
    relations: createRelationRepo(db),
    tags: createTagRepo(db),
    search: createSearchRepo(db),
    objectDocs: createObjectDocRepo(db),
    collectionDefs: createCollectionDefRepo(db),
    habits: createHabitRepo(db),
    attachments: createAttachmentRepo(db),
    feed: createFeedRepo(db),
    calendar: createCalendarRepo(db),
    conflicts: createConflictRepo(db),
    trash: createTrashRepo(db),
    versions: createVersionRepo(db),
    aiChanges: createAiChangeRepo(db),
    mentionIgnores: createMentionIgnoreRepo(db),
    meaning: createMeaningRepo(db),
  };
}
