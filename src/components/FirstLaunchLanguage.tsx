import { useState } from 'react';
import { hasChosenLang, setLang, useI18n } from '../i18n';
import { LanguageSelect } from './LanguageSelect';

export function FirstLaunchLanguage() {
  const { lang, t } = useI18n();
  const [done, setDone] = useState<boolean>(() => hasChosenLang());
  if (done) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'grid',
        placeItems: 'center',
        background: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      <div style={{ display: 'grid', gap: 16, textAlign: 'center' }}>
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
