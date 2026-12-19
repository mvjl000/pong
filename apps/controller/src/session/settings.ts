import { CONTROLLER_SETTING_RANGES, type ControllerSettings, DEFAULT_CONTROLLER_SETTINGS } from '@tiltball/config';

const STORAGE_KEY = 'tiltball-settings';

export function loadSettings(): ControllerSettings {
  const settings = { ...DEFAULT_CONTROLLER_SETTINGS };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    for (const key of Object.keys(settings) as (keyof ControllerSettings)[]) {
      const value = saved[key];
      const { min, max } = CONTROLLER_SETTING_RANGES[key];
      if (typeof value === 'number' && value >= min && value <= max) settings[key] = value;
    }
  } catch {
    // Unreadable settings are no reason not to play.
  }
  return settings;
}

export function saveSettings(settings: ControllerSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing may refuse storage; the settings still apply to this visit.
  }
}
