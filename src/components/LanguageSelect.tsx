import { LANGS, useI18n, type Lang } from '../i18n';

export function LanguageSelect() {
  const { lang, setLang, t } = useI18n();
  return (
    <label className="lang-select zonyx-settings-field">
      <span>{t('lang.label')}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
        {LANGS.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.label} ({l.shortLabel})
          </option>
        ))}
      </select>
    </label>
  );
}
