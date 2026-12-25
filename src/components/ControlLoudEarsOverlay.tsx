import React, { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n, type Lang } from '../i18n';
import loudEarsRaw from '../vault/p6d2y8k3?url';
import { discoverEasterEgg } from '../utils/easterEggTracker.mjs';
import { useVaultUrl } from '../utils/vault';
import './controlLoudEars.css';

const LOUD_COPY: Record<Lang, { line: string; alt: string }> = {
  fr: {
    line: 'RHAAAAA MES OREILLES !!!',
    alt: 'ZØNYX se bouche les oreilles avec des yeux en croix et une bouche en vague',
  },
  en: {
    line: 'AAAHHH MY EARS!!!',
    alt: 'ZØNYX covering his ears with cartoon crossed eyes and a wavy mouth',
  },
  es: {
    line: '¡¡¡AAAHHH MIS OÍDOS!!!',
    alt: 'ZØNYX tapándose los oídos con ojos en cruz y boca ondulada',
  },
  de: {
    line: 'AAAHHH MEINE OHREN!!!',
    alt: 'ZØNYX hält sich die Ohren zu mit gekreuzten Cartoon-Augen und welligem Mund',
  },
  it: {
    line: 'AAAHHH LE MIE ORECCHIE!!!',
    alt: 'ZØNYX si tappa le orecchie con occhi a croce e bocca ondulata',
  },
  pt: {
    line: 'AAAHHH OS MEUS OUVIDOS!!!',
    alt: 'ZØNYX tapando os ouvidos com olhos em cruz e boca ondulada',
  },
  nl: {
    line: 'AAAHHH MIJN OREN!!!',
    alt: 'ZØNYX houdt zijn handen over zijn oren met gekruiste cartoonogen en een golvende mond',
  },
  ja: {
    line: 'ぎゃあああ耳がぁぁぁ！！！',
    alt: 'バツ目と波打つ口で耳をふさぐZØNYX',
  },
  zh: {
    line: '啊啊啊我的耳朵！！！',
    alt: 'ZØNYX捂住耳朵，眼睛呈叉形、嘴巴呈波浪状',
  },
  ko: {
    line: '으아악 내 귀야!!!',
    alt: '만화 같은 엑스자 눈과 물결 모양 입으로 귀를 막고 있는 ZØNYX',
  },
};

interface ControlLoudEarsOverlayProps {
  active: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
}

interface AnchorRect {
  centerX: number;
  top: number;
}

const ART_SIZE = 224;
// Waist sits at ~89.75% of the 640x640 sprite so tucking bottom by 12% hides the
// lower cutoff smoothly behind the top border of ControlWindow.
const TUCK_PX = Math.round(ART_SIZE * 0.14);
const EXIT_MS = 280;

export const ControlLoudEarsOverlay: React.FC<ControlLoudEarsOverlayProps> = ({
  active,
  anchorRef,
}) => {
  const { lang } = useI18n();
  const loudEarsImg = useVaultUrl(loudEarsRaw, 'image/webp');
  const [mounted, setMounted] = useState(active);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [rect, setRect] = useState<AnchorRect | null>(null);

  useEffect(() => {
    if (active) {
      discoverEasterEgg('loud-ears');
      setMounted(true);
      setPhase('in');
      return;
    }
    if (!mounted) return;
    setPhase('out');
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [active, mounted]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const updateRect = () => {
      const el = anchorRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return;
      setRect({
        centerX: box.left + box.width / 2,
        top: box.top,
      });
    };
    updateRect();
    const el = anchorRef.current;
    const ro = el ? new ResizeObserver(updateRect) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [mounted, anchorRef]);

  if (!mounted || !rect || typeof document === 'undefined') return null;

  const copy = LOUD_COPY[lang];
  const imgLeft = Math.round(rect.centerX - ART_SIZE / 2);
  const clipTop = Math.max(0, Math.round(rect.top - ART_SIZE + TUCK_PX - 18));
  const clipHeight = Math.max(0, Math.round(rect.top - clipTop));
  const bubbleTop = Math.max(126, Math.round(rect.top - ART_SIZE + TUCK_PX + 28));
  const bubbleLeft = Math.min(
    window.innerWidth - 168,
    Math.max(168, Math.round(rect.centerX))
  );

  return createPortal(
    <>
      {/* Strictly behind ControlWindow (z-40), clipped at rect.top so he emerges from behind */}
      <div
        className={`zonyx-loud-clip is-${phase}`}
        style={{
          left: `${imgLeft}px`,
          top: `${clipTop}px`,
          width: `${ART_SIZE}px`,
          height: `${clipHeight}px`,
        }}
        aria-hidden="true"
      >
        <div
          className="zonyx-loud-rig"
          style={{
            width: `${ART_SIZE}px`,
            height: `${ART_SIZE}px`,
            bottom: `${-TUCK_PX}px`,
          }}
        >
          {loudEarsImg && (
            <img
              src={loudEarsImg}
              alt=""
              draggable={false}
              referrerPolicy="no-referrer"
              className="zonyx-loud-img"
            />
          )}
        </div>
      </div>

      {/* Spiky comic-book shout starburst bubble above ZØNYX's trembling head */}
      <div
        role="status"
        aria-live="polite"
        data-zonyx-loud-ears="active"
        aria-label={`${copy.alt} : ${copy.line}`}
        className={`zonyx-loud-bubble is-${phase}`}
        style={{
          left: `${bubbleLeft}px`,
          top: `${bubbleTop}px`,
        }}
      >
        <svg
          className="zonyx-loud-burst-svg"
          viewBox="0 0 340 126"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id="zonyx-loud-burst-fill" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#160c26" stopOpacity="0.98" />
              <stop offset="100%" stopColor="#0a130d" stopOpacity="0.98" />
            </linearGradient>
          </defs>
          <polygon
            points="170,4 192,22 226,7 236,24 278,12 276,30 322,24 301,44 335,56 302,68 324,90 282,82 286,102 244,86 226,104 196,87 170,122 154,87 122,105 106,86 60,101 66,82 18,90 40,68 5,56 39,44 20,24 66,30 64,12 106,24 116,7 148,22"
            fill="url(#zonyx-loud-burst-fill)"
            stroke="#39ff14"
            strokeWidth="3.2"
            strokeLinejoin="miter"
            strokeMiterlimit="6"
          />
        </svg>
        <span className="zonyx-loud-bubble-text">{copy.line}</span>
      </div>
    </>,
    document.body
  );
};
