import { useSyncExternalStore } from 'react';
import { fr } from './fr';
import { en } from './en';
import { settingsFr, settingsEn } from './settings';
import { menuFr, menuEn } from './menu';
import { coreEs } from './locales/es';
import { coreDe } from './locales/de';
import { coreIt } from './locales/it';
import { corePt } from './locales/pt';
import { coreNl } from './locales/nl';
import { coreJa } from './locales/ja';
import { coreZh } from './locales/zh';
import { coreKo } from './locales/ko';
import {
  LANGUAGE_BY_CODE,
  LANGUAGE_LIST,
  SUPPORTED_LANG_CODES,
  detectBrowserLang,
  isValidLang,
  type Lang,
  type LanguageMeta,
} from './languages';

export {
  LANGUAGE_BY_CODE,
  LANGUAGE_LIST,
  SUPPORTED_LANG_CODES,
  detectBrowserLang,
  isValidLang,
  type Lang,
  type LanguageMeta,
};

export const LANGS: { code: Lang; label: string; shortLabel: string }[] = LANGUAGE_LIST.map((l) => ({
  code: l.code,
  label: l.nativeLabel,
  shortLabel: l.shortLabel,
}));

const STORAGE_KEY = 'audiotoolz.lang';

const dictionaries: Record<Lang, Record<string, string>> = {
  fr: { ...fr, ...settingsFr, ...menuFr },
  en: { ...en, ...settingsEn, ...menuEn },
  es: { ...coreEs },
  de: { ...coreDe },
  it: { ...coreIt },
  pt: { ...corePt },
  nl: { ...coreNl },
  ja: { ...coreJa },
  zh: { ...coreZh },
  ko: { ...coreKo },
};

export function registerLocalePack(lang: Lang, entries: Record<string, string>): void {
  Object.assign(dictionaries[lang], entries);
}

const listeners = new Set<() => void>();

function readStored(): Lang | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isValidLang(v) ? v : null;
  } catch {
    return null;
  }
}

function isChooseLangForced(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('chooseLang') === '1';
  } catch {
    return false;
  }
}

let current: Lang = readStored() ?? 'fr';

export const hasChosenLang = (): boolean => !isChooseLangForced() && readStored() !== null;
export const getLang = (): Lang => current;

export function setLang(lang: Lang): void {
  if (!isValidLang(lang)) return;
  current = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage unavailable */
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
  listeners.forEach((l) => l());
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const raw =
    dictionaries[current]?.[key] ??
    dictionaries.en[key] ??
    dictionaries.fr[key] ??
    key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

export function pickLang<T>(
  map: Partial<Record<Lang, T>> & { fr: T; en: T },
  lang: Lang = current
): T {
  return map[lang] ?? map.en ?? map.fr;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useI18n() {
  const lang = useSyncExternalStore(subscribe, getLang, getLang);
  return { lang, t, setLang };
}
