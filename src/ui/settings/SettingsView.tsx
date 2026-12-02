import { useEffect, useRef, type MouseEvent } from 'react';
import type { Settings } from '../../domain/settings';
import { CloseIcon } from '../icons';

interface SettingsViewProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  /** False when the last change could not be written to the device. */
  saved: boolean;
}

/**
 * The settings view: a native modal dialog, so Esc closes it, the page behind is inert and focus
 * goes back to the settings button. Full screen on the phone, a centred card on desktop.
 */
export function SettingsView({ open, onClose, settings, onChange, saved }: SettingsViewProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // A click on the backdrop lands on the dialog itself, outside its box. A click on the dialog's
  // own padding lands on it too, but inside the box.
  const onClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target !== e.currentTarget) return;
    const box = e.currentTarget.getBoundingClientRect();
    const inside =
      e.clientX >= box.left &&
      e.clientX <= box.right &&
      e.clientY >= box.top &&
      e.clientY <= box.bottom;
    if (!inside) onClose();
  };

  return (
    <dialog
      ref={ref}
      className="settings"
      aria-labelledby="settings-title"
      onClose={onClose}
      onClick={onClick}
    >
      <div className="settings__header">
        <h2 id="settings-title" className="settings__title">
          Settings
        </h2>
        <button
          type="button"
          className="settings__close"
          aria-label="Close settings"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </div>
      <div className="eyebrow">{'// PROFILE'}</div>
      <div className="setting">
        <div className="setting__text">
          <label className="setting__label" htmlFor="setting-owner-profile">
            Hugo profile
          </label>
          <p id="setting-owner-profile-description" className="setting__description">
            For Hugo&apos;s commute between Fernando Namora and Portagem. Highlights the next two
            buses towards the other end of the commute and, near Loja do Cidadão or Aeminium, shows
            the stop with the soonest bus to Fernando Namora. Needs your location.
          </p>
        </div>
        <input
          id="setting-owner-profile"
          type="checkbox"
          role="switch"
          className="switch"
          aria-describedby="setting-owner-profile-description"
          checked={settings.ownerProfile}
          onChange={(e) => onChange({ ownerProfile: e.target.checked })}
        />
      </div>
      <p className="settings__note" role={saved ? undefined : 'status'}>
        {saved
          ? 'Remembered on this device.'
          : 'This setting could not be saved on this device. It will reset when you close the app.'}
      </p>
    </dialog>
  );
}
