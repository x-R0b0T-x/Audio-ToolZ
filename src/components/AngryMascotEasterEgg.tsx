import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import angryMascotRawUrl from '../vault/v4k9m2p7?url';
import { ANGRY_EGG_DURATION_MS, playAngryGlitchSound } from '../audio/angryGlitchSound';
import { t, useI18n } from '../i18n';
import { discoverEasterEgg } from '../utils/easterEggTracker.mjs';
import { resolveVaultUrl } from '../utils/vault';
import './angryMascotEasterEgg.css';

interface AngryMascotEasterEggProps {
  open: boolean;
  onClose: () => void;
}

interface PixelShard {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  tintRed: boolean;
}

export const AngryMascotEasterEgg: React.FC<AngryMascotEasterEggProps> = ({
  open,
  onClose,
}) => {
  useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    discoverEasterEgg('angry-soundcard');

    const stopSound = playAngryGlitchSound();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startedAt = performance.now();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    let disposed = false;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    void resolveVaultUrl(angryMascotRawUrl, 'image/webp').then((src) => {
      if (!disposed) img.src = src;
    }).catch(() => {});

    // Offscreen pre-cropped close-up circular ZØNYX buffer (720x720) for super-fast per-column melting + tearing
    const SRC_SIZE = 720;
    const offscreen = document.createElement('canvas');
    offscreen.width = SRC_SIZE;
    offscreen.height = SRC_SIZE;
    const offCtx = offscreen.getContext('2d');
    let imageReady = false;

    const prepareCloseUpSource = () => {
      if (!offCtx) return;
      offCtx.clearRect(0, 0, SRC_SIZE, SRC_SIZE);
      offCtx.save();
      // Circular crimson close-up crop focused tight on ZØNYX's head, angry red eyes, and glowing red circle
      const cx = SRC_SIZE / 2;
      const cy = SRC_SIZE / 2;
      const r = SRC_SIZE * 0.475;
      offCtx.beginPath();
      offCtx.arc(cx, cy, r, 0, Math.PI * 2);
      offCtx.closePath();
      offCtx.clip();

      // Close-up zoom (1.26x) slightly shifted up so ZØNYX's furious red eyes dominate the frame
      const drawW = SRC_SIZE * 1.26;
      const drawH = SRC_SIZE * 1.26;
      const drawX = (SRC_SIZE - drawW) / 2;
      const drawY = (SRC_SIZE - drawH) / 2 + SRC_SIZE * 0.075;
      offCtx.drawImage(img, drawX, drawY, drawW, drawH);

      // Subtle red inner rim glow inside the circle
      const rimGrad = offCtx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
      rimGrad.addColorStop(0, 'rgba(255, 0, 24, 0)');
      rimGrad.addColorStop(0.86, 'rgba(255, 16, 40, 0.24)');
      rimGrad.addColorStop(1, 'rgba(255, 24, 52, 0.92)');
      offCtx.fillStyle = rimGrad;
      offCtx.fillRect(0, 0, SRC_SIZE, SRC_SIZE);
      offCtx.restore();

      // Glowing crimson outer ring
      offCtx.save();
      offCtx.beginPath();
      offCtx.arc(cx, cy, r - 2, 0, Math.PI * 2);
      offCtx.lineWidth = 6;
      offCtx.strokeStyle = '#ff1e38';
      offCtx.shadowColor = '#ff1430';
      offCtx.shadowBlur = 24;
      offCtx.stroke();
      offCtx.restore();

      imageReady = true;
    };

    if (img.complete && img.naturalWidth > 0) {
      prepareCloseUpSource();
    } else {
      img.onload = prepareCloseUpSource;
    }

    // Per-column melt parameters for classic creepypasta downward disintegration
    const NUM_COLS = 144;
    const colDelay = new Float32Array(NUM_COLS);
    const colSpeed = new Float32Array(NUM_COLS);
    const colJitter = new Float32Array(NUM_COLS);
    for (let i = 0; i < NUM_COLS; i++) {
      // Center and eyes linger slightly longer while outer edges begin melting first for creepier stare
      const distFromCenter = Math.abs(i / (NUM_COLS - 1) - 0.5) * 2;
      colDelay[i] = (1 - distFromCenter) * 0.24 + Math.random() * 0.34;
      colSpeed[i] = 0.65 + Math.random() * 1.45;
      colJitter[i] = (Math.random() - 0.5) * 26;
    }

    const shards: PixelShard[] = [];
    let rafId = 0;
    let lastFrameAt = startedAt;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      onCloseRef.current();
    };

    const renderFrame = (now: number) => {
      const elapsed = now - startedAt;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameAt) / 1000));
      lastFrameAt = now;

      if (elapsed >= ANGRY_EGG_DURATION_MS) {
        finish();
        return;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        if (canvas.width !== Math.floor(vw * dpr) || canvas.height !== Math.floor(vh * dpr)) {
          canvas.width = Math.floor(vw * dpr);
          canvas.height = Math.floor(vh * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, vw, vh);

          // Timeline phases:
          // 0.00 - 1.65s: Aggressive close-up stare + violent left-right glitch tears
          // 1.65 - 5.65s: Creepypasta downward disintegration + horizontal glitch ripping + falling shards
          // 5.65 - 6.40s: Final dissolve into black & automatic return to Settings
          const dissolveT = Math.max(0, Math.min(1, (elapsed - 1650) / 4000));
          const outroT = Math.max(0, Math.min(1, (elapsed - 5550) / 850));

          if (backdropRef.current) {
            backdropRef.current.style.opacity = String(1 - outroT);
          }

          if (imageReady) {
            // Big intimidating close-up size filling most of the viewport height
            const baseSize = Math.min(vw * 0.84, vh * 0.72, 620);
            const entrancePop =
              elapsed < 220
                ? 0.72 + (elapsed / 220) * 0.36
                : 1.0 + Math.sin(elapsed * 0.011) * 0.018 + dissolveT * 0.05;
            const size = baseSize * (reducedMotion ? 1 : entrancePop);

            // Continuous intense facial tremble + heavier glitch spikes
            const glitchSpike = Math.random() < (0.32 + dissolveT * 0.42);
            const shakeAmp = reducedMotion
              ? 0
              : elapsed < 480
                ? 22 * (1 - elapsed / 480) + 9
                : glitchSpike
                  ? 18 + dissolveT * 16
                  : 8.5;
            const shakeX = (Math.random() - 0.5) * 2 * shakeAmp;
            const shakeY = (Math.random() - 0.5) * 2 * (shakeAmp * 0.72);

            const drawX = (vw - size) / 2 + shakeX;
            const drawY = (vh - size) / 2 - vh * 0.04 + shakeY;

            // Background crimson radial glow pulsing behind close-up ZØNYX
            const glowAlpha = Math.max(0, (0.52 + (glitchSpike ? 0.24 : 0)) * (1 - dissolveT * 0.85));
            if (glowAlpha > 0.01) {
              const g = ctx.createRadialGradient(
                vw / 2,
                drawY + size / 2,
                size * 0.12,
                vw / 2,
                drawY + size / 2,
                size * 0.72
              );
              g.addColorStop(0, `rgba(255, 16, 40, ${glowAlpha.toFixed(3)})`);
              g.addColorStop(0.6, `rgba(140, 0, 18, ${(glowAlpha * 0.42).toFixed(3)})`);
              g.addColorStop(1, 'rgba(0, 0, 0, 0)');
              ctx.fillStyle = g;
              ctx.fillRect(0, 0, vw, vh);
            }

            if (dissolveT <= 0.001 || reducedMotion) {
              // Phase 1: Full close-up ZØNYX sliced by aggressive left-right horizontal glitches
              const numSlices = 36;
              const srcSliceH = SRC_SIZE / numSlices;
              const dstSliceH = size / numSlices;

              for (let s = 0; s < numSlices; s++) {
                const tearChance = glitchSpike ? 0.42 : 0.16;
                const offsetX =
                  !reducedMotion && Math.random() < tearChance
                    ? (Math.random() - 0.5) * 2 * (glitchSpike ? 64 : 26)
                    : 0;
                const sy = s * srcSliceH;
                const dy = drawY + s * dstSliceH;

                // Chromatic red ghost offset on torn slices
                if (Math.abs(offsetX) > 10) {
                  ctx.save();
                  ctx.globalAlpha = 0.42;
                  ctx.globalCompositeOperation = 'lighter';
                  ctx.drawImage(
                    offscreen,
                    0,
                    sy,
                    SRC_SIZE,
                    srcSliceH + 1,
                    drawX + offsetX * 1.45,
                    dy,
                    size,
                    dstSliceH + 1
                  );
                  ctx.restore();
                }

                ctx.drawImage(
                  offscreen,
                  0,
                  sy,
                  SRC_SIZE,
                  srcSliceH + 1,
                  drawX + offsetX,
                  dy,
                  size,
                  dstSliceH + 1
                );
              }
            } else {
              // Phase 2: Creepypasta downward pixel-column melt + chaotic left-right horizontal tears
              const srcColW = SRC_SIZE / NUM_COLS;
              const dstColW = size / NUM_COLS;

              // Pre-compute random horizontal tear bands for left-right glitching during melt
              const numBands = 18;
              const bandShift = new Float32Array(numBands);
              for (let b = 0; b < numBands; b++) {
                const tearProb = glitchSpike ? 0.55 : 0.25;
                bandShift[b] =
                  Math.random() < tearProb
                    ? (Math.random() - 0.5) * 2 * (28 + dissolveT * 88)
                    : 0;
              }

              for (let c = 0; c < NUM_COLS; c++) {
                const localT = Math.max(0, (dissolveT - colDelay[c]) / (1 - colDelay[c] * 0.72));
                if (localT >= 1.12) continue;

                // Non-linear gravity acceleration downward
                const fallDistance = localT * localT * (vh * 0.92) * colSpeed[c];
                // Top edge erodes downward while bottom stretches/drips down
                const topCropFrac = Math.min(0.98, Math.pow(localT, 1.35) * 1.15);
                const sy = topCropFrac * SRC_SIZE;
                const sh = Math.max(2, SRC_SIZE - sy);
                const visibleDstH = (sh / SRC_SIZE) * size;
                const stretch = 1 + localT * 0.42;
                const colAlpha = Math.max(0, 1 - Math.pow(localT, 1.8));
                if (colAlpha <= 0.02) continue;

                // Slice each melting column across horizontal bands so left-right glitches tear across it
                const subSlices = 6;
                const subSrcH = sh / subSlices;
                const subDstH = (visibleDstH * stretch) / subSlices;
                const colBaseX = drawX + c * dstColW + colJitter[c] * localT * localT;
                const colBaseY = drawY + topCropFrac * size + fallDistance;

                ctx.globalAlpha = colAlpha;
                for (let k = 0; k < subSlices; k++) {
                  const bandIdx = Math.min(
                    numBands - 1,
                    Math.floor(((sy + k * subSrcH) / SRC_SIZE) * numBands)
                  );
                  const hGlitch = bandShift[bandIdx];
                  const dy = colBaseY + k * subDstH;
                  if (dy > vh + 40) continue;

                  ctx.drawImage(
                    offscreen,
                    c * srcColW,
                    sy + k * subSrcH,
                    srcColW + 0.6,
                    subSrcH + 0.8,
                    colBaseX + hGlitch,
                    dy,
                    dstColW + 0.6,
                    subDstH + 0.8
                  );
                }

                // Spawn falling torn pixel blocks detaching from the melting column
                if (localT > 0.06 && localT < 0.92 && shards.length < 240 && Math.random() < 0.085) {
                  const shardH = 8 + Math.random() * 24;
                  const shardW = 6 + Math.random() * 18;
                  const pickY = sy + Math.random() * Math.max(4, sh - shardH);
                  shards.push({
                    sx: Math.min(SRC_SIZE - shardW, c * srcColW),
                    sy: Math.min(SRC_SIZE - shardH, pickY),
                    sw: shardW,
                    sh: shardH,
                    x: colBaseX + (Math.random() - 0.5) * 32,
                    y: drawY + (pickY / SRC_SIZE) * size + fallDistance * 0.65,
                    vx: (Math.random() - 0.5) * 140,
                    vy: 140 + Math.random() * 440,
                    alpha: 0.95,
                    tintRed: Math.random() < 0.35,
                  });
                }
              }
              ctx.globalAlpha = 1;
            }

            // Update & draw crumbling downward-falling pixel shards
            for (let i = shards.length - 1; i >= 0; i--) {
              const s = shards[i];
              s.vy += 680 * dt;
              s.x += s.vx * dt + (glitchSpike ? (Math.random() - 0.5) * 24 : 0);
              s.y += s.vy * dt;
              s.alpha -= dt * 0.62;
              if (s.alpha <= 0.02 || s.y > vh + 40) {
                shards.splice(i, 1);
                continue;
              }
              ctx.save();
              ctx.globalAlpha = Math.max(0, s.alpha * (1 - outroT));
              ctx.drawImage(offscreen, s.sx, s.sy, s.sw, s.sh, s.x, s.y, s.sw * 1.15, s.sh * 1.15);
              if (s.tintRed) {
                ctx.fillStyle = 'rgba(255, 20, 48, 0.45)';
                ctx.fillRect(s.x, s.y, s.sw * 1.15, s.sh * 1.15);
              }
              ctx.restore();
            }

            // Harsh creepypasta VHS/digital static bars flashing left-right across the screen
            if (!reducedMotion && (glitchSpike || dissolveT > 0.25)) {
              const barCount = glitchSpike ? 9 : 3;
              for (let b = 0; b < barCount; b++) {
                const by = Math.random() * vh;
                const bh = 2 + Math.random() * (glitchSpike ? 14 : 5);
                const bw = vw * (0.18 + Math.random() * 0.65);
                const bx = Math.random() * (vw - bw);
                ctx.fillStyle =
                  Math.random() < 0.65
                    ? `rgba(255, 20, 48, ${(0.12 + Math.random() * 0.32) * (1 - outroT)})`
                    : `rgba(0, 0, 0, ${(0.55 + Math.random() * 0.35) * (1 - outroT)})`;
                ctx.fillRect(bx, by, bw, bh);
              }
            }
          }

          // Animate the creepypasta message (left-right glitch + downward melt & vanish at the end)
          if (messageRef.current) {
            const msgFade = Math.max(0, 1 - Math.max(0, (elapsed - 4600) / 1100));
            const msgDrop = Math.max(0, (elapsed - 4100) / 1600);
            const msgGlitchX =
              !reducedMotion && Math.random() < (0.24 + dissolveT * 0.45)
                ? (Math.random() - 0.5) * (24 + dissolveT * 52)
                : 0;
            const msgSkew =
              !reducedMotion && Math.abs(msgGlitchX) > 10 ? (Math.random() - 0.5) * 14 : 0;
            messageRef.current.style.opacity = String(msgFade);
            messageRef.current.style.transform = `translate3d(${msgGlitchX.toFixed(1)}px, ${(
              msgDrop *
              msgDrop *
              90
            ).toFixed(1)}px, 0) skewX(${msgSkew.toFixed(1)}deg)`;
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);
      stopSound();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      ref={backdropRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="zonyx-angry-egg-title"
      className="zonyx-angry-egg-backdrop"
    >
      <div className="zonyx-angry-egg-scanlines" aria-hidden="true" />
      <canvas
        ref={canvasRef}
        className="zonyx-angry-egg-canvas"
        aria-label={t('settings.angryAlt')}
      />
      <p
        ref={messageRef}
        id="zonyx-angry-egg-title"
        className="zonyx-angry-egg-message"
      >
        {t('settings.angryMsg')}
      </p>
    </div>,
    document.body
  );
};
