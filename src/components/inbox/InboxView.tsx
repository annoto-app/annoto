import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Check, FileText } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { relativeTime } from '../../lib/date/relativeTime';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { objectLabel } from '../../lib/objectLabel';
import { comboOf, keysFor } from '../../lib/keymap/keymap';
import { shortcutLabel } from '../settings/keys';

// ── Kbd chip ──────────────────────────────────────────────────────────────────
function Kbd({ children }: { children: React.ReactNode }): React.ReactElement {
  return <kbd className="k-kbd">{children}</kbd>;
}

// ── Picker palette (type / link) ─────────────────────────────────────────────
interface PickerOption {
  id: string;
  label: string;
  color?: string;
  icon?: React.ReactNode;
}

interface IbxPickerProps {
  title: string;
  options: PickerOption[];
  onPick: (o: PickerOption) => void;
  onClose: () => void;
  /** Optional filter input rendered above the list (link picker) */
  filterInput?: React.ReactNode;
}

function IbxPicker({ title, options, onPick, onClose, filterInput }: IbxPickerProps): React.ReactElement {
  const [active, setActive] = useState(0);
  const pickerRef = useRef<HTMLDivElement>(null);

  useFocusTrap(pickerRef, { onEscape: onClose, active: true });

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((a) => Math.min(options.length - 1, a + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (options[active]) onPick(options[active]);
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (/^[1-9]$/.test(e.key)) {
        const i = Number(e.key) - 1;
        if (options[i]) onPick(options[i]);
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [active, options, onPick, onClose]);

  return (
    <div className="app-overlay" onClick={onClose}>
      <div
        className="app-palette ibx-picker"
        role="dialog"
        aria-label={title}
        ref={pickerRef}
        onClick={(e) => e.stopPropagation()}
      >
        {filterInput && (
          <div className="app-palette__input">
            {filterInput}
          </div>
        )}
        <div className="app-palette__card">
        <div className="app-palette__sec">{title}</div>
        <div className="app-palette__list">
          {options.map((o, i) => (
            <button
              key={o.id}
              className="app-palette__row"
              aria-selected={active === i}
              onMouseMove={() => setActive(i)}
              onClick={() => onPick(o)}
              type="button"
            >
              <span
                className="app-palette__ic"
                style={
                  o.color
                    ? { color: `var(--type-${o.color}-solid)`, background: `var(--type-${o.color}-soft)` }
                    : undefined
                }
              >
                {o.icon}
              </span>
              <span className="app-palette__t">{o.label}</span>
              {i < 9 && <Kbd>{i + 1}</Kbd>}
            </button>
          ))}
          {options.length === 0 && (
            <div className="app-palette__empty">No objects found</div>
          )}
        </div>
        <div className="app-palette__foot">
          <span className="h"><Kbd>↑</Kbd><Kbd>↓</Kbd> choose</span>
          <span className="h"><Kbd>↵</Kbd> confirm</span>
          <span className="h"><Kbd>Esc</Kbd> back</span>
        </div>
        </div>
      </div>
    </div>
  );
}

// ── Picker state ──────────────────────────────────────────────────────────────
type PickerMode = 'type' | 'link';
interface PickerState { mode: PickerMode; item: AnnotoObject }

// ── Toast ─────────────────────────────────────────────────────────────────────
interface ToastState { msg: string; undo: (() => void) | null }

// ── InboxView ─────────────────────────────────────────────────────────────────
export function InboxView(): React.ReactElement {
  // Store slices
  const inboxObjects = useWorkspaceSelector((s) => s.inboxObjects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const objects = useWorkspaceSelector((s) => s.objects);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const captureToInbox = useWorkspaceSelector((s) => s.captureToInbox);
  const inboxArchive = useWorkspaceSelector((s) => s.inboxArchive);
  const inboxRestore = useWorkspaceSelector((s) => s.inboxRestore);
  const inboxAssignType = useWorkspaceSelector((s) => s.inboxAssignType);
  const inboxLinkTo = useWorkspaceSelector((s) => s.inboxLinkTo);

  // Local UI state
  const [focus, setFocus] = useState(0);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  // The last capture was filed while watching: inbox zero gets its moment.
  const [cleared, setCleared] = useState(false);
  const [captureValue, setCaptureValue] = useState('');
  const [linkFilter, setLinkFilter] = useState('');

  const capRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cancel pending animation/toast timers if the view unmounts mid-flight
  // (e.g. navigating away during the 170ms leave window).
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    },
    [],
  );

  // Focus clamp helper
  const clamp = useCallback(
    (i: number, len: number = inboxObjects.length) => Math.max(0, Math.min(len - 1, i)),
    [inboxObjects.length],
  );

  // ── Toast management ────────────────────────────────────────────────────────
  const showToast = useCallback((msg: string, undo: (() => void) | null) => {
    setToast({ msg, undo });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  const handleUndo = useCallback(() => {
    if (toast?.undo) { toast.undo(); setToast(null); }
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, [toast]);

  // ── Leave animation → then call store action ─────────────────────────────
  // Undo puts `item` back as it was; `linkedTo` is the note a link filing wrote into.
  const removeItem = useCallback(
    (item: AnnotoObject, msg: string, storeAction: () => Promise<void>, linkedTo?: string) => {
      setLeaving(item.id);
      const isLast = inboxObjects.length === 1;
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
      leaveTimer.current = setTimeout(() => {
        if (isLast) setCleared(true);
        void storeAction().then(() => {
          showToast(msg, () => void inboxRestore(item, linkedTo));
        });
        setLeaving(null);
        setFocus((f) => clamp(f, Math.max(0, inboxObjects.length - 1)));
      }, 170);
    },
    [inboxObjects.length, clamp, showToast, inboxRestore],
  );

  // ── Keyboard triage ─────────────────────────────────────────────────────────
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // Picker handles its own keys; main handler inert while open
      if (picker) return;

      const tag = ((e.target as HTMLElement)?.tagName ?? '').toLowerCase();
      const isEditable =
        tag === 'input' || tag === 'textarea' || !!(e.target as HTMLElement)?.closest?.('[contenteditable]');

      // ⌘Z / Ctrl+Z — undo (fires even from input)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }

      // ⌘T, ⌘K, ⌘N… belong to the app; the inbox keys are bare letters only.
      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      const it = inboxObjects[focus];
      // The letters are the person's (Settings › Keyboard); the arrows always move too.
      const combo = comboOf(e);
      if (e.key === 'ArrowDown' || combo === keysFor('inboxNext')) {
        e.preventDefault();
        setFocus((f) => clamp(f + 1));
      } else if (e.key === 'ArrowUp' || combo === keysFor('inboxPrev')) {
        e.preventDefault();
        setFocus((f) => clamp(f - 1));
      } else if (combo === keysFor('inboxType')) {
        if (it) { e.preventDefault(); setPicker({ mode: 'type', item: it }); }
      } else if (combo === keysFor('inboxLink')) {
        if (it) { e.preventDefault(); setLinkFilter(''); setPicker({ mode: 'link', item: it }); }
      } else if (combo === keysFor('inboxArchive')) {
        if (it) {
          e.preventDefault();
          removeItem(it, 'Archived', () => inboxArchive(it.id));
        }
      } else if (combo === keysFor('inboxCapture')) {
        e.preventDefault();
        capRef.current?.focus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [inboxObjects, focus, picker, clamp, handleUndo, removeItem, inboxArchive]);

  // ── Picker options ──────────────────────────────────────────────────────────
  const nonDailyTypes: ObjectType[] = objectTypes.filter((t) => t.id !== dailyNoteTypeId);

  const typeOptions: PickerOption[] = nonDailyTypes.map((t) => {
    const c = asTypeColor(t.color);
    return {
      id: t.id,
      label: t.name,
      color: c,
      icon: resolveTypeIcon(t.icon ?? undefined),
    };
  });

  const captureId = picker?.mode === 'link' ? picker.item.id : null;
  const filteredObjects = objects
    .filter((o) => {
      if (o.typeId === dailyNoteTypeId) return false;
      if (o.id === captureId) return false; // exclude the capture itself
      if (!linkFilter.trim()) return true;
      return (o.title ?? '').toLowerCase().includes(linkFilter.toLowerCase());
    })
    .slice(0, 9);

  const linkOptions: PickerOption[] = filteredObjects.map((o) => {
    const t = objectTypes.find((tp) => tp.id === o.typeId);
    const c = asTypeColor(t?.color);
    return {
      id: o.id,
      label: objectLabel(o.title),
      color: c,
      icon: resolveTypeIcon(t?.icon ?? undefined),
    };
  });

  // ── Picker pick handler ─────────────────────────────────────────────────────
  const onPick = useCallback(
    (o: PickerOption) => {
      if (!picker) return;
      const { mode, item } = picker;
      setPicker(null);
      if (mode === 'type') {
        removeItem(item, `Filed as ${o.label}`, () => inboxAssignType(item.id, o.id));
      } else {
        removeItem(item, `Linked to ${o.label}`, () => inboxLinkTo(item.id, o.id), o.id);
      }
    },
    [picker, removeItem, inboxAssignType, inboxLinkTo],
  );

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
      {inboxObjects.length > 0 && (
        <span className="app-count">{inboxObjects.length}</span>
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
    <ViewShell label="Inbox" crumb={crumb} actions={captureButton}>
      <div className="ibx">

        {/* Quick capture input */}
        <div className="ibx-cap">
          <Plus size={15} aria-hidden="true" />
          <input
            ref={capRef}
            placeholder="Capture a thought… press N from anywhere"
            value={captureValue}
            onChange={(e) => setCaptureValue(e.target.value)}
            onKeyDown={handleCaptureKey}
            aria-label="Quick capture"
          />
          <Kbd>↵</Kbd>
        </div>

        {/* Item list or inbox-zero */}
        {inboxObjects.length === 0 ? (
          <div className={cleared ? 'zero zero--cleared' : 'zero'}>
            <span className="zero__ic zero__ic--done"><Check size={20} aria-hidden="true" /></span>
            <div className="zero__t">Inbox zero</div>
            <div className="zero__s">Everything is filed. New captures from {shortcutLabel('search')} and shares land here.</div>
          </div>
        ) : (
          <div className="ibx-list">
            {inboxObjects.map((it, i) => {
              const isFocused = i === focus;
              const isLeaving = leaving === it.id;
              return (
                <div
                  key={it.id}
                  className={[
                    'ibx-item',
                    isFocused ? 'ibx-item--focus' : '',
                    isLeaving ? 'ibx-item--leave' : '',
                  ].filter(Boolean).join(' ')}
                  tabIndex={0}
                  onFocus={() => setFocus(i)}
                  onMouseMove={() => focus !== i && setFocus(i)}
                >
                  {/* Icon chip — all items kind='text': FileText with slate colors */}
                  <span
                    className="ibx-item__ic"
                    style={{
                      color: 'var(--type-slate-solid)',
                      background: 'var(--type-slate-soft)',
                    }}
                  >
                    <FileText size={15} aria-hidden="true" />
                  </span>

                  {/* Body */}
                  <span className="ibx-item__body">
                    <span className="ibx-item__t">{objectLabel(it.title)}</span>
                    <span className="ibx-item__meta">
                      {relativeTime(it.createdAt)} · Quick capture
                    </span>
                  </span>

                  {/* Triage actions */}
                  <span className="ibx-item__acts">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPicker({ mode: 'type', item: it })}
                    >
                      Type <Kbd>T</Kbd>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => { setLinkFilter(''); setPicker({ mode: 'link', item: it }); }}
                    >
                      Link <Kbd>L</Kbd>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeItem(it, 'Archived', () => inboxArchive(it.id))}
                    >
                      Archive <Kbd>E</Kbd>
                    </Button>
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Keyboard hints */}
        {inboxObjects.length > 0 && (
          <div className="ibx-hints">
            <span className="h"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
            <span className="h"><Kbd>T</Kbd> assign type</span>
            <span className="h"><Kbd>L</Kbd> link to object</span>
            <span className="h"><Kbd>E</Kbd> archive</span>
            <span className="h"><Kbd>⌘Z</Kbd> undo</span>
          </div>
        )}
      </div>

      {/* Type / Link picker */}
      {picker && (
        <IbxPicker
          title={picker.mode === 'type' ? 'File as…' : 'Link to…'}
          options={picker.mode === 'type' ? typeOptions : linkOptions}
          onPick={onPick}
          onClose={() => setPicker(null)}
          filterInput={
            picker.mode === 'link' ? (
              <Input
                autoFocus
                placeholder="Filter objects…"
                value={linkFilter}
                onChange={(e) => setLinkFilter(e.target.value)}
                aria-label="Filter objects"
              />
            ) : undefined
          }
        />
      )}

      {/* Undo toast */}
      {toast && (
        <div className="ibx-toast" role="status">
          <Check size={15} aria-hidden="true" />
          <span>{toast.msg}</span>
          <button className="ibx-toast__undo" type="button" onClick={handleUndo}>
            Undo <Kbd>⌘Z</Kbd>
          </button>
        </div>
      )}
    </ViewShell>
  );
}
