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

export function HeaderParticles() {
  const [gpuEnabled] = useGpuMode();
  const gpuActive = gpuEnabled && isWebGL2Available();
  const host = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const canvases = Array.from(node.querySelectorAll('canvas'));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const arcs = canvases.map(() => newArc());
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
    };

    const resize = () => {
      const r = node.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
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
      const isMatrix = document.documentElement.getAttribute('data-theme') === 'matrix';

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

        // Split live waveform into actual bass/low-impact waveform & actual treble/note waveform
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
          lp1 += 0.085 * (v - lp1);
          lp2 += 0.085 * (lp1 - lp2);
          arc.lpScratch[j] = lp2;
          const absL = Math.abs(lp2);
          lowSq += lp2 * lp2;
          if (absL > lowFramePeak) lowFramePeak = absL;

          hp1 += 0.24 * (v - hp1);
          hp2 += 0.24 * (hp1 - hp2);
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

        // Spectrum energy per band for note/hit gating
        let sub = 0;
        let subCount = 0;
        for (let j = 1; j <= 6 && j < bins.length; j++) {
          sub += bins[j];
          subCount++;
        }
        const bass = subCount ? sub / (subCount * 255) : 0;
        const lowHit = Math.max(0, (bass - arc.avg) * 4.4);
        const lowRms = wLen ? Math.sqrt(lowSq / wLen) : 0;
        const targetLow = Math.min(1.15, Math.pow(bass, 1.15) * 0.65 + lowHit * 1.2 + lowRms * 1.4);
        arc.lowPulse += (targetLow - arc.lowPulse) * (1 - Math.exp(-dt / (targetLow > arc.lowPulse ? 0.008 : 0.14)));

        let hiSum = 0;
        let hiPeak = 0;
        let hiCount = 0;
        const hiBandEnd = Math.min(bins.length, 240);
        for (let j = 32; j < hiBandEnd; j++) {
          const v = bins[j];
          hiSum += v;
          if (v > hiPeak) hiPeak = v;
          hiCount++;
        }
        const highs = hiCount ? (0.48 * (hiSum / hiCount) + 0.52 * hiPeak) / 255 : 0;
        const hiTransient = Math.max(0, (highs - arc.highAvg) * 3.4);
        const hiRms = wLen ? Math.sqrt(hiSq / wLen) : 0;
        const targetHigh = Math.min(1.15, Math.pow(highs, 0.9) * 0.95 + hiTransient * 0.95 + hiRms * 1.8);
        arc.highEnv += (targetHigh - arc.highEnv) * (1 - Math.exp(-dt / (targetHigh > arc.highEnv ? 0.01 : 0.095)));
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

        // Travel speed scales gently with loudness; older notes decay smoothly as they move away from the logo
        const bassFade = Math.exp(-dt / 0.42);
        const hiFade = Math.exp(-dt / 0.30);
        for (let k = 0; k < TRAIL_LEN; k++) {
          arc.lowTrail[k] *= bassFade;
          arc.hiTrail[k] *= hiFade;
        }

        arc.scrollFrac += dt * (145 + 65 * motion);
        const shift = Math.min(TRAIL_LEN - 1, Math.floor(arc.scrollFrac));
        arc.scrollFrac -= shift;

        const lowGate = Math.min(1.15, arc.lowPulse * 1.2);
        const hiGate = Math.min(1.15, arc.highEnv * 1.25);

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

        const count = Math.max(2, Math.round(width / 3));
        const pts: number[][] = [];
        const vio: number[][] = [];
        for (let k = 0; k <= count; k++) {
          const u = k / count;
          const x = u * width;
          const envelope = Math.min(1, x / 8) * Math.pow(1 - u, 0.58);
          const hiVal = sampleTrail(arc.hiTrail, u);
          const lowVal = sampleTrail(arc.lowTrail, u);

          pts.push([
            x,
            MID
              + envelope * MAX_AMP * hiVal
              + waveOffset(x, width, phase, arc.highEnv * 0.35) * 0.03,
          ]);
          vio.push([x, MID + envelope * MAX_AMP * 1.15 * lowVal]);
        }

        const glr = glRenderers[i];
        if (glr) {
          const sx = c.width / surface;
          const sy = c.height / HEIGHT;
          const mapPt = ([x, y]: number[]) => [(i === 0 ? surface - PAD - x : PAD + x) * sx, y * sy];
          const glPts = pts.map(mapPt);
          const glVio = vio.map(mapPt);
          const tSec = now * 0.001;
          const sparkle = Math.min(0.45, 0.14 + level * 0.36);
          const vioAlpha = Math.min(1.0, 0.36 + arc.lowPulse * 0.64);
          const grnAlpha = Math.min(1.0, 0.38 + arc.highEnv * 0.62);

          const lowStart: [number, number, number] = isMatrix ? [0.48, 1.0, 0.62] : [0.84, 0.32, 1.0];
          const lowEnd: [number, number, number] = isMatrix ? [0.0, 0.78, 0.23] : [0.54, 0.08, 0.98];
          const hiStart: [number, number, number] = [0.24, 1.0, 0.14];
          const hiEnd: [number, number, number] = [0.06, 0.84, 0.05];

          glr.beginFrame(c.width, c.height);
          glr.drawRibbon(glVio, (2.6 + arc.lowPulse * 1.4) * sx, lowStart, lowEnd, vioAlpha, tSec, sparkle);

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
              py = Math.max(8, Math.min(HEIGHT - 8, py));
              bp.push(mapPt([px, py]));
            }
            const cStart = br.violet ? lowStart : hiStart;
            const cEnd = br.violet ? lowEnd : hiEnd;
            glr.drawRibbon(bp, 1.9 * sx, cStart, cEnd, Math.min(0.9, br.life * 0.82), tSec, 0.32);
          }

          glr.drawRibbon(glPts, (2.2 + arc.highEnv * 1.2) * sx, hiStart, hiEnd, grnAlpha, tSec, sparkle);
          const dynamicBloom = 0.42 + level * 0.24 + Math.max(arc.lowPulse, arc.highEnv) * 0.14;
          glr.endFrame(dynamicBloom);
          return;
        }

        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.save();
        ctx.scale(c.width / surface, c.height / HEIGHT);
        if (i === 0) {
          ctx.translate(surface, 0);
          ctx.scale(-1, 1);
        }
        ctx.translate(PAD, 0);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const g = ctx.createLinearGradient(0, 0, width, 0);
        g.addColorStop(0, '#4dff2b');
        g.addColorStop(0.45, '#25dc0d');
        g.addColorStop(0.85, '#19b80855');
        g.addColorStop(1, '#39ff1400');

        const violet = ctx.createLinearGradient(0, 0, width, 0);
        if (isMatrix) {
          violet.addColorStop(0, '#7dffa0');
          violet.addColorStop(0.45, '#00c83a');
          violet.addColorStop(0.85, '#00a03066');
          violet.addColorStop(1, '#00ff4100');
        } else {
          violet.addColorStop(0, '#d26eff');
          violet.addColorStop(0.45, '#a836f7');
          violet.addColorStop(0.85, '#7c1ad966');
          violet.addColorStop(1, '#b34dff00');
        }

        const lowGlowColor = isMatrix ? '#00ff41' : '#b34dff';
        const vioAlpha2d = Math.min(0.98, 0.36 + arc.lowPulse * 0.64);
        const grnAlpha2d = Math.min(0.98, 0.38 + arc.highEnv * 0.62);

        // Two-pass 2D bloom fallback: subtle luminous halo + crisp inner wave
        stroke2d(ctx, vio, violet, 3.8, 9, vioAlpha2d * 0.22, lowGlowColor);
        stroke2d(ctx, vio, violet, 2.2, 4, vioAlpha2d, lowGlowColor);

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
            py = Math.max(8, Math.min(HEIGHT - 8, py));
            bp.push([px, py]);
          }
          const colour = br.violet ? lowGlowColor : '#39ff14';
          stroke2d(ctx, bp, colour, 1.6, 5, Math.min(0.92, br.life * 0.85), colour);
        }

        stroke2d(ctx, pts, g, 3.4, 9, grnAlpha2d * 0.22, '#39ff14');
        stroke2d(ctx, pts, g, 2.0, 4, grnAlpha2d, '#39ff14');
        ctx.restore();
      });
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      clear();
      glRenderers.forEach(r => r?.dispose());
    };
  }, [gpuActive]);

  return (
    <span key={gpuActive ? 'gl' : '2d'} ref={host} className="zonyx-header-particles" aria-hidden="true">
      <canvas data-side="left" />
      <canvas data-side="right" />
    </span>
  );
}
