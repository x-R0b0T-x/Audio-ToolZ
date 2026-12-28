import { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/engine';
import { BloomSceneRenderer, cssColorToRgb01, type Rgb01 } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import { createMascotWaveState, stepMascotWave } from '../utils/mascotWave';

const WAVE_GREEN: Rgb01 = cssColorToRgb01('#39ff14');
const WAVE_MINT: Rgb01 = cssColorToRgb01('#d8ffd0');
const WAVE_FOUNDRY: Rgb01 = cssColorToRgb01('#ff6500');
const WAVE_FOUNDRY_CORE: Rgb01 = cssColorToRgb01('#fff1d0');
const WAVE_CANDY: Rgb01 = cssColorToRgb01('#ff5fb2');
const WAVE_CANDY_CORE: Rgb01 = cssColorToRgb01('#ffffff');
const WAVE_METALLIC: Rgb01 = cssColorToRgb01('#26c8ff');
const WAVE_METALLIC_CORE: Rgb01 = cssColorToRgb01('#e4f9ff');
const WAVE_DREAM: Rgb01 = cssColorToRgb01('#3ea8ff');
const WAVE_DREAM_CORE: Rgb01 = cssColorToRgb01('#ffffff');

export function AboutMusicWave() {
  const [gpuEnabled] = useGpuMode();
  const gpuActive = gpuEnabled && isWebGL2Available();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const waveState = createMascotWaveState(180);
    let frame = 0;
    let last = 0;
    let beat = 0;
    let visibility = 0;

    let glr: BloomSceneRenderer | null = null;
    if (gpuActive) {
      try {
        glr = new BloomSceneRenderer(node);
      } catch {
        glr = null;
      }
    }

    const draw = (now: number) => {
      const dt = last ? Math.min(0.05, Math.max(0.001, (now - last) / 1000)) : 1 / 60;
      last = now;
      const r = node.getBoundingClientRect();
      const dpr = glr ? Math.min(2, window.devicePixelRatio || 1) : Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.max(1, r.width);
      const h = Math.max(1, r.height);
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (node.width !== pw || node.height !== ph) {
        node.width = pw;
        node.height = ph;
      }

      const active = (audioEngine.isPlaying || audioEngine.isRecording) && !reduced.matches;
      const source = active ? audioEngine.readWaveformSnapshot() : null;
      let targetBeat = 0;
      let level = 0;

      if (active) {
        const meters = audioEngine.readLiveMeters();
        const spec = audioEngine.readSpectrumSnapshot();
        let bass = 0;
        for (let j = 1; j <= 5 && j < spec.length; j++) bass += spec[j];
        bass /= 5 * 255;
        level = Math.max(meters.leftRms, meters.rightRms, meters.leftPeak * 0.45, meters.rightPeak * 0.45);
        targetBeat = Math.min(1, Math.max(level * 1.45, (bass - 0.3) * 1.85));
      }
      beat += (targetBeat - beat) * (1 - Math.exp(-dt / (targetBeat > beat ? 0.025 : 0.14)));

      const targetVis = active && (level > 0.002 || beat > 0.015) ? 1 : 0;
      visibility += (targetVis - visibility) * (1 - Math.exp(-dt / (targetVis > visibility ? 0.06 : 0.18)));

      if (visibility <= 0.004) {
        visibility = 0;
        node.style.visibility = 'hidden';
        if (glr) {
          glr.clear();
        } else {
          const ctx = node.getContext('2d');
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, w, h);
          }
        }
        frame = requestAnimationFrame(draw);
        return;
      }
      node.style.visibility = 'visible';

      const { pts, crest, trough, energy } = stepMascotWave(
        waveState,
        source,
        beat,
        dt,
        w,
        h,
        reduced.matches,
        0
      );

      const themeAttr = document.documentElement.getAttribute('data-theme');
      const isFoundry = themeAttr === 'foundry';
      const isCandy = themeAttr === 'candy';
      const isMetallic = themeAttr === 'metallic';
      const isDream = themeAttr === 'dream';
      const waveMain = isFoundry ? WAVE_FOUNDRY : isCandy ? WAVE_CANDY : isMetallic ? WAVE_METALLIC : isDream ? WAVE_DREAM : WAVE_GREEN;
      const waveCore = isFoundry ? WAVE_FOUNDRY_CORE : isCandy ? WAVE_CANDY_CORE : isMetallic ? WAVE_METALLIC_CORE : isDream ? WAVE_DREAM_CORE : WAVE_MINT;
      if (glr) {
        const glPts = pts.map(p => ({ x: p.x * dpr, y: p.y * dpr }));
        glr.beginFrame(pw, ph);
        glr.addPolyline(glPts, (4.8 + 2.0 * beat) * dpr, waveMain, (0.54 + 0.22 * beat) * visibility);
        glr.addPolyline(glPts, (2.3 + 0.7 * beat) * dpr, waveMain, 0.96 * visibility);
        glr.addPolyline(glPts, (1.0 + 0.3 * beat) * dpr, waveCore, 0.9 * visibility);
        if (crest.amp > 0.12) {
          glr.addFlare(crest.x * dpr, crest.y * dpr, (10 + 7 * beat) * dpr, waveMain, (0.42 + 0.28 * beat) * visibility, 0.45, 0);
        }
        if (trough.amp < -0.12) {
          glr.addFlare(trough.x * dpr, trough.y * dpr, (10 + 7 * beat) * dpr, waveMain, (0.42 + 0.28 * beat) * visibility, 0.45, 0);
        }
        glr.endFrame((1.22 + Math.max(beat, energy * 0.35) * 0.42) * visibility, 2);
      } else {
        const ctx = node.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.save();
          ctx.globalAlpha = visibility;
          ctx.beginPath();
          pts.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.strokeStyle = isFoundry ? 'rgba(255,101,0,.18)' : isCandy ? 'rgba(255,95,178,.20)' : isMetallic ? 'rgba(38,200,255,.18)' : isDream ? 'rgba(62,168,255,.22)' : 'rgba(57,255,20,.15)';
          ctx.lineWidth = 14 + 4 * beat;
          ctx.stroke();
          ctx.strokeStyle = isFoundry ? 'rgba(255,138,0,.40)' : isCandy ? 'rgba(72,208,255,.42)' : isMetallic ? 'rgba(255,152,36,.38)' : isDream ? 'rgba(126,226,242,.44)' : 'rgba(57,255,20,.34)';
          ctx.lineWidth = 6.5 + 2.5 * beat;
          ctx.stroke();
          ctx.strokeStyle = isFoundry ? '#ff6500' : isCandy ? '#ff5fb2' : isMetallic ? '#26c8ff' : isDream ? '#3ea8ff' : '#39ff14';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.strokeStyle = isFoundry ? '#fff1d0' : isCandy ? '#ffffff' : isMetallic ? '#e4f9ff' : isDream ? '#ffffff' : '#e4ffe0';
          ctx.lineWidth = 1.0;
          ctx.stroke();
          ctx.restore();
        }
      }
      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      glr?.dispose();
    };
  }, [gpuActive]);

  return <canvas key={gpuActive ? 'gl' : '2d'} ref={canvasRef} className="zonyx-about-fx-canvas" style={{ visibility: 'hidden' }} aria-hidden="true" />;
}
