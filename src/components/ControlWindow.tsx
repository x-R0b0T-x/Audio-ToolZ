import {AnalyzerSelect,drawExtraAnalyzer} from './AnalyzerVisuals';
import {getThemePalette} from '../utils/themePalette';
import { tx } from '../i18n/uiStrings';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FastForward,
  Mic,
  Minimize2,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Rewind,
  Square,
} from 'lucide-react';
import { audioEngine } from '../audio/engine';
import { formatTimecode } from '../audio/dsp';
import type { VisualAnalyzerMode } from '../audio/types';
import {
  loadPersistedUiState,
  savePersistedUiState,
} from '../utils/uiStateStorage';
import { useI18n } from '../i18n';
import { BrandLogo } from './BrandLogo';
import { anchoredControlPosition } from '../utils/uiPolish';
import { ControlPeekEasterEgg } from './ControlPeekEasterEgg';
import { ControlLoudEarsOverlay } from './ControlLoudEarsOverlay';
import { ControlZonyxVibe } from './ControlZonyxVibe';

let controlLogoGagClicks = 0;
import {
  createControlEasterState,
  stepControlEasterSequence,
} from '../utils/controlEasterSequence.mjs';

export type TransportPlayMode = 'idle' | 'play' | 'loop' | 'reverse' | 'fast';

/* Position 3 : nombre de colonnes ajoutees par seconde dans la waveform coloree (plus c'est haut, plus les pics sont fins). */
const COLORED_COLUMNS_PER_SECOND = 120;
const rangeFillPercent = (value: number, min: number, max: number) =>
  Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

interface ControlWindowProps {
  visible: boolean;
  hasDocument: boolean;
  channels?: Float32Array[];
  sampleRate?: number;
  isPlaying: boolean;
  isPaused: boolean;
  isLooping: boolean;
  playMode: TransportPlayMode;
  isRecording: boolean;
  volumeDb: number;
  balance: number;
  speedRatio: number;
  detectedBpm?: number;
  playheadSeconds: number;
  getPlayheadSeconds: () => number;
  onVolumeChange: (db: number) => void;
  onBalanceChange: (pan: number) => void;
  onSpeedChange: (ratio: number) => void;
  onPlay: () => void;
  onPlayLoop: () => void;
  onPause: () => void;
  onStop: () => void;
  onPlayReverse: () => void;
  onPlayFastForward: () => void;
  onToggleRecord: () => void;
}

export const ControlWindow: React.FC<ControlWindowProps> = ({
  visible,
  hasDocument,
  channels,
  sampleRate = 48000,
  isPlaying,
  isPaused,
  isLooping,
  playMode,
  isRecording,
  volumeDb,
  balance,
  speedRatio,
  detectedBpm,
  playheadSeconds,
  getPlayheadSeconds,
  onVolumeChange,
  onBalanceChange,
  onSpeedChange,
  onPlay,
  onPlayLoop,
  onPause,
  onStop,
  onPlayReverse,
  onPlayFastForward,
  onToggleRecord,
}) => {
  // Ancrage fixe permanent au coin inférieur droit de l'espace de travail
  const [rightOffset, setRightOffset] = useState<number>(18);
  const [bottomOffset, setBottomOffset] = useState<number>(28);

  const { lang } = useI18n();
  const en = lang === 'en';
  const [collapsed, setCollapsed] = useState<boolean>(
    () => loadPersistedUiState().controlCollapsed
  );
  const [logoGagMsg, setLogoGagMsg] = useState<string | null>(null);
  const logoGagTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (logoGagTimerRef.current !== null) window.clearTimeout(logoGagTimerRef.current);
  }, []);

  const handleControlLogoClick = useCallback(() => {
    if (controlLogoGagClicks >= 2) return;
    controlLogoGagClicks += 1;
    const msg =
      controlLogoGagClicks === 1
        ? tx("Tu as miss-click ou tu cherches des easter eggs ?", "Did you misclick or are you hunting for easter eggs?", lang)
        : tx("Ne cherche pas, il n'y a rien ici !", "Don't bother, there's nothing here!", lang);
    setLogoGagMsg(msg);
    if (logoGagTimerRef.current !== null) window.clearTimeout(logoGagTimerRef.current);
    logoGagTimerRef.current = window.setTimeout(() => {
      setLogoGagMsg(null);
      logoGagTimerRef.current = null;
    }, 3600);
  }, [en]);
  const [visualMode, setVisualMode] = useState<VisualAnalyzerMode>(
    () => loadPersistedUiState().visualMode
  );

  /* Persist the chosen analyzer without resetting it on startup. */
  useEffect(() => { savePersistedUiState({visualMode}); }, [visualMode]);

  const controlAsideRef = useRef<HTMLElement | null>(null);
  const easterSeqRef = useRef(createControlEasterState());
  const [peekActive, setPeekActive] = useState(false);
  const [loudEarsActive, setLoudEarsActive] = useState(false);
  const handlePeekDone = useCallback(() => setPeekActive(false), []);

  // Trigger cartoon ears-covering ZØNYX after 3s of active playback at max (+12 dB) volume
  const isMaxVolumePlaying =
    visible && isPlaying && !isPaused && volumeDb >= 12 && !peekActive;

  useEffect(() => {
    if (!isMaxVolumePlaying) {
      setLoudEarsActive(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setLoudEarsActive(true);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [isMaxVolumePlaying]);

  const handleAnalyzerClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (peekActive) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const side = event.clientX - rect.left < rect.width / 2 ? 'L' : 'R';
      const result = stepControlEasterSequence(easterSeqRef.current, side);
      easterSeqRef.current = result.state;
      if (result.triggered) {
        setLoudEarsActive(false);
        setPeekActive(true);
      }
    },
    [peekActive]
  );

  const visCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const visSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const oscSmoothRef = useRef<{ l: Float32Array; r: Float32Array }>({
    l: new Float32Array(256),
    r: new Float32Array(256),
  });
  const specPeaksRef = useRef<{ l: Float32Array; r: Float32Array }>({
    l: new Float32Array(48),
    r: new Float32Array(48),
  });
  const coloredHistoryRef = useRef<{
    l: Array<{ min: number; max: number }>;
    r: Array<{ min: number; max: number }>;
  }>({ l: [], r: [] });
  const coloredClockRef = useRef({ lastMs: 0, remainder: 0 });

  useEffect(() => {
    coloredClockRef.current = { lastMs: performance.now(), remainder: 0 };
  }, [visible, collapsed, visualMode, isPlaying, isRecording]);

  const timeDisplayRef = useRef<HTMLSpanElement | null>(null);
  const styleCacheRef = useRef({ key: '', lastMs: -Infinity, waveBg: '#080a14', borderSubtle: '#272f54' });
  const specLastMsRef = useRef(0);

  useEffect(() => {
    if (!visible) return;
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="waveform-canvas"]');
    const position = () => {
      const rect = canvas?.getBoundingClientRect();
      const next = anchoredControlPosition(window.innerWidth, window.innerHeight, rect ?? null);
      setRightOffset(next.right); setBottomOffset(next.bottom);
    };
    position();
    const observer = new ResizeObserver(position);
    if (canvas) observer.observe(canvas);
    window.addEventListener('resize', position);
    return () => { observer.disconnect(); window.removeEventListener('resize', position); };
  }, [visible, collapsed, hasDocument]);

  const drawMetersAndVisuals = useCallback(() => {
    const visCanvas = visCanvasRef.current;
    if (!visCanvas) return;
    const now = performance.now();
    const sc = styleCacheRef.current;
    const rootEl = document.documentElement;
    const themeKey = `${rootEl.getAttribute('data-theme') ?? ''}|${rootEl.className}`;
    if (themeKey !== sc.key || now - sc.lastMs > 1000) {
      const style = getComputedStyle(rootEl);
      sc.waveBg = style.getPropertyValue('--wave-bg').trim() || '#080a14';
      sc.borderSubtle = style.getPropertyValue('--border-subtle').trim() || '#272f54';
      sc.key = themeKey;
      sc.lastMs = now;
    }
    const waveBg = sc.waveBg;
    const borderSubtle = sc.borderSubtle;
    const specDt = specLastMsRef.current ? Math.min(0.1, Math.max(0.001, (now - specLastMsRef.current) / 1000)) : 1 / 60;
    specLastMsRef.current = now;

    if (visCanvas) {
      const dpr = window.devicePixelRatio || 1;
      let w = visSizeRef.current.w;
      let h = visSizeRef.current.h;
      if (w <= 0 || h <= 0) {
        const rect = visCanvas.getBoundingClientRect();
        w = rect.width;
        h = rect.height;
        visSizeRef.current = { w, h };
      }
      if (w > 0 && h > 0) {
        if (
          visCanvas.width !== Math.round(w * dpr) ||
          visCanvas.height !== Math.round(h * dpr)
        ) {
          visCanvas.width = Math.round(w * dpr);
          visCanvas.height = Math.round(h * dpr);
        }
        const ctx = visCanvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          const midX = Math.round(w / 2);
          const paneGap = 4;
          const leftPane = { x: 2, width: midX - paneGap };
          const rightPane = { x: midX + paneGap - 2, width: w - (midX + paneGap) };

          const analyzerPal = getThemePalette();
          ctx.fillStyle = analyzerPal.id === 'dream' ? '#050a14' : analyzerPal.id === 'candy' ? '#120918' : waveBg;
          ctx.fillRect(0, 0, w, h);

          if (drawExtraAnalyzer(ctx,w,h,visualMode,isPlaying||isRecording)) {
            // Extended modes are drawn without changing the audio path.
          } else if (visualMode === 'oscilloscope') {
            const topEdge = 4;
            const botEdge = h - 4;
            const midY = h / 2;
            const maxAmpPx = h * 0.44;

            // Thermal 4-color studio gradient from center outward: green -> bright yellow -> orange -> red
            const oscGrad = ctx.createLinearGradient(0, midY - maxAmpPx, 0, midY + maxAmpPx);
            oscGrad.addColorStop(0.0, '#ff1e2d');
            oscGrad.addColorStop(0.17, '#ff7b00');
            oscGrad.addColorStop(0.34, '#ffe600');
            oscGrad.addColorStop(0.50, '#39ff14');
            oscGrad.addColorStop(0.66, '#ffe600');
            oscGrad.addColorStop(0.83, '#ff7b00');
            oscGrad.addColorStop(1.0, '#ff1e2d');

            ctx.strokeStyle = borderSubtle;
            ctx.beginPath();
            ctx.moveTo(0, midY);
            ctx.lineTo(w, midY);
            ctx.moveTo(midX + 0.5, 2);
            ctx.lineTo(midX + 0.5, h - 2);
            ctx.stroke();

            const { left, right } = audioEngine.readStereoWaveformSnapshots();
            const drawOscPane = (samples: Float32Array, side: 'l' | 'r', originX: number, paneW: number) => {
              const pxCount = Math.max(1, Math.floor(paneW));
              if (oscSmoothRef.current[side].length < pxCount) {
                oscSmoothRef.current[side] = new Float32Array(pxCount);
              }
              const smooth = oscSmoothRef.current[side];

              // Rising zero-crossing trigger in first half to lock the wave cleanly and prevent frantic jumping
              const half = Math.floor(samples.length * 0.5);
              let trig = 0;
              for (let s = 1; s < half; s++) {
                if (samples[s - 1] <= 0 && samples[s] > 0) {
                  trig = s;
                  break;
                }
              }
              const span = Math.max(1, samples.length - trig);
              const blend = 1 - Math.exp(-specDt * 18); // calm, super-readable 60 FPS persistence

              ctx.strokeStyle = oscGrad;
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              for (let i = 0; i < pxCount; i++) {
                const idx = trig + Math.min(span - 1, Math.floor((i / pxCount) * span));
                const raw = samples[idx] ?? 0;
                smooth[i] += (raw - smooth[i]) * blend;
                const y = Math.max(topEdge, Math.min(botEdge, midY - smooth[i] * maxAmpPx));
                const px = Math.floor(originX + i) + 0.5;
                if (i === 0) ctx.moveTo(px, y);
                else ctx.lineTo(px, y);
              }
              ctx.stroke();
            };

            drawOscPane(left, 'l', leftPane.x, leftPane.width);
            drawOscPane(right, 'r', rightPane.x, rightPane.width);
          } else if (visualMode === 'spectrum') {
            const topPad = 10;
            const specH = Math.max(8, h - topPad - 2);

            ctx.strokeStyle = borderSubtle;
            ctx.beginPath();
            ctx.moveTo(midX + 0.5, 2);
            ctx.lineTo(midX + 0.5, h - 2);
            ctx.stroke();

            const { left, right } = audioEngine.readStereoSpectrumSnapshots();
            const bars = 44;

            const drawSpectrumPane = (spectrum: Uint8Array, peaks: Float32Array, originX: number, paneW: number) => {
              const gap = 1;
              const bw = Math.max(1, (paneW - (bars - 1) * gap) / bars);
              // Horizontal frequency gradient: green (left/bass) -> bright yellow -> orange -> red (far right/highs)
              const paneGrad = ctx.createLinearGradient(originX, 0, originX + paneW, 0);
              paneGrad.addColorStop(0.0, '#39ff14');
              paneGrad.addColorStop(0.36, '#ffe600');
              paneGrad.addColorStop(0.72, '#ff7b00');
              paneGrad.addColorStop(1.0, '#ff1e2d');

              const minBin = 1;
              const maxBin = Math.max(bars + 1, Math.floor(spectrum.length * 0.78));
              const logRatio = maxBin / minBin;

              for (let i = 0; i < bars; i++) {
                const b0 = Math.max(1, Math.floor(minBin * Math.pow(logRatio, i / bars)));
                const b1 = Math.max(b0 + 1, Math.floor(minBin * Math.pow(logRatio, (i + 1) / bars)));
                let peakBinVal = 0;
                for (let b = b0; b < b1 && b < spectrum.length; b++) {
                  if (spectrum[b] > peakBinVal) peakBinVal = spectrum[b];
                }
                const mag = peakBinVal / 255;
                if (mag >= peaks[i]) {
                  peaks[i] = mag;
                } else {
                  peaks[i] = Math.max(0, peaks[i] - specDt * 1.08);
                }

                const bh = Math.max(1.5, mag * specH);
                const bx = originX + i * (bw + gap);
                const by = h - 2 - bh;

                ctx.fillStyle = paneGrad;
                ctx.globalAlpha = 0.96;
                ctx.fillRect(bx, by, bw, bh);

                if (peaks[i] > 0.03) {
                  const py = Math.max(topPad, h - 2 - peaks[i] * specH);
                  ctx.fillStyle = '#ffffff';
                  ctx.globalAlpha = 0.92;
                  ctx.fillRect(bx, py - 1.5, bw, 1.5);
                }
              }
              ctx.globalAlpha = 1;
            };

            drawSpectrumPane(left, specPeaksRef.current.l, leftPane.x, leftPane.width);
            drawSpectrumPane(right, specPeaksRef.current.r, rightPane.x, rightPane.width);
          } else {
            // Position 3 : waveform temps reel coloree "Neon Velours" (vert -> jaune -> orange -> rouge, pics nets)
            const midY = h / 2;
            const maxAmpPx = h * 0.48;

            const volGrad = ctx.createLinearGradient(0, midY - maxAmpPx, 0, midY + maxAmpPx);
            volGrad.addColorStop(0.0, '#e00052');
            volGrad.addColorStop(0.04, '#ff1448');
            volGrad.addColorStop(0.12, '#ff5500');
            volGrad.addColorStop(0.21, '#ffb700');
            volGrad.addColorStop(0.29, '#d9ff1a');
            volGrad.addColorStop(0.39, '#39ff14');
            volGrad.addColorStop(0.50, '#0fb83a');
            volGrad.addColorStop(0.61, '#39ff14');
            volGrad.addColorStop(0.71, '#d9ff1a');
            volGrad.addColorStop(0.79, '#ffb700');
            volGrad.addColorStop(0.88, '#ff5500');
            volGrad.addColorStop(0.96, '#ff1448');
            volGrad.addColorStop(1.0, '#e00052');

            // Axe central discret aligne au theme
            const axisPal = getThemePalette();
            ctx.strokeStyle = axisPal.id === 'default' ? 'rgba(57, 255, 20, 0.25)' : `rgba(${axisPal.primaryRgb}, 0.35)`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(leftPane.x, midY + 0.5);
            ctx.lineTo(leftPane.x + leftPane.width, midY + 0.5);
            ctx.moveTo(rightPane.x, midY + 0.5);
            ctx.lineTo(rightPane.x + rightPane.width, midY + 0.5);
            ctx.stroke();

            const docLen = channels?.[0]?.length ?? 0;
            if (channels && docLen > 0 && !isRecording) {
              const chL = channels[0];
              const chR = channels[1] ?? chL;
              const sr = Math.max(8000, sampleRate);
              const winSamples = Math.max(128, Math.round(sr * 2.4));
              const endSample = Math.max(0, Math.min(docLen, Math.floor(getPlayheadSeconds() * sr)));
              const drawExactPane = (chData: Float32Array, originX: number, paneW: number) => {
                const cols = Math.max(1, Math.floor(paneW));
                const samplesPerCol = winSamples / cols;
                ctx.fillStyle = volGrad;
                ctx.globalAlpha = 1;
                for (let i = 0; i < cols; i++) {
                  const s0 = Math.floor(endSample - winSamples + i * samplesPerCol);
                  const s1 = Math.floor(endSample - winSamples + (i + 1) * samplesPerCol);
                  if (s1 <= 0 || s0 >= docLen) continue;
                  const a = Math.max(0, s0);
                  const b = Math.min(docLen, Math.max(a + 1, s1));
                  const step = Math.max(1, Math.floor((b - a) / 28));
                  let lo = chData[a] ?? 0;
                  let hi = lo;
                  for (let k = a + step; k < b; k += step) {
                    const v = chData[k];
                    if (v < lo) lo = v;
                    if (v > hi) hi = v;
                  }
                  const yTop = Math.max(2, Math.floor(midY - hi * maxAmpPx));
                  const yBot = Math.min(h - 2, Math.ceil(midY - lo * maxAmpPx));
                  ctx.fillRect(Math.floor(originX + i), yTop, 1, Math.max(1, yBot - yTop));
                }
              };
              drawExactPane(chL, leftPane.x, leftPane.width);
              drawExactPane(chR, rightPane.x, rightPane.width);
            } else {
              const { left: waveLData, right: waveRData } = audioEngine.readStereoWaveformSnapshots();
              const maxHistoryCols = Math.max(60, Math.floor(leftPane.width));

              if (isPlaying || isRecording) {
                const clock = coloredClockRef.current;
                const elapsed = Math.min(100, Math.max(0, now - clock.lastMs));
                clock.lastMs = now;
                const budget = clock.remainder + (elapsed * COLORED_COLUMNS_PER_SECOND) / 1000;
                const slicesPerFrame = Math.min(maxHistoryCols, Math.floor(budget));
                clock.remainder = budget - Math.floor(budget);

                const total = waveLData.length;
                if (slicesPerFrame > 0 && total > 0) {
                  // Seuls les echantillons les plus recents sont lus : chaque colonne couvre quelques millisecondes
                  const newest = Math.min(1, Math.max(1 / total, elapsed / 1000 / (total / 48000)));
                  const tailStart = Math.max(0, Math.floor(total * (1 - newest)));
                  const chunk = Math.max(1, Math.floor((total - tailStart) / slicesPerFrame));
                  for (let p = 0; p < slicesPerFrame; p++) {
                    const s0 = Math.min(total - 1, tailStart + p * chunk);
                    const s1 = p === slicesPerFrame - 1 ? total : Math.min(total, s0 + chunk);
                    let minL = waveLData[s0] ?? 0;
                    let maxL = minL;
                    let minR = waveRData[s0] ?? 0;
                    let maxR = minR;
                    for (let s = s0 + 1; s < s1; s++) {
                      const vl = waveLData[s];
                      const vr = waveRData[s];
                      if (vl < minL) minL = vl;
                      if (vl > maxL) maxL = vl;
                      if (vr < minR) minR = vr;
                      if (vr > maxR) maxR = vr;
                    }
                    coloredHistoryRef.current.l.push({
                      min: Math.max(-1, minL),
                      max: Math.min(1, maxL),
                    });
                    coloredHistoryRef.current.r.push({
                      min: Math.max(-1, minR),
                      max: Math.min(1, maxR),
                    });
                  }
                }

                if (coloredHistoryRef.current.l.length > maxHistoryCols) {
                  coloredHistoryRef.current.l.splice(0, coloredHistoryRef.current.l.length - maxHistoryCols);
                }
                if (coloredHistoryRef.current.r.length > maxHistoryCols) {
                  coloredHistoryRef.current.r.splice(0, coloredHistoryRef.current.r.length - maxHistoryCols);
                }
              }

              const drawVolumeDetailedPane = (
                history: Array<{ min: number; max: number }>,
                originX: number,
                paneW: number
              ) => {
                const count = Math.min(history.length, Math.floor(paneW));
                if (count === 0) return;
                const startX = Math.floor(originX + paneW - count);
                const offset = history.length - count;

                // Colonnes verticales nettes d'1 px, opaques, sans lissage ni halo pour detacher chaque pic
                ctx.fillStyle = volGrad;
                ctx.globalAlpha = 1;
                for (let i = 0; i < count; i++) {
                  const col = history[offset + i];
                  const yTop = Math.floor(midY - col.max * maxAmpPx);
                  const yBot = Math.ceil(midY - col.min * maxAmpPx);
                  const barH = Math.max(1, yBot - yTop);
                  ctx.fillRect(startX + i, yTop, 1, barH);
                }
              };

              drawVolumeDetailedPane(coloredHistoryRef.current.l, leftPane.x, leftPane.width);
              drawVolumeDetailedPane(coloredHistoryRef.current.r, rightPane.x, rightPane.width);
            }
          }

          ctx.strokeStyle = borderSubtle;
          ctx.beginPath();
          ctx.moveTo(midX + 0.5, 2);
          ctx.lineTo(midX + 0.5, h - 2);
          ctx.stroke();

          ctx.restore();
        }
      }
    }

    if (timeDisplayRef.current && isPlaying) {
      timeDisplayRef.current.textContent = formatTimecode(getPlayheadSeconds());
    }
  }, [getPlayheadSeconds, isPlaying, isRecording, visualMode]);

  useEffect(() => {
    if (!visible || collapsed) return;
    const canvas = visCanvasRef.current;
    if (!canvas) return;
    const updateSize = () => {
      const r = canvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        visSizeRef.current = { w: r.width, h: r.height };
      }
    };
    updateSize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    ro?.observe(canvas);
    return () => ro?.disconnect();
  }, [visible, collapsed]);

  useEffect(() => {
    if (!visible) return;
    if (!collapsed) {
      drawMetersAndVisuals();
    } else if (timeDisplayRef.current) {
      timeDisplayRef.current.textContent = formatTimecode(getPlayheadSeconds());
    }
    if (!isPlaying && !isRecording && visualMode !== 'vu-meter') return;

    let raf = 0;
    const loop = () => {
      if (!collapsed) {
        drawMetersAndVisuals();
      } else if (timeDisplayRef.current && isPlaying) {
        timeDisplayRef.current.textContent = formatTimecode(getPlayheadSeconds());
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [visible, collapsed, isPlaying, isRecording, visualMode, drawMetersAndVisuals, getPlayheadSeconds]);

  if (!visible) return null;

  return (
    <>
    <aside
      ref={controlAsideRef}
      aria-label={tx("Fenêtre de contrôle flottante", "Floating control window", lang)}
      className="zonyx-control-window fixed z-40 rounded-xl border shadow-2xl overflow-hidden select-none"
      style={{
        right: `${rightOffset}px`,
        bottom: `${bottomOffset}px`,
        width: '404px',
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div
        className="grid grid-cols-[1fr_auto_1fr] items-center px-3 py-1.5 border-b"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="relative flex items-center gap-2 justify-self-start">
          <span
            onClick={handleControlLogoClick}
            data-zonyx-control-emblem
            className="inline-flex items-center cursor-default"
          >
            <BrandLogo size={16} showWordmark={false} />
          </span>
          {logoGagMsg && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute left-0 top-[calc(100%+6px)] z-50 px-3 py-1.5 rounded-xl text-[11.5px] font-bold whitespace-nowrap shadow-xl"
              style={{
                backgroundColor: getThemePalette().tooltipBg,
                border: `1.5px solid ${getThemePalette().tooltipBorder}`,
                color: getThemePalette().tooltipText,
                boxShadow: `0 8px 20px rgba(0, 0, 0, 0.35), 0 0 10px ${getThemePalette().tooltipGlow}`,
              }}
            >
              {logoGagMsg}
            </div>
          )}
          <span className="text-xs font-display font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {tx("Contrôle", "Control", lang)}
          </span>
        </div>
        <span
          ref={timeDisplayRef}
          className="font-mono-tabular text-xs px-1.5 py-0.5 rounded justify-self-center"
          style={{
            backgroundColor: 'var(--wave-bg)',
            color: 'var(--accent-secondary)',
          }}
        >
          {formatTimecode(playheadSeconds)}
        </span>
        <div className="flex items-center gap-1.5 justify-self-end">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            data-zonyx-control-size
            aria-label={collapsed ? tx('Déplier la fenêtre de contrôle', 'Expand the control window', lang) : tx('Réduire la fenêtre de contrôle', 'Collapse the control window', lang)}
            title={collapsed ? tx('Déplier', 'Expand', lang) : tx('Réduire', 'Collapse', lang)}
            className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            {collapsed ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {collapsed ? (
        /* Mini barre de contrôle repliée avec boutons de transport */
        <div className="px-3 py-1.5 flex items-center justify-between gap-1.5 bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-transport="play"
              aria-pressed={Boolean(isPlaying && playMode === 'play')}
              data-active={isPlaying && playMode === 'play' ? 'true' : undefined}
              title={tx("Lecture", "Play", lang)}
              disabled={!hasDocument || isRecording}
              onClick={onPlay}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer text-white"
            >
              <Play className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-transport="loop"
              aria-pressed={Boolean(isPlaying && isLooping)}
              data-active={isPlaying && isLooping ? 'true' : undefined}
              title={tx("Boucle", "Loop", lang)}
              disabled={!hasDocument || isRecording}
              onClick={onPlayLoop}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer text-[var(--accent-primary)]"
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-transport="pause"
              aria-pressed={Boolean(isPaused)}
              data-active={isPaused ? 'true' : undefined}
              title="Pause"
              disabled={!isPlaying}
              onClick={onPause}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer text-white"
            >
              <Pause className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-transport="stop"
              title="Stop"
              disabled={!isPlaying && !isPaused && !isRecording}
              onClick={onStop}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer text-white"
            >
              <Square className="w-3 h-3" />
            </button>
          </div>
          <span className="text-[10px] font-mono-tabular opacity-70" style={{ color: 'var(--text-muted)' }}>
            {tx("Contrôle discret", "Compact control", lang)}
          </span>
        </div>
      ) : (
        <div className="p-3 space-y-2">
          <div className="grid grid-cols-12 gap-3 items-start">
            <div className="col-span-5 space-y-1.5">
              <div className="grid grid-cols-4 gap-1">
                <TransportButton
                  transportRole="play"
                  label={tx("Lecture", "Play", lang)}
                  active={isPlaying && playMode === 'play'}
                  disabled={!hasDocument || isRecording}
                  onClick={onPlay}
                  icon={<Play className="w-3.5 h-3.5" />}
                />
                <TransportButton
                  transportRole="loop"
                  label={tx("Boucle", "Loop", lang)}
                  active={isPlaying && isLooping}
                  disabled={!hasDocument || isRecording}
                  onClick={onPlayLoop}
                  icon={<Repeat className="w-3.5 h-3.5" />}
                />
                <TransportButton
                  transportRole="pause"
                  label="Pause"
                  active={isPaused}
                  disabled={!isPlaying}
                  onClick={onPause}
                  icon={<Pause className="w-3.5 h-3.5" />}
                />
                <TransportButton
                  transportRole="stop"
                  label="Stop"
                  disabled={!isPlaying && !isPaused && !isRecording}
                  onClick={onStop}
                  icon={<Square className="w-3 h-3" />}
                />
              </div>
              <div className="grid grid-cols-3 gap-1">
                <TransportButton
                  transportRole="reverse"
                  label={tx("<< Envers", "<< Reverse", lang)}
                  active={isPlaying && playMode === 'reverse'}
                  disabled={!hasDocument || isRecording}
                  onClick={onPlayReverse}
                  icon={<Rewind className="w-4 h-4" />}
                />
                <TransportButton
                  transportRole="fast"
                  label=">> 2x"
                  active={isPlaying && playMode === 'fast'}
                  disabled={!hasDocument || isRecording}
                  onClick={onPlayFastForward}
                  icon={<FastForward className="w-4 h-4" />}
                />
                <TransportButton
                  transportRole="record"
                  label={tx("Enregistrer", "Record", lang)}
                  active={isRecording}
                  isRecord
                  onClick={onToggleRecord}
                  icon={<Mic className="w-4 h-4" />}
                />
              </div>
              <ControlZonyxVibe isPlaying={isPlaying} speedRatio={speedRatio} detectedBpm={detectedBpm} />
            </div>

            <div className="col-span-7 space-y-2">
              <div data-zonyx-fader-band="">
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>{tx('Volume', 'Volume', lang)}</span>
                  <span className="font-mono-tabular font-medium" style={{ color: 'var(--text-primary)' }}>
                    {volumeDb >= 0 ? `+${volumeDb.toFixed(1)}` : volumeDb.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-40}
                  max={12}
                  step={0.5}
                  value={volumeDb}
                  data-zonyx-default="0"
                  style={{ '--mh-fill-start': '0%', '--mh-fill-end': `${rangeFillPercent(volumeDb, -40, 12)}%` } as React.CSSProperties}
                  onDoubleClick={() => onVolumeChange(0)}
                  onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
              <div data-zonyx-fader-band="">
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>{tx('Balance', 'Balance', lang)}</span>
                  <span className="font-mono-tabular font-medium" style={{ color: 'var(--text-primary)' }}>
                    {balance === 0 ? '0 %' : balance < 0 ? `${tx("G", "L", lang)} ${Math.round(Math.abs(balance) * 100)} %` : `${tx("D", "R", lang)} ${Math.round(balance * 100)} %`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={balance}
                  data-zonyx-default="0"
                  style={{ '--mh-fill-start': `${Math.min(50, rangeFillPercent(balance, -1, 1))}%`, '--mh-fill-end': `${Math.max(50, rangeFillPercent(balance, -1, 1))}%` } as React.CSSProperties}
                  onDoubleClick={() => onBalanceChange(0)}
                  onChange={(e) => onBalanceChange(parseFloat(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
              <div data-zonyx-fader-band="">
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>{tx("Vitesse", "Speed", lang)}</span>
                  <span className="font-mono-tabular font-medium" style={{ color: 'var(--text-primary)' }}>
                    {speedRatio.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={speedRatio}
                  data-zonyx-default="1"
                  style={{ '--mh-fill-start': '0%', '--mh-fill-end': `${rangeFillPercent(speedRatio, 0.5, 2)}%` } as React.CSSProperties}
                  onDoubleClick={() => onSpeedChange(1)}
                  onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
            </div>
          </div>


          <div>
            <div className="flex items-center justify-start mb-0.5">
              <AnalyzerSelect mode={visualMode} onChange={setVisualMode}/>
            </div>
            <div
              className="relative w-full h-24 rounded-md border overflow-hidden"
              style={{ borderColor: 'var(--border-subtle)' }}
              onClick={handleAnalyzerClick}
            >
              <canvas ref={visCanvasRef} className="w-full h-full block" />
            </div>
          </div>
        </div>
      )}
    </aside>
    <ControlPeekEasterEgg
      active={peekActive && visible}
      anchorRef={controlAsideRef}
      onDone={handlePeekDone}
    />
    <ControlLoudEarsOverlay
      active={loudEarsActive && visible && !peekActive}
      anchorRef={controlAsideRef}
    />
    </>
  );
};

function TransportButton({
  transportRole,
  label,
  icon,
  active,
  disabled,
  isRecord,
  onClick,
}: {
  transportRole?: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  isRecord?: boolean;
  onClick: () => void;
}) {
  const activeBg = isRecord ? 'var(--record-color)' : 'var(--accent-primary)';
  return (
    <button
      type="button"
      data-transport={transportRole}
      aria-pressed={Boolean(active)}
      data-active={active ? 'true' : undefined}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="h-8 rounded-md border flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed hover:bg-[var(--bg-hover)]"
      style={{
        backgroundColor: active ? activeBg : 'var(--bg-elevated)',
        borderColor: active ? activeBg : 'var(--border-subtle)',
        color: active ? '#ffffff' : isRecord ? 'var(--record-color)' : 'var(--text-primary)',
      }}
    >
      {icon}
    </button>
  );
}
