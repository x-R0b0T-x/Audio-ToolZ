import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { audioEngine } from '../audio/engine';
import { useI18n, type Lang } from '../i18n';
import { EASTER_EGG_CATALOG } from '../utils/easterEggTracker.mjs';
import {
  playSelfDestructSound,
  SELF_DESTRUCT_DURATION_MS,
} from '../audio/selfDestructSound';
import './selfDestructEasterEgg.css';

const TOTAL_EGGS = EASTER_EGG_CATALOG.length;

interface SelfDestructEasterEggProps {
  open: boolean;
  onComplete: () => void;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
}

type Stage = 'glitch' | 'bsod' | 'nosignal' | 'reboot' | 'jk';

const COPY: Record<
  Lang,
  {
    purge: string;
    bsodTitle: string;
    bsodBody: string;
    bsodComplete: string;
    bsodStop: string;
    bsodModule: string;
    noSignal: string;
    rebootHeader: string;
    rebootTitle: string;
    rebootLogs: string[];
    jk: string;
    jkSub: string;
    restoredTitle: string;
  }
> = {
  fr: {
    purge: 'ERREUR FATALE PILOTE // PERTE MEMOIRE VIDEO',
    bsodTitle: 'Votre ordinateur a rencontré un problème et doit redémarrer.',
    bsodBody:
      'Nous collectons simplement des informations relatives aux erreurs, puis nous allons redémarrer l’ordinateur.',
    bsodComplete: 'effectué',
    bsodStop: 'Code d’arrêt : AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'Éléments ayant échoué : zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · AUCUN SIGNAL',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'REBOOT EN COURS...',
    rebootLogs: [
      '[ OK ] Initialisation du redémarrage système d’urgence...',
      '[ OK ] Vérification de la mémoire RAM et des canaux DMA audio...',
      '[ OK ] Contrôle d’intégrité du disque et des pistes ouvertes...',
      '[ OK ] Rechargement des noyaux DSP temps réel Audio ToolZ...',
      '[WAIT] Restauration du noyau neural ZØNYX...',
    ],
    jk: '> SYSTEME DETRUIT... NON, JE RIGOLE !',
    jkSub: 'Respire ! Ton ordinateur et tes fichiers audio sont intacts.',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
  en: {
    purge: 'FATAL DRIVER FAULT // VIDEO MEMORY CORRUPTION',
    bsodTitle: 'Your PC ran into a problem and needs to restart.',
    bsodBody:
      "We're just collecting some error info, and then we'll restart for you.",
    bsodComplete: 'complete',
    bsodStop: 'Stop code: AUDIO_DSP_DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    bsodModule: 'What failed: zonyx_audio_kernel.sys (0x000000EF)',
    noSignal: 'HDMI 1 · NO SIGNAL',
    rebootHeader: 'ZØNYX UEFI BOOTLOADER v2.0 // EMERGENCY REBOOT',
    rebootTitle: 'REBOOTING SYSTEM...',
    rebootLogs: [
      '[ OK ] Initiating emergency system reboot...',
      '[ OK ] Checking RAM sectors & audio DMA channels...',
      '[ OK ] Verifying disk integrity & open audio workspace...',
      '[ OK ] Reloading Audio ToolZ real-time DSP kernels...',
      '[WAIT] Restoring ZØNYX neural core...',
    ],
    jk: '> SYSTEM DESTROYED... JUST KIDDING!',
    jkSub: 'Breathe! Your PC and audio files are completely safe.',
    restoredTitle: `Easter Egg ${TOTAL_EGGS}/${TOTAL_EGGS}`,
  },
};

const GLITCH_COLORS = ['#39ff14', '#b34dff', '#ff2048', '#ffffff', '#00e5ff'];

// Nonlinear realistic BSOD dump curve (stalls momentarily like Windows)
function computeBsodPercent(t01: number): number {
  const c = Math.max(0, Math.min(1, t01));
  if (c < 0.25) return Math.round((c / 0.25) * 23);
  if (c < 0.48) return 23 + Math.round(((c - 0.25) / 0.23) * 4);
  if (c < 0.78) return 27 + Math.round(((c - 0.48) / 0.3) * 58);
  return Math.min(100, 85 + Math.round(((c - 0.78) / 0.22) * 15));
}

// Nonlinear tense 5.7-second REBOOT progress curve with authentic pauses
function computeRebootPercent(t01: number): number {
  const c = Math.max(0, Math.min(1, t01));
  if (c < 0.22) return Math.round((c / 0.22) * 26);
  if (c < 0.35) return 26 + Math.round(((c - 0.22) / 0.13) * 6);
  if (c < 0.62) return 32 + Math.round(((c - 0.35) / 0.27) * 34);
  if (c < 0.78) return 66 + Math.round(((c - 0.62) / 0.16) * 15);
  if (c < 0.91) return 81 + Math.round(((c - 0.78) / 0.13) * 13);
  return Math.min(100, 94 + Math.round(((c - 0.91) / 0.09) * 6));
}

export const SelfDestructEasterEgg: React.FC<SelfDestructEasterEggProps> = ({
  open,
  onComplete,
}) => {
  const { lang } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [stage, setStage] = useState<Stage>('glitch');
  const [bsodPct, setBsodPct] = useState(0);
  const [rebootPct, setRebootPct] = useState(0);
  const [rebootLogCount, setRebootLogCount] = useState(1);
  const [fadingBack, setFadingBack] = useState(false);

  useEffect(() => {
    if (!open) return;

    // Immediately halt any playing/looping music & sync App transport state!
    audioEngine.stop(true);
    window.dispatchEvent(new Event('zonyx:force-stop-playback'));

    setStage('glitch');
    setBsodPct(0);
    setRebootPct(0);
    setRebootLogCount(1);
    setFadingBack(false);

    const root = document.getElementById('root');
    const prevInert = root?.inert ?? false;
    if (root) root.inert = true;

    const stopSound = playSelfDestructSound();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startedAt = performance.now();
    let finished = false;
    let rafId = 0;

    const finish = () => {
      if (finished) return;
      finished = true;
      onCompleteRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    const canvas = canvasRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas) {
      canvas.width = Math.floor(vw * dpr);
      canvas.height = Math.floor(vh * dpr);
    }

    // Build 7px pixel-erosion grid over the frozen app
    const CELL = vw > 1400 ? 8 : 7;
    const cols = Math.ceil(vw / CELL);
    const rows = Math.ceil(vh / CELL);
    const totalCells = cols * rows;
    const threshold = new Float32Array(totalCells);
    const cellState = new Uint8Array(totalCells);

    const seeds = Array.from({ length: 16 }, () => ({
      cx: Math.random() * cols,
      cy: Math.random() * rows,
      weight: 0.65 + Math.random() * 0.65,
    }));

    const maxDist = Math.hypot(cols * 0.45, rows * 0.45);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        let nearest = maxDist;
        for (let s = 0; s < seeds.length; s += 1) {
          const d = Math.hypot(c - seeds[s].cx, r - seeds[s].cy) * seeds[s].weight;
          if (d < nearest) nearest = d;
        }
        const clusterTerm = Math.min(1, nearest / (maxDist * 0.56));
        threshold[r * cols + c] = Math.max(
          0.01,
          Math.min(0.995, clusterTerm * 0.6 + Math.random() * 0.4)
        );
      }
    }

    const sparks: Spark[] = [];
    let lastFrameAt = startedAt;
    let currentStage: Stage = 'glitch';
    let lastBsodPct = -1;
    let lastRebootPct = -1;
    let lastLogCount = 1;
    let fadeTriggered = false;

    const render = (now: number) => {
      const elapsed = now - startedAt;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameAt) / 1000));
      lastFrameAt = now;

      if (elapsed >= SELF_DESTRUCT_DURATION_MS) {
        finish();
        return;
      }

      // Stage transitions:
      // 0..3350 ms      : Violent PC freeze + GPU VRAM corruption
      // 3350..6100 ms   : Authentic critical Windows-style BSOD dump
      // 6100..7100 ms   : Hard power-off black screen + "NO SIGNAL"
      // 7100..12800 ms  : Slow 5.7-second emergency REBOOT terminal + bar
      // 12800..14400 ms : Relief punchline ("Just kidding!") + fade back
      let nextStage: Stage = 'glitch';
      if (elapsed >= 12800) nextStage = 'jk';
      else if (elapsed >= 7100) nextStage = 'reboot';
      else if (elapsed >= 6100) nextStage = 'nosignal';
      else if (elapsed >= 3350) nextStage = 'bsod';

      if (nextStage !== currentStage) {
        currentStage = nextStage;
        setStage(nextStage);
      }

      if (nextStage === 'bsod') {
        const pct = computeBsodPercent((elapsed - 3350) / (6000 - 3350));
        if (pct !== lastBsodPct) {
          lastBsodPct = pct;
          setBsodPct(pct);
        }
      } else if (nextStage === 'reboot') {
        const t = (elapsed - 7100) / (12700 - 7100);
        const pct = computeRebootPercent(t);
        if (pct !== lastRebootPct) {
          lastRebootPct = pct;
          setRebootPct(pct);
        }
        const logs = Math.min(5, Math.max(1, 1 + Math.floor(t * 5.1)));
        if (logs !== lastLogCount) {
          lastLogCount = logs;
          setRebootLogCount(logs);
        }
      }

      if (!fadeTriggered && elapsed >= 13960) {
        fadeTriggered = true;
        setFadingBack(true);
      }

      const ctx = canvas?.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        if (nextStage !== 'glitch') {
          ctx.clearRect(0, 0, vw, vh);
        } else if (reducedMotion) {
          const alpha = Math.min(1, elapsed / 1200);
          ctx.clearRect(0, 0, vw, vh);
          ctx.fillStyle = `rgba(3, 4, 6, ${alpha.toFixed(3)})`;
          ctx.fillRect(0, 0, vw, vh);
        } else if (elapsed < 1150) {
          // Phase 1 (0..1150ms): Violent hard PC freeze + RGB tearing & flickering dead blocks
          ctx.clearRect(0, 0, vw, vh);
          const tearCount = elapsed < 420 ? 18 : 26;
          for (let i = 0; i < tearCount; i += 1) {
            const ty = Math.random() * vh;
            const th = 2 + Math.random() * 22;
            const tw = vw * (0.18 + Math.random() * 0.82);
            const tx = Math.random() * Math.max(1, vw - tw);
            const r = Math.random();
            ctx.fillStyle =
              r < 0.45
                ? 'rgba(0, 0, 0, 0.92)'
                : r < 0.65
                  ? 'rgba(255, 18, 56, 0.48)'
                  : r < 0.82
                    ? 'rgba(0, 220, 255, 0.36)'
                    : 'rgba(255, 255, 255, 0.32)';
            ctx.fillRect(tx, ty, tw, th);
          }
          // Brief harsh white/blue video-driver crash flashes
          if (Math.random() < 0.22) {
            ctx.fillStyle =
              Math.random() < 0.5 ? 'rgba(0, 82, 165, 0.32)' : 'rgba(255, 255, 255, 0.16)';
            ctx.fillRect(0, 0, vw, vh);
          }
          ctx.strokeStyle = 'rgba(255, 24, 64, 0.72)';
          ctx.lineWidth = 4;
          ctx.strokeRect(2, 2, vw - 4, vh - 4);
        } else {
          // Phase 2 (1150..3350ms): Rapid VRAM corruption & pixel collapse into pitch black
          const erodeLinear = Math.max(0, Math.min(1, (elapsed - 1150) / 2150));
          const erodeT = Math.pow(erodeLinear, 1.25);

          ctx.clearRect(0, 0, vw, vh);
          if (erodeLinear >= 1) {
            ctx.fillStyle = '#020305';
            ctx.fillRect(0, 0, vw, vh);
          } else {
            ctx.fillStyle = '#020305';
            for (let idx = 0; idx < totalCells; idx += 1) {
              const cur = cellState[idx];
              if (cur === 2) {
                const r = Math.floor(idx / cols);
                const c = idx - r * cols;
                ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
              } else if (cur === 1) {
                cellState[idx] = 2;
                const r = Math.floor(idx / cols);
                const c = idx - r * cols;
                ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
              } else if (threshold[idx] <= erodeT) {
                cellState[idx] = 1;
                const r = Math.floor(idx / cols);
                const c = idx - r * cols;
                const px = c * CELL;
                const py = r * CELL;
                const color = GLITCH_COLORS[idx % GLITCH_COLORS.length];
                ctx.fillStyle = color;
                ctx.fillRect(px, py, CELL, CELL);
                ctx.fillStyle = '#020305';

                if (sparks.length < 300 && Math.random() < 0.08) {
                  sparks.push({
                    x: px,
                    y: py,
                    vx: (Math.random() - 0.5) * 110,
                    vy: 50 + Math.random() * 210,
                    size: CELL * (0.7 + Math.random() * 0.8),
                    color,
                    alpha: 0.95,
                  });
                }
              }
            }

            if (Math.random() < 0.45) {
              const ty = Math.random() * vh;
              ctx.fillStyle =
                Math.random() < 0.5
                  ? 'rgba(255, 24, 64, 0.34)'
                  : 'rgba(0, 210, 255, 0.28)';
              ctx.fillRect(0, ty, vw, 3 + Math.random() * 8);
            }

            const pct = Math.min(100, Math.round(erodeLinear * 100));
            ctx.font = '700 12px monospace';
            ctx.fillStyle = 'rgba(255, 42, 74, 0.94)';
            ctx.fillText(`${COPY[lang].purge} ${pct}%`, 16, vh - 16);
          }

          for (let i = sparks.length - 1; i >= 0; i -= 1) {
            const sp = sparks[i];
            sp.vy += 450 * dt;
            sp.x += sp.vx * dt;
            sp.y += sp.vy * dt;
            sp.alpha -= dt * 1.5;
            if (sp.alpha <= 0.02 || sp.y > vh + 20) {
              sparks.splice(i, 1);
              continue;
            }
            ctx.globalAlpha = sp.alpha;
            ctx.fillStyle = sp.color;
            ctx.fillRect(sp.x, sp.y, sp.size, sp.size);
          }
          ctx.globalAlpha = 1;
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);
      stopSound();
      if (root) root.inert = prevInert;
    };
  }, [open, lang]);

  if (!open || typeof document === 'undefined') return null;

  const text = COPY[lang];
  const barBlocks = 24;
  const filledBlocks = Math.round((rebootPct / 100) * barBlocks);
  const asciiBar =
    '#'.repeat(filledBlocks) + '-'.repeat(Math.max(0, barBlocks - filledBlocks));

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={text.restoredTitle}
      className={`zonyx-self-destruct-layer${fadingBack ? ' is-restoring' : ''}`}
    >
      <canvas ref={canvasRef} className="zonyx-self-destruct-canvas" />

      {stage === 'bsod' && (
        <div className="zonyx-bsod-screen">
          <div className="zonyx-bsod-inner">
            <div className="zonyx-bsod-sad">:(</div>
            <p className="zonyx-bsod-title">{text.bsodTitle}</p>
            <p className="zonyx-bsod-body">{text.bsodBody}</p>
            <p className="zonyx-bsod-pct">
              {bsodPct} % {text.bsodComplete}
            </p>
            <div className="zonyx-bsod-meta">
              <div className="zonyx-bsod-qr" aria-hidden="true" />
              <div className="zonyx-bsod-codes">
                <span>{text.bsodStop}</span>
                <span>{text.bsodModule}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {stage === 'nosignal' && (
        <div className="zonyx-nosignal-screen">
          <div className="zonyx-nosignal-osd">{text.noSignal}</div>
        </div>
      )}

      {(stage === 'reboot' || stage === 'jk') && (
        <div className="zonyx-reboot-screen">
          <div className="zonyx-reboot-terminal">
            <div className="zonyx-reboot-header">{text.rebootHeader}</div>
            <div className="zonyx-reboot-title">
              <span>{text.rebootTitle}</span>
              <span className="zonyx-self-destruct-cursor" aria-hidden="true">
                █
              </span>
            </div>

            <div className="zonyx-reboot-bar-wrap" aria-label={`REBOOT ${rebootPct}%`}>
              <div className="zonyx-reboot-bar-track">
                <div
                  className="zonyx-reboot-bar-fill"
                  style={{ width: `${rebootPct}%` }}
                />
              </div>
              <div className="zonyx-reboot-bar-readout">
                <span>REBOOT [{asciiBar}]</span>
                <span>{String(rebootPct).padStart(3, ' ')}%</span>
              </div>
            </div>

            <div className="zonyx-reboot-logs">
              {text.rebootLogs.slice(0, rebootLogCount).map((line) => (
                <div key={line} className="zonyx-reboot-log-line">
                  {line}
                </div>
              ))}
            </div>
          </div>

          {stage === 'jk' && (
            <div className="zonyx-self-destruct-jk">
              <div className="zonyx-self-destruct-jk-main">
                <span>{text.jk}</span>
                <span className="zonyx-self-destruct-cursor" aria-hidden="true">
                  _
                </span>
              </div>
              <div className="zonyx-self-destruct-jk-sub">{text.jkSub}</div>
            </div>
          )}
        </div>
      )}
    </div>,
    document.body
  );
};
