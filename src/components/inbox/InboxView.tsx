import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Plus, Check } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { useIsPhone } from '../../hooks/usePhone';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { AnnotoObject } from '../../types/domain';
import { comboOf, keysFor } from '../../lib/keymap/keymap';
import { shortcutLabel } from '../settings/keys';
import { undoKeyHint } from '../toast/toastStore';
import { Kbd } from '../ui/Kbd';
import { EmptyState } from '../ui/EmptyState';
import { useInboxDrop } from './useInboxDrop';
import { useInboxFiling } from './useInboxFiling';
import { FilingPicker, type PickerMode, type PickerOption } from './FilingPicker';
import { InboxRow } from './InboxRow';
import { ListMotion } from '../ui/ListMotion';
import { Rolling } from '../ui/Rolling';

interface PickerState { mode: PickerMode; itemId: string }

// ── InboxView ─────────────────────────────────────────────────────────────────
export function InboxView(): React.ReactElement {
  const phone = useIsPhone();
  // Store slices
  const inboxObjects = useWorkspaceSelector((s) => s.inboxObjects);
  const captureToInbox = useWorkspaceSelector((s) => s.captureToInbox);
  const inboxArchive = useWorkspaceSelector((s) => s.inboxArchive);
  const inboxAssignType = useWorkspaceSelector((s) => s.inboxAssignType);
  const inboxLinkTo = useWorkspaceSelector((s) => s.inboxLinkTo);

  // Local UI state
  const [focus, setFocus] = useState(0);
  const [picker, setPicker] = useState<PickerState | null>(null);
  // The last capture was filed while watching: inbox zero gets its moment.
  const [cleared, setCleared] = useState(false);
  const [captureValue, setCaptureValue] = useState('');

  const { over, drop } = useInboxDrop();
  const { leaving, file, undoLast } = useInboxFiling();
  const capRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // The row the focus goes to once the list shows it.
  const toRow = useRef<string | null>(null);

  const shown = leaving.size ? inboxObjects.filter((o) => !leaving.has(o.id)) : inboxObjects;
  const open = picker && shown.some((o) => o.id === picker.itemId) ? picker : null;
  const focused = open ? shown.findIndex((o) => o.id === open.itemId) : focus;

  // Focus clamp helper
  const clamp = useCallback(
    (i: number, len: number = shown.length) => Math.max(0, Math.min(len - 1, i)),
    [shown.length],
  );
  const rowOf = useCallback((id: string) => rootRef.current?.querySelector<HTMLElement>(`.ibx-list > [data-move="${id}"]`) ?? null, []);

  useLayoutEffect(() => {
    const row = toRow.current ? rowOf(toRow.current) : null;
    if (!row) return;
    toRow.current = null;
    row.focus();
  });

  // While picking, the page keeps its height: a list shrinking under a scrolled page would scroll it, closing the picker.
  const picking = open !== null;
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !picking) return;
    root.style.minHeight = `${root.offsetHeight}px`;
    return () => { root.style.minHeight = ''; };
  }, [picking]);

  /** Opens the picker on a row, bringing the row into the window first: a scroll afterwards would close it. */
  const openPicker = useCallback((mode: PickerMode, itemId: string) => {
    const row = rowOf(itemId);
    const box = row?.getBoundingClientRect();
    const show = () => setPicker({ mode, itemId });
    if (!row || !box || (box.top >= 0 && box.bottom <= window.innerHeight)) return show();
    row.scrollIntoView({ block: 'nearest' });
    requestAnimationFrame(() => requestAnimationFrame(show));
  }, [rowOf]);

  // ── Filing: at once; the next row takes its place, with the picker if it came from there ──
  const removeItem = useCallback(
    (item: AnnotoObject, said: string, write: () => Promise<void>, linkedTo?: string) => {
      const at = shown.findIndex((o) => o.id === item.id);
      const mode = open?.itemId === item.id ? open.mode : null;
      const hadFocus = rowOf(item.id)?.contains(document.activeElement) ?? false;
      const undone = () => (mode ? openPicker(mode, item.id) : (toRow.current = item.id, setFocus(Math.max(0, at))));
      if (!file({ item, said, write, linkedTo, undone })) return;
      const rest = shown.filter((o) => o.id !== item.id);
      const next = rest[at] ?? rest[at - 1];
      setFocus(clamp(at, rest.length));
      if (!next) {
        setCleared(true);
        setPicker(null);
        capRef.current?.focus();
      } else if (mode) setPicker({ mode, itemId: next.id });
      else if (hadFocus) toRow.current = next.id;
    },
    [shown, open, file, clamp, rowOf, openPicker],
  );
  const archive = useCallback(
    (item: AnnotoObject) => removeItem(item, 'Archived', () => inboxArchive(item.id)),
    [removeItem, inboxArchive],
  );
  const pick = (item: AnnotoObject, mode: PickerMode, o: PickerOption) => {
    if (mode === 'type') removeItem(item, `Filed as ${o.label}`, () => inboxAssignType(item.id, o.id));
    else removeItem(item, `Linked to ${o.label}`, () => inboxLinkTo(item.id, o.id), o.id);
  };
  const closePicker = (refocus: boolean) => {
    if (refocus && open) toRow.current = open.itemId;
    setPicker(null);
  };

  // ── Keyboard triage ─────────────────────────────────────────────────────────
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // Picker handles its own keys; main handler inert while open
      if (open) return;

      const tag = ((e.target as HTMLElement)?.tagName ?? '').toLowerCase();
      const isEditable =
        tag === 'input' || tag === 'textarea' || !!(e.target as HTMLElement)?.closest?.('[contenteditable]');

      // ⌘Z / Ctrl+Z — undo, from the capture field too while it has no words to take back
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (!(e.target as HTMLInputElement | null)?.value && undoLast()) e.preventDefault();
        return;
      }

      // ⌘T, ⌘K, ⌘N… belong to the app; the inbox keys are bare letters only.
      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      const it = shown[focus];
      // The letters are the person's (Settings › Keyboard); the arrows always move too.
      const combo = comboOf(e);
      if (e.key === 'ArrowDown' || combo === keysFor('inboxNext')) {
        e.preventDefault();
        setFocus((f) => clamp(f + 1));
      } else if (e.key === 'ArrowUp' || combo === keysFor('inboxPrev')) {
        e.preventDefault();
        setFocus((f) => clamp(f - 1));
      } else if (combo === keysFor('inboxType')) {
        if (it) { e.preventDefault(); openPicker('type', it.id); }
      } else if (combo === keysFor('inboxLink')) {
        if (it) { e.preventDefault(); openPicker('link', it.id); }
      } else if (combo === keysFor('inboxArchive')) {
        if (it) {
          e.preventDefault();
          archive(it);
        }
      } else if (combo === keysFor('inboxCapture')) {
        e.preventDefault();
        capRef.current?.focus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [shown, focus, open, clamp, undoLast, openPicker, archive]);

  // ── Quick capture ───────────────────────────────────────────────────────────
  const handleCaptureKey = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && captureValue.trim()) {
        void captureToInbox(captureValue.trim()).then(() => {
          setCaptureValue('');
          setFocus(0);
        });
      }
      if (e.key === 'Escape') e.currentTarget.blur();
    },
    [captureValue, captureToInbox],
  );

  // ── Render ───────────────────────────────────────────────────────────────────
  const crumb = (
    <>
      <span className="app-crumb-cur">Inbox</span>
      {shown.length > 0 && (
        <span className="app-count"><Rolling value={shown.length} /></span>
      )}
    </>
  );

  const captureButton = (
    <Button
      variant="primary"
      size="sm"
      leadingIcon={<Plus size={14} aria-hidden="true" />}
      onClick={() => capRef.current?.focus()}
    >
      Capture
    </Button>
  );

  return (
    <ViewShell label="Inbox" heading="Inbox" crumb={crumb} actions={phone ? null : captureButton}>
      <div ref={rootRef} className={over ? 'ibx drag-over' : 'ibx'} {...drop}>
        {/* Quick capture input */}
        <div className="ibx-cap">
          <Input
            ref={capRef}
            size="lg"
            placeholder="Capture a thought…"
            value={captureValue}
            onChange={(e) => setCaptureValue(e.target.value)}
            onKeyDown={handleCaptureKey}
            aria-label="Quick capture"
            leadingIcon={<Plus />}
            trailingIcon={captureValue.trim() ? <Kbd>↵</Kbd> : <span className="ibx-cap__key" aria-hidden="true"><Kbd>{shortcutLabel('inboxCapture')}</Kbd></span>}
          />
        </div>

        {/* Item list or inbox-zero */}
        {shown.length === 0 ? (
          <EmptyState size="page" tone="success" className={cleared ? 'ibx-zero--cleared' : undefined} icon={<Check />}
            title="Inbox zero" hint={`Everything is filed. New captures from ${shortcutLabel('search')} and shares land here.`} />
        ) : (
          <div className="ibx-list">
            {shown.map((it, i) => (
              <InboxRow
                key={it.id}
                item={it}
                focused={i === focused}
                open={open?.itemId === it.id ? open.mode : null}
                onFocus={() => setFocus(i)}
                onOpen={(mode) => (open?.itemId === it.id && open.mode === mode ? setPicker(null) : openPicker(mode, it.id))}
                onArchive={() => archive(it)}
              >
                {open?.itemId === it.id ? (
                  <FilingPicker
                    key={`${it.id}:${open.mode}`}
                    mode={open.mode}
                    item={it}
                    onPick={(o) => pick(it, open.mode, o)}
                    onClose={closePicker}
                    onMode={(mode) => setPicker({ mode, itemId: it.id })}
                    onArchive={() => archive(it)}
                    onUndo={undoLast}
                  />
                ) : null}
              </InboxRow>
            ))}
          </div>
        )}
        {/* After the list: its picker is placed where the row ends up, before the rows start to slide there. */}
        <ListMotion order={shown.map((o) => o.id).join()} />

        {/* Keyboard hints */}
        {shown.length > 0 && (
          <div className="ibx-hints" data-move="hints">
            <span className="h"><Kbd size="sm">↑</Kbd><Kbd size="sm">↓</Kbd> navigate</span>
            <span className="h"><Kbd size="sm">{shortcutLabel('inboxType')}</Kbd> file as</span>
            <span className="h"><Kbd size="sm">{shortcutLabel('inboxLink')}</Kbd> link to object</span>
            <span className="h"><Kbd size="sm">{shortcutLabel('inboxArchive')}</Kbd> archive</span>
            <span className="h"><Kbd size="sm">{undoKeyHint()}</Kbd> undo</span>
          </div>
        )}
      </div>

    </ViewShell>
  );
}
