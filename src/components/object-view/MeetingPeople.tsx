import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { isPhone } from '../../hooks/usePhone';
import { X } from '../../lib/icons/ui';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { findPersonType } from '../../lib/calendar/meetingNotes';
import { attendeeKey, type Proposal } from '../../lib/calendar/meetingPeople';
import { objectLabel } from '../../lib/objectLabel';
import { IconButton } from '../ui/IconButton';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';

/** Past this many proposals, the rest wait behind "+N to confirm" (the 23-person standup). */
const SHOWN = 6;

const proposalId = (p: Proposal) => `${p.kind}:${attendeeKey(p.attendee)}:${p.kind === 'new' ? '' : p.personId}`;

/** A Meeting note's proposed people and the question for the one pressed (meeting people spec §4.3–4.4). */
export function PeopleProposals({ noteId, defId, proposals, persons }: { noteId: string; defId: string; proposals: Proposal[]; persons: AnnotoObject[] }) {
  const ws = useWorkspaceStoreApi();
  const rememberPerson = useCalendarSelector((s) => s.rememberPerson);
  const refuseProposal = useCalendarSelector((s) => s.refuseProposal);
  const leaveOut = useCalendarSelector((s) => s.leaveOut);
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  // An answer removes the chip that had focus: the next chip takes it, so the keyboard keeps its place.
  const answered = useRef(false);
  useEffect(() => {
    if (!answered.current) return;
    answered.current = false;
    wrapper.current?.querySelector<HTMLButtonElement>('button.people-proposal')?.focus();
  }, [proposals]);

  const titleOf = (id: string) => objectLabel(persons.find((p) => p.id === id)?.title ?? '');
  const labelOf = (p: Proposal) => (p.kind === 'new' ? p.attendee.name : titleOf(p.personId));
  const question = (p: Proposal) => (p.kind === 'new' ? `Add ${p.attendee.name} as a new person?` : `Is this ${titleOf(p.personId)}?`);

  /** Runs an answer; a failure shows like any other workspace error. */
  const run = (fn: () => Promise<void>) => {
    answered.current = true;
    setOpen(null);
    setPicking(false);
    setQuery('');
    void fn().catch((e: unknown) => ws.setState({ error: e instanceof Error ? e.message : String(e) }));
  };
  /** Adds to People what is there now plus `add`: the value read at click time, never a stale one. */
  const link = async (add: string[]) => {
    const now = ws.getState().objects.find((o) => o.id === noteId)?.properties?.[defId];
    const current = Array.isArray(now) ? now.filter((x): x is string => typeof x === 'string') : [];
    await ws.getState().setPropertyValue(noteId, defId, [...new Set([...current, ...add])]);
  };
  const confirm = (p: Proposal, personId: string) => run(async () => {
    await link([personId]);
    await rememberPerson(attendeeKey(p.attendee), personId);
  });
  const yes = (p: Proposal) => {
    if (p.kind !== 'new') return confirm(p, p.personId);
    run(async () => {
      const state = ws.getState();
      const typeId = findPersonType(state.objectTypes)?.id ?? (await state.createType({ name: 'Person' }));
      const id = await ws.getState().createObjectTitled(p.attendee.name, typeId);
      await link([id]);
      await rememberPerson(attendeeKey(p.attendee), id);
    });
  };

  const known = proposals.filter((p): p is Extract<Proposal, { kind: 'known' }> => p.kind === 'known');
  // Known people first, next to "Add all"; then the questions.
  const ordered = [...known, ...proposals.filter((p) => p.kind !== 'known')];
  const shown = all ? ordered : ordered.slice(0, SHOWN);
  const current = proposals.find((p) => proposalId(p) === open) ?? null;
  const matches = query.trim() ? persons.filter((o) => o.title.toLowerCase().includes(query.trim().toLowerCase())) : [];
  /** Escape anywhere in the field closes the choice and gives focus back to the chip that opened it. */
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return;
    const chip = [...(wrapper.current?.querySelectorAll<HTMLButtonElement>('[data-proposal]') ?? [])].find((b) => b.dataset.proposal === open);
    setOpen(null);
    setPicking(false);
    chip?.focus();
  };

  return (
    <div className="people-proposals" ref={wrapper} onKeyDown={closeOnEscape}>
      <div className="chips">
        {shown.map((p) => p.kind === 'known' ? (
          <span key={proposalId(p)} className="object-ref-chip">
            <button type="button" className="people-proposal people-proposal--known" onClick={() => confirm(p, p.personId)}>{`+ ${labelOf(p)}`}</button>
            <IconButton label={`Not in this meeting: ${labelOf(p)}`} size="sm" onClick={() => run(() => leaveOut(noteId, attendeeKey(p.attendee)))}><X size={16} /></IconButton>
          </span>
        ) : (
          <button key={proposalId(p)} type="button" className="people-proposal" data-proposal={proposalId(p)} aria-expanded={open === proposalId(p)}
            onClick={() => { setOpen(open === proposalId(p) ? null : proposalId(p)); setPicking(false); }}>
            {`${labelOf(p)} ?`}
          </button>
        ))}
        {known.length >= 2 ? (
          <button type="button" className="people-proposal people-proposal--known" onClick={() => run(async () => {
            await link(known.map((p) => p.personId));
            for (const p of known) await rememberPerson(attendeeKey(p.attendee), p.personId);
          })}>{`Add all ${known.length}`}</button>
        ) : null}
        {!all && proposals.length > SHOWN ? (
          <button type="button" className="people-proposal" onClick={() => setAll(true)}>{`+${proposals.length - SHOWN} to confirm`}</button>
        ) : null}
      </div>
      {current ? (
        <div className="people-ask" role="group" aria-label={question(current)}>
          <span className="people-ask__q">{question(current)}</span>
          <Button variant="secondary" size="sm" onClick={() => yes(current)}>Yes</Button>
          <Button variant="secondary" size="sm" onClick={() => run(() => refuseProposal(attendeeKey(current.attendee), current.kind === 'new' ? null : current.personId))}>No</Button>
          <Button variant="secondary" size="sm" onClick={() => setPicking(true)}>Someone else…</Button>
          {picking ? (
            <div className="object-picker">
              <Input role="combobox" aria-label={`Someone else for ${current.attendee.name}`} aria-expanded={matches.length > 0}
                value={query} placeholder="Search people…" autoFocus={!isPhone()} onChange={(e) => setQuery(e.target.value)} />
              {matches.length > 0 ? (
                <ul role="listbox" className="object-picker-results">
                  {matches.map((o) => (
                    <li key={o.id} role="option" aria-selected={false}>
                      <button type="button" onClick={() => confirm(current, o.id)}>{objectLabel(o.title)}</button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
