import React, { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n, type Lang } from '../i18n';
import { discoverEasterEgg } from '../utils/easterEggTracker.mjs';
import BLASE_RAW_URL from '../vault/r8n3x6q1?url';
import { useVaultUrl } from '../utils/vault';
import './controlPeekEasterEgg.css';

const PEEK_COPY: Record<Lang, { line: string; alt: string }> = {
  fr: {
    line: 'Ça va, tu t’amuses bien ?',
    alt: 'ZØNYX blasé passe la tête derrière les contrôles en posant ses mains dessus',
  },
  en: {
    line: 'Having fun there?',
    alt: 'Unimpressed ZØNYX peeks out from behind the controls with his hands resting on top',
  },
  es: {
    line: '¿Te lo estás pasando bien?',
    alt: 'ZØNYX impasible asoma la cabeza detrás de los controles apoyando sus manos encima',
  },
  de: {
    line: 'Na, hast du deinen Spaß?',
    alt: 'Ein unbeeindruckter ZØNYX späht hinter den Bedienelementen hervor und stützt die Hände darauf ab',
  },
  it: {
    line: 'Ti stai divertendo, eh?',
    alt: 'ZØNYX annoiato fa capolino da dietro i controlli poggiando le mani sopra',
  },
  pt: {
    line: 'Estás a divertir-te bem?',
    alt: 'ZØNYX entediado espreita por trás dos controlos com as mãos apoiadas no topo',
  },
  nl: {
    line: 'Vermaak je je een beetje?',
    alt: 'Een ongeïnteresseerde ZØNYX gluurt achter de bediening vandaan met zijn handen erop',
  },
  ja: {
    line: '楽しそうだね、それで？',
    alt: '呆れた顔のZØNYXがコントロールの後ろから手を乗せて顔を覗かせている',
  },
  zh: {
    line: '玩得挺开心嘛？',
    alt: '一脸淡定的ZØNYX把手搭在控制栏上，从后面探出头来',
  },
  ko: {
    line: '재미있게 놀고 있네?',
    alt: '심드렁한 표정의 ZØNYX가 컨트롤 뒤에서 손을 얹고 고개를 내밀고 있다',
  },
};

type PeekPhase = 'pop-head' | 'plant-hands' | 'hold' | 'lift-hands' | 'hide-head';

interface ControlPeekEasterEggProps {
  active: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onDone: () => void;
}

interface AnchorRect {
  centerX: number;
  top: number;
  width: number;
}

const ART_SIZE = 232;
// Ledge rests at 87.5% height of the 1600x1600 PNG so waist (89.8%) tucks behind
// the control bar while curled fingers (81%..96.1%) clasp cleanly over the front.
const LEDGE_RATIO = 0.875;
const OVERHANG_PX = Math.round(ART_SIZE * (1 - LEDGE_RATIO));

export const ControlPeekEasterEgg: React.FC<ControlPeekEasterEggProps> = ({
  active,
  anchorRef,
  onDone,
}) => {
  const { lang } = useI18n();
  const BLASE_IMAGE_URL = useVaultUrl(BLASE_RAW_URL, 'image/webp');
  const [phase, setPhase] = useState<PeekPhase>('pop-head');
  const [rect, setRect] = useState<AnchorRect | null>(null);

  useLayoutEffect(() => {
    if (!active) return;
    const updateRect = () => {
      const el = anchorRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return;
      setRect({
        centerX: box.left + box.width / 2,
        top: box.top,
        width: box.width,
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
  }, [active, anchorRef]);

  useEffect(() => {
    if (!active) return;
    discoverEasterEgg('oscillo-peek');
    setPhase('pop-head');
    const timers = [
      window.setTimeout(() => setPhase('plant-hands'), 260),
      window.setTimeout(() => setPhase('hold'), 520),
      window.setTimeout(() => setPhase('lift-hands'), 3650),
      window.setTimeout(() => setPhase('hide-head'), 3900),
      window.setTimeout(() => onDone(), 4450),
    ];
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [active, onDone]);

  if (!active || !rect || !BLASE_IMAGE_URL || typeof document === 'undefined') return null;

  const copy = PEEK_COPY[lang];
  const imgLeft = Math.round(rect.centerX - ART_SIZE / 2);
  const imgTop = Math.round(rect.top - (ART_SIZE - OVERHANG_PX));

  return createPortal(
    <>
      {/* Layer 1 (z-39): STRICTLY BEHIND the ControlWindow (z-40), clipped at rect.top */}
      <div
        className={`zonyx-peek-back-clip is-${phase}`}
        style={{
          left: `${imgLeft}px`,
          top: `${Math.max(0, imgTop - 16)}px`,
          width: `${ART_SIZE}px`,
          height: `${Math.max(0, rect.top - Math.max(0, imgTop - 16))}px`,
        }}
        aria-hidden="true"
      >
        <div
          className="zonyx-peek-body-rig"
          style={{
            width: `${ART_SIZE}px`,
            height: `${ART_SIZE}px`,
            bottom: `${-OVERHANG_PX}px`,
          }}
        >
          <img
            src={BLASE_IMAGE_URL}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="zonyx-peek-body-img"
          />
        </div>
      </div>

      {/* Layer 2 (z-41): STRICTLY IN FRONT OF the ControlWindow top bar - ONLY the curled hands */}
      <div
        className={`zonyx-peek-hands-layer is-${phase}`}
        style={{
          left: `${imgLeft}px`,
          top: `${imgTop}px`,
          width: `${ART_SIZE}px`,
          height: `${ART_SIZE}px`,
        }}
        aria-hidden="true"
      >
        <img
          src={BLASE_IMAGE_URL}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          className="zonyx-peek-hand zonyx-peek-hand-left"
        />
        <img
          src={BLASE_IMAGE_URL}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          className="zonyx-peek-hand zonyx-peek-hand-right"
        />
      </div>

      {/* Layer 3 (z-42): Comic speech bubble right above ZØNYX's head */}
      <div
        role="status"
        aria-live="polite"
        aria-label={`${copy.alt} : ${copy.line}`}
        className={`zonyx-peek-bubble is-${phase}`}
        style={{
          left: `${rect.centerX}px`,
          top: `${Math.max(12, imgTop + Math.round(ART_SIZE * 0.11))}px`,
        }}
      >
        <span>{copy.line}</span>
      </div>
    </>,
    document.body
  );
};
