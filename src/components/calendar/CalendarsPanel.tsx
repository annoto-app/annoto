import { useState, type ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { useCalendarSelector, useCalendarStoreApi } from '../../stores/CalendarContext';
import type { CalendarView } from '../../lib/calendar/client';
import type { CalendarStatus } from '../../lib/db/CalendarRepo';
import { ageText } from '../../lib/calendar/today';
import { TYPE_COLORS } from '../../lib/typeColor';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function statusText(s: CalendarStatus | undefined, now: Date): string {
  if (!s) return 'Not updated yet';
  const since = s.lastSuccessAt ? ageText(now.getTime() - Date.parse(s.lastSuccessAt)) : null;
  if (s.error) return `Couldn't update: ${s.error}${since ? ` · last good ${since} ago` : ''}`;
  return since ? `Updated ${since} ago` : 'Not updated yet';
}

function Swatches({ value, onChange }: { value: string; onChange(color: string): void }): ReactElement {
  return (
    <div className="calendars__swatches" role="group" aria-label="Colour">
      {TYPE_COLORS.map((c) => (
        <button key={c} type="button" className="calendars__swatch" aria-label={c} aria-pressed={c === value}
          style={{ background: `var(--type-${c}-solid)` }} onClick={() => onChange(c)} />
      ))}
    </div>
  );
}

/** One calendar: colour, name, host, status; Change link and Remove. */
function CalendarItem({ cal, status, now }: { cal: CalendarView; status: CalendarStatus | undefined; now: Date }): ReactElement {
  const store = useCalendarStoreApi();
  const [changing, setChanging] = useState(false);
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function saveLink() {
    setError(null);
    try {
      await store.getState().update(cal.id, { name: cal.name, color: cal.color, address: cal.address, url: link.trim() });
      setChanging(false);
      setLink('');
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <li className="calendars__item">
      <span className="calendars__dot" style={{ background: `var(--type-${cal.color}-solid)` }} aria-hidden="true" />
      <div className="calendars__about">
        <p className="calendars__name">{cal.name} <span className="calendars__host">{cal.host}</span></p>
        <p className={status?.error ? 'calendars__status calendars__status--error' : 'calendars__status'}>{statusText(status, now)}</p>
      </div>
      <div className="calendars__actions">
        <Button variant="ghost" size="sm" aria-expanded={changing} onClick={() => setChanging((c) => !c)}>Change link</Button>
        <Button variant="ghost" size="sm" onClick={() => void store.getState().remove(cal.id)}>Remove</Button>
      </div>
      {changing ? (
        <div className="calendars__change">
          <input className="calendars__input" type="url" aria-label={`New link for ${cal.name}`} placeholder="https://… or webcal://…" value={link} onChange={(e) => setLink(e.target.value)} />
          <Button variant="primary" size="sm" disabled={!link.trim()} onClick={() => void saveLink()}>Save link</Button>
          {error ? <p className="calendars__error" role="alert">{error}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

/** Add a calendar: check its link, then name, colour and address (spec 2026-10-19 §4.1). */
function AddCalendar({ onDone }: { onDone(): void }): ReactElement {
  const store = useCalendarStoreApi();
  const [link, setLink] = useState('');
  const [found, setFound] = useState<{ name: string | null; count: number } | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(() => store.getState().nextColor());
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setError(null);
    setFound(null);
    setBusy(true);
    try {
      const r = await store.getState().probe(link.trim());
      setFound(r);
      setName(r.name ?? '');
      setAddress(r.address ?? '');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await store.getState().add({ url: link.trim(), name: name.trim() || found?.name || 'Calendar', color, address: address.trim() || null });
      onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <div className="calendars__add">
      <label className="calendars__label" htmlFor="calendars-link">Calendar link</label>
      <div className="calendars__row">
        <input id="calendars-link" className="calendars__input" type="url" placeholder="https://… or webcal://…" value={link}
          onChange={(e) => { setLink(e.target.value); setFound(null); }} />
        <Button variant="secondary" size="sm" disabled={!link.trim() || busy} onClick={() => void check()}>Check</Button>
      </div>
      <ul className="calendars__help">
        <li><b>Google</b> — Settings → your calendar → Integrate calendar → Secret address in iCal format</li>
        <li><b>iCloud</b> — Share calendar → Public calendar → copy link</li>
        <li><b>Outlook</b> — Settings → Calendar → Shared calendars → Publish → ICS</li>
      </ul>
      {found ? (
        <div className="calendars__found">
          <p className="calendars__status">Found {found.count} {found.count === 1 ? 'event' : 'events'}</p>
          <label className="calendars__label" htmlFor="calendars-name">Name</label>
          <input id="calendars-name" className="calendars__input" value={name} onChange={(e) => setName(e.target.value)} />
          <Swatches value={color} onChange={setColor} />
          <label className="calendars__label" htmlFor="calendars-address">Your address on this calendar</label>
          <input id="calendars-address" className="calendars__input" type="email" placeholder="Hides the meetings you declined" value={address} onChange={(e) => setAddress(e.target.value)} />
          <div className="calendars__row">
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void save()}>Save</Button>
            <Button variant="ghost" size="sm" onClick={onDone}>Cancel</Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="calendars__error" role="alert">{error}</p> : null}
    </div>
  );
}

/**
 * Calendars (spec 2026-10-19 §4.1), as Settings' Calendars section: the person's ICS calendars, how
 * each last updated, and adding, re-linking or removing one. Links are typed here once and never shown.
 */
export function CalendarsSettings(): ReactElement {
  const store = useCalendarStoreApi();
  const calendars = useCalendarSelector((s) => s.calendars);
  const statuses = useCalendarSelector((s) => s.statuses);
  const [adding, setAdding] = useState(false);
  const now = new Date();

  return (
    <div className="calendars">
        <div className="calendars__head">
          <h2 className="settings__title">Calendars</h2>
          {calendars.length > 0 ? (
            <IconButton size="sm" label="Refresh calendars" onClick={() => void store.getState().refreshAll()}><RefreshCw /></IconButton>
          ) : null}
        </div>
        <p className="calendars__text">Annoto reads each calendar from its secret link every 15 minutes while it is open, and keeps a copy so your day shows offline. The links stay on this computer.</p>
        {calendars.length > 0 ? (
          <ul className="calendars__list">
            {calendars.map((c) => <CalendarItem key={c.id} cal={c} status={statuses[c.id]} now={now} />)}
          </ul>
        ) : null}
        {adding ? <AddCalendar onDone={() => setAdding(false)} /> : (
          <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>Add calendar</Button>
        )}
    </div>
  );
}
