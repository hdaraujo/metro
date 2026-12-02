import { useCallback, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
  SETTINGS_STORAGE_KEY,
  type Settings,
} from '../../domain/settings';

function readSettings(): Settings {
  try {
    return parseSettings(window.localStorage.getItem(SETTINGS_STORAGE_KEY));
  } catch {
    // Storage is unavailable (blocked, or a private window): the app works with the defaults.
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(settings: Settings): boolean {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, serializeSettings(settings));
    return true;
  } catch {
    return false;
  }
}

/**
 * The device's settings, kept in `localStorage`: the only UI state the app persists. A failed
 * write keeps the new value for the session and reports `saved: false`.
 */
export function useSettings(): {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  saved: boolean;
} {
  const [state, setState] = useState(() => ({ settings: readSettings(), saved: true }));

  const { settings, saved } = state;

  const update = useCallback(
    (patch: Partial<Settings>) => {
      const next = { ...settings, ...patch };
      setState({ settings: next, saved: writeSettings(next) });
    },
    [settings],
  );

  return { settings, update, saved };
}
