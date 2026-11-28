import { useSyncExternalStore } from 'react';
import { fr } from './fr';
import { en } from './en';
import { settingsFr, settingsEn } from './settings';
import { menuFr, menuEn } from './menu';

export type Lang = 'fr' | 'en';
export const LANGS: { code: Lang; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'fr', label: 'FR' },
];

const STORAGE_KEY = 'audiotoolz.lang';
const dictionaries: Record<Lang, Record<string, string>> = {
  fr: { ...fr, ...settingsFr, ...menuFr },
  en: { ...en, ...settingsEn, ...menuEn },
};
const listeners = new Set<() => void>();

function readStored(): Lang | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'fr' || v === 'en' ? v : null;
  } catch {
    return null;
  }
}

let current: Lang = readStored() ?? 'fr';

export const hasChosenLang = (): boolean => readStored() !== null;
export const getLang = (): Lang => current;

export function setLang(lang: Lang): void {
  current = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage unavailable */
  }
  document.documentElement.lang = lang;
  listeners.forEach((l) => l());
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const raw = dictionaries[current][key] ?? dictionaries.fr[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useI18n() {
  const lang = useSyncExternalStore(subscribe, getLang);
  return { lang, t, setLang };
}
