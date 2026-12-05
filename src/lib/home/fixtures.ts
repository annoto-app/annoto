import type { AnnotoObject, ObjectType, PropertyDef } from '../../types/domain';
import type { FeedData, FeedItem } from '../feed/types';
import type { TaskItem } from '../tasks/types';

/** Test fixtures for the Home selectors. */
export const TODAY = '2026-10-19';
export const NOW = new Date('2026-10-19T10:00:00.000Z');

export function type(id: string, name: string, properties: PropertyDef[] = []): ObjectType {
  return { id, name, icon: null, color: null, isBuiltin: false, properties, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
}

export function obj(id: string, typeId: string, title: string, properties: Record<string, unknown> = {}, updatedAt = '2026-09-01T00:00:00.000Z'): AnnotoObject {
  return { id, typeId, title, properties, inbox: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt };
}

export function task(taskId: string, objectId: string, date: string | null, extra: Partial<TaskItem> = {}): TaskItem {
  return { taskId, objectId, text: `todo ${taskId}`, state: 'open', date, kind: 'todo', sourceTitle: '', sourceTypeId: '', ...extra };
}

export function feed(id: string, data: FeedData, extra: Partial<FeedItem> = {}): FeedItem {
  return {
    id, source: data.kind === 'ask' ? 'slack' : 'clickup', externalId: id, title: `title ${id}`, who: null, where: null, url: null,
    urgency: 'today', rank: 0, occurredAt: '2026-10-19T08:00:00.000Z', lastActivityAt: '2026-10-19T08:00:00.000Z', due: null,
    status: 'open', convertedRef: null, closedAt: null, snoozedUntil: null, updatedAt: '2026-10-19T09:00:00.000Z', data, ...extra,
  };
}

export const askData = (extra: Partial<Extract<FeedData, { kind: 'ask' }>> = {}): FeedData => ({ kind: 'ask', whoOrg: null, related: [], askedAt: null, excerpt: null, projectId: null, projectName: null, noteId: null, ...extra });
export const taskData = (extra: Partial<Extract<FeedData, { kind: 'task' }>> = {}): FeedData => ({ kind: 'task', key: null, status: null, reason: null, projectId: null, projectName: null, ...extra });
export const projectData = (extra: Partial<Extract<FeedData, { kind: 'project' }>> = {}): FeedData => ({ kind: 'project', openCount: 0, overdueCount: 0, nextDue: null, topTasks: [], ...extra });
