import { useMemo, useState, useEffect, type CSSProperties } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useLayout, useNav } from '../../stores/NavContext';
import { useViewData, type ObjectViewData } from '../../stores/useViewData';
import { ObjectViewDataProvider } from '../../stores/ViewDataContext';
import { TitleField } from './TitleField';
import { DocEditor } from '../doc-editor/DocEditor';
import { ConflictBanner } from '../sync/ConflictBanner';
import { createTypeOptions } from '../doc-editor/WikiLinkSuggestion';
import { LinkedReferences } from './LinkedReferences';
import { UnlinkedMentions } from './UnlinkedMentions';
import { RelatedNotes } from './RelatedNotes';
import { ContextualQuerySections } from './ContextualQuerySections';
import { PropertyPanel } from './PropertyPanel';
import { ConvertTypeDialog } from './ConvertTypeDialog';
import { TypePicker } from '../sidebar/TypePicker';
import { DayStrip } from '../day/DayStrip';
import { DailyTasks } from '../day/DailyTasks';
import { TagBar } from './TagBar';
import { useTagRows } from '../tag/useTagRows';
import { Tabs } from '../ui/Tabs';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ObjectActions } from './ObjectActions';
import { ViewShell } from '../shell/ViewShell';
import { TriCheckbox } from '../ui/TriCheckbox';
import { useIsWebBuild } from '../../stores/syncController';
import { useExportObject } from '../export/useExportObject';
import { CalendarDays, Link2, List, Plus } from '../../lib/icons/ui';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { formatDayLong } from '../../lib/date/day';
import { asTaskState, nextTaskState } from '../../lib/tasks/types';
import { resolveTaskDef, taskStateFromLabel, nextLabelChoice } from '../../lib/tasks/statusLabel';
import { objectLabel, pluralLabel } from '../../lib/objectLabel';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { findMeetingType, meetingOfNote } from '../../lib/calendar/meetingNotes';
import { RecordingStrip } from '../meeting/RecordingStrip';
import { MeetingGrid } from '../meeting/MeetingRail';
import { lastRecording, type MeetingRecordingAttrs } from '../../lib/editor/MeetingRecordingNode';
import type { ProseMirrorJSON } from '../../types/domain';

interface ObjectViewProps {
  target: { kind: 'object'; objectId: string };
}

export function ObjectView({ target }: ObjectViewProps) {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const renameObject = useWorkspaceSelector((s) => s.renameObject);
  const error = useWorkspaceSelector((s) => s.error);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const saveDoc = useWorkspaceSelector((s) => s.saveDoc);
  const searchObjects = useWorkspaceSelector((s) => s.searchObjects);
  const createObjectTitled = useWorkspaceSelector((s) => s.createObjectTitled);
  const addTag = useWorkspaceSelector((s) => s.addTag);
  const suggestTags = useTagRows(target.objectId);
  const pageTypeId = useWorkspaceSelector((s) => s.pageTypeId);
  const { openTarget } = useNav();
  const { openInNewTab } = useLayout();
  const saveAsTemplate = useWorkspaceSelector((s) => s.saveAsTemplate);
  const promoteTodo = useWorkspaceSelector((s) => s.promoteTodo);
  const setPropertyValue = useWorkspaceSelector((s) => s.setPropertyValue);
  const [converting, setConverting] = useState(false);
  const exportObject = useExportObject();
  // The web build can't write files to a chosen place: Export is the desktop app's.
  const canExport = !useIsWebBuild();
  const [tab, setTab] = useState('content');
  const [promoteTaskId, setPromoteTaskId] = useState<string | null>(null);
  /** The last recording block as edited since the doc loaded: its summary lands while the note is open. */
  const [edited, setEdited] = useState<{ key: string; recording: MeetingRecordingAttrs | null } | null>(null);
  // A Meeting note can record its meeting (meeting recording spec §4.1); its end drives the auto-stop.
  const calendarDays = useCalendarSelector((s) => s.days);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);

  // Types offered by the `[[` / `@` create rows — Page first, Daily Note dropped.
  const createTypes = useMemo(
    () => createTypeOptions(objectTypes, pageTypeId, dailyNoteTypeId),
    [objectTypes, pageTypeId, dailyNoteTypeId],
  );


  // Listen for the 'annoto:promote-todo' CustomEvent emitted by the slash item.
  // The effect is mounted only when ObjectView is in the tree (MainPane shows
  // at most one of ObjectView/DayView at a time).
  useEffect(() => {
    function handler(e: Event) {
      const taskId = (e as CustomEvent<{ taskId: string }>).detail?.taskId;
      if (taskId) setPromoteTaskId(taskId);
    }
    document.addEventListener('annoto:promote-todo', handler);
    return () => document.removeEventListener('annoto:promote-todo', handler);
  }, []);

  const rawData = useViewData(target);
  // target.kind is always 'object' here (narrowed by props type), so this guard
  // is an unreachable TS narrowing helper rather than a real early-return path.
  if (rawData.kind !== 'object') return null;
  const data: ObjectViewData = rawData;

  const active = objects.find((o) => o.id === target.objectId) ?? null;
  const banner = error ? <p role="alert" className="error-banner">{error}</p> : null;

  const isMeeting = !!active && active.typeId === findMeetingType(objectTypes)?.id;
  const docKey = `${target.objectId}:${data.docVersion}`;
  // ProseMirror keeps an unchanged node's attrs object, so typing elsewhere re-renders nothing.
  const noteRecording = (doc: ProseMirrorJSON) => setEdited((prev) => {
    const recording = lastRecording(doc);
    return prev?.key === docKey && prev.recording === recording ? prev : { key: docKey, recording };
  });
  const recording = edited?.key === docKey ? edited.recording : isMeeting && data.doc ? lastRecording(data.doc) : null;

  const editor = active && data.doc ? (
    <DocEditor
      findable
      key={docKey}
      objectId={active.id}
      doc={data.doc}
      onChange={(id, doc, base) => { void saveDoc(id, doc, base); if (isMeeting) noteRecording(doc); }}
      onSearchObjects={(q) => searchObjects(q)}
      onCreateObject={(t, typeId) => createObjectTitled(t, typeId)}
                createTypes={createTypes}
                objectTypes={objectTypes}
                templates={objectTypes.find((t) => t.id === active.typeId)?.templates?.templates}
                templateContext={{ title: active.title, date: active.typeId === dailyNoteTypeId ? active.title : undefined }}
      outline
      onSuggestTags={suggestTags}
      onTag={(name) => void addTag(active.id, name)}
    />
  ) : null;

  if (!active) {
    return (
      <ViewShell label="Object" doc className="app-view--read">
        {banner}
        <p>Select or create an object.</p>
      </ViewShell>
    );
  }

  const isDaily = active.typeId === dailyNoteTypeId;
  const type = objectTypes.find((t) => t.id === active.typeId) ?? null;
  const tc = asTypeColor(type?.color);
  const crumb = isDaily ? (
    <span className="app-crumb-tag" style={{ '--_s': 'var(--type-red-solid)', '--_b': 'var(--type-red-soft)' } as CSSProperties}>
      <CalendarDays /> Daily
    </span>
  ) : (
    <button
      type="button"
      className="app-crumb-tag app-crumb-tag--link"
      data-tooltip={type ? `All ${pluralLabel(type.name).toLowerCase()}` : undefined}
      disabled={!type}
      onClick={() => type && openTarget({ kind: 'type', typeId: type.id })}
      style={tc ? ({ '--_s': `var(--type-${tc}-solid)`, '--_b': `var(--type-${tc}-soft)` } as CSSProperties) : undefined}
    >
      {resolveTypeIcon(type?.icon)} {type?.name ?? 'Object'}
    </button>
  );
  const actions = isDaily ? undefined : (
    <ObjectActions
      object={active}
      onConvert={() => setConverting(true)}
      // Opens beside the note, on the new template, to name it and set its title.
      onSaveAsTemplate={() => void saveAsTemplate(active.id).then((templateId) => {
        if (templateId) openInNewTab({ kind: 'settings', section: 'types', typeId: active.typeId, templateId });
      })}
      onExport={canExport ? () => void exportObject(active.id) : undefined}
    />
  );

  if (isDaily) {
    const dailyActions = <DayStrip date={active.title} onSelectDay={(iso) => openTarget({ kind: 'day', date: iso })} />;
    return (
      <ObjectViewDataProvider value={data}>
        <ViewShell label="Object" crumb={crumb} title={formatDayLong(active.title)} actions={dailyActions} doc className="app-view--read">
          {banner}
          <ConflictBanner objectId={active.id} />
          {editor}
          <div className="app-divider" />
          <TagBar />
          <PropertyPanel object={active} />
          <DailyTasks dayIso={active.title} dailyObjectId={active.id} />
          <LinkedReferences />
          <ContextualQuerySections />
          {promoteTaskId && (
            <TypePicker
              types={objectTypes.filter((t) => t.id !== dailyNoteTypeId)}
              onPick={(typeId) => {
                void promoteTodo(promoteTaskId!, typeId);
                setPromoteTaskId(null);
              }}
              onClose={() => setPromoteTaskId(null)}
            />
          )}
        </ViewShell>
      </ObjectViewDataProvider>
    );
  }

  const propCount = type?.properties.length ?? 0;
  const openTypeSettings = () => openTarget({ kind: 'settings', section: 'types' });
  const tabs = [
    { id: 'content', label: 'Content' },
    { id: 'props', label: 'Properties', count: propCount || undefined },
    { id: 'links', label: 'Backlinks', count: data.backlinks.length || undefined },
  ];

  // Winning task-state def (checkbox first, else status label) — issue #81.
  const resolved = type ? resolveTaskDef(type.properties) : null;
  const checkboxDef = resolved?.kind === 'checkbox' ? resolved.def : null;
  const statusDef = resolved?.kind === 'status' ? resolved.def : null;
  const stateDefId = (checkboxDef ?? statusDef)?.id ?? '';
  const rawState = active.properties?.[stateDefId];
  const taskState = checkboxDef
    ? asTaskState(rawState as string | null, false)
    : statusDef ? taskStateFromLabel(rawState) : null;
  const cycleTitleState = () => {
    if (taskState === null) return;
    if (checkboxDef) {
      void setPropertyValue(active.id, checkboxDef.id, nextTaskState(taskState));
    } else if (statusDef) {
      const choice = nextLabelChoice(statusDef, taskState);
      if (choice !== null) void setPropertyValue(active.id, statusDef.id, choice);
    }
  };

  const content = (
    <>
      {isMeeting ? (
        <RecordingStrip
          noteId={active.id}
          noteTitle={objectLabel(active.title)}
          endsAt={meetingOfNote(active.id, objects, objectTypes, noteLinks, calendarDays)?.occ.end ?? null}
        />
      ) : null}
      <TagBar />
      <PropertyPanel object={active} />
      {editor}
      <LinkedReferences />
      <UnlinkedMentions key={active.id} objectId={active.id} title={active.title} />
      <RelatedNotes key={`related:${active.id}`} objectId={active.id} />
      <ContextualQuerySections />
    </>
  );

  return (
    <ObjectViewDataProvider value={data}>
      <ViewShell label="Object" crumb={crumb} title={objectLabel(active.title)} actions={actions} doc className="app-view--read">
        {banner}
        <ConflictBanner objectId={active.id} />
        <div className="object-header app-title">
          {taskState !== null ? (
            <div className="app-task-head" data-done={String(taskState === 'done')}>
              <TriCheckbox state={taskState} onCycle={cycleTitleState} ariaLabel={objectLabel(active.title)} />
              <TitleField objectId={active.id} value={active.title} onCommit={(v) => renameObject(target.objectId, v)} />
            </div>
          ) : (
            <TitleField objectId={active.id} value={active.title} onCommit={(v) => renameObject(target.objectId, v)} />
          )}
        </div>
        <div className="app-tabs-wrap">
          <Tabs variant="segmented" tabs={tabs} value={tab} onChange={setTab} />
        </div>
        {tab === 'content' && (isMeeting ? <MeetingGrid note={active} recording={recording}>{content}</MeetingGrid> : content)}
        {tab === 'props' && (
          <>
            <PropertyPanel object={active} />
            {propCount === 0 ? (
              <EmptyState icon={<List />} title="No properties yet"
                hint={type ? `Properties belong to the type, so every ${type.name} shares them.` : undefined}
                action={<Button variant="secondary" size="sm" leadingIcon={<Plus size={14} />} onClick={openTypeSettings}>Add property</Button>} />
            ) : (
              <button type="button" className="app-add-prop" onClick={openTypeSettings}>
                <Plus size={14} aria-hidden="true" /> Add property
              </button>
            )}
          </>
        )}
        {tab === 'links' && (
          <>
            <LinkedReferences empty={<EmptyState icon={<Link2 />} title="No backlinks yet" hint="Type [[ in another note and pick this one: the link shows here." />} />
            <UnlinkedMentions key={active.id} objectId={active.id} title={active.title} />
          </>
        )}
        {converting && <ConvertTypeDialog object={active} onClose={() => setConverting(false)} />}
        {promoteTaskId && (
          <TypePicker
            types={objectTypes.filter((t) => t.id !== dailyNoteTypeId)}
            onPick={(typeId) => {
              void promoteTodo(promoteTaskId!, typeId);
              setPromoteTaskId(null);
            }}
            onClose={() => setPromoteTaskId(null)}
          />
        )}
      </ViewShell>
    </ObjectViewDataProvider>
  );
}
