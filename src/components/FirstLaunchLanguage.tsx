import { useState } from 'react';
import { hasChosenLang, setLang, useI18n, type Lang } from '../i18n';
import langImage from '../medias/lang.png?url';
import './firstLaunchLanguage.css';

export const LANG_CHOSEN_EVENT = 'audiotoolz:lang-chosen';

const CHOICES: { code: Lang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
];

export function FirstLaunchLanguage() {
  const { t } = useI18n();
  const [done, setDone] = useState<boolean>(() => hasChosenLang());
  if (done) return null;
  const choose = (code: Lang) => {
    setLang(code);
    setDone(true);
    window.dispatchEvent(new Event(LANG_CHOSEN_EVENT));
  };
  return (
    <div className="lang-gate" role="dialog" aria-modal="true">
      <div className="lang-gate-card">
        <img className="lang-gate-img" src={langImage} alt="" draggable={false} />
        <div className="lang-gate-buttons">
          {CHOICES.map((c) => (
            <button key={c.code} type="button" lang={c.code} onClick={() => choose(c.code)}>
              {c.label}
            </button>
          ))}
        </div>
        <small>{t('lang.changeAnytime')}</small>
      </div>
    </div>
  );
}
