import { useSyncExternalStore } from 'react';

export type Theme = 'default' | 'matrix' | 'foundry' | 'candy' | 'metallic';
export const THEMES: Theme[] = ['default', 'matrix', 'foundry', 'candy', 'metallic'];

const STORAGE_KEY = 'audiotoolz.theme';
const listeners = new Set<() => void>();

export function isValidTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

function readStored(): Theme {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return isValidTheme(raw) ? raw : 'default';
  } catch {
    return 'default';
  }
}

let current: Theme = readStored();

function apply(theme: Theme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'default') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}

export const getTheme = (): Theme => current;

export function setTheme(theme: Theme): void {
  current = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* storage unavailable */
  }
  apply(theme);
  listeners.forEach((l) => l());
}

export function initTheme(): void {
  apply(current);
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getTheme, () => 'default');
  return { theme, setTheme };
}
