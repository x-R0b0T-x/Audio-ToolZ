export type Lang = 'fr' | 'en' | 'es' | 'de' | 'it' | 'pt' | 'nl' | 'ja' | 'zh' | 'ko';

export interface LanguageMeta {
  code: Lang;
  nativeLabel: string;
  shortLabel: string;
  locale: string;
  welcomeMain: string;
  welcomePrep: string;
  welcomePrompt: string;
  welcomeNote: string;
  brandBeforeMain?: boolean;
}

export const LANGUAGE_LIST: readonly LanguageMeta[] = [
  {
    code: 'fr',
    nativeLabel: 'Français',
    shortLabel: 'FR',
    locale: 'fr-FR',
    welcomeMain: 'BIENVENUE',
    welcomePrep: 'sur',
    welcomePrompt: 'Choisissez votre langue pour commencer',
    welcomeNote: 'Vous pouvez changer la langue à tout moment dans les paramètres.',
  },
  {
    code: 'en',
    nativeLabel: 'English',
    shortLabel: 'EN',
    locale: 'en-US',
    welcomeMain: 'WELCOME',
    welcomePrep: 'to',
    welcomePrompt: 'Choose your language to get started',
    welcomeNote: 'You can change the language at any time in the settings.',
  },
  {
    code: 'es',
    nativeLabel: 'Español',
    shortLabel: 'ES',
    locale: 'es-ES',
    welcomeMain: 'BIENVENIDO',
    welcomePrep: 'a',
    welcomePrompt: 'Elige tu idioma para empezar',
    welcomeNote: 'Puedes cambiar el idioma en cualquier momento en los ajustes.',
  },
  {
    code: 'de',
    nativeLabel: 'Deutsch',
    shortLabel: 'DE',
    locale: 'de-DE',
    welcomeMain: 'WILLKOMMEN',
    welcomePrep: 'bei',
    welcomePrompt: 'Wähle deine Sprache, um zu starten',
    welcomeNote: 'Du kannst die Sprache jederzeit in den Einstellungen ändern.',
  },
  {
    code: 'it',
    nativeLabel: 'Italiano',
    shortLabel: 'IT',
    locale: 'it-IT',
    welcomeMain: 'BENVENUTO',
    welcomePrep: 'su',
    welcomePrompt: 'Scegli la tua lingua per iniziare',
    welcomeNote: 'Puoi cambiare la lingua in qualsiasi momento nelle impostazioni.',
  },
  {
    code: 'pt',
    nativeLabel: 'Português',
    shortLabel: 'PT',
    locale: 'pt-PT',
    welcomeMain: 'BEM-VINDO',
    welcomePrep: 'ao',
    welcomePrompt: 'Escolha o seu idioma para começar',
    welcomeNote: 'Pode alterar o idioma a qualquer momento nas definições.',
  },
  {
    code: 'nl',
    nativeLabel: 'Nederlands',
    shortLabel: 'NL',
    locale: 'nl-NL',
    welcomeMain: 'WELKOM',
    welcomePrep: 'bij',
    welcomePrompt: 'Kies je taal om te beginnen',
    welcomeNote: 'Je kunt de taal op elk moment wijzigen in de instellingen.',
  },
  {
    code: 'ja',
    nativeLabel: '日本語',
    shortLabel: 'JA',
    locale: 'ja-JP',
    welcomeMain: 'ようこそ',
    welcomePrep: 'へ',
    welcomePrompt: '開始する言語を選択してください',
    welcomeNote: '言語は設定からいつでも変更できます。',
    brandBeforeMain: true,
  },
  {
    code: 'zh',
    nativeLabel: '中文',
    shortLabel: 'ZH',
    locale: 'zh-CN',
    welcomeMain: '欢迎使用',
    welcomePrep: '',
    welcomePrompt: '选择您的语言以开始使用',
    welcomeNote: '您可以随时在设置中更改语言。',
  },
  {
    code: 'ko',
    nativeLabel: '한국어',
    shortLabel: 'KO',
    locale: 'ko-KR',
    welcomeMain: '환영합니다',
    welcomePrep: '',
    welcomePrompt: '시작할 언어를 선택하세요',
    welcomeNote: '설정에서 언제든지 언어를 변경할 수 있습니다.',
    brandBeforeMain: true,
  },
] as const;

export const LANGUAGE_BY_CODE: Record<Lang, LanguageMeta> = LANGUAGE_LIST.reduce(
  (acc, item) => {
    acc[item.code] = item;
    return acc;
  },
  {} as Record<Lang, LanguageMeta>
);

export const SUPPORTED_LANG_CODES: readonly Lang[] = LANGUAGE_LIST.map((l) => l.code);

export function isValidLang(value: string | null | undefined): value is Lang {
  return Boolean(value && Object.prototype.hasOwnProperty.call(LANGUAGE_BY_CODE, value));
}

export function detectBrowserLang(): Lang {
  if (typeof navigator === 'undefined') return 'fr';
  const candidates = [
    ...(Array.isArray(navigator.languages) ? navigator.languages : []),
    navigator.language,
  ].filter(Boolean);
  for (const raw of candidates) {
    const base = raw.toLowerCase().split(/[-_]/)[0];
    if (isValidLang(base)) return base;
  }
  return 'en';
}
