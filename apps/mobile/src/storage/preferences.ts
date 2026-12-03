import { clampUnitMs, DEFAULT_UNIT_MS } from '@morse-light/core';

export interface UserPreferences {
  unitMs: number;
  loop: boolean;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  useTorch: boolean;
}

const STORAGE_KEY = 'morse_light_prefs_v1';

const DEFAULT_PREFS: UserPreferences = {
  unitMs: DEFAULT_UNIT_MS,
  loop: false,
  soundEnabled: true,
  vibrateEnabled: false,
  useTorch: true,
};

export function loadPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_PREFS };
    }
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      unitMs: typeof parsed.unitMs === 'number' ? clampUnitMs(parsed.unitMs) : DEFAULT_PREFS.unitMs,
      loop: typeof parsed.loop === 'boolean' ? parsed.loop : DEFAULT_PREFS.loop,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_PREFS.soundEnabled,
      vibrateEnabled:
        typeof parsed.vibrateEnabled === 'boolean'
          ? parsed.vibrateEnabled
          : DEFAULT_PREFS.vibrateEnabled,
      useTorch: typeof parsed.useTorch === 'boolean' ? parsed.useTorch : DEFAULT_PREFS.useTorch,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // 隐私模式或存储受限时忽略持久化错误
  }
}
