import type React from 'react';
import { X, Plus, ChevronLeft, ChevronRight, Home, CheckSquare, Inbox, Calendar, Hash, Layers, FileText, Settings, Trash2 } from '../../lib/icons/ui';
import { useLayout, useHistoryNav } from '../../stores/NavContext';
import { shortcutLabel } from '../settings/keys';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { tabLabel } from '../../lib/nav/tabLabel';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { asTypeColor } from '../../lib/typeColor';
import { IconButton } from '../ui/IconButton';
import type { ViewTarget } from '../../lib/nav/target';
import type { Tab } from '../../stores/useLayoutStore';

/** Leading glyph + optional type color for a tab target. */
function useTabIcon(target: ViewTarget): { icon: React.ReactNode; color?: string } {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  switch (target.kind) {
    case 'home': return { icon: <Home size={14} /> };
    case 'tasks': return { icon: <CheckSquare size={14} /> };
    case 'inbox': return { icon: <Inbox size={14} /> };
    case 'calendar':
    case 'week':
    case 'day': return { icon: <Calendar size={14} /> };
    case 'tag': return { icon: <Hash size={14} /> };
    case 'collection': return { icon: <Layers size={14} /> };
    case 'settings': return { icon: <Settings size={14} /> };
    case 'trash': return { icon: <Trash2 size={14} /> };
    case 'object': {
      const obj = objects.find((o) => o.id === target.objectId);
      const type = obj ? objectTypes.find((t) => t.id === obj.typeId) : undefined;
      const color = type ? asTypeColor(type.color) : undefined;
      return { icon: type ? resolveTypeIcon(type.icon) : <FileText size={14} />, color };
    }
  }
}

function TabButton({ tab, active }: { tab: Tab; active: boolean }) {
  const { selectTab, closeTab } = useLayout();
  const lookups = {
    objects: useWorkspaceSelector((s) => s.objects),
    tags: useWorkspaceSelector((s) => s.tags),
    collectionDefs: useWorkspaceSelector((s) => s.collectionDefs),
  };
  const { icon, color } = useTabIcon(tab.target);
  const style = color
    ? ({ ['--_tint' as string]: `var(--type-${color}-solid)` } as React.CSSProperties)
    : undefined;
  return (
    <div
      className={`app-tab${active ? ' is-active' : ''}`}
      role="tab"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      style={style}
      onClick={() => selectTab(tab.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectTab(tab.id); }
      }}
    >
      <span className="app-tab__main">
        <span className="app-tab__icon">{icon}</span>
        <span className="app-tab__label">{tabLabel(tab.target, lookups)}</span>
      </span>
      <IconButton
        size="sm"
        label="Close tab"
        className="app-tab__close"
        onClick={(e) => { e.stopPropagation(); closeTab(tab.id); }}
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
      <IconButton size="sm" label="Back" title={`Back (${shortcutLabel('back')})`} disabled={!canGoBack} onClick={goBack}>
        <ChevronLeft size={15} />
      </IconButton>
      <IconButton size="sm" label="Forward" title={`Forward (${shortcutLabel('forward')})`} disabled={!canGoForward} onClick={goForward}>
        <ChevronRight size={15} />
      </IconButton>
    </div>
  );
}

export function TabStrip({ onNewTab }: { onNewTab: () => void }): React.ReactElement {
  const { tabs, activeTabId } = useLayout();
  return (
    <div className="app-tabstrip" data-tauri-drag-region>
      <HistoryButtons />
      <div className="app-tabstrip__tabs" role="tablist" aria-label="Open tabs" data-tauri-drag-region>
        {tabs.map((t) => (
          <TabButton key={t.id} tab={t} active={t.id === activeTabId} />
        ))}
      </div>
      <IconButton size="sm" label="New tab" className="app-tabstrip__new" onClick={onNewTab}>
        <Plus size={15} />
      </IconButton>
    </div>
  );
}
