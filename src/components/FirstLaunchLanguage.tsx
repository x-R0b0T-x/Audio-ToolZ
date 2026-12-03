import { useState } from 'react';
import { hasChosenLang, setLang, type Lang } from '../i18n';
import langImage from '../medias/lang.webp?url';
import './firstLaunchLanguage.css';

export const LANG_CHOSEN_EVENT = 'audiotoolz:lang-chosen';

const CHOICES: { code: Lang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
];

const WELCOME_HEADING: Record<Lang, { main: string; prep: string; prompt: string }> = {
  fr: { main: 'BIENVENUE', prep: 'sur', prompt: 'Choisissez votre langue pour commencer' },
  en: { main: 'WELCOME', prep: 'to', prompt: 'Choose your language to get started' },
};

export function FirstLaunchLanguage() {
  const [done, setDone] = useState<boolean>(() => hasChosenLang());
  const [previewLang, setPreviewLang] = useState<Lang>(() =>
    typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('fr')
      ? 'fr'
      : 'en'
  );
  if (done) return null;
  const choose = (code: Lang) => {
    setLang(code);
    setDone(true);
    window.dispatchEvent(new Event(LANG_CHOSEN_EVENT));
  };
  return (
    <div className="lang-gate" role="dialog" aria-modal="true" aria-labelledby="lang-gate-title">
      <div className="lang-gate-card">
        <h1 id="lang-gate-title" className="lang-gate-welcome" lang={previewLang}>
          <span className="lang-gate-main" data-zonyx-green-label="">{WELCOME_HEADING[previewLang].main}</span>
          <span className="lang-gate-prep">{WELCOME_HEADING[previewLang].prep}</span>
          <span className="lang-gate-brand">
            <span data-zonyx-brand="audio">Audio </span>
            <span data-zonyx-brand="tool">Tool</span>
            <span data-zonyx-brand="z">Z</span>
          </span>
        </h1>
        <img className="lang-gate-img" src={langImage} alt="ZØNYX" draggable={false} />
        <p className="lang-gate-prompt" lang={previewLang}>{WELCOME_HEADING[previewLang].prompt}</p>
        <div className="lang-gate-buttons">
          {CHOICES.map((c) => (
            <button
              key={c.code}
              type="button"
              lang={c.code}
              onMouseEnter={() => setPreviewLang(c.code)}
              onFocus={() => setPreviewLang(c.code)}
              onClick={() => choose(c.code)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="lang-gate-notes">
          <p lang="fr">Vous pouvez changer la langue à tout moment dans les paramètres.</p>
          <p lang="en">You can change the language at any time in the settings.</p>
        </div>
      </div>
    </div>
  );
}
