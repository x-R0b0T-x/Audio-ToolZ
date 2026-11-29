import { useSyncExternalStore } from 'react';

export type Theme = 'default' | 'matrix';
export const THEMES: Theme[] = ['default', 'matrix'];

const STORAGE_KEY = 'audiotoolz.theme';
const listeners = new Set<() => void>();

function readStored(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'matrix' ? 'matrix' : 'default';
  } catch {
    return 'default';
  }
}

let current: Theme = readStored();

function apply(theme: Theme): void {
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
  const theme = useSyncExternalStore(subscribe, getTheme);
  return { theme, setTheme };
}
