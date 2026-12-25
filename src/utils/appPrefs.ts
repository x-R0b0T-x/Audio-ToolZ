import { useEffect, useState } from 'react';

export interface AppPreferences {
  disableEasterEggs: boolean;
  disableZonyxAnimations: boolean;
  disableVisualFx: boolean;
  disableDecemberSnow: boolean;
  hideStudioClock: boolean;
  confirmBeforeClose: boolean;
}

const STORAGE_KEY = 'zonyx.app.prefs.v1';
const EVENT_NAME = 'zonyx:app-prefs-changed';

export const DEFAULT_APP_PREFS: AppPreferences = {
  disableEasterEggs: false,
  disableZonyxAnimations: false,
  disableVisualFx: false,
  disableDecemberSnow: false,
  hideStudioClock: false,
  confirmBeforeClose: true,
};

let cachedPrefs: AppPreferences | null = null;

export function getAppPrefs(): AppPreferences {
  if (cachedPrefs) return cachedPrefs;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedPrefs = { ...DEFAULT_APP_PREFS };
      return cachedPrefs;
    }
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    cachedPrefs = {
      disableEasterEggs: Boolean(parsed.disableEasterEggs),
      disableZonyxAnimations: Boolean(parsed.disableZonyxAnimations),
      disableVisualFx: Boolean(parsed.disableVisualFx),
      disableDecemberSnow: Boolean(parsed.disableDecemberSnow),
      hideStudioClock: Boolean(parsed.hideStudioClock),
      confirmBeforeClose:
        typeof parsed.confirmBeforeClose === 'boolean'
          ? parsed.confirmBeforeClose
          : DEFAULT_APP_PREFS.confirmBeforeClose,
    };
    return cachedPrefs;
  } catch {
    cachedPrefs = { ...DEFAULT_APP_PREFS };
    return cachedPrefs;
  }
}

export function applyAppPrefsToDom(prefs: AppPreferences = getAppPrefs()): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.disableEasterEggs = prefs.disableEasterEggs ? 'true' : 'false';
  root.dataset.disableZonyxAnim = prefs.disableZonyxAnimations ? 'true' : 'false';
  root.dataset.disableVisualFx = prefs.disableVisualFx ? 'true' : 'false';
  root.dataset.disableSnow = prefs.disableDecemberSnow ? 'true' : 'false';
  root.dataset.hideClock = prefs.hideStudioClock ? 'true' : 'false';
  root.dataset.confirmClose = prefs.confirmBeforeClose ? 'true' : 'false';
}

export function setAppPrefs(patch: Partial<AppPreferences>): AppPreferences {
  const next: AppPreferences = { ...getAppPrefs(), ...patch };
  cachedPrefs = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / private mode errors
  }
  applyAppPrefsToDom(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: next }));
  }
  return next;
}

export function useAppPrefs(): [AppPreferences, (patch: Partial<AppPreferences>) => void] {
  const [prefs, setPrefs] = useState<AppPreferences>(() => getAppPrefs());
  useEffect(() => {
    applyAppPrefsToDom(prefs);
    const onChange = () => setPrefs({ ...getAppPrefs() });
    window.addEventListener(EVENT_NAME, onChange);
    return () => window.removeEventListener(EVENT_NAME, onChange);
  }, []);
  return [prefs, (patch) => setAppPrefs(patch)];
}

// Apply immediately on module load
applyAppPrefsToDom();
