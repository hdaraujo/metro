import { GearIcon } from '../icons';

interface SettingsButtonProps {
  onOpen: () => void;
  className?: string;
}

/** Opens the settings view. Floating on the phone; in the panel's header on desktop. */
export function SettingsButton({ onOpen, className = '' }: SettingsButtonProps) {
  return (
    <button
      type="button"
      className={`settings-button ${className}`.trim()}
      aria-label="Settings"
      onClick={onOpen}
    >
      <GearIcon size={22} />
    </button>
  );
}
