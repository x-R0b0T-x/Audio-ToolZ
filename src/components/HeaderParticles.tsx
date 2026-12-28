import { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/engine';
import { waveLevel, waveOffset } from '../utils/headerWaveMath.mjs';
import { BloomRibbonRenderer } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import './headerParticles.css';

const PAD = 64;
const HEIGHT = 144;
const MID = HEIGHT / 2;
const MAX_AMP = 24;
const MAX_SEGMENTS = 90;
const TRAIL_LEN = 136;

type Branch = { at: number; dir: number; len: number; life: number; violet: boolean; seed: number[] };
type ClashSpark = { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: string; size: number };
type ClashRing = { r: number; maxR: number; life: number; color: string };

type Arc = {
  lowTrail: Float32Array;
  hiTrail: Float32Array;
  lpScratch: Float32Array;
  hpScratch: Float32Array;
  lowFilter1: number;
  lowFilter2: number;
  hiLp1: number;
  hiLp2: number;
  lowAgc: number;
  hiAgc: number;
  scrollFrac: number;
  avg: number;
  lowPulse: number;
  highAvg: number;
  highEnv: number;
  cool: number;
  highCool: number;
  branches: Branch[];
};

const newArc = (): Arc => ({
  lowTrail: new Float32Array(TRAIL_LEN),
  hiTrail: new Float32Array(TRAIL_LEN),
  lpScratch: new Float32Array(1024),
  hpScratch: new Float32Array(1024),
  lowFilter1: 0,
  lowFilter2: 0,
  hiLp1: 0,
  hiLp2: 0,
  lowAgc: 0.04,
  hiAgc: 0.03,
  scrollFrac: 0,
  avg: 0,
  lowPulse: 0,
  highAvg: 0,
  highEnv: 0,
  cool: 0,
  highCool: 0,
  branches: [],
});

const resetArc = (a: Arc) => {
  a.branches.length = 0;
  a.lowTrail.fill(0);
  a.hiTrail.fill(0);
  a.lowFilter1 = 0;
  a.lowFilter2 = 0;
  a.hiLp1 = 0;
  a.hiLp2 = 0;
  a.lowAgc = 0.04;
  a.hiAgc = 0.03;
  a.scrollFrac = 0;
  a.avg = 0;
  a.lowPulse = 0;
  a.highAvg = 0;
  a.highEnv = 0;
  a.cool = 0;
  a.highCool = 0;
};

const sampleTrail = (trail: Float32Array, normX: number): number => {
  const pos = Math.max(0, Math.min(TRAIL_LEN - 1, normX * (TRAIL_LEN - 1)));
  const i0 = Math.floor(pos);
  const i1 = Math.min(TRAIL_LEN - 1, i0 + 1);
  const f = pos - i0;
  return trail[i0] * (1 - f) + trail[i1] * f;
};

export function HeaderParticles({
  force2d = false,
  mode = 'bilateral',
}: {
  force2d?: boolean;
  mode?: 'bilateral' | 'right-duel';
} = {}) {
  const [gpuEnabled] = useGpuMode();
  const gpuActive = !force2d && gpuEnabled && isWebGL2Available();
  const host = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const waveCanvases = Array.from(node.querySelectorAll<HTMLCanvasElement>('canvas[data-side="left"], canvas[data-side="right"]'));
    const clashCanvas = node.querySelector<HTMLCanvasElement>('canvas[data-side="clash"]');
    const canvases = waveCanvases;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const arcs = canvases.map(() => newArc());
    const clashSparks: ClashSpark[] = [];
    const clashRings: ClashRing[] = [];
    let clashEnergy = 0;
    let clashCooldown = 0;
    let frame = 0;
    let last = 0;
    let phase = 0;
    const levels = [0, 0];

    const glRenderers = gpuActive
      ? canvases.map(c => {
          try {
            return new BloomRibbonRenderer(c);
          } catch {
            return null;
          }
        })
      : [];

    const clear = () => {
      canvases.forEach((c, idx) => {
        const glr = glRenderers[idx];
        if (glr) glr.clear();
        else c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
      });
      if (clashCanvas) {
        clashCanvas.getContext('2d')?.clearRect(0, 0, clashCanvas.width, clashCanvas.height);
      }
      clashSparks.length = 0;
      clashRings.length = 0;
      clashEnergy = 0;
    };

    let lastLeft = -1;
    let lastRight = -1;
    let lastRightBound = -1;
    const resize = () => {
      const r = node.getBoundingClientRect();
      lastLeft = r.left;
      lastRight = r.right;
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (mode === 'right-duel') {
        const rightGroup = node
          .closest('header')
          ?.querySelector<HTMLElement>('[data-testid="header-right-controls"]');
        const firstBtn = rightGroup?.firstElementChild as HTMLElement | null;
        const bound = firstBtn ? firstBtn.getBoundingClientRect().left : innerWidth - 110;
        lastRightBound = bound;
        const span = Math.max(0, Math.round(bound - r.right));
        node.style.setProperty('--duel-span', `${span}px`);
        const allDuel = clashCanvas ? [...canvases, clashCanvas] : canvases;
        allDuel.forEach((c) => {
          c.style.width = `${span + 2 * PAD}px`;
          c.style.height = `${HEIGHT}px`;
          c.width = Math.round((span + 2 * PAD) * dpr);
          c.height = Math.round(HEIGHT * dpr);
        });
        return;
      }
      canvases.forEach((c, i) => {
        const width = Math.max(0, Math.min(360, i === 0 ? r.left - 12 : innerWidth - r.right - 12));
        c.style.width = `${width + 2 * PAD}px`;
        c.style.height = `${HEIGHT}px`;
        c.width = Math.round((width + 2 * PAD) * dpr);
        c.height = Math.round(HEIGHT * dpr);
      });
    };

    const observer = new ResizeObserver(resize);
    observer.observe(node);
    window.addEventListener('resize', resize);
    resize();
    const initRaf = requestAnimationFrame(resize);

    const stroke2d = (
      ctx: CanvasRenderingContext2D,
      pts: number[][],
      style: string | CanvasGradient,
      lineWidth: number,
      blur: number,
      alpha: number,
      glow: string
    ) => {
      if (pts.length < 2 || alpha <= 0.01) return;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.strokeStyle = style;
      ctx.shadowColor = glow;
      ctx.shadowBlur = blur;
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.stroke();
    };

    const tick = (now: number) => {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
      last = now;
      const curRect = node.getBoundingClientRect();
      const rightGroup =
        mode === 'right-duel'
          ? node.closest('header')?.querySelector<HTMLElement>('[data-testid="header-right-controls"]')
          : null;
      const curRightBound =
        mode === 'right-duel'
          ? (rightGroup?.firstElementChild as HTMLElement | null)?.getBoundingClientRect().left ?? -1
          : -1;
      if (
        Math.abs(curRect.left - lastLeft) > 2 ||
        Math.abs(curRect.right - lastRight) > 2 ||
        (mode === 'right-duel' && Math.abs(curRightBound - lastRightBound) > 2)
      ) {
        resize();
      }
      if (!audioEngine.isPlaying || reduced.matches || document.hidden) {
        levels[0] = 0;
        levels[1] = 0;
        clear();
        arcs.forEach(resetArc);
        frame = requestAnimationFrame(tick);
        return;
      }

      const m = audioEngine.readLiveMeters();
      const sides = [
        [m.leftRms, m.leftPeak],
        [m.rightRms, m.rightPeak],
      ];
      sides.forEach(([rms, peak], i) => {
        const target = rms < 0.0012 ? 0 : waveLevel(true, rms, Math.max(rms, peak * 0.45));
        levels[i] += (target - levels[i]) * (1 - Math.exp(-dt / (target > levels[i] ? 0.012 : 0.08)));
      });
      const loud = Math.max(m.leftRms, m.rightRms);
      const top = Math.max(m.leftPeak, m.rightPeak);
      const motion = waveLevel(true, loud, Math.max(loud, top * 0.45));
      phase += dt * (16 + 20 * motion);

      if (Math.max(levels[0], levels[1]) < 0.002) {
        clear();
        arcs.forEach(resetArc);
        frame = requestAnimationFrame(tick);
        return;
      }

      const spectrum = audioEngine.readStereoSpectrumSnapshots();
      const waveforms = audioEngine.readStereoWaveformSnapshots();
      const themeAttr = document.documentElement.getAttribute('data-theme');
      const isMatrix = themeAttr === 'matrix';
      const isFoundry = themeAttr === 'foundry';
      const isCandy = themeAttr === 'candy';
      const isMetallic = themeAttr === 'metallic';
      const isDream = themeAttr === 'dream';

      canvases.forEach((c, i) => {
        const arc = arcs[i];
        const level = levels[i];
        if (!arc || level < 0.002) {
          if (arc) resetArc(arc);
          glRenderers[i]?.clear();
          return;
        }

        const surface = parseFloat(c.style.width);
        const width = surface - 2 * PAD;
        if (!(width >= 2)) return;

        const n = Math.max(6, Math.min(MAX_SEGMENTS, Math.round(width / 14)));
        const step = width / n;
        const bins = i === 0 ? spectrum.left : spectrum.right;
        const wave = i === 0 ? waveforms.left : waveforms.right;
        const wLen = wave.length;

        if (arc.lpScratch.length < wLen) {
          arc.lpScratch = new Float32Array(wLen);
          arc.hpScratch = new Float32Array(wLen);
        }

        // Split live waveform cleanly: deep Bass (25..190 Hz -> Violet) vs crisp Treble (2.2..16 kHz -> Green)
        let lp1 = arc.lowFilter1;
        let lp2 = arc.lowFilter2;
        let hp1 = arc.hiLp1;
        let hp2 = arc.hiLp2;
        let lowSq = 0;
        let hiSq = 0;
        let lowFramePeak = 0;
        let hiFramePeak = 0;

        for (let j = 0; j < wLen; j++) {
          const v = wave[j];
          lp1 += 0.036 * (v - lp1);
          lp2 += 0.036 * (lp1 - lp2);
          arc.lpScratch[j] = lp2;
          const absL = Math.abs(lp2);
          lowSq += lp2 * lp2;
          if (absL > lowFramePeak) lowFramePeak = absL;

          hp1 += 0.34 * (v - hp1);
          hp2 += 0.34 * (hp1 - hp2);
          const hp = v - hp2;
          arc.hpScratch[j] = hp;
          const absH = Math.abs(hp);
          hiSq += hp * hp;
          if (absH > hiFramePeak) hiFramePeak = absH;
        }
        arc.lowFilter1 = lp1;
        arc.lowFilter2 = lp2;
        arc.hiLp1 = hp1;
        arc.hiLp2 = hp2;

        // Strictly separated spectrum energy: Bass (bins 1..5) for Violet, Treble (bins 42..240) for Green
        let sub = 0;
        let subCount = 0;
        for (let j = 1; j <= 5 && j < bins.length; j++) {
          sub += bins[j];
          subCount++;
        }
        const bass = subCount ? sub / (subCount * 255) : 0;
        const lowHit = Math.max(0, (bass - arc.avg) * 4.8);
        const lowRms = wLen ? Math.sqrt(lowSq / wLen) : 0;
        const rawLowLevel = bass < 0.055 && lowRms < 0.014
          ? 0
          : Math.min(1.25, Math.pow(bass, 1.25) * 0.9 + lowHit * 1.35 + lowRms * 1.9);
        arc.lowPulse += (rawLowLevel - arc.lowPulse) * (1 - Math.exp(-dt / (rawLowLevel > arc.lowPulse ? 0.012 : 0.16)));

        let hiSum = 0;
        let hiPeak = 0;
        let hiCount = 0;
        const hiBandEnd = Math.min(bins.length, 240);
        for (let j = 42; j < hiBandEnd; j++) {
          const v = bins[j];
          hiSum += v;
          if (v > hiPeak) hiPeak = v;
          hiCount++;
        }
        const highs = hiCount ? (0.45 * (hiSum / hiCount) + 0.55 * hiPeak) / 255 : 0;
        const hiTransient = Math.max(0, (highs - arc.highAvg) * 3.8);
        const hiRms = wLen ? Math.sqrt(hiSq / wLen) : 0;
        const rawHiLevel = highs < 0.045 && hiRms < 0.012
          ? 0
          : Math.min(1.25, Math.pow(highs, 1.05) * 1.05 + hiTransient * 1.15 + hiRms * 2.4);
        arc.highEnv += (rawHiLevel - arc.highEnv) * (1 - Math.exp(-dt / (rawHiLevel > arc.highEnv ? 0.014 : 0.12)));
        arc.highAvg += (highs - arc.highAvg) * Math.min(1, dt * 3.4);

        arc.cool -= dt;
        arc.highCool -= dt;
        if (bass - arc.avg > 0.095 && arc.cool <= 0 && arc.branches.length < 6) {
          arc.cool = 0.12;
          for (let q = 0; q < (bass - arc.avg > 0.22 ? 2 : 1); q++) {
            arc.branches.push({
              at: Math.max(1, Math.floor(n * (0.08 + Math.random() * 0.45))),
              dir: Math.random() < 0.5 ? -1 : 1,
              len: Math.max(3, Math.round(n * (0.14 + Math.random() * 0.15))),
              life: 1,
              violet: true,
              seed: Array.from({ length: 12 }, () => Math.random()),
            });
          }
        }
        if (highs - arc.highAvg > 0.1 && arc.highCool <= 0 && arc.branches.length < 6) {
          arc.highCool = 0.14;
          arc.branches.push({
            at: Math.max(1, Math.floor(n * (0.1 + Math.random() * 0.48))),
            dir: Math.random() < 0.5 ? -1 : 1,
            len: Math.max(2, Math.round(n * (0.1 + Math.random() * 0.12))),
            life: 1,
            violet: false,
            seed: Array.from({ length: 12 }, () => Math.random()),
          });
        }
        arc.avg += (bass - arc.avg) * Math.min(1, dt * 3.0);

        // Adaptive AGC for waveform normalization (keeps musical contour legible while still fading to 0 in silence)
        arc.lowAgc = Math.max(lowFramePeak, arc.lowAgc * Math.exp(-dt / 0.65), 0.028);
        arc.hiAgc = Math.max(hiFramePeak, arc.hiAgc * Math.exp(-dt / 0.5), 0.02);

        // Slower, graceful travel speed so every bass swell & treble ripple is clearly legible
        const bassFade = Math.exp(-dt / 1.05);
        const hiFade = Math.exp(-dt / 0.82);
        for (let k = 0; k < TRAIL_LEN; k++) {
          arc.lowTrail[k] *= bassFade;
          arc.hiTrail[k] *= hiFade;
        }

        arc.scrollFrac += dt * (48 + 20 * motion);
        const shift = Math.min(TRAIL_LEN - 1, Math.floor(arc.scrollFrac));
        arc.scrollFrac -= shift;

        const lowGate = Math.min(1.25, arc.lowPulse * 1.3);
        const hiGate = Math.min(1.25, arc.highEnv * 1.35);

        if (wLen > 0) {
          const injectCount = Math.max(1, shift);
          if (shift > 0) {
            arc.lowTrail.copyWithin(shift, 0, TRAIL_LEN - shift);
            arc.hiTrail.copyWithin(shift, 0, TRAIL_LEN - shift);
          }
          const spanSamples = Math.min(wLen, Math.max(24, Math.floor(wLen * 0.48)));
          const startSample = wLen - spanSamples;
          for (let s = 0; s < injectCount; s++) {
            const idx = Math.min(
              wLen - 1,
              startSample + Math.floor(((injectCount - 1 - s) / Math.max(1, injectCount)) * spanSamples)
            );
            const rawLow = Math.max(-1.25, Math.min(1.25, arc.lpScratch[idx] / arc.lowAgc));
            const rawHi = Math.max(-1.25, Math.min(1.25, arc.hpScratch[idx] / arc.hiAgc));
            arc.lowTrail[s] = rawLow * lowGate;
            arc.hiTrail[s] = rawHi * hiGate;
          }
        }

        const isDuel = mode === 'right-duel';
        const ampBoost = isDuel ? 1.22 : 1.0;
        const count = Math.max(2, Math.round(width / 3));
        const pts: number[][] = [];
        const vio: number[][] = [];
        for (let k = 0; k <= count; k++) {
          const u = k / count;
          const x = u * width;
          // In right-duel, each side travels smoothly from its border to the exact center (u = 0.5) where both collide!
          const envelope = isDuel
            ? Math.min(1, x / 5) * (u <= 0.5 ? 1 : Math.max(0, 1 - (u - 0.5) / 0.08))
            : Math.min(1, x / 8) * Math.pow(1 - u, 0.58);
          const trailU = isDuel ? Math.min(1, u * 1.95) : u;
          const hiVal = sampleTrail(arc.hiTrail, trailU);
          const lowVal = sampleTrail(arc.lowTrail, trailU);

          const effAmp = isFoundry && isDuel ? 9.5 : MAX_AMP;
          pts.push([
            x,
            MID + envelope * effAmp * ampBoost * hiVal,
          ]);
          vio.push([x, MID + envelope * effAmp * 1.12 * ampBoost * lowVal]);
        }

        const flip = isDuel ? i === 1 : i === 0;
        const glr = glRenderers[i];
        if (glr) {
          const sx = c.width / surface;
          const sy = c.height / HEIGHT;
          const mapPt = ([x, y]: number[]) => [(flip ? surface - PAD - x : PAD + x) * sx, y * sy];
          const glPts = pts.map(mapPt);
          const glVio = vio.map(mapPt);
          const tSec = now * 0.001;
          const sparkle = Math.min(0.65, (isDuel ? 0.22 : 0.14) + level * 0.42);
          const vioAlpha = arc.lowPulse < 0.02 ? 0 : Math.min(1.0, 0.18 + arc.lowPulse * 0.92);
          const grnAlpha = arc.highEnv < 0.02 ? 0 : Math.min(1.0, 0.18 + arc.highEnv * 0.92);

          const lowStart: [number, number, number] = isFoundry
            ? [1.0, 0.42, 0.08]
            : isCandy
              ? [1.0, 0.43, 0.78]
              : isMetallic
                ? [1.0, 0.62, 0.14]
                : isDream
                  ? [0.24, 0.66, 1.0]
                  : isMatrix
                    ? [0.55, 1.0, 0.68]
                    : [0.92, 0.38, 1.0];
          const lowEnd: [number, number, number] = isFoundry
            ? [0.85, 0.16, 0.02]
            : isCandy
              ? [0.76, 0.56, 1.0]
              : isMetallic
                ? [0.85, 0.38, 0.02]
                : isDream
                  ? [0.10, 0.48, 0.90]
                  : isMatrix
                    ? [0.05, 0.88, 0.28]
                    : [0.68, 0.14, 1.0];
          const hiStart: [number, number, number] = isFoundry
            ? [1.0, 0.88, 0.42]
            : isCandy
              ? [0.22, 0.84, 1.0]
              : isMetallic
                ? [0.15, 0.78, 1.0]
                : isDream
                  ? [0.96, 0.99, 1.0]
                  : [0.30, 1.0, 0.16];
          const hiEnd: [number, number, number] = isFoundry
            ? [1.0, 0.52, 0.08]
            : isCandy
              ? [0.36, 0.95, 0.78]
              : isMetallic
                ? [0.06, 0.54, 0.92]
                : isDream
                  ? [0.49, 0.89, 0.95]
                  : [0.12, 0.96, 0.08];

          glr.beginFrame(c.width, c.height);
          glr.drawRibbon(glVio, ((isDuel ? 3.6 : 2.8) + arc.lowPulse * 1.8) * sx, lowStart, lowEnd, vioAlpha, tSec, sparkle);

          for (let q = arc.branches.length - 1; q >= 0; q--) {
            const br = arc.branches[q];
            br.life -= dt / 0.16;
            const sourceCurve = br.violet ? vio : pts;
            const anchor = sourceCurve[Math.min(count - 1, Math.round((br.at / n) * count))];
            if (br.life <= 0 || !anchor) {
              arc.branches.splice(q, 1);
              continue;
            }
            let px = anchor[0];
            let py = anchor[1];
            const bp: number[][] = [mapPt([px, py])];
            for (let s = 1; s <= br.len; s++) {
              px += step * 0.9;
              py += br.dir * step * (0.32 + 0.52 * br.seed[s % 12]) * (s % 2 ? 1 : -0.4);
              py = isFoundry && isDuel ? Math.max(MID - 11, Math.min(MID + 11, py)) : Math.max(8, Math.min(HEIGHT - 8, py));
              bp.push(mapPt([px, py]));
            }
            const cStart = br.violet ? lowStart : hiStart;
            const cEnd = br.violet ? lowEnd : hiEnd;
            glr.drawRibbon(bp, (isDuel ? 2.4 : 1.9) * sx, cStart, cEnd, Math.min(1.0, br.life * 0.95), tSec, 0.42);
          }

          glr.drawRibbon(glPts, ((isDuel ? 3.1 : 2.4) + arc.highEnv * 1.5) * sx, hiStart, hiEnd, grnAlpha, tSec, sparkle);
          const dynamicBloom = (isDuel ? 0.72 : 0.48) + level * 0.34 + Math.max(arc.lowPulse, arc.highEnv) * 0.18;
          glr.endFrame(dynamicBloom);
          return;
        }

        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.save();
        ctx.scale(c.width / surface, c.height / HEIGHT);
        if (flip) {
          ctx.translate(surface, 0);
          ctx.scale(-1, 1);
        }
        ctx.translate(PAD, 0);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const g = ctx.createLinearGradient(0, 0, width, 0);
        if (isFoundry) {
          g.addColorStop(0, '#fff0ad');
          g.addColorStop(0.55, '#ffad1f');
          g.addColorStop(0.88, isDuel ? '#ff6400b8' : '#ff640077');
          g.addColorStop(1, '#ff640000');
        } else if (isCandy) {
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.45, '#38d6ff');
          g.addColorStop(0.88, isDuel ? '#5cf2c8b8' : '#5cf2c877');
          g.addColorStop(1, '#5cf2c800');
        } else if (isMetallic) {
          g.addColorStop(0, '#d8f7ff');
          g.addColorStop(0.55, '#26c8ff');
          g.addColorStop(0.88, isDuel ? '#0e8be6b8' : '#0e8be677');
          g.addColorStop(1, '#0e8be600');
        } else if (isDream) {
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.45, '#7ee2f2');
          g.addColorStop(0.88, isDuel ? '#3ea8ffb8' : '#3ea8ff77');
          g.addColorStop(1, '#3ea8ff00');
        } else {
          g.addColorStop(0, '#4dff29');
          g.addColorStop(0.55, '#39ff14');
          g.addColorStop(0.88, isDuel ? '#39ff14b8' : '#39ff1477');
          g.addColorStop(1, '#39ff1400');
        }

        const violet = ctx.createLinearGradient(0, 0, width, 0);
        if (isFoundry) {
          violet.addColorStop(0, '#ff8a2b');
          violet.addColorStop(0.55, '#ff5800');
          violet.addColorStop(0.88, isDuel ? '#c93a00b8' : '#a82c0077');
          violet.addColorStop(1, '#ff480000');
        } else if (isCandy) {
          violet.addColorStop(0, '#ffd4f0');
          violet.addColorStop(0.50, '#ff6ec7');
          violet.addColorStop(0.88, isDuel ? '#c390ffb8' : '#c390ff77');
          violet.addColorStop(1, '#ff6ec700');
        } else if (isMetallic) {
          violet.addColorStop(0, '#ffe4a8');
          violet.addColorStop(0.55, '#ff9824');
          violet.addColorStop(0.88, isDuel ? '#d96200b8' : '#d9620077');
          violet.addColorStop(1, '#ff982400');
        } else if (isDream) {
          violet.addColorStop(0, '#e8f6ff');
          violet.addColorStop(0.50, '#3ea8ff');
          violet.addColorStop(0.88, isDuel ? '#1876d2b8' : '#1876d277');
          violet.addColorStop(1, '#3ea8ff00');
        } else if (isMatrix) {
          violet.addColorStop(0, '#8dffae');
          violet.addColorStop(0.55, '#00e043');
          violet.addColorStop(0.88, isDuel ? '#00c83ab8' : '#00a03077');
          violet.addColorStop(1, '#00ff4100');
        } else {
          violet.addColorStop(0, '#c276ff');
          violet.addColorStop(0.55, '#b34dff');
          violet.addColorStop(0.88, isDuel ? '#b34dffb8' : '#922bec77');
          violet.addColorStop(1, '#b34dff00');
        }

        const lowGlowColor = isFoundry ? '#ff5800' : isCandy ? '#ff6ec7' : isMetallic ? '#ff9824' : isDream ? '#3ea8ff' : isMatrix ? '#00ff41' : '#b34dff';
        const hiGlowColor = isFoundry ? '#ffad1f' : isCandy ? '#38d6ff' : isMetallic ? '#26c8ff' : isDream ? '#7ee2f2' : '#39ff14';
        const hiCoreColor = isFoundry ? '#fff0ad' : isCandy ? '#ffffff' : isMetallic ? '#e0f8ff' : isDream ? '#ffffff' : '#dcffd6';
        const lowCoreColor = isFoundry ? '#ffd08a' : isCandy ? '#fff0fa' : isMetallic ? '#ffefc4' : isDream ? '#eaf6ff' : '#f2d9ff';
        const vioAlpha2d = arc.lowPulse < 0.02 ? 0 : Math.min(1.0, 0.18 + arc.lowPulse * 0.92);
        const grnAlpha2d = arc.highEnv < 0.02 ? 0 : Math.min(1.0, 0.18 + arc.highEnv * 0.92);

        // Multi-pass 2D neon bloom: rich outer glow + vivid mid wave + crisp bright core
        stroke2d(ctx, vio, violet, isDuel ? 6.4 : 4.2, isDuel ? 14 : 10, vioAlpha2d * (isDuel ? 0.44 : 0.28), lowGlowColor);
        stroke2d(ctx, vio, violet, isDuel ? 3.0 : 2.3, isDuel ? 7 : 4, vioAlpha2d, lowGlowColor);
        if (isDuel) stroke2d(ctx, vio, lowCoreColor, 1.15, 2, vioAlpha2d * 0.52, lowGlowColor);

        for (let q = arc.branches.length - 1; q >= 0; q--) {
          const br = arc.branches[q];
          br.life -= dt / 0.16;
          const sourceCurve = br.violet ? vio : pts;
          const anchor = sourceCurve[Math.min(count - 1, Math.round((br.at / n) * count))];
          if (br.life <= 0 || !anchor) {
            arc.branches.splice(q, 1);
            continue;
          }
          let px = anchor[0];
          let py = anchor[1];
          const bp: number[][] = [[px, py]];
          for (let s = 1; s <= br.len; s++) {
            px += step * 0.9;
            py += br.dir * step * (0.32 + 0.52 * br.seed[s % 12]) * (s % 2 ? 1 : -0.4);
            py = isFoundry && isDuel ? Math.max(MID - 11, Math.min(MID + 11, py)) : Math.max(8, Math.min(HEIGHT - 8, py));
            bp.push([px, py]);
          }
          const colour = br.violet ? lowGlowColor : hiGlowColor;
          stroke2d(ctx, bp, colour, isDuel ? 2.1 : 1.6, isDuel ? 8 : 5, Math.min(1.0, br.life * 0.95), colour);
        }

        stroke2d(ctx, pts, g, isDuel ? 5.8 : 3.8, isDuel ? 14 : 10, grnAlpha2d * (isDuel ? 0.44 : 0.28), hiGlowColor);
        stroke2d(ctx, pts, g, isDuel ? 2.7 : 2.1, isDuel ? 7 : 4, grnAlpha2d, hiGlowColor);
        if (isDuel) stroke2d(ctx, pts, hiCoreColor, 1.05, 2, grnAlpha2d * 0.52, hiGlowColor);
        ctx.restore();
      });

      // Center collision plasma flare + shockwave rings + sparks where Left & Right waves meet!
      if (mode === 'right-duel' && clashCanvas) {
        const cCtx = clashCanvas.getContext('2d');
        const surface = parseFloat(clashCanvas.style.width);
        const width = surface - 2 * PAD;
        if (cCtx && width >= 20) {
          cCtx.clearRect(0, 0, clashCanvas.width, clashCanvas.height);
          const dprX = clashCanvas.width / surface;
          const dprY = clashCanvas.height / HEIGHT;
          const cx = PAD + width * 0.5;
          const cy = MID;

          const aL = arcs[0];
          const aR = arcs[1];
          // Measure ONLY the wave tips that have physically arrived at the center (last 6 trail samples)
          let leftTipLow = 0, rightTipLow = 0, leftTipHi = 0, rightTipHi = 0;
          if (aL && aR) {
            for (let t = TRAIL_LEN - 6; t < TRAIL_LEN; t++) {
              leftTipLow = Math.max(leftTipLow, Math.abs(aL.lowTrail[t]));
              rightTipLow = Math.max(rightTipLow, Math.abs(aR.lowTrail[t]));
              leftTipHi = Math.max(leftTipHi, Math.abs(aL.hiTrail[t]));
              rightTipHi = Math.max(rightTipHi, Math.abs(aR.hiTrail[t]));
            }
          }
          const leftArrived = Math.max(leftTipLow, leftTipHi);
          const rightArrived = Math.max(rightTipLow, rightTipHi);
          const touching = leftArrived > 0.045 && rightArrived > 0.045;
          const meetLow = touching ? Math.min(leftTipLow, rightTipLow) * 0.7 + (leftTipLow + rightTipLow) * 0.35 : 0;
          const meetHi = touching ? Math.min(leftTipHi, rightTipHi) * 0.7 + (leftTipHi + rightTipHi) * 0.35 : 0;
          const targetClash = touching
            ? Math.min(1.35, Math.max(meetLow, meetHi) * 0.95 + Math.min(meetLow, meetHi) * 0.65)
            : 0;
          clashEnergy += (targetClash - clashEnergy) * (1 - Math.exp(-dt / (targetClash > clashEnergy ? 0.018 : 0.12)));

          clashCooldown -= dt;
          if (targetClash > 0.26 && clashCooldown <= 0) {
            clashCooldown = 0.085;
            const bassDom = meetLow >= meetHi;
            const sparkCount = targetClash > 0.72 ? 6 : 3;
            for (let s = 0; s < sparkCount && clashSparks.length < 36; s++) {
              const ang = (Math.random() - 0.5) * Math.PI * 2;
              const spd = 32 + Math.random() * (65 + targetClash * 70);
              const col =
                s === 0 && targetClash > 0.65
                  ? '#ffffff'
                  : bassDom
                  ? (isMetallic ? '#ff9824' : isDream ? '#3ea8ff' : isMatrix ? '#7dffa0' : '#c276ff')
                  : (isMetallic ? '#26c8ff' : isDream ? '#7ee2f2' : '#39ff14');
              clashSparks.push({
                x: cx + (Math.random() - 0.5) * 4,
                y: cy + (Math.random() - 0.5) * 6,
                vx: Math.cos(ang) * spd * 0.9,
                vy: Math.sin(ang) * spd * 0.68,
                life: 1,
                maxLife: 0.28 + Math.random() * 0.28,
                color: col,
                size: 1.3 + Math.random() * 1.8,
              });
            }
            if (targetClash > 0.55 && clashRings.length < 4) {
              clashRings.push({
                r: 3,
                maxR: 16 + targetClash * 14,
                life: 1,
                color: bassDom ? (isMetallic ? '#ff9824' : isDream ? '#3ea8ff' : isMatrix ? '#00ff41' : '#b34dff') : (isMetallic ? '#26c8ff' : isDream ? '#7ee2f2' : '#39ff14'),
              });
            }
          }

          cCtx.save();
          cCtx.scale(dprX, dprY);
          cCtx.globalCompositeOperation = 'lighter';

          if (clashEnergy > 0.04) {
            const rad = 10 + clashEnergy * 18;
            const bassColor = isMetallic ? 'rgba(255, 152, 36,' : isDream ? 'rgba(62, 168, 255,' : isMatrix ? 'rgba(0, 255, 65,' : 'rgba(196, 82, 255,';
            const trebleColor = isMetallic ? 'rgba(38, 200, 255,' : isDream ? 'rgba(126, 226, 242,' : 'rgba(57, 255, 20,';
            const grad = cCtx.createRadialGradient(cx, cy, 0.5, cx, cy, rad);
            grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.95, clashEnergy * 0.85)})`);
            grad.addColorStop(0.32, meetLow >= meetHi ? `${bassColor} ${Math.min(0.85, clashEnergy * 0.72)})` : `${trebleColor} ${Math.min(0.85, clashEnergy * 0.72)})`);
            grad.addColorStop(0.68, meetLow >= meetHi ? `${trebleColor} ${Math.min(0.45, clashEnergy * 0.36)})` : `${bassColor} ${Math.min(0.45, clashEnergy * 0.36)})`);
            grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            cCtx.fillStyle = grad;
            cCtx.beginPath();
            cCtx.arc(cx, cy, rad, 0, Math.PI * 2);
            cCtx.fill();
          }

          for (let q = clashRings.length - 1; q >= 0; q--) {
            const rg = clashRings[q];
            rg.life -= dt / 0.34;
            if (rg.life <= 0) {
              clashRings.splice(q, 1);
              continue;
            }
            rg.r = 3 + (1 - rg.life) * rg.maxR;
            cCtx.strokeStyle = rg.color;
            cCtx.globalAlpha = rg.life * 0.72;
            cCtx.lineWidth = 1.6 * rg.life;
            cCtx.beginPath();
            cCtx.ellipse(cx, cy, rg.r * 0.65, rg.r, 0, 0, Math.PI * 2);
            cCtx.stroke();
          }

          for (let q = clashSparks.length - 1; q >= 0; q--) {
            const sp = clashSparks[q];
            sp.life -= dt / sp.maxLife;
            if (sp.life <= 0) {
              clashSparks.splice(q, 1);
              continue;
            }
            sp.x += sp.vx * dt;
            sp.y += sp.vy * dt;
            sp.vx *= Math.exp(-dt * 4.5);
            sp.vy *= Math.exp(-dt * 4.5);
            cCtx.globalAlpha = sp.life;
            cCtx.fillStyle = sp.color;
            cCtx.shadowColor = sp.color;
            cCtx.shadowBlur = 6;
            cCtx.beginPath();
            cCtx.arc(sp.x, sp.y, sp.size * sp.life, 0, Math.PI * 2);
            cCtx.fill();
          }

          cCtx.restore();
        }
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(initRaf);
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      clear();
      glRenderers.forEach(r => r?.dispose());
    };
  }, [gpuActive, mode]);

  return (
    <span
      key={`${gpuActive ? 'gl' : '2d'}-${mode}`}
      ref={host}
      className="zonyx-header-particles"
      data-mode={mode}
      aria-hidden="true"
    >
      <span className="zonyx-header-bulb">
        <canvas data-side="left" />
        <canvas data-side="right" />
        {mode === 'right-duel' && <canvas data-side="clash" />}
      </span>
    </span>
  );
}
