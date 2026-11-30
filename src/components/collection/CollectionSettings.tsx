import { IconPicks, ColorSwatches } from '../ui/AppearancePickers';

export interface CollectionSettingsProps {
  icon: string;
  color: string;
  /** Set + persist the icon. Commits live (not on blur) so closing the popover can't drop it. */
  onIcon: (icon: string) => void;
  onColor: (color: string) => void;
}

/** Collection appearance editor (icon + color), shown in a popover; same pickers as the type editor. */
export function CollectionSettings({ icon, color, onIcon, onColor }: CollectionSettingsProps): React.ReactElement {
  return (
    <div className="cv-settings">
      <div className="cv-settings__row cv-settings__row--top">
        <span className="cv-settings__k">Icon</span>
        <IconPicks value={icon} onChange={onIcon} label="Collection icon" />
      </div>
      <div className="cv-settings__row cv-settings__row--top">
        <span className="cv-settings__k">Color</span>
        <ColorSwatches value={color} onChange={onColor} />
      </div>
    </div>
  );
}
