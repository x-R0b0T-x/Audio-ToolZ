import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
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

export const EasterEggCounter: React.FC = () => {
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

  const label =
    lang === 'en'
      ? `Easter Eggs found: ${progress.shownCount} of ${progress.shownTotal}`
      : `Easter Eggs découverts : ${progress.shownCount} sur ${progress.shownTotal}`;

  return (
    <div ref={wrapRef} className="zonyx-egg-counter-wrap">
      <button
        type="button"
        onClick={handleBadgeClick}
        aria-expanded={open}
        aria-label={label}
        title={label}
        data-zonyx-egg-counter={`${progress.shownCount}/${progress.shownTotal}`}
        className={`zonyx-egg-badge${progress.readyForFinalScare ? ' is-ready-final' : ''}${progress.hasSixth ? ' is-complete' : ''}${freshPop ? ' is-fresh' : ''}`}
      >
        <svg
          className="zonyx-egg-icon"
          width="15"
          height="17"
          viewBox="0 0 18 22"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M9 1.5C5.2 1.5 2 8.2 2 13.5C2 17.8 5.1 20.5 9 20.5C12.9 20.5 16 17.8 16 13.5C16 8.2 12.8 1.5 9 1.5Z"
            fill="rgba(179, 77, 255, 0.24)"
            stroke="#b34dff"
            strokeWidth="1.7"
          />
          <path
            d="M3.1 11.4L6.1 9.4L9 11.7L11.9 9.4L14.9 11.4"
            stroke="#39ff14"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="9" cy="15.7" r="1.4" fill="#39ff14" />
        </svg>
        <span className="zonyx-egg-count font-mono-tabular">
          {progress.shownCount}/{progress.shownTotal}
        </span>
      </button>

      {open && (
        <div role="dialog" aria-label={label} className="zonyx-egg-popover">
          <div className="zonyx-egg-popover-head">
            <span className="zonyx-egg-popover-title">Easter Eggs</span>
            <span className="zonyx-egg-popover-score font-mono-tabular">
              {progress.shownCount}/{progress.shownTotal}
            </span>
          </div>
          <ul className="zonyx-egg-list">
            {progress.visibleCatalog.map((item) => {
              const found = discovered.includes(item.id);
              return (
                <li
                  key={item.id}
                  className={`zonyx-egg-row${found ? ' is-found' : ''}`}
                >
                  <span className="zonyx-egg-dot" aria-hidden="true">
                    {found ? '✓' : '?'}
                  </span>
                  <span className="zonyx-egg-name">
                    {found ? item[lang] : '???'}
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
                {lang === 'en' ? 'Replay self-destruct' : 'Rejouer l’auto-destruction'}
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
                {lang === 'en' ? 'Reset Easter Eggs' : 'Remettre à zéro les Easter Eggs'}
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
                Easter Egg {progress.shownCount}/{progress.shownTotal}
              </span>
              <span className="zonyx-sixth-banner-sub">
                {lang === 'en'
                  ? 'You survived the self-destruct!'
                  : 'Bien joué, tu as survécu !'}
              </span>
            </div>,
            document.body
          )
        : null}
    </div>
  );
};
