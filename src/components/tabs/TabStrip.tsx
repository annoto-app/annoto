import React, { useEffect, useRef, useState } from 'react';
import { X, Plus, ChevronLeft, ChevronRight, Home, CheckSquare, Inbox, Calendar, Hash, Layers, FileText, Settings, Trash2 } from '../../lib/icons/ui';
import { useLayout, useHistoryNav } from '../../stores/NavContext';
import { shortcutLabel } from '../settings/keys';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { isThere } from '../../stores/isThere';
import { formatCombo, isMac, useKeymap } from '../../lib/keymap/keymap';
import { MoreMenu, type MenuPoint, type MoreMenuHandle, type MoreMenuItem } from '../ui/MoreMenu';
import { useTabDrag } from './useTabDrag';
import { useEdgeFades, useHeldTabs } from './useHeldTabs';
import { SidebarToggle } from '../sidebar/SidebarToggle';
import { tabLabel } from '../../lib/nav/tabLabel';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { asTypeColor } from '../../lib/typeColor';
import { DayGlyph } from '../../lib/icons/DayGlyph';
import { IconButton } from '../ui/IconButton';
import type { ViewTarget } from '../../lib/nav/target';
import type { Tab } from '../../stores/useLayoutStore';

/** Leading glyph + optional type color for a tab target. */
function useTabIcon(target: ViewTarget): { icon: React.ReactNode; color?: string } {
  const objects = useWorkspaceSelector((s) => s.objects);
  const collectionDefs = useWorkspaceSelector((s) => s.collectionDefs);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  switch (target.kind) {
    case 'home': return { icon: <Home size={14} /> };
    case 'tasks': return { icon: <CheckSquare size={14} /> };
    case 'inbox': return { icon: <Inbox size={14} /> };
    case 'calendar':
    case 'week': return { icon: <Calendar size={14} /> };
    case 'day': return { icon: <DayGlyph day={Number(target.date.slice(8))} size={14} /> };
    case 'tag': return { icon: <Hash size={14} /> };
    case 'collection': {
      // Its own icon and color, as in the sidebar.
      const def = collectionDefs.find((d) => d.id === target.collectionId);
      return { icon: def?.icon ? resolveTypeIcon(def.icon) : <Layers size={14} />, color: asTypeColor(def?.color) };
    }
    case 'settings': return { icon: <Settings size={14} /> };
    case 'trash': return { icon: <Trash2 size={14} /> };
    case 'browse': return { icon: <Layers size={14} /> };
    case 'object': {
      const obj = objects.find((o) => o.id === target.objectId);
      const type = obj ? objectTypes.find((t) => t.id === obj.typeId) : undefined;
      const color = type ? asTypeColor(type.color) : undefined;
      return { icon: type ? resolveTypeIcon(type.icon) : <FileText size={14} />, color };
    }
  }
}

interface TabButtonProps {
  tab: Tab;
  index: number;
  active: boolean;
  dragged: boolean;
  style?: React.CSSProperties;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  onMenu: (at: MenuPoint) => void;
  /** Just before a close by the pointer, which keeps the other tabs where the ✕ stays under it. */
  onPointerClose: () => void;
}

/** ⌘1 to ⌘9 go to the first nine tabs. */
const NUMBERED_TABS = 9;

function TabButton({ tab, index, active, dragged, style, onPointerDown, onKeyDown, onMenu, onPointerClose }: TabButtonProps) {
  const { selectTab, closeTab } = useLayout();
  const lookups = {
    objects: useWorkspaceSelector((s) => s.objects),
    tags: useWorkspaceSelector((s) => s.tags),
    collectionDefs: useWorkspaceSelector((s) => s.collectionDefs),
  };
  const { icon, color } = useTabIcon(tab.target);
  const label = tabLabel(tab.target, lookups);
  const root = useRef<HTMLDivElement>(null);
  // The open tab is always in sight, however many there are.
  useEffect(() => {
    if (active) root.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  return (
    <div
      ref={root}
      className={`app-tab${active ? ' is-active' : ''}${dragged ? ' is-dragged' : ''}`}
      role="tab"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      style={{ ...style, ...(color ? { ['--_tint' as string]: `var(--type-${color}-solid)`, ['--_soft' as string]: `var(--type-${color}-soft)` } : {}) }}
      // The whole title, cut short on the tab, and the key that comes here.
      data-tooltip={dragged ? undefined : label}
      data-tooltip-kbd={index < NUMBERED_TABS ? formatCombo(`Mod+Digit${index + 1}`, isMac()) : undefined}
      onClick={() => selectTab(tab.id)}
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as Element).closest('button')) return;
        selectTab(tab.id); // on the press, as a browser's tabs
        onPointerDown(e);
      }}
      onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onPointerClose(); closeTab(tab.id); } }}
      onContextMenu={(e) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }); }}
      onKeyDown={onKeyDown}
    >
      <span className="app-tab__main">
        <span className="app-tab__icon">{icon}</span>
        <span className="app-tab__label">{label}</span>
      </span>
      <IconButton
        size="sm"
        label="Close tab"
        className="app-tab__close"
        onClick={(e) => {
          e.stopPropagation();
          // A click without a press count is the keyboard's; a finger has no pointer to stay under.
          if (e.detail > 0 && (e.nativeEvent as PointerEvent).pointerType !== 'touch') onPointerClose();
          closeTab(tab.id);
        }}
      >
        <X size={13} />
      </IconButton>
    </div>
  );
}

/** Back and forward in the active tab: disabled when there is nowhere to go. */
function HistoryButtons(): React.ReactElement {
  const { canGoBack, canGoForward, goBack, goForward } = useHistoryNav();
  return (
    <div className="app-tabstrip__history">
      <IconButton size="sm" label="Back" shortcut={shortcutLabel('back')} disabled={!canGoBack} onClick={goBack}>
        <ChevronLeft size={15} />
      </IconButton>
      <IconButton size="sm" label="Forward" shortcut={shortcutLabel('forward')} disabled={!canGoForward} onClick={goForward}>
        <ChevronRight size={15} />
      </IconButton>
    </div>
  );
}

export function TabStrip({ onNewTab }: { onNewTab: () => void }): React.ReactElement {
  const { tabs, activeTabId, selectTab, closeTab, closeTabs, moveTab, reopenTab, canReopen } = useLayout();
  const store = useWorkspaceStoreApi();
  useKeymap(); // the menu's hints follow Settings › Keyboard
  const { dragging, pickUp, shift } = useTabDrag(moveTab);
  const list = useRef<HTMLDivElement>(null);
  const { hold, release, widthStyle, pad } = useHeldTabs(list, tabs.map((t) => t.id));
  useEdgeFades(list);
  const menu = useRef<MoreMenuHandle>(null);
  const [menuTab, setMenuTab] = useState('');
  const at = tabs.findIndex((t) => t.id === menuTab);

  const openMenu = (id: string, point: MenuPoint) => { setMenuTab(id); menu.current?.open(point); };
  const items: MoreMenuItem[] = [
    { id: 'close', label: 'Close tab', hint: menuTab === activeTabId ? shortcutLabel('closeTab') : undefined, onSelect: () => closeTab(menuTab) },
    ...(tabs.length > 1 ? [{ id: 'others', label: 'Close other tabs', onSelect: () => closeTabs(menuTab, 'others') }] : []),
    ...(at !== -1 && at < tabs.length - 1 && at > 0 ? [{ id: 'after', label: 'Close tabs to the right', onSelect: () => closeTabs(menuTab, 'after') }] : []),
    ...(canReopen ? [{ id: 'reopen', label: 'Reopen closed tab', hint: shortcutLabel('reopenTab'), separated: true, onSelect: () => reopenTab((t) => isThere(store.getState(), t)) }] : []),
  ];

  /** Focus follows the tab the arrows went to, once it is the selected one. */
  const focusTab = (index: number) => {
    selectTab(tabs[index].id);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[index]?.focus();
  };

  function onTabKey(e: React.KeyboardEvent<HTMLElement>, index: number): void {
    if (e.target !== e.currentTarget) return; // the ✕ inside has its own keys
    const { id } = tabs[index];
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (step && e.altKey) moveTab(id, index + step);
    else if (step) focusTab((index + step + tabs.length) % tabs.length);
    else if (e.key === 'Home') focusTab(0);
    else if (e.key === 'End') focusTab(tabs.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') selectTab(id);
    else if (e.key === 'Delete') closeTab(id);
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      const { left, bottom } = e.currentTarget.getBoundingClientRect();
      openMenu(id, { x: left, y: bottom });
    } else return;
    e.preventDefault();
  }

  return (
    <div className="app-tabstrip" data-tauri-drag-region>
      <SidebarToggle />
      <HistoryButtons />
      <div ref={list} className={`app-tabstrip__tabs${dragging ? ' is-sorting' : ''}`} role="tablist" aria-label="Open tabs" data-tauri-drag-region
        onPointerLeave={release}
        style={pad ? { ['--_pad' as string]: `${pad}px` } : undefined}
        // A mouse wheel moves along the strip.
        onWheel={(e) => { if (e.deltaX === 0) e.currentTarget.scrollLeft += e.deltaY; }}>
        {tabs.map((t, i) => (
          <TabButton key={t.id} tab={t} index={i} active={t.id === activeTabId} dragged={t.id === dragging} style={{ ...widthStyle(t.id), ...shift(i) }}
            onPointerClose={() => hold(t.id)}
            onPointerDown={(e) => pickUp(e, t.id, i)} onKeyDown={(e) => onTabKey(e, i)} onMenu={(point) => openMenu(t.id, point)} />
        ))}
      </div>
      <IconButton size="sm" label="New tab" shortcut={shortcutLabel('newTab')} className="app-tabstrip__new" onClick={onNewTab}>
        <Plus size={15} />
      </IconButton>
      <MoreMenu ref={menu} trigger={false} label="Tab" items={items} />
    </div>
  );
}
