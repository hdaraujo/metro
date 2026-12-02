import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
  SETTINGS_STORAGE_KEY,
} from './settings';

describe('settings', () => {
  it('has the owner profile off by default', () => {
    expect(DEFAULT_SETTINGS).toEqual({ ownerProfile: false });
    expect(SETTINGS_STORAGE_KEY).toBe('metro.settings');
  });

  it('gives the defaults when nothing is stored', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('gives the defaults for anything that is not a settings object, without throwing', () => {
    for (const raw of [
      '',
      'not json',
      '{"ownerProfile":',
      'null',
      'true',
      '42',
      '"on"',
      '[true]',
    ]) {
      expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('gives the default for a field of the wrong type', () => {
    for (const raw of [
      '{}',
      '{"ownerProfile":"true"}',
      '{"ownerProfile":1}',
      '{"ownerProfile":null}',
      '{"ownerProfile":{"on":true}}',
    ]) {
      expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('reads a stored value', () => {
    expect(parseSettings('{"ownerProfile":true}')).toEqual({ ownerProfile: true });
    expect(parseSettings('{"ownerProfile":false}')).toEqual({ ownerProfile: false });
  });

  it('ignores unknown keys', () => {
    expect(parseSettings('{"ownerProfile":true,"theme":"dark","version":3}')).toEqual({
      ownerProfile: true,
    });
  });

  it('never returns the shared defaults object', () => {
    expect(parseSettings(null)).not.toBe(DEFAULT_SETTINGS);
    expect(parseSettings('not json')).not.toBe(DEFAULT_SETTINGS);
  });

  it('round-trips through serializeSettings', () => {
    for (const settings of [{ ownerProfile: true }, { ownerProfile: false }]) {
      expect(parseSettings(serializeSettings(settings))).toEqual(settings);
    }
    expect(JSON.parse(serializeSettings({ ownerProfile: true }))).toEqual({ ownerProfile: true });
  });
});
