import { useState } from 'react';
import { hasChosenLang, setLang, useI18n } from '../i18n';
import { LanguageSelect } from './LanguageSelect';
import langImage from '../medias/lang.png?url';
import './firstLaunchLanguage.css';

export const LANG_CHOSEN_EVENT = 'audiotoolz:lang-chosen';

export function FirstLaunchLanguage() {
  const { lang, t } = useI18n();
  const [done, setDone] = useState<boolean>(() => hasChosenLang());
  if (done) return null;
  return (
    <div className="lang-gate" role="dialog" aria-modal="true">
      <div className="lang-gate-card">
        <img className="lang-gate-img" src={langImage} alt="" draggable={false} />
        <h2>{t('lang.choose')}</h2>
        <LanguageSelect />
        <button
          type="button"
          onClick={() => {
            setLang(lang);
            setDone(true);
            window.dispatchEvent(new Event(LANG_CHOSEN_EVENT));
          }}
        >
          {t('lang.continue')}
        </button>
        <small>{t('lang.changeAnytime')}</small>
      </div>
    </div>
  );
}
