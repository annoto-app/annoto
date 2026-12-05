import { useRef, useState, type ReactElement } from 'react';
import { Box } from '../../lib/icons/ui';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { findProjectType, type ProjectGroup, type ProjectRow } from '../../lib/home/projects';
import { createProjectFromClickUp } from '../../lib/home/createProject';
import { addStarterTypes } from '../../lib/onboarding/onboarding';
import { useCreateObject } from '../search/useCreateObject';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ClickUpProjectSheet } from './ClickUpProjectSheet';

const PROJECT_CAP = 8;
const GROUPS: [ProjectGroup, string][] = [['work', 'Work'], ['personal', 'Personal'], ['unsorted', 'Unsorted']];

interface Props {
  rows: ProjectRow[];
  openExternal(url: string): void;
}

function Project({ row, canTrack, openExternal }: { row: ProjectRow; canTrack: boolean; openExternal(url: string): void }): ReactElement {
  const ws = useWorkspaceStoreApi();
  const { openTarget } = useNav();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const expandable = row.objectId === null && row.clickup !== null;
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <li onKeyDown={(e) => { if (open && e.key === 'Escape') close(); }}>
      <button
        ref={trigger}
        type="button"
        className="home-row home-project"
        data-home-row=""
        aria-expanded={expandable ? open : undefined}
        onClick={() => (row.objectId ? openTarget({ kind: 'object', objectId: row.objectId }) : setOpen((o) => !o))}
      >
        <Box size={15} className="home-project__icon" aria-hidden="true" />
        <span className="home-trunc">
          <span className="home-project__name">{row.name}</span>{' '}
          {row.next ? (
            <span className="home-next">
              next: {row.next.key ? <><span className="home-key">{row.next.key}</span>{' '}</> : null}{row.next.text}{row.next.note ? ` · ${row.next.note}` : ''}
            </span>
          ) : row.detail ? <span className="home-next">{row.detail}</span> : null}
          {row.waiting.length > 0 ? <span className="home-next"> · {row.waiting.length} waiting</span> : null}
        </span>
        {row.chip ? <span className={row.chip.late ? 'home-chip home-chip--late' : 'home-chip'}>{row.chip.text}</span> : <span />}
        <span className="home-chev" aria-hidden="true">{expandable ? (open ? '▾' : '▸') : ''}</span>
      </button>
      {open && row.clickup ? (
        <ClickUpProjectSheet
          project={row.clickup}
          waiting={row.waiting}
          openExternal={openExternal}
          onTrack={canTrack ? async () => {
            const id = await createProjectFromClickUp(ws, row.clickup!.title, row.clickup!.externalId);
            openTarget({ kind: 'object', objectId: id });
          } : null}
        />
      ) : null}
    </li>
  );
}

/**
 * Nothing in motion, said for what is true: no Project type yet (one click adds it, with the
 * Area label that groups Work and Personal), no project yet, or none moved lately.
 */
function Empty(): ReactElement {
  const ws = useWorkspaceStoreApi();
  const { create } = useCreateObject();
  const projectTypeId = useWorkspaceSelector((s) => findProjectType(s.objectTypes)?.id ?? null);
  const hasProjects = useWorkspaceSelector((s) => projectTypeId !== null && s.objects.some((o) => o.typeId === projectTypeId));
  const line = useRef<HTMLDivElement>(null);
  const addType = async () => {
    const fromKeyboard = line.current?.contains(document.activeElement) ?? false;
    await addStarterTypes(ws, ['project']);
    // The link is replaced by "New project": from the keyboard, focus moves on to it.
    if (fromKeyboard) requestAnimationFrame(() => line.current?.querySelector('button')?.focus());
  };
  if (!projectTypeId) {
    return (
      <EmptyState ref={line} icon={<Box />} title="No Project type yet" hint="Add one to see the projects you are working on."
        action={<Button variant="secondary" size="sm" onClick={() => void addType()}>Add a Project type</Button>} />
    );
  }
  if (!hasProjects) {
    return (
      <EmptyState ref={line} icon={<Box />} title="No projects yet"
        action={<Button variant="secondary" size="sm" onClick={() => void create(projectTypeId, '', 'replace')}>New project</Button>} />
    );
  }
  return <EmptyState icon={<Box />} title="No project moved in the last 14 days" />;
}

/** "Projects in motion" (LifeOS spec §4.4, compact): one line each — name, what's next, one number. */
export function ProjectsSection({ rows, openExternal }: Props): ReactElement {
  const canTrack = useWorkspaceSelector((s) => findProjectType(s.objectTypes) !== null);
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? rows : rows.slice(0, PROJECT_CAP);
  const groups = GROUPS
    .map(([group, label]) => [group, label, shown.filter((r) => r.group === group)] as const)
    .filter(([, , inGroup]) => inGroup.length > 0);
  return (
    <section className="home-sec" aria-labelledby="home-projects">
      <div className="home-sec__h">
        <h2 id="home-projects" className="home-sec__title">Projects in motion{rows.length > 0 ? <span className="home-sec__count">{rows.length}</span> : null}</h2>
      </div>
      {rows.length === 0 ? <Empty /> : null}
      {groups.map(([group, label, inGroup]) => (
        <div key={group} className="home-pgroup">
          {/* one group alone needs no heading: 'Unsorted' over every row says nothing */}
          {groups.length > 1 ? <p className="home-pgroup__label">{label}</p> : null}
          <ul className="home-list">
            {inGroup.map((row) => <Project key={row.key} row={row} canTrack={canTrack} openExternal={openExternal} />)}
          </ul>
        </div>
      ))}
      {!expanded && rows.length > PROJECT_CAP ? (
        <button type="button" className="home-more" onClick={() => setExpanded(true)}>+{rows.length - PROJECT_CAP} more</button>
      ) : null}
    </section>
  );
}
