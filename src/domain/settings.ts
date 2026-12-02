/** Device-local settings: the only UI state the app remembers between visits. */
export interface Settings {
  /** The built-in "Hugo profile" (see `ownerProfile.ts`). Off for everyone by default. */
  ownerProfile: boolean;
}

export const DEFAULT_SETTINGS: Settings = { ownerProfile: false };

/** The `localStorage` key the settings are kept under, as JSON. */
export const SETTINGS_STORAGE_KEY = 'metro.settings';

/**
 * Reads stored settings. Tolerant: nothing stored, invalid JSON, a value that is not an object, or
 * a field of the wrong type all give the default for that field; unknown keys are ignored. Never
 * throws.
 */
export function parseSettings(raw: string | null): Settings {
  if (raw === null) return { ...DEFAULT_SETTINGS };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ...DEFAULT_SETTINGS };
  }
  const { ownerProfile } = value as Record<string, unknown>;
  return {
    ownerProfile: typeof ownerProfile === 'boolean' ? ownerProfile : DEFAULT_SETTINGS.ownerProfile,
  };
}

export function serializeSettings(settings: Settings): string {
  return JSON.stringify({ ownerProfile: settings.ownerProfile });
}
