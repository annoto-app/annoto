import { useMemo } from 'react';
import { findMeetingType, findPersonType } from '../../lib/calendar/meetingNotes';
import { topicIndex, type TopicIndex } from '../../lib/tasks/topics';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';

/** The names to-dos are grouped by (lib/tasks/topics). */
export function useTopics(): TopicIndex {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId) ?? null;
  return useMemo(() => topicIndex({
    objects, objectTypes, dailyTypeId,
    meetingTypeId: findMeetingType(objectTypes)?.id ?? null, personTypeId: findPersonType(objectTypes)?.id ?? null,
  }), [objects, objectTypes, dailyTypeId]);
}
