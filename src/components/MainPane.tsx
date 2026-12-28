import { useNav } from '../stores/NavContext';
import { useWorkspaceSelector } from '../stores/WorkspaceContext';
import { ObjectView } from './object-view/ObjectView';
import { CalendarView } from './calendar/CalendarView';
import { DayView } from './day/DayView';
import { WeekReviewView } from './review/WeekReviewView';
import { TagView } from './tag/TagView';
import { CollectionRoute } from './collection/CollectionRoute';
import { InboxView } from './inbox/InboxView';
import { TrashView } from './trash/TrashView';
import { HomeView } from './home/HomeView';
import { BrowseView } from './phone/BrowseView';
import { SettingsView } from './settings/SettingsView';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function MainPane({ onOpenSearch, onNewObject }: { onOpenSearch?: () => void; onNewObject?: () => void }) {
  const { currentTarget } = useNav();
  const objects = useWorkspaceSelector((s) => s.objects);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);

  // ONE canonical surface for daily notes: the day view. Every entry path that
  // lands on the note as a plain object — calendar event chip, search palette,
  // wikilink, backlink, Linked pill, restored tab — re-routes here instead of
  // the generic ObjectView. Guarded by the ISO title so an oddly renamed daily
  // note falls through to ObjectView rather than becoming a garbage date.
  if (currentTarget.kind === 'object') {
    const obj = objects.find((o) => o.id === currentTarget.objectId);
    if (obj && obj.typeId === dailyNoteTypeId && ISO_DAY.test(obj.title)) {
      return <DayView target={{ kind: 'day', date: obj.title }} />;
    }
  }

  switch (currentTarget.kind) {
    case 'home': return <HomeView />;
    // Inbox is a dedicated triage surface, NOT the generic query view (spec §3.6.1) —
    // the seeded `inbox` collection_def stays as the system query underneath.
    case 'inbox': return <InboxView />;
    case 'trash': return <TrashView />;
    case 'browse': return <BrowseView onOpenSearch={onOpenSearch} onNewObject={onNewObject} />;
    case 'tasks': return <CollectionRoute defId="tasks" />;
    case 'calendar': return <CalendarView />;
    case 'settings': return <SettingsView target={currentTarget} />;
    case 'day': return <DayView target={currentTarget} />;
    case 'week': return <WeekReviewView target={currentTarget} />;
    case 'tag': return <TagView target={currentTarget} />;
    case 'collection': return <CollectionRoute defId={currentTarget.collectionId} />;
    case 'object': return <ObjectView target={currentTarget} />;
    default: { const _exhaustive: never = currentTarget; void _exhaustive; return null; }
  }
}
