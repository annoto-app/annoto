import { toggleSidebar, useSidebarHidden } from '../../hooks/useSidebarHidden';
import { DsIcon } from '../../lib/icons/DsIcon';
import { useKeymap } from '../../lib/keymap/keymap';
import { useListenSelector } from '../../stores/ListenContext';
import { shortcutLabel } from '../settings/keys';
import { IconButton } from '../ui/IconButton';

/** Puts the sidebar away and brings it back. It sits in the tab strip, which stays when the sidebar goes, and so does
 *  the sign of a running recording. */
export function SidebarToggle() {
  const hidden = useSidebarHidden();
  const recording = useListenSelector((s) => s.status !== 'idle') && hidden;
  useKeymap(); // the hint follows Settings › Keyboard
  return (
    <IconButton
      size="sm"
      className="sidebar-toggle"
      label={`${hidden ? 'Show sidebar' : 'Hide sidebar'}${recording ? ' · Recording' : ''}`}
      shortcut={shortcutLabel('sidebar')}
      data-sidebar-toggle=""
      onClick={toggleSidebar}
    >
      <DsIcon name="Panel" size={15} />
      {recording ? <span className="rec__dot" aria-hidden="true" /> : null}
    </IconButton>
  );
}
