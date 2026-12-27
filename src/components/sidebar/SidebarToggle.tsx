import { toggleSidebar, useSidebarHidden } from '../../hooks/useSidebarHidden';
import { DsIcon } from '../../lib/icons/DsIcon';
import { useKeymap } from '../../lib/keymap/keymap';
import { shortcutLabel } from '../settings/keys';
import { IconButton } from '../ui/IconButton';

/** Puts the sidebar away and brings it back. It sits in the tab strip, which stays when the sidebar goes. */
export function SidebarToggle() {
  const hidden = useSidebarHidden();
  useKeymap(); // the hint follows Settings › Keyboard
  return (
    <IconButton
      size="sm"
      label={hidden ? 'Show sidebar' : 'Hide sidebar'}
      shortcut={shortcutLabel('sidebar')}
      data-sidebar-toggle=""
      onClick={toggleSidebar}
    >
      <DsIcon name="Panel" size={15} />
    </IconButton>
  );
}
