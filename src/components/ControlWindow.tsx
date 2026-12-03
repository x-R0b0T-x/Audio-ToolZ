import {AnalyzerSelect,drawExtraAnalyzer} from './AnalyzerVisuals';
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
import {
  createControlEasterState,
  stepControlEasterSequence,
} from '../utils/controlEasterSequence.mjs';

export type TransportPlayMode = 'idle' | 'play' | 'loop' | 'reverse' | 'fast';

/* Position 3 : nombre de colonnes ajoutees par seconde dans la waveform coloree (plus c'est haut, plus les pics sont fins). */
const COLORED_COLUMNS_PER_SECOND = 120;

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
      const rect = visCanvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        if (
          visCanvas.width !== Math.round(rect.width * dpr) ||
          visCanvas.height !== Math.round(rect.height * dpr)
        ) {
          visCanvas.width = Math.round(rect.width * dpr);
          visCanvas.height = Math.round(rect.height * dpr);
        }
        const ctx = visCanvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          const w = rect.width;
          const h = rect.height;
          const midX = Math.round(w / 2);
          const paneGap = 4;
          const leftPane = { x: 2, width: midX - paneGap };
          const rightPane = { x: midX + paneGap - 2, width: w - (midX + paneGap) };

          ctx.fillStyle = waveBg;
          ctx.fillRect(0, 0, w, h);

          if (drawExtraAnalyzer(ctx,w,h,visualMode,isPlaying||isRecording)) {
            // Extended modes are drawn without changing the audio path.
          } else if (visualMode === 'oscilloscope') {
            const topEdge = 4;
            const botEdge = h - 4;
            const midY = h / 2;
            const maxAmpPx = h * 0.45;

            const oscGrad = ctx.createLinearGradient(0, midY - maxAmpPx, 0, midY + maxAmpPx);
            oscGrad.addColorStop(0.0, '#ff0040');
            oscGrad.addColorStop(0.14, '#ff2a00');
            oscGrad.addColorStop(0.28, '#ff6d00');
            oscGrad.addColorStop(0.41, '#ffb300');
            oscGrad.addColorStop(0.50, '#ffe135');
            oscGrad.addColorStop(0.59, '#ffb300');
            oscGrad.addColorStop(0.72, '#ff6d00');
            oscGrad.addColorStop(0.86, '#ff2a00');
            oscGrad.addColorStop(1.0, '#ff0040');

            ctx.strokeStyle = borderSubtle;
            ctx.beginPath();
            ctx.moveTo(0, midY);
            ctx.lineTo(w, midY);
            ctx.moveTo(midX + 0.5, 2);
            ctx.lineTo(midX + 0.5, h - 2);
            ctx.stroke();

            const { left, right } = audioEngine.readStereoWaveformSnapshots();
            const drawOscPane = (samples: Float32Array, originX: number, paneW: number) => {
              const pxCount = Math.max(1, Math.floor(paneW));
              const peakTrace = new Float32Array(pxCount);
              ctx.fillStyle = oscGrad;
              ctx.globalAlpha = 0.92;
              for (let i = 0; i < pxCount; i++) {
                const s0 = Math.floor((i / pxCount) * samples.length);
                const s1 = Math.max(s0 + 1, Math.floor(((i + 1) / pxCount) * samples.length));
                let lo = samples[s0] ?? 0;
                let hi = lo;
                let ext = lo;
                for (let s = s0 + 1; s < s1 && s < samples.length; s++) {
                  const v = samples[s];
                  if (v < lo) lo = v;
                  if (v > hi) hi = v;
                  if (Math.abs(v) > Math.abs(ext)) ext = v;
                }
                peakTrace[i] = ext;
                const yTop = Math.max(topEdge, midY - hi * maxAmpPx);
                const yBot = Math.min(botEdge, midY - lo * maxAmpPx);
                if (yBot - yTop > 0.4) {
                  ctx.fillRect(Math.floor(originX + i), yTop, 1, Math.max(1, yBot - yTop));
                }
              }

              ctx.globalAlpha = 1;
              ctx.strokeStyle = oscGrad;
              ctx.lineWidth = 1.1;
              ctx.beginPath();
              for (let i = 0; i < pxCount; i++) {
                const y = Math.max(2, Math.min(h - 2, midY - peakTrace[i] * maxAmpPx));
                const px = Math.floor(originX + i) + 0.5;
                if (i === 0) ctx.moveTo(px, y);
                else ctx.lineTo(px, y);
              }
              ctx.stroke();
            };

            drawOscPane(left, leftPane.x, leftPane.width);
            drawOscPane(right, rightPane.x, rightPane.width);
          } else if (visualMode === 'spectrum') {
            const topPad = 10;
            const specH = Math.max(8, h - topPad - 2);
            const specGrad = ctx.createLinearGradient(0, topPad, 0, h - 2);
            specGrad.addColorStop(0.0, '#ff0040');
            specGrad.addColorStop(0.16, '#ff2e00');
            specGrad.addColorStop(0.36, '#ff7300');
            specGrad.addColorStop(0.58, '#ffba00');
            specGrad.addColorStop(0.80, '#e8380d');
            specGrad.addColorStop(1.0, '#a30f2d');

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

                ctx.fillStyle = specGrad;
                ctx.globalAlpha = 0.96;
                ctx.fillRect(bx, by, bw, bh);

                if (peaks[i] > 0.03) {
                  const py = Math.max(topPad, h - 2 - peaks[i] * specH);
                  ctx.fillStyle = '#ffe84d';
                  ctx.globalAlpha = 1;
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

            // Axe central vert discret
            ctx.strokeStyle = 'rgba(57, 255, 20, 0.25)';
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
      aria-label={en ? 'Floating control window' : 'Fenêtre de contrôle flottante'}
      className="fixed z-40 rounded-xl border shadow-2xl overflow-hidden select-none"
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
        <div className="flex items-center gap-2 justify-self-start">
          <BrandLogo size={16} showWordmark={false} />
          <span className="text-xs font-display font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {en ? 'Control' : 'Contrôle'}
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
            aria-label={en ? (collapsed ? 'Expand the control window' : 'Collapse the control window') : (collapsed ? 'Déplier la fenêtre de contrôle' : 'Réduire la fenêtre de contrôle')}
            title={en ? (collapsed ? 'Expand' : 'Collapse') : (collapsed ? 'Déplier' : 'Réduire')}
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
              title={en ? 'Play' : 'Lecture'}
              disabled={!hasDocument || isRecording}
              onClick={onPlay}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer text-white"
            >
              <Play className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={en ? 'Loop' : 'Boucle'}
              disabled={!hasDocument || isRecording}
              onClick={onPlayLoop}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer text-[var(--accent-primary)]"
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Pause"
              disabled={!isPlaying}
              onClick={onPause}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer text-white"
            >
              <Pause className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Stop"
              disabled={!isPlaying && !isPaused && !isRecording}
              onClick={onStop}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer text-white"
            >
              <Square className="w-3 h-3" />
            </button>
          </div>
          <span className="text-[10px] font-mono-tabular opacity-70" style={{ color: 'var(--text-muted)' }}>
            {en ? 'Compact control' : 'Contrôle discret'}
          </span>
        </div>
      ) : (
        <div className="p-3 space-y-2">
          <div className="grid grid-cols-12 gap-3 items-start">
            <div className="col-span-5 space-y-1.5">
              <div className="grid grid-cols-3 gap-1">
                <TransportButton
                  label={en ? 'Play' : 'Lecture'}
                  active={isPlaying && playMode === 'play'}
                  disabled={!hasDocument || isRecording}
                  onClick={onPlay}
                  icon={<Play className="w-4 h-4" />}
                />
                <TransportButton
                  label={en ? 'Loop' : 'Boucle'}
                  active={isPlaying && isLooping}
                  disabled={!hasDocument || isRecording}
                  onClick={onPlayLoop}
                  icon={<Repeat className="w-4 h-4" />}
                />
                <TransportButton
                  label={en ? 'Record' : 'Enregistrer'}
                  active={isRecording}
                  isRecord
                  onClick={onToggleRecord}
                  icon={<Mic className="w-4 h-4" />}
                />
              </div>
              <div className="grid grid-cols-4 gap-1">
                <TransportButton
                  label={en ? '<< Reverse' : '<< Envers'}
                  active={isPlaying && playMode === 'reverse'}
                  disabled={!hasDocument || isRecording}
                  onClick={onPlayReverse}
                  icon={<Rewind className="w-3.5 h-3.5" />}
                />
                <TransportButton
                  label=">> 2x"
                  active={isPlaying && playMode === 'fast'}
                  disabled={!hasDocument || isRecording}
                  onClick={onPlayFastForward}
                  icon={<FastForward className="w-3.5 h-3.5" />}
                />
                <TransportButton
                  label="Pause"
                  active={isPaused}
                  disabled={!isPlaying}
                  onClick={onPause}
                  icon={<Pause className="w-3.5 h-3.5" />}
                />
                <TransportButton
                  label="Stop"
                  disabled={!isPlaying && !isPaused && !isRecording}
                  onClick={onStop}
                  icon={<Square className="w-3 h-3" />}
                />
              </div>
            </div>

            <div className="col-span-7 space-y-2">
              <div data-zonyx-fader-band="">
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>Volume</span>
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
                  onDoubleClick={() => onVolumeChange(0)}
                  onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
              <div data-zonyx-fader-band="">
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>Balance</span>
                  <span className="font-mono-tabular font-medium" style={{ color: 'var(--text-primary)' }}>
                    {balance === 0 ? '0 %' : balance < 0 ? `${en ? 'L' : 'G'} ${Math.round(Math.abs(balance) * 100)} %` : `${en ? 'R' : 'D'} ${Math.round(balance * 100)} %`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={balance}
                  data-zonyx-default="0"
                  onDoubleClick={() => onBalanceChange(0)}
                  onChange={(e) => onBalanceChange(parseFloat(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
              <div data-zonyx-fader-band="">
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>{en ? 'Speed' : 'Vitesse'}</span>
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
  label,
  icon,
  active,
  disabled,
  isRecord,
  onClick,
}: {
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
