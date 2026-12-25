import type { Lang } from './languages';
import { buildEffectHelp, type EffectHelpPack, type Topic } from './effectHelpEn';
import { effectHelpEs } from './effectHelp/es';
import { effectHelpDe } from './effectHelp/de';
import { effectHelpIt } from './effectHelp/it';
import { effectHelpPt } from './effectHelp/pt';
import { effectHelpNl } from './effectHelp/nl';
import { effectHelpJa } from './effectHelp/ja';
import { effectHelpZh } from './effectHelp/zh';
import { effectHelpKo } from './effectHelp/ko';

export type LocalizedEffectHelpLang = Exclude<Lang, 'fr' | 'en'>;

export const EFFECT_HELP_LOCALES: Record<LocalizedEffectHelpLang, EffectHelpPack> = {
  es: effectHelpEs,
  de: effectHelpDe,
  it: effectHelpIt,
  pt: effectHelpPt,
  nl: effectHelpNl,
  ja: effectHelpJa,
  zh: effectHelpZh,
  ko: effectHelpKo,
};

export function getEffectHelpLocalized(
  title: string,
  lang: LocalizedEffectHelpLang
): { title: string; topics: Topic[] } {
  return buildEffectHelp(EFFECT_HELP_LOCALES[lang], title);
}
