import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getThemePalette } from '../utils/themePalette';
import { tx } from '../i18n/uiStrings';
import { audioEngine, type PreviewBand } from '../audio/engine';
import { hydrateRackParams, syncRackManagedSlot, type RackManagedBinding } from '../audio/rackManagedBinding';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import {
  BAND_COLORS as BAND_COLORS_DEFAULT,
  clampCrossovers,
  DEFAULT_CROSSOVERS,
  DEFAULT_STEREO_SETTINGS,
  renderStereoImagerSlice,
  type StereoImagerSettings,
  type StereoizeMode,
} from '../audio/stereoImagerDsp';
import { STEREO_WORKLET_CODE, STEREO_WORKLET_NAME } from '../audio/stereoWorklet';
import {
  analyzeStereoFrame,
  createAnalysisFrame,
  freqToNormX,
  normXToFreq,
} from '../audio/stereoAnalysis';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { BloomSceneRenderer, cssColorToRgb01 } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import { useEffectPower } from '../utils/effectPower';
import { useI18n, type Lang } from '../i18n';
import './stereoImager.css';

type VectorMode = 'polar-level' | 'polar-sample' | 'lissajous';

type Props = {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
};

const SPEC_TICKS = [50, 100, 500, 1000, 5000, 10000] as const;
const isMatrixTheme = (): boolean =>
  typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'matrix';
/** Matrix theme palette switch (read per frame / render; cheap attribute lookup). */
const mx = (def: string, matrix: string): string => (isMatrixTheme() ? matrix : def);
const BAND_COLORS_MATRIX = ['#00ff41', '#7dffa0', '#00c83a', '#b8ff57'] as const;
const BAND_BG_DEFAULT = ['#2b0a21', '#311e08', '#0e280d', '#06222e'] as const;
const BAND_BG_MATRIX = ['#03140a', '#082410', '#0b3d17', '#10501f'] as const;
const BAND_SIDE_FILL_DEFAULT = ['#b32169', '#b86e06', '#249f0d', '#068fad'] as const;
const BAND_SIDE_FILL_MATRIX = ['#0f7a2a', '#4de37a', '#00a030', '#8ab83a'] as const;
const bandColors = () => getThemePalette().stereoBands;
const BAND_RGBS_DEFAULT = BAND_COLORS_DEFAULT.map((c) => cssColorToRgb01(c));
const BAND_RGBS_MATRIX = BAND_COLORS_MATRIX.map((c) => cssColorToRgb01(c));
const bandRgbs = () => getThemePalette().stereoBands.map((c) => cssColorToRgb01(c));
const GREEN_RGB_DEFAULT = cssColorToRgb01('#39ff14');
const GREEN_RGB_MATRIX = cssColorToRgb01('#00ff41');
const CORAL_RGB = cssColorToRgb01('#ff4f5a');
const VIOLET_RGB_DEFAULT = cssColorToRgb01('#b34dff');
const VIOLET_RGB_MATRIX = cssColorToRgb01('#7dffa0');

function formatFreq(hz: number, lang: Lang): string {
  if (hz >= 1000) {
    const khz = (hz / 1000).toFixed(1);
    return `${lang === 'fr' ? khz.replace('.', ',') : khz} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}

function formatWidthPct(v: number): string {
  const rounded = Math.round(v);
  return `${rounded > 0 ? '+' : ''}${rounded} %`;
}

function bandRangeLabel(index: number, crossovers: [number, number, number], lang: Lang): string {
  const to = tx("à", "to", lang);
  if (index === 0) return `< ${formatFreq(crossovers[0], lang)}`;
  if (index === 1) return `${formatFreq(crossovers[0], lang)} ${to} ${formatFreq(crossovers[1], lang)}`;
  if (index === 2) return `${formatFreq(crossovers[1], lang)} ${to} ${formatFreq(crossovers[2], lang)}`;
  return `> ${formatFreq(crossovers[2], lang)}`;
}

interface BandFaderProps {
  name: string;
  rangeText: string;
  color: string;
  value: number;
  ariaLabel: string;
  onChange: (next: number) => void;
  onReset: () => void;
}

function BandWidthFader({
  name,
  rangeText,
  color,
  value,
  ariaLabel,
  onChange,
  onReset,
}: BandFaderProps) {
  const colRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ active: boolean; startY: number; startVal: number } | null>(null);
  const wheelTimerRef = useRef<number | null>(null);
  const [active, setActive] = useState(false);
  const [wheelActive, setWheelActive] = useState(false);
  const [overThumb, setOverThumb] = useState(false);

  const norm = Math.max(0, Math.min(1, (value + 100) / 200));

  const pulseWheelActive = () => {
    setWheelActive(true);
    if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(() => {
      setWheelActive(false);
      wheelTimerRef.current = null;
    }, 650);
  };

  useEffect(() => {
    return () => {
      if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const node = colRef.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || node.closest('fieldset:disabled,[inert]')) return;
      const d = e.deltaY || e.deltaX;
      if (!d) return;
      e.preventDefault();
      pulseWheelActive();
      const step = e.shiftKey ? 1 : 5;
      onChange(Math.max(-100, Math.min(100, Math.round(value + (d < 0 ? step : -step)))));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [value, onChange]);

  const isPointerOnThumb = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const usable = Math.max(40, rect.height - 20);
    const thumbY = rect.top + 10 + usable * (1 - norm);
    const thumbX = rect.left + rect.width / 2;
    return Math.abs(e.clientY - thumbY) <= 14 && Math.abs(e.clientX - thumbX) <= 14;
  };

  const updateFromPointer = (clientY: number, shiftKey: boolean) => {
    const node = trackRef.current;
    const drag = dragRef.current;
    if (!node || !drag) return;
    const rect = node.getBoundingClientRect();
    const usable = Math.max(40, rect.height - 20);
    if (shiftKey) {
      const dy = drag.startY - clientY;
      const next = Math.max(-100, Math.min(100, Math.round(drag.startVal + (dy / usable) * 40)));
      onChange(next);
    } else {
      const rel = 1 - (clientY - (rect.top + 10)) / usable;
      const clamped = Math.max(0, Math.min(1, rel));
      onChange(Math.round(clamped * 200 - 100));
    }
  };

  const endDrag = () => {
    dragRef.current = null;
    setActive(false);
  };

  return (
    <div
      ref={colRef}
      className="zonyx-st-band-col"
      style={{ '--band-color': color } as React.CSSProperties}
    >
      <div className="zonyx-st-col-stripe" style={{ background: color, color }} aria-hidden="true" />
      <span className="zonyx-st-band-title">{name}</span>
      <span className="zonyx-st-band-range">{rangeText}</span>
      <div
        ref={trackRef}
        className={`zonyx-st-fader${overThumb ? ' is-thumb-hover' : ''}${active || wheelActive ? ' is-active' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-orientation="vertical"
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        aria-valuetext={formatWidthPct(value)}
        onDoubleClick={() => {
          pulseWheelActive();
          onReset();
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { active: true, startY: e.clientY, startVal: value };
          setActive(true);
          if (!e.shiftKey) updateFromPointer(e.clientY, false);
        }}
        onPointerMove={(e) => {
          setOverThumb(isPointerOnThumb(e));
          if (!dragRef.current?.active) return;
          updateFromPointer(e.clientY, e.shiftKey);
        }}
        onPointerUp={(e) => {
          setOverThumb(isPointerOnThumb(e));
          endDrag();
        }}
        onPointerLeave={() => setOverThumb(false)}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={(e) => {
          if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) return;
          e.preventDefault();
          pulseWheelActive();
          if (e.key === 'Home') {
            onReset();
            return;
          }
          if (e.key === 'End') {
            onChange(100);
            return;
          }
          const step = e.key === 'PageUp' || e.key === 'PageDown' ? 20 : e.shiftKey ? 1 : 5;
          const dir = e.key === 'ArrowUp' || e.key === 'PageUp' ? 1 : -1;
          onChange(Math.max(-100, Math.min(100, Math.round(value + dir * step))));
        }}
      >
        <div className="zonyx-st-fader-ticks" aria-hidden="true">
          {Array.from({ length: 11 }, (_, i) => (
            <i key={i} className={i === 5 ? 'zero' : ''} style={{ top: `${(i * 100) / 10}%` }}>
              {i === 5 ? <span>0</span> : null}
            </i>
          ))}
        </div>
        <div
          className="zonyx-st-fader-rail"
          style={{ '--st-fill': `${norm * 100}%` } as React.CSSProperties}
          aria-hidden="true"
        >
          <div
            className="zonyx-st-fader-thumb"
            style={{ bottom: `${norm * 100}%`, background: color }}
          />
        </div>
      </div>
      <output className="zonyx-st-band-val">{formatWidthPct(value)}</output>
    </div>
  );
}

export function StereoModal(p: Props) {
  const { lang } = useI18n();
  const power = useEffectPower();
  const doc = p.document;
  const label = tx("Z-Stéréo", "Z-Stereo", lang);
  const bandNames = useMemo(
    () =>
      [
        tx('Graves', 'Lows', lang),
        tx('Médiums', 'Low Mids', lang),
        tx('Médiums aigus', 'High Mids', lang),
        tx('Aigus', 'Highs', lang),
      ] as const,
    [lang]
  );

  const [settings, setSettings] = useState<StereoImagerSettings>(() =>
    hydrateRackParams(
      {
        ...DEFAULT_STEREO_SETTINGS,
        crossovers: [...DEFAULT_STEREO_SETTINGS.crossovers] as [number, number, number],
        widths: [0, 0, 0, 0] as [number, number, number, number],
        stereoizeDelayMs: 0.5,
      },
      p.rackManaged?.initialParams
    )
  );
  const rackSyncReadyRef = useRef(false);
  const [linked, setLinked] = useState(false);
  const [vectorMode, setVectorMode] = useState<VectorMode>('polar-level');
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [dragXover, setDragXover] = useState<number | null>(null);
  const [workletFallback, setWorkletFallback] = useState(false);

  const [gpuEnabled] = useGpuMode();
  const gpuActive = gpuEnabled && isWebGL2Available();

  const callbacks = useRef(p);
  callbacks.current = p;

  const range = useMemo(() => {
    const r = targetRange(doc.selection, doc.channels[0]?.length ?? 0);
    return { start: r.start, end: r.end };
  }, [doc]);

  const source = useMemo(
    () => doc.channels.map((ch) => ch.subarray(range.start, range.end)),
    [doc, range]
  );
  const n = source[0]?.length ?? 0;

  const latestSettings = useRef(settings);
  latestSettings.current = settings;
  const latestPower = useRef(power.on);
  latestPower.current = power.on;
  const latestVectorMode = useRef(vectorMode);
  latestVectorMode.current = vectorMode;
  const latestGpu = useRef(gpuActive);
  latestGpu.current = gpuActive;
  const latestBandNames = useRef(bandNames);
  latestBandNames.current = bandNames;
  const latestLang = useRef(lang);
  latestLang.current = lang;

  const workletRef = useRef<AudioWorkletNode | null>(null);
  const applyWorkerRef = useRef<Worker | null>(null);
  const previewCacheRef = useRef<Float32Array[] | null>(null);
  const previewVersionRef = useRef(0);

  const commit = useRef((channels: Float32Array[]) => {
    void channels;
  });
  commit.current = (channels) => {
    if (!callbacks.current.rackManaged) {
      audioEngine.setLiveInsert(null);
      if (workletRef.current) {
        try { workletRef.current.port.postMessage({ dispose: true }); } catch { /* closed */ }
        workletRef.current = null;
      }
    }
    const outCount = Math.max(doc.channels.length, channels.length);
    const fullChannels = Array.from({ length: outCount }, (_, i) => {
      const orig = doc.channels[i] ?? doc.channels[0];
      const full = new Float32Array(orig);
      full.set(channels[i] ?? channels[0], range.start);
      return full;
    });
    callbacks.current.onApply(fullChannels, label);
  };

  // Mount real-time StereoImager AudioWorklet directly into audioEngine (~2.6 ms latency)
  useEffect(() => {
    if (p.rackManaged || !n) return;
    let cancelled = false;
    let localNode: AudioWorkletNode | null = null;

    const mountWorklet = async () => {
      const node = await audioEngine.createWorkletNode(STEREO_WORKLET_NAME, STEREO_WORKLET_CODE, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      if (cancelled) {
        if (node) {
          try { node.port.postMessage({ dispose: true }); } catch { /* ignore */ }
          try { node.disconnect(); } catch { /* ignore */ }
        }
        return;
      }
      if (!node) {
        setWorkletFallback(true);
        return;
      }
      localNode = node;
      workletRef.current = node;
      node.port.postMessage({
        ...latestSettings.current,
        bypass: !latestPower.current,
      });
      audioEngine.setLiveInsert(node);
    };

    void mountWorklet();

    return () => {
      cancelled = true;
      audioEngine.setLiveInsert(null);
      if (localNode) {
        try { localNode.port.postMessage({ dispose: true }); } catch { /* ignore */ }
        try { localNode.disconnect(); } catch { /* ignore */ }
      }
      if (workletRef.current === localNode) workletRef.current = null;
      if (applyWorkerRef.current) {
        applyWorkerRef.current.terminate();
        applyWorkerRef.current = null;
      }
    };
  }, [n, p.rackManaged]);

  // Zero-delay parameter push straight to AudioWorklet (+ instant paused-mode visualizer snapshot)
  useEffect(() => {
    if (p.rackManaged) {
      if (!rackSyncReadyRef.current) {
        rackSyncReadyRef.current = true;
      } else {
        syncRackManagedSlot(p.rackManaged, { ...settings });
      }
    } else {
      const node = workletRef.current;
      if (node) {
        node.port.postMessage({
          ...settings,
          bypass: !power.on,
        });
      }
    }
    if (n > 0 && !audioEngine.isPlaying) {
      const sampleWin = Math.min(4096, n);
      const cursor = Math.max(0, Math.min(n - sampleWin, Math.floor(audioEngine.getCurrentSample() - range.start)));
      const midIdx = cursor > 0 ? cursor : Math.max(0, Math.floor((n - sampleWin) * 0.35));
      previewCacheRef.current = power.on
        ? renderStereoImagerSlice(source, doc.sampleRate, settings, midIdx, midIdx + sampleWin)
        : source.map((c) => c.subarray(midIdx, midIdx + sampleWin));
      previewVersionRef.current += 1;
    }
    if (p.rackManaged || workletRef.current || !workletFallback || !n || !touched) return;
    const timer = window.setTimeout(() => {
      try {
        const rendered = power.on ? renderStereoImagerSlice(source, doc.sampleRate, settings, 0, n) : source;
        callbacks.current.onStartPreview(rendered, doc.sampleRate);
      } catch (e) {
        setError(String(e));
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [settings, power.on, workletFallback, n, touched, source, doc.sampleRate, range.start]);

  // Real-time visualizers (Mid/Side Spectrum, Polar Vectorscope + Correlation Meter, Correlation History)
  const specBoxRef = useRef<HTMLDivElement | null>(null);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specBloomRef = useRef<HTMLCanvasElement | null>(null);
  const specBloomGl = useRef<BloomSceneRenderer | null>(null);

  const vecCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const vecBloomRef = useRef<HTMLCanvasElement | null>(null);
  const vecBloomGl = useRef<BloomSceneRenderer | null>(null);

  const histCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!gpuActive) {
      specBloomGl.current?.dispose();
      specBloomGl.current = null;
      vecBloomGl.current?.dispose();
      vecBloomGl.current = null;
      return;
    }
    try {
      if (specBloomRef.current) specBloomGl.current = new BloomSceneRenderer(specBloomRef.current);
      if (vecBloomRef.current) vecBloomGl.current = new BloomSceneRenderer(vecBloomRef.current);
    } catch {
      specBloomGl.current = null;
      vecBloomGl.current = null;
    }
    return () => {
      specBloomGl.current?.dispose();
      specBloomGl.current = null;
      vecBloomGl.current?.dispose();
      vecBloomGl.current = null;
    };
  }, [gpuActive]);

  useEffect(() => {
    const analysis = createAnalysisFrame(512, 60);
    const historyLen = 180;
    const corrHistory = new Float32Array(historyLen);
    corrHistory.fill(0.78);
    let histAccum = 0;
    let lastTime = performance.now();
    let lastStaticVersion = -1;
    let hasPlayed = false;
    let left: Float32Array = new Float32Array(4096);
    let right: Float32Array = new Float32Array(4096);
    let frame = 0;

    const loadStaticSnapshot = (bufs: Float32Array[], updateHistory: boolean) => {
      const ch0 = bufs[0];
      if (!ch0 || ch0.length === 0) return;
      const ch1 = bufs[1] ?? ch0;
      const winLen = Math.min(4096, ch0.length);
      const cursor = Math.max(0, Math.min(ch0.length - winLen, Math.floor(audioEngine.getCurrentSample() - range.start)));
      // If cursor sits in leading silence, fall back to a representative spot inside the track
      let pos = cursor;
      let peakAtCursor = 0;
      for (let i = 0; i < winLen; i += 16) {
        const av = Math.abs(ch0[pos + i] || 0);
        if (av > peakAtCursor) peakAtCursor = av;
      }
      if (peakAtCursor < 0.005) {
        pos = Math.max(0, Math.floor((ch0.length - winLen) * 0.35));
      }
      left = ch0.subarray(pos, pos + winLen);
      right = ch1.subarray(pos, pos + winLen);
      analyzeStereoFrame(left, right, doc.sampleRate, analysis, 0, 0);

      if (updateHistory) {
        const subLen = Math.max(16, Math.floor(winLen / historyLen));
        for (let i = 0; i < historyLen; i++) {
          const s0 = Math.min(winLen - 1, i * subLen);
          const s1 = Math.min(winLen, s0 + Math.max(32, subLen));
          let lr = 0;
          let ll = 0;
          let rr = 0;
          for (let k = s0; k < s1; k++) {
            const lv = left[k] || 0;
            const rv = right[k] || 0;
            lr += lv * rv;
            ll += lv * lv;
            rr += rv * rv;
          }
          const den = Math.sqrt(ll * rr);
          corrHistory[i] = den > 1e-8 ? Math.max(-1, Math.min(1, lr / den)) : analysis.correlation;
        }
      }
    };

    // Seed initial static high-detail snapshot once on open
    if (source[0]?.length > 0) {
      const sampleWin = Math.min(4096, source[0].length);
      const midIdx = Math.max(0, Math.floor((source[0].length - sampleWin) * 0.35));
      const snap = renderStereoImagerSlice(
        source,
        doc.sampleRate,
        latestSettings.current,
        midIdx,
        midIdx + sampleWin
      );
      loadStaticSnapshot(snap, true);
    }

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const isPlaying = audioEngine.isPlaying;

      if (isPlaying) {
        hasPlayed = true;
        const stereo = audioEngine.readStereoWaveformSnapshots();
        left = stereo.left;
        right = stereo.right;
        analyzeStereoFrame(left, right, doc.sampleRate, analysis, 0.16, 0.44);

        // Smooth 60 fps correlation history scrolling strictly while playing
        histAccum += dt * 60;
        const pushCount = Math.min(4, Math.floor(histAccum));
        if (pushCount > 0) {
          histAccum -= pushCount;
          corrHistory.copyWithin(0, pushCount);
          for (let k = historyLen - pushCount; k < historyLen; k++) {
            corrHistory[k] = analysis.instantCorrelation;
          }
        }
      } else {
        // Completely stable when paused/stopped; only refresh static view once if settings changed
        histAccum = 0;
        if (previewCacheRef.current && previewVersionRef.current !== lastStaticVersion) {
          lastStaticVersion = previewVersionRef.current;
          loadStaticSnapshot(previewCacheRef.current, !hasPlayed);
        }
      }

      const st = latestSettings.current;
      const [f1, f2, f3] = st.crossovers;
      const x1 = freqToNormX(f1);
      const x2 = freqToNormX(f2);
      const x3 = freqToNormX(f3);
      const bandEdges = [0, x1, x2, x3, 1];
      const names = latestBandNames.current;
      const curLang = latestLang.current;
      const dpr = Math.min(1.75, window.devicePixelRatio || 1);

      // 1. Draw 4-band Mid/Side Spectrum
      const specCanvas = specCanvasRef.current;
      if (specCanvas) {
        const rect = specCanvas.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        const pw = Math.round(w * dpr);
        const ph = Math.round(h * dpr);
        if (specCanvas.width !== pw || specCanvas.height !== ph) {
          specCanvas.width = pw;
          specCanvas.height = ph;
        }
        const ctx = specCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const midY = h * 0.52;
          const topPad = 26;
          const botPad = 20;
          const midReach = midY - topPad;
          const sideReach = h - botPad - midY;

          // Tinted band background columns
          for (let b = 0; b < 4; b++) {
            const bx0 = bandEdges[b] * w;
            const bx1 = bandEdges[b + 1] * w;
            ctx.fillStyle = (isMatrixTheme() ? BAND_BG_MATRIX : BAND_BG_DEFAULT)[b];
            ctx.fillRect(bx0, 0, bx1 - bx0, h);
          }

          // Subtle log frequency gridlines
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.lineWidth = 1;
          for (const f of SPEC_TICKS) {
            const gx = Math.round(freqToNormX(f) * w) + 0.5;
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, h);
            ctx.stroke();
          }

          // High-detail pixel-column Mid (top) & Side (bottom) vertical waveform spikes
          const cols = analysis.midBins.length;
          const topTrace: Array<Array<{ x: number; y: number }>> = [[], [], [], []];
          const colStep = w / cols;
          const barW = Math.max(1, colStep + 0.35);

          for (let c = 0; c < cols; c++) {
            const u = (c + 0.5) / cols;
            const bandIdx = u < x1 ? 0 : u < x2 ? 1 : u < x3 ? 2 : 3;
            const px = c * colStep;

            const mH = Math.max(0.5, analysis.midBins[c] * midReach);
            ctx.fillStyle = bandColors()[bandIdx];
            ctx.fillRect(px, midY - mH, barW, mH);

            const sH = analysis.sideBins[c] * sideReach;
            if (sH > 0.5) {
              ctx.fillStyle = (isMatrixTheme() ? BAND_SIDE_FILL_MATRIX : BAND_SIDE_FILL_DEFAULT)[bandIdx];
              ctx.fillRect(px, midY, barW, sH);
            }

            if (c % 2 === 0) {
              topTrace[bandIdx].push({ x: (px + barW * 0.5) * dpr, y: (midY - mH) * dpr });
            }
          }

          // Horizontal midline
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, midY);
          ctx.lineTo(w, midY);
          ctx.stroke();

          // Bright white crossover dividers
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.lineWidth = 1.4;
          for (const xn of [x1, x2, x3]) {
            const cx = Math.round(xn * w) + 0.5;
            ctx.beginPath();
            ctx.moveTo(cx, 0);
            ctx.lineTo(cx, h);
            ctx.stroke();
          }

          // Band names along top
          ctx.font = '700 12.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffffff';
          for (let b = 0; b < 4; b++) {
            const cx = ((bandEdges[b] + bandEdges[b + 1]) * 0.5) * w;
            if ((bandEdges[b + 1] - bandEdges[b]) * w > 54) {
              ctx.fillText(names[b], cx, 17);
            }
          }

          // Centre / Côtés labels
          ctx.textAlign = 'left';
          ctx.font = '600 11.5px system-ui, sans-serif';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.fillText(tx("Centre", "Mid", curLang), 8, midY - 6);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
          ctx.fillText(tx("Côtés", "Sides", curLang), 8, midY + 14);

          // Bottom frequency labels
          ctx.textAlign = 'center';
          ctx.font = '500 10.5px system-ui, sans-serif';
          ctx.fillStyle = mx('rgba(232, 224, 248, 0.82)', 'rgba(184, 255, 192, 0.82)');
          for (const f of SPEC_TICKS) {
            const gx = freqToNormX(f) * w;
            if (gx > 22 && gx < w - 24) {
              ctx.fillText(formatFreq(f, curLang), gx, h - 5);
            }
          }

          // Optional GPU WebGL2 bloom contour along spectrum ridge
          const glr = latestGpu.current ? specBloomGl.current : null;
          const glNode = specBloomRef.current;
          if (glr && glNode) {
            if (glNode.width !== pw || glNode.height !== ph) {
              glNode.width = pw;
              glNode.height = ph;
            }
            glr.beginFrame(pw, ph);
            for (let b = 0; b < 4; b++) {
              if (topTrace[b].length >= 2) {
                glr.addPolyline(topTrace[b], 2.2 * dpr, bandRgbs()[b], 0.85);
              }
            }
            glr.endFrame(1.35, 2);
          }
        }
      }

      // 2. Draw Polar Vectorscope + Vertical Correlation Meter
      const vecCanvas = vecCanvasRef.current;
      if (vecCanvas) {
        const rect = vecCanvas.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        const pw = Math.round(w * dpr);
        const ph = Math.round(h * dpr);
        if (vecCanvas.width !== pw || vecCanvas.height !== ph) {
          vecCanvas.width = pw;
          vecCanvas.height = ph;
        }
        const ctx = vecCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = mx('#090611', '#000000');
          ctx.fillRect(0, 0, w, h);

          // Layout: Vectorscope on left, Correlation Meter on far right (32px strip)
          const meterW = 34;
          const scopeW = w - meterW - 6;
          const cx = scopeW * 0.5 + 4;
          const cy = h - 14;
          const radius = Math.max(28, Math.min(scopeW * 0.45, h - 42));
          const vMode = latestVectorMode.current;

          const glr = latestGpu.current ? vecBloomGl.current : null;
          const glNode = vecBloomRef.current;
          if (glr && glNode) {
            if (glNode.width !== pw || glNode.height !== ph) {
              glNode.width = pw;
              glNode.height = ph;
            }
            glr.beginFrame(pw, ph);
          }

          if (vMode === 'lissajous') {
            const lCy = h * 0.52;
            const lR = Math.min(scopeW * 0.42, h * 0.41);
            ctx.strokeStyle = mx('#9b6ee8', '#00c83a');
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(cx, lCy, lR, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = 'rgba(255,255,255,0.16)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(cx - lR, lCy);
            ctx.lineTo(cx + lR, lCy);
            ctx.moveTo(cx, lCy - lR);
            ctx.lineTo(cx, lCy + lR);
            ctx.stroke();

            ctx.fillStyle = mx('#d9ccf0', '#b8ffc0');
            ctx.font = '600 11px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('M', cx, lCy - lR - 5);
            ctx.fillText(tx("G", "L", curLang), cx - lR - 10, lCy + 4);
            ctx.fillText(tx("D", "R", curLang), cx + lR + 10, lCy + 4);

            const step = Math.max(1, Math.floor(left.length / 320));
            const pts: Array<{ x: number; y: number }> = [];
            ctx.beginPath();
            for (let i = 0; i < left.length; i += step) {
              const lv = left[i] || 0;
              const rv = right[i] || 0;
              const px = cx + (rv - lv) * lR * 0.82;
              const py = lCy - (lv + rv) * lR * 0.82;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
              pts.push({ x: px * dpr, y: py * dpr });
            }
            const pal = getThemePalette();
            ctx.strokeStyle = pal.primary;
            ctx.lineWidth = 1.4;
            ctx.stroke();
            if (glr && pts.length >= 2 && !pal.isLight) {
              glr.addPolyline(pts, 2.0 * dpr, cssColorToRgb01(pal.primary), 0.8);
            }
          } else {
            const pal = getThemePalette();
            // Semi-circular Polar Vectorscope (Level or Sample)
            ctx.strokeStyle = pal.gridMajor;
            ctx.lineWidth = 1;
            // +45 deg (D) & -45 deg (G) diagonals
            const diag = Math.SQRT1_2 * radius;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx - diag, cy - diag);
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + diag, cy - diag);
            ctx.stroke();

            // Outer theme semi-circle arc + baseline
            ctx.strokeStyle = pal.secondary;
            ctx.lineWidth = 1.7;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, Math.PI, 0, false);
            ctx.lineTo(cx - radius, cy);
            ctx.stroke();

            // Labels G / M / D
            ctx.fillStyle = pal.textPrimary;
            ctx.font = '600 11.5px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('M', cx, cy - radius - 7);
            ctx.fillText(tx("G", "L", curLang), cx - diag - 12, cy - diag - 2);
            ctx.fillText(tx("D", "R", curLang), cx + diag + 12, cy - diag - 2);

            if (vMode === 'polar-level') {
              const pLen = analysis.polarBins.length;
              // Draw in-phase rays
              for (let i = 0; i < pLen; i++) {
                const amp = analysis.polarBins[i];
                if (amp < 0.02) continue;
                const theta = -Math.PI * 0.5 + ((i + 0.5) / pLen) * Math.PI;
                const rayLen = Math.min(radius - 2, amp * (radius - 3));
                const ex = cx + Math.sin(theta) * rayLen;
                const ey = cy - Math.cos(theta) * rayLen;
                const grad = ctx.createLinearGradient(cx, cy, ex, ey);
                grad.addColorStop(0, pal.primary);
                grad.addColorStop(1, pal.tertiary);
                ctx.strokeStyle = grad;
                ctx.lineWidth = 1.9;
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.lineTo(ex, ey);
                ctx.stroke();
                if (glr && amp > 0.14 && !pal.isLight) {
                  glr.addLine(cx * dpr, cy * dpr, ex * dpr, ey * dpr, 1.8 * dpr, cssColorToRgb01(pal.primary), 0.55 * amp);
                }
              }
              // Draw coral/red out-of-phase rays on top near origin/wide angles
              for (let i = 0; i < pLen; i++) {
                const amp = analysis.polarOutPhase[i];
                if (amp < 0.02) continue;
                const theta = -Math.PI * 0.5 + ((i + 0.5) / pLen) * Math.PI;
                const rayLen = Math.min(radius - 2, amp * (radius * 0.62));
                const ex = cx + Math.sin(theta) * rayLen;
                const ey = cy - Math.cos(theta) * rayLen;
                ctx.strokeStyle = '#ff5763';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.lineTo(ex, ey);
                ctx.stroke();
                if (glr && amp > 0.12) {
                  glr.addLine(cx * dpr, cy * dpr, ex * dpr, ey * dpr, 1.8 * dpr, CORAL_RGB, 0.65 * amp);
                }
              }
            } else {
              // Polar (sample) cloud
              const step = Math.max(1, Math.floor(left.length / 420));
              for (let i = 0; i < left.length; i += step) {
                const lv = left[i] || 0;
                const rv = right[i] || 0;
                const mag = Math.hypot(lv, rv) * 0.70710678;
                if (mag < 0.002) continue;
                let mid = 0.5 * (lv + rv);
                let side = 0.5 * (rv - lv);
                if (mid < 0) {
                  mid = -mid;
                  side = -side;
                }
                const angle = Math.atan2(side, mid);
                const rr = Math.min(radius - 2, Math.pow(mag * 1.5, 0.58) * (radius - 3));
                const px = cx + Math.sin(angle) * rr;
                const py = cy - Math.cos(angle) * rr;
                const inPhase = lv * rv >= -1e-6;
                ctx.fillStyle = inPhase ? `${pal.primary}cc` : '#ff5763cc';
                ctx.fillRect(px - 1, py - 1, 2.2, 2.2);
                if (glr && i % (step * 4) === 0 && !pal.isLight) {
                  glr.addFlare(px * dpr, py * dpr, 4.5 * dpr, inPhase ? cssColorToRgb01(pal.primary) : CORAL_RGB, 0.55, 0.3, 0);
                }
              }
            }
            if (glr && !pal.isLight) {
              glr.addFlare(cx * dpr, cy * dpr, 12 * dpr, cssColorToRgb01(pal.secondary), 0.32, 0.25, isPlaying ? now * 0.001 : 0);
            }
          }

          if (glr) {
            glr.endFrame(1.45, 2);
          }

          // Vertical Correlation Meter on right edge (conventional green/yellow/red signal indicator)
          const meterX = w - 22;
          const mTop = 22;
          const mBot = h - 18;
          const mH = Math.max(20, mBot - mTop);
          const mBarW = 8;

          const corrPal = getThemePalette();
          const corrGrad = ctx.createLinearGradient(0, mTop, 0, mBot);
          if (corrPal.id === 'foundry') {
            corrGrad.addColorStop(0, '#ffd04a');
            corrGrad.addColorStop(0.5, '#ff9b24');
            corrGrad.addColorStop(1, '#d9480f');
          } else {
            corrGrad.addColorStop(0, '#39ff14');
            corrGrad.addColorStop(0.35, '#9be81e');
            corrGrad.addColorStop(0.55, '#f6c324');
            corrGrad.addColorStop(0.8, '#ff7831');
            corrGrad.addColorStop(1, '#ff453a');
          }
          ctx.fillStyle = corrGrad;
          ctx.fillRect(meterX, mTop, mBarW, mH);

          // Labels +1, 0, -1
          ctx.fillStyle = getThemePalette().textPrimary;
          ctx.font = '600 10.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('+1', meterX + mBarW * 0.5, mTop - 6);
          ctx.fillText('-1', meterX + mBarW * 0.5, mBot + 12);
          ctx.fillStyle = 'rgba(255,255,255,0.65)';
          ctx.fillText('0', meterX + mBarW * 0.5, mTop + mH * 0.5 + 3.5);

          // White horizontal indicator needle
          const corrNorm = (1 - Math.max(-1, Math.min(1, analysis.correlation))) * 0.5;
          const needleY = mTop + corrNorm * mH;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(meterX - 4, needleY - 1.5, mBarW + 8, 3);
        }
      }

      // 3. Draw Correlation History Bar Trace
      const histCanvas = histCanvasRef.current;
      if (histCanvas) {
        const rect = histCanvas.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        const pw = Math.round(w * dpr);
        const ph = Math.round(h * dpr);
        if (histCanvas.width !== pw || histCanvas.height !== ph) {
          histCanvas.width = pw;
          histCanvas.height = ph;
        }
        const ctx = histCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          const histPal = getThemePalette();
          ctx.fillStyle = histPal.id === 'foundry' ? '#0a0807' : mx('#0d0815', '#000000');
          ctx.fillRect(0, 0, w, h);

          const padX = 8;
          const midY = h * 0.56;
          const reachUp = midY - 26;
          const reachDown = h - midY - 10;

          // Center 0 line
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(padX, midY);
          ctx.lineTo(w - padX, midY);
          ctx.stroke();

          const plotW = Math.max(10, w - padX * 2);
          const barStep = plotW / historyLen;
          const barW = Math.max(1, barStep + 0.15);

          for (let i = 0; i < historyLen; i++) {
            const val = corrHistory[i];
            const bx = padX + i * barStep;
            if (val >= 0) {
              const bh = Math.max(1.5, val * reachUp);
              ctx.fillStyle =
                histPal.id === 'foundry'
                  ? i >= historyLen - 2
                    ? '#ffe680'
                    : '#ffd04a'
                  : i >= historyLen - 2
                    ? '#64ff3b'
                    : '#2bc914';
              ctx.fillRect(bx, midY - bh, barW, bh);
            } else {
              const bh = Math.max(1.5, Math.abs(val) * reachDown);
              ctx.fillStyle = histPal.id === 'foundry' ? '#ff6a00' : '#e04848';
              ctx.fillRect(bx, midY, barW, bh);
            }
          }
        }
      }

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [source, doc.sampleRate]);

  const updateSettings = (updater: (prev: StereoImagerSettings) => StereoImagerSettings) => {
    setTouched(true);
    setSettings(updater);
  };

  const setBandWidth = (bandIndex: number, nextValue: number) => {
    updateSettings((prev) => {
      const clamped = Math.max(-100, Math.min(100, Math.round(nextValue)));
      const nextWidths: [number, number, number, number] = [...prev.widths] as [
        number,
        number,
        number,
        number,
      ];
      if (linked) {
        const delta = clamped - prev.widths[bandIndex];
        for (let i = 0; i < 4; i++) {
          nextWidths[i] = Math.max(-100, Math.min(100, Math.round(prev.widths[i] + delta)));
        }
      } else {
        nextWidths[bandIndex] = clamped;
      }
      return { ...prev, widths: nextWidths };
    });
  };

  const setCrossover = (index: 0 | 1 | 2, freqHz: number) => {
    updateSettings((prev) => {
      const next: [number, number, number] = [...prev.crossovers] as [number, number, number];
      next[index] = freqHz;
      return { ...prev, crossovers: clampCrossovers(next, doc.sampleRate) };
    });
  };

  const resetCrossover = (index: 0 | 1 | 2) => {
    setCrossover(index, DEFAULT_CROSSOVERS[index]);
  };

  const onCrossoverPointerDown = (index: 0 | 1 | 2) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragXover(index);
  };

  const onCrossoverPointerMove = (index: 0 | 1 | 2) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragXover !== index) return;
    const box = specBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const normX = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const targetHz = normXToFreq(normX);
    if (e.shiftKey) {
      const currentHz = settings.crossovers[index];
      setCrossover(index, currentHz + (targetHz - currentHz) * 0.2);
    } else {
      setCrossover(index, targetHz);
    }
  };

  const endCrossoverDrag = () => setDragXover(null);

  const cycleVectorMode = () => {
    setVectorMode((m) =>
      m === 'polar-level' ? 'polar-sample' : m === 'polar-sample' ? 'lissajous' : 'polar-level'
    );
  };

  const vectorModeLabel =
    vectorMode === 'polar-level'
      ? tx('Polaire (niveau)', 'Polar Level', lang)
      : vectorMode === 'polar-sample'
        ? tx('Polaire (échantillon)', 'Polar Sample', lang)
        : 'Lissajous';

  const apply = () => {
    if (!n || !touched || applying || error) return;
    setApplying(true);
    setError('');
    try {
      const w = new Worker(new URL('../audio/stereoImager.worker.ts', import.meta.url), { type: 'module' });
      applyWorkerRef.current = w;
      const copy = source.map((c) => new Float32Array(c));
      w.postMessage(
        { kind: 'init', channels: copy, sampleRate: doc.sampleRate },
        copy.map((c) => c.buffer as ArrayBuffer)
      );
      w.onmessage = (e: MessageEvent<{ channels?: Float32Array[]; error?: string }>) => {
        w.terminate();
        if (applyWorkerRef.current === w) applyWorkerRef.current = null;
        if (e.data.error || !e.data.channels) {
          setError(
            e.data.error ?? tx('Échec du traitement audio.', 'Audio processing failed.', latestLang.current)
          );
          setApplying(false);
          return;
        }
        setApplying(false);
        commit.current(e.data.channels);
      };
      w.onerror = () => {
        w.terminate();
        if (applyWorkerRef.current === w) applyWorkerRef.current = null;
        try {
          commit.current(renderStereoImagerSlice(source, doc.sampleRate, latestSettings.current, 0, n));
        } catch (err) {
          setError(String(err));
          setApplying(false);
        }
      };
      w.postMessage({ kind: 'render', id: 1, settings: latestSettings.current, from: 0, to: n });
    } catch {
      try {
        commit.current(renderStereoImagerSlice(source, doc.sampleRate, latestSettings.current, 0, n));
      } catch (e) {
        setError(String(e));
        setApplying(false);
      }
    }
  };

  const [f1, f2, f3] = settings.crossovers;
  const xPos = [freqToNormX(f1), freqToNormX(f2), freqToNormX(f3)];

  const setStereoMode = (mode: StereoizeMode) => {
    updateSettings((prev) => ({ ...prev, stereoizeMode: mode }));
  };

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-stereo"
        minWidth={880}
        minHeight={640}
        role="dialog"
        aria-modal="false"
        aria-labelledby="stereo-title"
      >
        <header>
          <h2 id="stereo-title">{label}</h2>
          <button type="button" aria-label={tx("Fermer", "Close", lang)} onClick={p.onClose}>
            ×
          </button>
        </header>

        <main>
          <fieldset className="zonyx-effect-body" disabled={applying}>
            <div className="zonyx-st-root">
              <div className="zonyx-st-top">
                {/* Left column: 4-band Mid/Side Spectrum + Width Faders */}
                <div className="zonyx-st-left">
                  <div className="zonyx-st-spec-wrap">
                    <div ref={specBoxRef} className="zonyx-st-spec-box">
                      <canvas
                        ref={specCanvasRef}
                        className="zonyx-st-spec-canvas"
                        aria-label={
                          tx("Spectre Centre et Côtés par bandes de fréquence", "Mid and Side multiband frequency spectrum", lang)
                        }
                      />
                      {gpuActive && (
                        <canvas
                          ref={specBloomRef}
                          className="zonyx-st-bloom-canvas"
                          aria-hidden="true"
                        />
                      )}
                      {([0, 1, 2] as const).map((idx) => (
                        <button
                          key={idx}
                          type="button"
                          className={`zonyx-st-xover-handle${dragXover === idx ? ' is-dragging' : ''}`}
                          style={{ left: `${xPos[idx] * 100}%` }}
                          role="slider"
                          aria-label={tx('Coupure {n}', 'Crossover {n}', lang, { n: idx + 1 })}
                          aria-valuemin={30}
                          aria-valuemax={18000}
                          aria-valuenow={settings.crossovers[idx]}
                          aria-valuetext={formatFreq(settings.crossovers[idx], lang)}
                          onDoubleClick={() => resetCrossover(idx)}
                          onPointerDown={onCrossoverPointerDown(idx)}
                          onPointerMove={onCrossoverPointerMove(idx)}
                          onPointerUp={endCrossoverDrag}
                          onPointerCancel={endCrossoverDrag}
                          onLostPointerCapture={endCrossoverDrag}
                          onKeyDown={(e) => {
                            if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return;
                            e.preventDefault();
                            if (e.key === 'Home') {
                              resetCrossover(idx);
                              return;
                            }
                            const factor = e.shiftKey ? 1.015 : 1.06;
                            const nextHz =
                              e.key === 'ArrowRight'
                                ? settings.crossovers[idx] * factor
                                : settings.crossovers[idx] / factor;
                            setCrossover(idx, nextHz);
                          }}
                        >
                          <span className="zonyx-st-xover-line" aria-hidden="true" />
                          <span className="zonyx-st-xover-pill">{formatFreq(settings.crossovers[idx], lang)}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 4 Vertical Band Width Faders */}
                  <div className="zonyx-st-faders-card">
                    {bandNames.map((bName, idx) => (
                      <BandWidthFader
                        key={idx}
                        name={bName}
                        rangeText={bandRangeLabel(idx, settings.crossovers, lang)}
                        color={bandColors()[idx]}
                        value={settings.widths[idx]}
                        ariaLabel={tx('Largeur {band}', '{band} Width', lang, { band: bName })}
                        onChange={(val) => setBandWidth(idx, val)}
                        onReset={() => setBandWidth(idx, 0)}
                      />
                    ))}
                  </div>
                </div>

                {/* Right column: Polar Vectorscope + Correlation Meter + History */}
                <div className="zonyx-st-right">
                  <div className="zonyx-st-vector-card">
                    <canvas
                      ref={vecCanvasRef}
                      className="zonyx-st-vector-canvas"
                      aria-label={
                        tx("Vectorscope polaire stéréo et corrélomètre de phase", "Stereo polar vectorscope and phase correlation meter", lang)
                      }
                    />
                    {gpuActive && (
                      <canvas
                        ref={vecBloomRef}
                        className="zonyx-st-bloom-canvas"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    className="zonyx-st-mode-btn"
                    onClick={cycleVectorMode}
                    aria-label={tx('Mode du vectorscope : {mode}', 'Vectorscope mode: {mode}', lang, { mode: vectorModeLabel })}
                  >
                    {vectorModeLabel}
                  </button>

                  <div className="zonyx-st-history-card">
                    <span className="zonyx-st-history-label">
                      {tx("Historique de corrélation", "Correlation Trace", lang)}
                    </span>
                    <canvas
                      ref={histCanvasRef}
                      className="zonyx-st-history-canvas"
                      aria-label={
                        tx("Historique de corrélation de phase stéréo", "Stereo phase correlation history", lang)
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Bottom Controls Bar */}
              <div className="zonyx-st-bottom-bar">
                <button
                  type="button"
                  className="zonyx-st-toggle"
                  aria-pressed={linked}
                  onClick={() => setLinked((v) => !v)}
                >
                  {tx("Lier les bandes", "Link Bands", lang)}
                </button>

                <button
                  type="button"
                  className="zonyx-st-toggle"
                  aria-pressed={settings.stereoize}
                  onClick={() => updateSettings((prev) => ({ ...prev, stereoize: !prev.stereoize }))}
                >
                  Stereoize
                </button>

                <div className="zonyx-st-knob-slot">
                  <EffectParameter
                    label={tx("Quantité", "Amount", lang)}
                    value={settings.stereoizeAmount}
                    initial={DEFAULT_STEREO_SETTINGS.stereoizeAmount}
                    spec={{ min: 0, max: 100, step: 1, fine: 0.1, digits: 0 }}
                    unit="%"
                    onChange={(v) =>
                      updateSettings((prev) => ({
                        ...prev,
                        stereoizeAmount: Math.round(v),
                      }))
                    }
                  />
                </div>

                <div
                  className="zonyx-st-mode-group"
                  role="group"
                  aria-label={tx("Mode Stereoize", "Stereoize Mode", lang)}
                >
                  <button
                    type="button"
                    className="zonyx-st-toggle"
                    aria-pressed={settings.stereoizeMode === 'mode1'}
                    onClick={() => setStereoMode('mode1')}
                  >
                    Mode I
                  </button>
                  <button
                    type="button"
                    className="zonyx-st-toggle"
                    aria-pressed={settings.stereoizeMode === 'mode2'}
                    onClick={() => setStereoMode('mode2')}
                  >
                    Mode II
                  </button>
                </div>

                {settings.stereoizeMode === 'mode1' && (
                  <div className="zonyx-st-knob-slot">
                    <EffectParameter
                      label={tx("Délai", "Delay", lang)}
                      value={settings.stereoizeDelayMs}
                      initial={0.5}
                      spec={{ min: 0.5, max: 20.0, step: 0.5, fine: 0.1, digits: 1 }}
                      unit="ms"
                      onChange={(v) =>
                        updateSettings((prev) => ({
                          ...prev,
                          stereoizeDelayMs: v,
                        }))
                      }
                    />
                  </div>
                )}
              </div>

              {error && <p role="alert">{error}</p>}
            </div>
          </fieldset>
        </main>

        <footer>
          <span role="status">
            {applying ? (tx("Application…", "Applying…", lang)) : ''}
          </span>
          <button type="button" onClick={p.onClose}>
            {tx("Annuler", "Cancel", lang)}
          </button>
          <button
            type="button"
            onClick={apply}
            disabled={!n || !touched || applying || !!error}
          >
            {tx("Appliquer", "Apply", lang)}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
