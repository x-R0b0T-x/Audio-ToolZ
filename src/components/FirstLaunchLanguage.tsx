import { useState } from 'react';
import {
  LANGUAGE_BY_CODE,
  LANGUAGE_LIST,
  detectBrowserLang,
  hasChosenLang,
  setLang,
  type Lang,
} from '../i18n';
import { LanguageFlag } from '../i18n/flags';
import { useThemedZonyxSrc } from '../utils/themedZonyx';
import welcomeZonyxImage from '../medias/lang-zonyx-welcome.webp?url';
import './firstLaunchLanguage.css';

export const LANG_CHOSEN_EVENT = 'audiotoolz:lang-chosen';

export function FirstLaunchLanguage() {
  const [done, setDone] = useState<boolean>(() => hasChosenLang());
  const [previewLang, setPreviewLang] = useState<Lang>(() => detectBrowserLang());
  const themedWelcome = useThemedZonyxSrc('lang-zonyx-welcome', welcomeZonyxImage);

  if (done) return null;

  const heading = LANGUAGE_BY_CODE[previewLang];

  const choose = (code: Lang) => {
    setLang(code);
    setDone(true);
    window.dispatchEvent(new Event(LANG_CHOSEN_EVENT));
  };

  return (
    <div className="lang-gate" role="dialog" aria-modal="true" aria-labelledby="lang-gate-title">
      <div className="lang-gate-card">
        <h1 id="lang-gate-title" className="lang-gate-welcome" lang={previewLang}>
          {heading.brandBeforeMain ? (
            <>
              <span className="lang-gate-brand">
                <span data-zonyx-brand="audio">Audio </span>
                <span data-zonyx-brand="tool">Tool</span>
                <span data-zonyx-brand="z">Z</span>
                {heading.welcomePrep ? <span className="lang-gate-prep-inline">{heading.welcomePrep}</span> : null}
              </span>
              <span className="lang-gate-main" data-zonyx-green-label="">
                {heading.welcomeMain}
              </span>
            </>
          ) : (
            <>
              <span className="lang-gate-main" data-zonyx-green-label="">
                {heading.welcomeMain}
              </span>
              {heading.welcomePrep ? (
                <span className="lang-gate-prep">{heading.welcomePrep}</span>
              ) : null}
              <span className="lang-gate-brand">
                <span data-zonyx-brand="audio">Audio </span>
                <span data-zonyx-brand="tool">Tool</span>
                <span data-zonyx-brand="z">Z</span>
              </span>
            </>
          )}
        </h1>

        <div className="lang-gate-body">
          <div className="lang-gate-mascot">
            <img
              className="lang-gate-img"
              src={themedWelcome}
              alt="ZØNYX"
              draggable={false}
            />
          </div>

          <div className="lang-gate-picker">
            <p className="lang-gate-prompt" lang={previewLang}>
              {heading.welcomePrompt}
            </p>
            <div className="lang-gate-grid" role="group" aria-label={heading.welcomePrompt}>
              {LANGUAGE_LIST.map((item) => {
                const isPreview = item.code === previewLang;
                return (
                  <button
                    key={item.code}
                    type="button"
                    lang={item.code}
                    className={`lang-gate-btn${isPreview ? ' is-preview' : ''}`}
                    aria-label={item.nativeLabel}
                    onMouseEnter={() => setPreviewLang(item.code)}
                    onFocus={() => setPreviewLang(item.code)}
                    onClick={() => choose(item.code)}
                  >
                    <LanguageFlag code={item.code} />
                    <span className="lang-gate-btn-label">{item.nativeLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="lang-gate-notes">
          <p lang={previewLang}>{heading.welcomeNote}</p>
        </div>
      </div>
    </div>
  );
}
