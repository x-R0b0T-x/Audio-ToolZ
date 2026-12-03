import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { audioEngine } from '../audio/engine';
import { useI18n, type Lang } from '../i18n';
import walk1Raw from '../vault/h4v6z9d1?url';
import walk2Raw from '../vault/f1m8q3x7?url';
import wallBodyRaw from '../vault/z6r2w9c4?url';
import wallFootRaw from '../vault/k3y7n1t8?url';
import { resolveVaultUrl, useVaultUrl } from '../utils/vault';
import {
  IDLE_MONOLOGUE,
  IDLE_TRIGGER_MS,
  SPEECH_BUBBLE_DELAY_MS,
  SPEECH_BUBBLE_GAP_MS,
  SPEECH_BUBBLE_LOOP_GAP_MS,
  SPEECH_BUBBLE_SHOW_MS,
  WALK_ENTER_MS,
  WALK_LEAVE_MS,
  WALK_STEP_ENTER_MS,
  WALK_STEP_LEAVE_MS,
  WALL_ANKLE_PIVOT,
  type IdleMonologueLine,
} from '../utils/sonicChoreography.mjs';
import { discoverEasterEgg } from '../utils/easterEggTracker.mjs';
import './idleMascotSonic.css';

type SonicPhase = 'hidden' | 'entering' | 'waiting' | 'leaving';

const IDLE_ALT: Record<Lang, string> = {
  fr: 'ZØNYX appuyé contre le bord gauche de l’écran qui tape du pied avec impatience',
  en: 'ZØNYX leaning against the left edge of the screen tapping his foot impatiently',
};

const ALL_SPRITES = [walk1Raw, walk2Raw, wallBodyRaw, wallFootRaw];

function isBusyForIdle(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.hidden) return true;
  if (document.documentElement.getAttribute('data-has-audio') === 'true') return true;
  if (audioEngine.isPlaying || audioEngine.isRecording) return true;
  if (document.querySelector('.zonyx-tuto-backdrop, .zonyx-angry-overlay')) {
    return true;
  }
  return false;
}

export const IdleMascotSonic: React.FC = () => {
  const { lang } = useI18n();
  const walk1Img = useVaultUrl(walk1Raw, 'image/webp') ?? '';
  const walk2Img = useVaultUrl(walk2Raw, 'image/webp') ?? '';
  const wallBodyImg = useVaultUrl(wallBodyRaw, 'image/webp') ?? '';
  const wallFootImg = useVaultUrl(wallFootRaw, 'image/webp') ?? '';
  const [phase, setPhase] = useState<SonicPhase>('hidden');
  const [walkStep, setWalkStep] = useState<0 | 1>(0);
  const [showBubble, setShowBubble] = useState(false);
  const [activeLine, setActiveLine] = useState<IdleMonologueLine>(IDLE_MONOLOGUE[0]);

  const phaseRef = useRef<SonicPhase>('hidden');
  phaseRef.current = phase;

  const idleTimerRef = useRef<number | null>(null);
  const phaseTimerRef = useRef<number | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  // Preload all 4 decoded sprites upfront for zero-flicker transitions
  useEffect(() => {
    ALL_SPRITES.forEach((raw) => {
      void resolveVaultUrl(raw, 'image/webp').then((src) => {
        const img = new Image();
        img.src = src;
      }).catch(() => {});
    });
  }, []);

  // Global 30s inactivity watcher + immediate turnaround on mouse/key activity
  useEffect(() => {
    const clearIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    const scheduleIdle = () => {
      clearIdleTimer();
      idleTimerRef.current = window.setTimeout(() => {
        if (isBusyForIdle()) {
          scheduleIdle();
          return;
        }
        if (phaseRef.current === 'hidden') {
          setPhase('entering');
        }
      }, IDLE_TRIGGER_MS);
    };

    const triggerActivity = () => {
      const current = phaseRef.current;
      if (current === 'entering' || current === 'waiting') {
        setShowBubble(false);
        setPhase('leaving');
      }
      scheduleIdle();
    };

    const onPointerMove = (event: PointerEvent) => {
      const prev = lastPointerRef.current;
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      if (!prev) return;
      if (Math.hypot(event.clientX - prev.x, event.clientY - prev.y) >= 4) {
        triggerActivity();
      }
    };

    const onImmediateActivity = () => triggerActivity();

    const dismissIfBusy = () => {
      if (isBusyForIdle()) {
        if (phaseRef.current === 'entering' || phaseRef.current === 'waiting') {
          setShowBubble(false);
          setPhase('leaving');
        }
        scheduleIdle();
      }
    };

    const playbackWatch = window.setInterval(dismissIfBusy, 1000);
    const audioAttrObserver = new MutationObserver(dismissIfBusy);
    audioAttrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-has-audio'],
    });

    scheduleIdle();
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onImmediateActivity, true);
    window.addEventListener('keydown', onImmediateActivity, true);
    window.addEventListener('wheel', onImmediateActivity, { passive: true });
    window.addEventListener('touchstart', onImmediateActivity, { passive: true });
    document.addEventListener('visibilitychange', onImmediateActivity);

    return () => {
      clearIdleTimer();
      window.clearInterval(playbackWatch);
      audioAttrObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onImmediateActivity, true);
      window.removeEventListener('keydown', onImmediateActivity, true);
      window.removeEventListener('wheel', onImmediateActivity);
      window.removeEventListener('touchstart', onImmediateActivity);
      document.removeEventListener('visibilitychange', onImmediateActivity);
    };
  }, []);

  // Phase animation driver (walk in -> static wall lean + 60fps foot tap + bubble -> walk out)
  useEffect(() => {
    if (phaseTimerRef.current !== null) {
      window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = null;
    }
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current);
      bubbleTimerRef.current = null;
    }

    if (phase === 'hidden') {
      setShowBubble(false);
      setActiveLine(IDLE_MONOLOGUE[0]);
      return;
    }

    if (phase === 'entering') {
      setShowBubble(false);
      setActiveLine(IDLE_MONOLOGUE[0]);
      setWalkStep(0);
      const stepInterval = window.setInterval(() => {
        setWalkStep((prev) => (prev === 0 ? 1 : 0));
      }, WALK_STEP_ENTER_MS);

      phaseTimerRef.current = window.setTimeout(() => {
        window.clearInterval(stepInterval);
        setPhase('waiting');
      }, WALK_ENTER_MS);

      return () => {
        window.clearInterval(stepInterval);
        if (phaseTimerRef.current !== null) {
          window.clearTimeout(phaseTimerRef.current);
          phaseTimerRef.current = null;
        }
      };
    }

    if (phase === 'waiting') {
      let cancelled = false;
      discoverEasterEgg('idle-sonic');

      const showLineAt = (idx: number) => {
        if (cancelled) return;
        const line = IDLE_MONOLOGUE[idx] ?? IDLE_MONOLOGUE[0];
        setActiveLine(line);
        setShowBubble(true);

        bubbleTimerRef.current = window.setTimeout(() => {
          if (cancelled) return;
          setShowBubble(false);
          const isLast = idx >= IDLE_MONOLOGUE.length - 1;
          const nextIdx = isLast ? 0 : idx + 1;
          const pauseMs = isLast ? SPEECH_BUBBLE_LOOP_GAP_MS : SPEECH_BUBBLE_GAP_MS;

          bubbleTimerRef.current = window.setTimeout(() => {
            showLineAt(nextIdx);
          }, pauseMs);
        }, SPEECH_BUBBLE_SHOW_MS);
      };

      bubbleTimerRef.current = window.setTimeout(() => {
        showLineAt(0);
      }, SPEECH_BUBBLE_DELAY_MS);

      return () => {
        cancelled = true;
        if (bubbleTimerRef.current !== null) {
          window.clearTimeout(bubbleTimerRef.current);
          bubbleTimerRef.current = null;
        }
      };
    }

    if (phase === 'leaving') {
      setShowBubble(false);
      setWalkStep(0);
      const stepInterval = window.setInterval(() => {
        setWalkStep((prev) => (prev === 0 ? 1 : 0));
      }, WALK_STEP_LEAVE_MS);

      phaseTimerRef.current = window.setTimeout(() => {
        window.clearInterval(stepInterval);
        setPhase('hidden');
      }, WALK_LEAVE_MS);

      return () => {
        window.clearInterval(stepInterval);
        if (phaseTimerRef.current !== null) {
          window.clearTimeout(phaseTimerRef.current);
          phaseTimerRef.current = null;
        }
      };
    }
  }, [phase]);

  if (phase === 'hidden' || typeof document === 'undefined') return null;

  const lineText = activeLine[lang];
  const altText = IDLE_ALT[lang];
  const isWalking = phase === 'entering' || phase === 'leaving';

  return createPortal(
    <div
      className={`zonyx-sonic-stage is-${phase}${isWalking && walkStep === 1 ? ' is-step-lift' : ''}`}
      aria-hidden={!showBubble}
    >
      {phase === 'waiting' && (
        <div
          role="status"
          aria-live="polite"
          data-zonyx-idle-line={activeLine.id}
          aria-label={`${altText} : ${lineText}`}
          className={`zonyx-sonic-bubble${showBubble ? ' is-visible' : ''}`}
        >
          <span>{lineText}</span>
        </div>
      )}

      <span className={`zonyx-sonic-shadow${phase === 'waiting' ? ' is-wall' : ''}`} />

      {isWalking ? (
        <img
          src={walkStep === 0 ? walk1Img : walk2Img}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          className="zonyx-sonic-sprite"
        />
      ) : (
        <div className="zonyx-sonic-wall-rig">
          <img
            src={wallBodyImg}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="zonyx-sonic-wall-body"
          />
          <img
            src={wallFootImg}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="zonyx-sonic-wall-foot"
            style={{
              transformOrigin: `${WALL_ANKLE_PIVOT.xPct}% ${WALL_ANKLE_PIVOT.yPct}%`,
            }}
          />
        </div>
      )}
    </div>,
    document.body
  );
};
