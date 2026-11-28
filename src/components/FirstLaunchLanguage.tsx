import { useState } from 'react';
import { hasChosenLang, setLang, useI18n } from '../i18n';
import { LanguageSelect } from './LanguageSelect';
import './firstLaunchLanguage.css';

export function FirstLaunchLanguage() {
  const { lang, t } = useI18n();
  const [done, setDone] = useState<boolean>(() => hasChosenLang());
  if (done) return null;
  return (
    <div className="lang-gate" role="dialog" aria-modal="true">
      <div className="lang-gate-card">
        <h2>{t('lang.choose')}</h2>
        <LanguageSelect />
        <button
          type="button"
          onClick={() => {
            setLang(lang);
            setDone(true);
          }}
        >
          {t('lang.continue')}
        </button>
        <small>{t('lang.changeAnytime')}</small>
      </div>
    </div>
  );
}
