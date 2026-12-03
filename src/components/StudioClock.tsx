import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { createClockJokeDeck, type ClockJoke } from '../utils/clockJokes.mjs';
import { discoverEasterEgg } from '../utils/easterEggTracker.mjs';
import { formatStudioDate } from '../utils/studioDate.mjs';
import './studioClock.css';

interface ClockParts {
  dateText: string;
  hh: string;
  mm: string;
  ss: string;
  tickEven: boolean;
  iso: string;
}

interface BubbleAnchor {
  rightPx: number;
  topPx: number;
  arrowRightPx: number;
}

const BUBBLE_HOLD_MS = 4000;
const BUBBLE_EXIT_MS = 240;
const BOOP_MS = 340;

function readSystemLocale(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return navigator.languages?.[0] || navigator.language || undefined;
}

function readSystemTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function readClockParts(lang: 'fr' | 'en', now = new Date()): ClockParts {
  const dd = String(now.getDate()).padStart(2, '0');
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  const dateText = formatStudioDate(now, readSystemLocale(), readSystemTimeZone(), lang);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return {
    dateText,
    hh,
    mm,
    ss,
    tickEven: now.getSeconds() % 2 === 0,
    iso: `${yyyy}-${mo}-${dd}T${hh}:${mm}:${ss}`,
  };
}

export const StudioClock: React.FC = () => {
  const { lang } = useI18n();
  const [clock, setClock] = useState<ClockParts>(() => readClockParts(lang));
  const [activeJoke, setActiveJoke] = useState<ClockJoke | null>(null);
  const [bubblePhase, setBubblePhase] = useState<'in' | 'out'>('in');
  const [popKey, setPopKey] = useState(0);
  const [booped, setBooped] = useState(false);
  const [anchor, setAnchor] = useState<BubbleAnchor | null>(null);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const deckRef = useRef<ReturnType<typeof createClockJokeDeck> | null>(null);
  const holdTimerRef = useRef<number>(0);
  const exitTimerRef = useRef<number>(0);
  const boopTimerRef = useRef<number>(0);

  if (!deckRef.current) {
    deckRef.current = createClockJokeDeck();
  }

  useEffect(() => {
    let timerId = 0;
    const sync = () => {
      const now = new Date();
      setClock(readClockParts(lang, now));
      const delay = Math.max(50, 1000 - now.getMilliseconds() + 15);
      timerId = window.setTimeout(sync, delay);
    };
    sync();
    return () => window.clearTimeout(timerId);
  }, [lang]);

  const clearBubbleTimers = useCallback(() => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = 0;
    }
    if (exitTimerRef.current) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = 0;
    }
  }, []);

  const dismissBubble = useCallback(() => {
    clearBubbleTimers();
    setBubblePhase('out');
    exitTimerRef.current = window.setTimeout(() => {
      setActiveJoke(null);
      exitTimerRef.current = 0;
    }, BUBBLE_EXIT_MS);
  }, [clearBubbleTimers]);

  const measureAnchor = useCallback(() => {
    const el = buttonRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return;
    const rightPx = Math.max(8, Math.round(window.innerWidth - box.right));
    const clockCenterFromRight = window.innerWidth - (box.left + box.width / 2);
    const arrowRightPx = Math.max(18, Math.round(clockCenterFromRight - rightPx - 5));
    setAnchor({
      rightPx,
      topPx: Math.round(box.bottom + 10),
      arrowRightPx,
    });
  }, []);

  useLayoutEffect(() => {
    if (!activeJoke) return;
    measureAnchor();
    window.addEventListener('resize', measureAnchor);
    window.addEventListener('scroll', measureAnchor, true);
    return () => {
      window.removeEventListener('resize', measureAnchor);
      window.removeEventListener('scroll', measureAnchor, true);
    };
  }, [activeJoke, measureAnchor]);

  useEffect(() => {
    if (!activeJoke) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissBubble();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeJoke, dismissBubble]);

  useEffect(() => {
    return () => {
      clearBubbleTimers();
      if (boopTimerRef.current) window.clearTimeout(boopTimerRef.current);
    };
  }, [clearBubbleTimers]);

  const handleClockClick = useCallback(() => {
    const nextJoke = deckRef.current?.next();
    if (!nextJoke) return;
    discoverEasterEgg('clock-jokes');

    clearBubbleTimers();
    if (boopTimerRef.current) {
      window.clearTimeout(boopTimerRef.current);
      boopTimerRef.current = 0;
    }

    setBooped(false);
    window.requestAnimationFrame(() => {
      setBooped(true);
      boopTimerRef.current = window.setTimeout(() => {
        setBooped(false);
        boopTimerRef.current = 0;
      }, BOOP_MS);
    });

    measureAnchor();
    setActiveJoke(nextJoke);
    setBubblePhase('in');
    setPopKey((k) => k + 1);

    holdTimerRef.current = window.setTimeout(() => {
      setBubblePhase('out');
      exitTimerRef.current = window.setTimeout(() => {
        setActiveJoke(null);
        exitTimerRef.current = 0;
      }, BUBBLE_EXIT_MS);
    }, BUBBLE_HOLD_MS);
  }, [clearBubbleTimers, measureAnchor]);

  const jokeLine = activeJoke ? activeJoke[lang] : '';

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={handleClockClick}
        className={`zonyx-studio-clock${booped ? ' is-booped' : ''}`}
        data-zonyx-clock="digital"
        aria-label={
          lang === 'en'
            ? `Local date and time ${clock.dateText} ${clock.hh}:${clock.mm}:${clock.ss}`
            : `Date et heure locales ${clock.dateText} ${clock.hh}:${clock.mm}:${clock.ss}`
        }
      >
        <time dateTime={clock.iso} className="zonyx-studio-clock-readout font-mono-tabular">
          <span className="zonyx-clock-date">{clock.dateText}</span>
          <span className="zonyx-clock-divider" aria-hidden="true" />
          <span className="zonyx-clock-time-group">
            <span className="zonyx-clock-hm">{clock.hh}</span>
            <span className={`zonyx-clock-sep${clock.tickEven ? ' is-lit' : ''}`} aria-hidden="true">:</span>
            <span className="zonyx-clock-hm">{clock.mm}</span>
            <span className={`zonyx-clock-sep zonyx-clock-sep-sec${clock.tickEven ? ' is-lit' : ''}`} aria-hidden="true">:</span>
            <span className="zonyx-clock-sec">{clock.ss}</span>
          </span>
        </time>
      </button>

      {activeJoke && anchor && typeof document !== 'undefined'
        ? createPortal(
            <div
              key={popKey}
              role="status"
              aria-live="polite"
              data-zonyx-clock-bubble={activeJoke.id}
              onClick={dismissBubble}
              className={`zonyx-clock-bubble is-${bubblePhase}`}
              style={{
                right: `${anchor.rightPx}px`,
                top: `${anchor.topPx}px`,
              }}
            >
              <span
                className="zonyx-clock-bubble-arrow"
                style={{ right: `${anchor.arrowRightPx}px` }}
                aria-hidden="true"
              />
              <span className="zonyx-clock-bubble-text">{jokeLine}</span>
            </div>,
            document.body
          )
        : null}
    </>
  );
};
