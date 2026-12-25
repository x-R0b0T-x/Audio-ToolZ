import test from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGE_LIST, isValidLang, type Lang } from './languages';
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
import { getLang, setLang, t } from './index';
import { tx, tu, getLocale, isApplyLabel, isCancelLabel, isCloseAriaLabel } from './uiStrings';
import { tutorialText } from './tutorial';
import { aboutText } from './about';
import { gpuText } from './gpu';
import { configScanText } from './configScan';
import { getEffectHelpLocalized, type LocalizedEffectHelpLang } from './effectHelpLocales';

const ALL_LANGS: Lang[] = ['fr', 'en', 'es', 'de', 'it', 'pt', 'nl', 'ja', 'zh', 'ko'];
const EXTRA_LANGS: LocalizedEffectHelpLang[] = ['es', 'de', 'it', 'pt', 'nl', 'ja', 'zh', 'ko'];
const PACKS: Record<Lang, Record<string, string>> = {
  fr: { ...fr, ...settingsFr, ...menuFr },
  en: { ...en, ...settingsEn, ...menuEn },
  es: coreEs,
  de: coreDe,
  it: coreIt,
  pt: corePt,
  nl: coreNl,
  ja: coreJa,
  zh: coreZh,
  ko: coreKo,
};

test('i18n: 10-language registry contains all expected languages in order', () => {
  assert.deepEqual(
    LANGUAGE_LIST.map((item) => item.code),
    ALL_LANGS
  );
  for (const code of ALL_LANGS) {
    assert.equal(isValidLang(code), true);
  }
  assert.equal(isValidLang('xx'), false);
});

test('i18n: every core dictionary has 100% key parity with fr and non-empty translations', () => {
  const frKeys = Object.keys(PACKS.fr);
  assert.ok(frKeys.length >= 180, `Expected at least 180 core keys, got ${frKeys.length}`);
  for (const code of ALL_LANGS) {
    const pack = PACKS[code];
    for (const key of frKeys) {
      assert.equal(typeof pack[key], 'string', `Missing key "${key}" in locale "${code}"`);
      assert.ok(pack[key].trim().length > 0, `Empty value for "${key}" in locale "${code}"`);
    }
  }
});

test('i18n: switching language updates t(), tx(), tu(), and preserves product names', () => {
  const prev = getLang();
  try {
    for (const code of ALL_LANGS) {
      setLang(code);
      assert.equal(getLang(), code);
      assert.ok(t('menu.file').length > 0);
      assert.ok(t('menu.effects').length > 0);
      assert.ok(t('menu.settings').length > 0);
      assert.ok(getLocale(code).includes('-'));

      const apply = tx('Appliquer', 'Apply', code);
      const cancel = tx('Annuler', 'Cancel', code);
      const close = tx('Fermer', 'Close', code);
      assert.equal(isApplyLabel(apply), true, `isApplyLabel failed for ${code}: ${apply}`);
      assert.equal(isCancelLabel(cancel), true, `isCancelLabel failed for ${code}: ${cancel}`);
      assert.equal(isCloseAriaLabel(close), true, `isCloseAriaLabel failed for ${code}: ${close}`);
      assert.ok(tu('Effets', code).length > 0);
    }

    assert.equal(tx('Appliquer', 'Apply', 'es'), 'Aplicar');
    assert.equal(tx('Appliquer', 'Apply', 'de'), 'Anwenden');
    assert.equal(tx('Appliquer', 'Apply', 'ja'), '適用');
    assert.equal(tx('Appliquer', 'Apply', 'zh'), '应用');
    assert.equal(tx('Appliquer', 'Apply', 'ko'), '적용');
  } finally {
    setLang(prev);
  }
});

test('i18n: tutorial, about, gpu, configScan, and ZØNYX EffectHelp work in all 10 languages', () => {
  for (const code of ALL_LANGS) {
    const tuto = tutorialText[code];
    assert.equal(tuto.steps.length, 9, `Tutorial should have 9 steps in ${code}`);
    assert.ok(tuto.steps.every((s) => s.title.trim().length > 0 && s.alt.trim().length > 0));

    const about = aboutText[code];
    assert.ok(about.since.trim().length > 0 && about.close.trim().length > 0);

    const gpu = gpuText[code];
    assert.ok(gpu.settingsLabel.trim().length > 0 && gpu.enableBtn.trim().length > 0);

    const scan = configScanText[code];
    assert.ok(scan.pcTitle.trim().length > 0 && scan.success.includes('Audio ToolZ'));
  }

  for (const code of EXTRA_LANGS) {
    const delayHelp = getEffectHelpLocalized('Z-Delay', code);
    assert.ok(delayHelp.title.includes('Z-Delay') && delayHelp.topics.length >= 3, `Missing Z-Delay help for ${code}`);
    const mbHelp = getEffectHelpLocalized('Z-Multiband Monster', code);
    assert.ok(mbHelp.title.includes('Z-Multiband Monster') && mbHelp.topics.length >= 3, `Missing Z-Multiband Monster help for ${code}`);
  }
});
