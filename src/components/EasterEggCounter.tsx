import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n, type Lang } from '../i18n';
import {
  discoverEasterEgg,
  EASTER_EGG_EVENT,
  EASTER_EGG_STORAGE_KEY,
  getEasterEggProgress,
  readDiscoveredEasterEggs,
  resetEasterEggs,
  type EasterEggId,
} from '../utils/easterEggTracker.mjs';
import { SelfDestructEasterEgg } from './SelfDestructEasterEgg';
import './easterEggCounter.css';

const COUNTER_COPY: Record<
  Lang,
  {
    foundLabel: (shown: number, total: number) => string;
    controlTitle: string;
    popoverTitle: string;
    replay: string;
    reset: string;
    sixthBannerSub: string;
  }
> = {
  fr: {
    foundLabel: (shown, total) => `Easter Eggs découverts : ${shown} sur ${total}`,
    controlTitle: 'Easter Eggs trouvés',
    popoverTitle: 'Easter Eggs',
    replay: 'Rejouer l’auto-destruction',
    reset: 'Remettre à zéro les Easter Eggs',
    sixthBannerSub: 'Bien joué, tu as survécu !',
  },
  en: {
    foundLabel: (shown, total) => `Easter Eggs found: ${shown} of ${total}`,
    controlTitle: 'Easter Eggs found',
    popoverTitle: 'Easter Eggs',
    replay: 'Replay self-destruct',
    reset: 'Reset Easter Eggs',
    sixthBannerSub: 'You survived the self-destruct!',
  },
  es: {
    foundLabel: (shown, total) => `Easter Eggs encontrados: ${shown} de ${total}`,
    controlTitle: 'Easter Eggs encontrados',
    popoverTitle: 'Easter Eggs',
    replay: 'Repetir autodestrucción',
    reset: 'Restablecer Easter Eggs',
    sixthBannerSub: '¡Sobreviviste a la autodestrucción!',
  },
  de: {
    foundLabel: (shown, total) => `Easter Eggs gefunden: ${shown} von ${total}`,
    controlTitle: 'Easter Eggs gefunden',
    popoverTitle: 'Easter Eggs',
    replay: 'Selbstzerstörung wiederholen',
    reset: 'Easter Eggs zurücksetzen',
    sixthBannerSub: 'Du hast die Selbstzerstörung überlebt!',
  },
  it: {
    foundLabel: (shown, total) => `Easter Egg trovati: ${shown} su ${total}`,
    controlTitle: 'Easter Egg trovati',
    popoverTitle: 'Easter Egg',
    replay: 'Riproduci autodistruzione',
    reset: 'Azzera Easter Egg',
    sixthBannerSub: 'Sei sopravvissuto all’autodistruzione!',
  },
  pt: {
    foundLabel: (shown, total) => `Easter Eggs encontrados: ${shown} de ${total}`,
    controlTitle: 'Easter Eggs encontrados',
    popoverTitle: 'Easter Eggs',
    replay: 'Repetir autodestruição',
    reset: 'Repor Easter Eggs',
    sixthBannerSub: 'Sobreviveste à autodestruição!',
  },
  nl: {
    foundLabel: (shown, total) => `Easter Eggs gevonden: ${shown} van ${total}`,
    controlTitle: 'Easter Eggs gevonden',
    popoverTitle: 'Easter Eggs',
    replay: 'Zelfvernietiging opnieuw afspelen',
    reset: 'Easter Eggs resetten',
    sixthBannerSub: 'Je hebt de zelfvernietiging overleefd!',
  },
  ja: {
    foundLabel: (shown, total) => `発見したイースターエッグ：${shown} / ${total}`,
    controlTitle: '発見したイースターエッグ',
    popoverTitle: 'イースターエッグ',
    replay: '自爆演出をもう一度再生',
    reset: 'イースターエッグをリセット',
    sixthBannerSub: '自爆から見事生還！',
  },
  zh: {
    foundLabel: (shown, total) => `已发现彩蛋：${shown} / ${total}`,
    controlTitle: '已发现彩蛋',
    popoverTitle: '彩蛋',
    replay: '重播自毁彩蛋',
    reset: '重置彩蛋进度',
    sixthBannerSub: '干得好，你从自毁中幸存下来了！',
  },
  ko: {
    foundLabel: (shown, total) => `발견한 이스터에그: ${shown} / ${total}`,
    controlTitle: '발견한 이스터에그',
    popoverTitle: '이스터에그',
    replay: '자폭 연출 다시 보기',
    reset: '이스터에그 초기화',
    sixthBannerSub: '자폭에서 살아남았습니다!',
  },
};

const EASTER_EGG_NAMES: Record<EasterEggId, Record<Lang, string>> = {
  'logo-party': {
    fr: 'Fête secrète du logo',
    en: 'Secret logo party',
    es: 'Fiesta secreta del logotipo',
    de: 'Geheime Logo-Party',
    it: 'Festa segreta del logo',
    pt: 'Festa secreta do logótipo',
    nl: 'Geheim logofeestje',
    ja: '秘密のロゴパーティー',
    zh: '秘密徽标派对',
    ko: '비밀 로고 파티',
  },
  'angry-soundcard': {
    fr: 'Easter Egg Pasta (Cartes son)',
    en: 'Creepypasta Egg (Sound cards)',
    es: 'Huevo Creepypasta (Tarjetas de sonido)',
    de: 'Creepypasta-Egg (Soundkarten)',
    it: 'Easter Egg Creepypasta (Schede audio)',
    pt: 'Easter Egg Creepypasta (Placas de som)',
    nl: 'Creepypasta-Egg (Geluidskaarten)',
    ja: 'クリーピーパスタ（サウンドカード）',
    zh: '都市传说彩蛋（声卡）',
    ko: '크리피파스타 이스터에그 (사운드 카드)',
  },
  'oscillo-peek': {
    fr: 'ZØNYX blasé (Oscilloscope)',
    en: 'Unimpressed ZØNYX (Scope)',
    es: 'ZØNYX impasible (Osciloscopio)',
    de: 'Unbeeindruckter ZØNYX (Oszilloskop)',
    it: 'ZØNYX annoiato (Oscilloscopio)',
    pt: 'ZØNYX entediado (Osciloscópio)',
    nl: 'Ongeïnteresseerde ZØNYX (Oscilloscoop)',
    ja: '呆れたZØNYX（オシロスコープ）',
    zh: '淡定的ZØNYX（示波器）',
    ko: '심드렁한 ZØNYX (오실로스코프)',
  },
  'clock-jokes': {
    fr: 'Horloge bavarde',
    en: 'Chatty studio clock',
    es: 'Reloj de estudio parlanchín',
    de: 'Gesprächige Studiouhr',
    it: 'Orologio da studio chiacchierone',
    pt: 'Relógio de estúdio falador',
    nl: 'Kletsende studioklok',
    ja: 'おしゃべりスタジオ時計',
    zh: '爱聊天的棚内时钟',
    ko: '수다쟁이 스튜디오 시계',
  },
  'idle-sonic': {
    fr: 'ZØNYX impatient',
    en: 'Impatient ZØNYX',
    es: 'ZØNYX impaciente',
    de: 'Ungeduldiger ZØNYX',
    it: 'ZØNYX impaziente',
    pt: 'ZØNYX impaciente',
    nl: 'Ongeduldige ZØNYX',
    ja: '待ちきれないZØNYX',
    zh: '不耐烦的ZØNYX',
    ko: '조바심 나는 ZØNYX',
  },
  'loud-ears': {
    fr: 'Mes oreilles ! (Volume max)',
    en: 'My ears! (Max volume)',
    es: '¡Mis oídos! (Volumen máx.)',
    de: 'Meine Ohren! (Max. Lautstärke)',
    it: 'Le mie orecchie! (Volume max)',
    pt: 'Os meus ouvidos! (Volume máx.)',
    nl: 'Mijn oren! (Max. volume)',
    ja: '耳が！ (最大音量)',
    zh: '我的耳朵！（最大音量）',
    ko: '내 귀야! (최대 볼륨)',
  },
  'konami-toasty': {
    fr: 'Coucou ! (Code secret)',
    en: 'Hello! (Secret code)',
    es: '¡Hola! (Código secreto)',
    de: 'Hallo! (Geheimcode)',
    it: 'Ciao! (Codice segreto)',
    pt: 'Olá! (Código secreto)',
    nl: 'Hallo! (Geheime code)',
    ja: 'やっほー！（隠しコマンド）',
    zh: '你好！（隐藏秘籍）',
    ko: '안녕! (비밀 코드)',
  },
  'self-destruct': {
    fr: 'Auto-destruction (Secret final !)',
    en: 'Self-destruct (Final secret!)',
    es: 'Autodestrucción (¡Secreto final!)',
    de: 'Selbstzerstörung (Letztes Geheimnis!)',
    it: 'Autodistruzione (Segreto finale!)',
    pt: 'Autodestruição (Segredo final!)',
    nl: 'Zelfvernietiging (Laatste geheim!)',
    ja: '自爆（最後の秘密！）',
    zh: '自毁程序（终极秘密！）',
    ko: '자폭 시퀀스 (최종 비밀!)',
  },
};

export const EasterEggCounter: React.FC<{ variant?: 'toolbar' | 'control' }> = ({
  variant = 'toolbar',
}) => {
  const { lang } = useI18n();
  const [discovered, setDiscovered] = useState<EasterEggId[]>(() =>
    readDiscoveredEasterEggs()
  );
  const [open, setOpen] = useState(false);
  const [freshPop, setFreshPop] = useState(false);
  const [selfDestructOpen, setSelfDestructOpen] = useState(false);
  const [showSixthBanner, setShowSixthBanner] = useState(false);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const popTimerRef = useRef<number>(0);
  const bannerTimerRef = useRef<number>(0);

  const triggerPop = useCallback(() => {
    setFreshPop(false);
    if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
    window.requestAnimationFrame(() => {
      setFreshPop(true);
      popTimerRef.current = window.setTimeout(() => {
        setFreshPop(false);
        popTimerRef.current = 0;
      }, 720);
    });
  }, []);

  useEffect(() => {
    const onDiscovered = (event: Event) => {
      const detail = (event as CustomEvent<{ discovered?: EasterEggId[]; reset?: boolean }>).detail;
      const next = Array.isArray(detail?.discovered)
        ? detail.discovered
        : readDiscoveredEasterEggs();
      setDiscovered(next);
      if (detail?.reset || next.length === 0) {
        setOpen(false);
        setShowSixthBanner(false);
        return;
      }
      triggerPop();
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === EASTER_EGG_STORAGE_KEY) {
        setDiscovered(readDiscoveredEasterEggs());
      }
    };

    window.addEventListener(EASTER_EGG_EVENT, onDiscovered);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EASTER_EGG_EVENT, onDiscovered);
      window.removeEventListener('storage', onStorage);
      if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    };
  }, [triggerPop]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: Event) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const progress = getEasterEggProgress(discovered);

  const handleBadgeClick = useCallback(() => {
    if (selfDestructOpen) return;
    if (progress.readyForFinalScare) {
      setOpen(false);
      setSelfDestructOpen(true);
      return;
    }
    setOpen((v) => !v);
  }, [progress.readyForFinalScare, selfDestructOpen]);

  const handleSelfDestructDone = useCallback(() => {
    setSelfDestructOpen(false);
    const res = discoverEasterEgg('self-destruct');
    setDiscovered(res.discovered);
    triggerPop();
    setShowSixthBanner(true);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      setShowSixthBanner(false);
      bannerTimerRef.current = 0;
    }, 3200);
  }, [triggerPop]);

  // Stay completely hidden until the user uncovers at least one Easter Egg
  if (discovered.length === 0) return null;

  const copy = COUNTER_COPY[lang];
  const label = copy.foundLabel(progress.shownCount, progress.shownTotal);

  return (
    <div
      ref={wrapRef}
      className={`zonyx-egg-counter-wrap${variant === 'control' ? ' is-control' : ''}`}
    >
      <button
        type="button"
        onClick={handleBadgeClick}
        aria-expanded={open}
        aria-label={label}
        title={label}
        data-zonyx-egg-counter={`${progress.shownCount}/${progress.shownTotal}`}
        className={`zonyx-egg-badge${variant === 'control' ? ' is-control' : ''}${progress.readyForFinalScare ? ' is-ready-final' : ''}${progress.hasSixth ? ' is-complete' : ''}${freshPop ? ' is-fresh' : ''}`}
      >
        {variant === 'control' && (
          <span className="zonyx-egg-control-title">{copy.controlTitle}</span>
        )}
        <span className="zonyx-egg-badge-row">
          <svg
            className="zonyx-egg-icon"
            width="18"
            height="21"
            viewBox="0 0 20 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M10 1.5C5.6 1.5 2 8.8 2 14.6C2 19.3 5.5 22.5 10 22.5C14.5 22.5 18 19.3 18 14.6C18 8.8 14.4 1.5 10 1.5Z"
              fill="rgba(147, 51, 234, 0.45)"
              stroke="#e9d5ff"
              strokeWidth="1.9"
            />
            <path
              d="M3.2 12.6L6.6 10.2L10 13L13.4 10.2L16.8 12.6"
              stroke="#39ff14"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="10" cy="17.4" r="1.7" fill="#39ff14" />
            <path
              d="M7.2 5.6C6.4 6.6 5.9 7.8 5.6 9"
              stroke="#ffffff"
              strokeWidth="1.4"
              strokeLinecap="round"
              opacity="0.85"
            />
          </svg>
          <span className="zonyx-egg-count font-mono-tabular">
            <span className="zonyx-egg-found">{progress.shownCount}</span>
            <span className="zonyx-egg-slash">/</span>
            <span className="zonyx-egg-total">{progress.shownTotal}</span>
          </span>
        </span>
      </button>

      {open && (
        <div role="dialog" aria-label={label} className="zonyx-egg-popover">
          <div className="zonyx-egg-popover-head">
            <span className="zonyx-egg-popover-title">{copy.popoverTitle}</span>
            <span className="zonyx-egg-popover-score font-mono-tabular">
              {progress.shownCount}/{progress.shownTotal}
            </span>
          </div>
          <ul className="zonyx-egg-list">
            {progress.visibleCatalog.map((item) => {
              const found = discovered.includes(item.id);
              const localizedName = EASTER_EGG_NAMES[item.id]?.[lang] ?? item.en;
              return (
                <li
                  key={item.id}
                  className={`zonyx-egg-row${found ? ' is-found' : ''}`}
                >
                  <span className="zonyx-egg-dot" aria-hidden="true">
                    {found ? '✓' : '?'}
                  </span>
                  <span className="zonyx-egg-name">
                    {found ? localizedName : '???'}
                  </span>
                </li>
              );
            })}
          </ul>
          {progress.hasSixth && (
            <>
              <button
                type="button"
                className="zonyx-egg-replay-btn"
                onClick={() => {
                  setOpen(false);
                  setSelfDestructOpen(true);
                }}
              >
                {copy.replay}
              </button>
              <button
                type="button"
                className="zonyx-egg-reset-btn"
                onClick={() => {
                  setOpen(false);
                  setShowSixthBanner(false);
                  setDiscovered(resetEasterEggs());
                }}
              >
                {copy.reset}
              </button>
            </>
          )}
        </div>
      )}

      <SelfDestructEasterEgg
        open={selfDestructOpen}
        onComplete={handleSelfDestructDone}
      />

      {showSixthBanner && typeof document !== 'undefined'
        ? createPortal(
            <div role="status" aria-live="polite" className="zonyx-sixth-banner">
              <span className="zonyx-sixth-banner-title">
                {copy.popoverTitle} {progress.shownCount}/{progress.shownTotal}
              </span>
              <span className="zonyx-sixth-banner-sub">{copy.sixthBannerSub}</span>
            </div>,
            document.body
          )
        : null}
    </div>
  );
};
