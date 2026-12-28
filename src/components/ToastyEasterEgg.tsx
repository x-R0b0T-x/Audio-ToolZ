import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import toastyImgRaw from '../vault/q4m8x2n7?url';
import { useThemedZonyxSrc } from '../utils/themedZonyx';
import zonyxFallbackHeadUrl from '../medias/zonyx-head-official.webp?url';
import { useVaultUrl } from '../utils/vault';
import { discoverEasterEgg } from '../utils/easterEggTracker.mjs';
import { getAppPrefs } from '../utils/appPrefs';
import { LANGUAGE_BY_CODE, useI18n, type Lang } from '../i18n';
import './toastyEasterEgg.css';

const KONAMI_SEQ = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
] as const;

const STEP_TIMEOUT_MS = 4000;
const HOLD_MS = 1450;
const EXIT_MS = 320;

interface AnchorPos {
  leftPx: number;
  bottomPx: number;
}

interface ToastyEasterEggProps {
  hasDocument: boolean;
  disabled?: boolean;
}

const TOASTY_COPY: Record<Lang, { tts: string; bubble: string; alt: string }> = {
  fr: { tts: 'Coucou !', bubble: 'COUCOU !', alt: 'ZØNYX fait coucou !' },
  en: { tts: 'Hello!', bubble: 'HELLO!', alt: 'ZØNYX says hello!' },
  es: { tts: '¡Hola!', bubble: '¡HOLA!', alt: '¡ZØNYX dice hola!' },
  de: { tts: 'Hallo!', bubble: 'HALLO!', alt: 'ZØNYX sagt Hallo!' },
  it: { tts: 'Ciao!', bubble: 'CIAO!', alt: 'ZØNYX dice ciao!' },
  pt: { tts: 'Olá!', bubble: 'OLÁ!', alt: 'ZØNYX diz olá!' },
  nl: { tts: 'Hallo!', bubble: 'HALLO!', alt: 'ZØNYX zegt hallo!' },
  ja: { tts: 'やっほー！', bubble: 'やっほー！', alt: 'ZØNYXが挨拶しています！' },
  zh: { tts: '你好！', bubble: '你好！', alt: 'ZØNYX在打招呼！' },
  ko: { tts: '안녕!', bubble: '안녕!', alt: 'ZØNYX가 인사해요!' },
};

/**
 * Plays a cheerful 100% original friendly robot greeting:
 * - Cute two-syllable harmonic robot chime in Web Audio (Wall-E / Astro-Bot vibe)
 * - Paired with pitched-up local SpeechSynthesis localized via LANGUAGE_BY_CODE[lang].locale
 */
function playFriendlyRobotGreeting(lang: Lang): void {
  // 1) Cute friendly 2-syllable robot synth chirp (always works, zero copyright)
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      const t0 = ctx.currentTime + 0.01;

      const playSyllable = (start: number, dur: number, fStart: number, fEnd: number, formantHz: number) => {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc1.type = 'triangle';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(fStart, start);
        osc1.frequency.exponentialRampToValueAtTime(fEnd, start + dur * 0.78);
        osc2.frequency.setValueAtTime(fStart * 2.0, start);
        osc2.frequency.exponentialRampToValueAtTime(fEnd * 2.0, start + dur * 0.78);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(formantHz, start);
        filter.Q.setValueAtTime(3.2, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.16, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);

        osc1.start(start);
        osc2.start(start);
        osc1.stop(start + dur + 0.02);
        osc2.stop(start + dur + 0.02);
      };

      if (lang === 'fr') {
        // "Cou-cou !" : bouncy rising major-third robot chirp
        playSyllable(t0, 0.14, 520, 620, 920);
        playSyllable(t0 + 0.15, 0.22, 660, 880, 1180);
      } else {
        // "Hel-lo!" : warm friendly rising fifth robot chirp
        playSyllable(t0, 0.14, 490, 560, 1050);
        playSyllable(t0 + 0.15, 0.24, 640, 840, 1320);
      }

      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 750);
    }
  } catch {
    // Ignore audio context restriction
  }

  // 2) Cheerful robot voice: native Windows SAPI5 in Tauri + Web Speech fallback
  const greetingText = TOASTY_COPY[lang].tts;
  const bcp47Locale = LANGUAGE_BY_CODE[lang].locale;
  const tauriInvoke = (window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
  }).__TAURI_INTERNALS__?.invoke;

  if (typeof tauriInvoke === 'function') {
    void (async () => {
      try {
        const raw = await tauriInvoke('synthesize_zonyx_voice', { text: greetingText, lang });
        const wavBytes: ArrayBuffer | null =
          raw instanceof ArrayBuffer
            ? raw.slice(0)
            : ArrayBuffer.isView(raw)
            ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength).slice().buffer
            : Array.isArray(raw)
            ? new Uint8Array(raw).buffer
            : null;
        if (!wavBytes || wavBytes.byteLength < 44) return;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') await ctx.resume();
        const buf = await ctx.decodeAudioData(wavBytes.slice(0));
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = 1.22;
        src.connect(ctx.destination);
        src.onended = () => void ctx.close().catch(() => {});
        src.start(0);
      } catch {
        // Ignore TTS error
      }
    })();
    return;
  }

  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const synth = window.speechSynthesis;
      synth.cancel();
      window.setTimeout(() => {
        const utter = new SpeechSynthesisUtterance(greetingText);
        utter.lang = bcp47Locale;
        utter.pitch = 1.55;
        utter.rate = 1.18;
        utter.volume = 0.85;
        const voices = synth.getVoices();
        const exactLocale = bcp47Locale.toLowerCase();
        const targetPrefix = exactLocale.split('-')[0];
        const match =
          voices.find((v) => v.lang.toLowerCase() === exactLocale) ??
          voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix));
        if (match) utter.voice = match;
        synth.resume();
        synth.speak(utter);
      }, 50);
    }
  } catch {
    // Ignore TTS restriction
  }
}

export const ToastyEasterEgg: React.FC<ToastyEasterEggProps> = ({ hasDocument, disabled = false }) => {
  const { lang } = useI18n();
  const imgUrl = useVaultUrl(toastyImgRaw, 'image/webp');
  const [phase, setPhase] = useState<'idle' | 'in' | 'out'>('idle');
  const [anchor, setAnchor] = useState<AnchorPos>({ leftPx: 0, bottomPx: 0 });
  const [runKey, setRunKey] = useState(0);

  const seqBufRef = useRef<string[]>([]);
  const lastKeyAtRef = useRef(0);
  const holdTimerRef = useRef(0);
  const exitTimerRef = useRef(0);
  const activeRef = useRef(false);
  const hasDocRef = useRef(hasDocument);
  hasDocRef.current = hasDocument;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;

  useEffect(() => {
    if (!disabled) return;
    seqBufRef.current = [];
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = 0;
    }
    if (exitTimerRef.current) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = 0;
    }
    activeRef.current = false;
    setPhase('idle');
  }, [disabled]);

  useEffect(() => {
    const clearTimers = () => {
      if (holdTimerRef.current) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = 0;
      }
      if (exitTimerRef.current) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = 0;
      }
    };

    const measureBottomLeftCorner = (): AnchorPos => {
      const workspace = document.querySelector<HTMLElement>('[data-testid="empty-workspace"]');
      if (workspace) {
        const rect = workspace.getBoundingClientRect();
        return {
          leftPx: Math.max(0, Math.round(rect.left)),
          bottomPx: Math.max(0, Math.round(window.innerHeight - rect.bottom)),
        };
      }
      return { leftPx: 0, bottomPx: 0 };
    };

    const triggerGreeting = () => {
      if (activeRef.current) return;
      activeRef.current = true;
      clearTimers();

      setAnchor(measureBottomLeftCorner());
      setRunKey((k) => k + 1);
      setPhase('in');
      discoverEasterEgg('konami-toasty');
      playFriendlyRobotGreeting(langRef.current);

      holdTimerRef.current = window.setTimeout(() => {
        setPhase('out');
        exitTimerRef.current = window.setTimeout(() => {
          setPhase('idle');
          activeRef.current = false;
        }, EXIT_MS);
      }, HOLD_MS);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      void hasDocRef.current;
      if (disabledRef.current) {
        seqBufRef.current = [];
        return;
      }
      if (e.repeat) return;
      if (getAppPrefs().disableEasterEggs) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const key =
        e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight'
          ? e.key
          : e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight'
          ? e.code
          : null;
      if (!key) return;

      const now = Date.now();
      if (now - lastKeyAtRef.current > STEP_TIMEOUT_MS) {
        seqBufRef.current = [];
      }
      lastKeyAtRef.current = now;

      const buf = seqBufRef.current;
      buf.push(key);
      if (buf.length > KONAMI_SEQ.length) buf.shift();
      if (
        buf.length === KONAMI_SEQ.length &&
        KONAMI_SEQ.every((k, i) => buf[i] === k)
      ) {
        seqBufRef.current = [];
        e.preventDefault();
        triggerGreeting();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      clearTimers();
    };
  }, []);

  const themedHeadFallback = useThemedZonyxSrc('zonyx-head-official', zonyxFallbackHeadUrl);
  if (disabled || phase === 'idle' || typeof document === 'undefined') return null;
  const resolvedSrc = themedHeadFallback === zonyxFallbackHeadUrl ? (imgUrl || zonyxFallbackHeadUrl) : themedHeadFallback;

  return createPortal(
    <div
      key={runKey}
      className={`zonyx-toasty-stage is-${phase}`}
      style={{
        left: `${anchor.leftPx}px`,
        bottom: `${anchor.bottomPx}px`,
      }}
      aria-live="polite"
      role="status"
    >
      <div className="zonyx-toasty-slider">
        <div className="zonyx-toasty-bubble">{TOASTY_COPY[lang].bubble}</div>
        <img
          src={resolvedSrc}
          alt={TOASTY_COPY[lang].alt}
          className="zonyx-toasty-img"
          draggable={false}
        />
      </div>
    </div>,
    document.body
  );
};
