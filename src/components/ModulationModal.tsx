import React, { useEffect, useMemo, useRef, useState } from 'react';
import { tx } from '../i18n/uiStrings';
import { getThemePalette } from '../utils/themePalette';
import { audioEngine, type PreviewBand } from '../audio/engine';
import { hydrateRackParams, syncRackManagedSlot, type RackManagedBinding } from '../audio/rackManagedBinding';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import { DELAY_DIVISIONS } from '../audio/musicalDelay';
import { applyModulation, delayRangeMs, type ModulationSettings } from '../audio/modulationDsp';
import { MODULATION_WORKLET_CODE, MODULATION_WORKLET_NAME } from '../audio/modulationWorklet';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { KnobTicks } from './KnobTicks';
import { useControlActivity } from '../utils/useControlActivity';
import { useEffectPower } from '../utils/effectPower';
import { useGpuBloom } from '../utils/gpuBloom';
import { useI18n, type Lang } from '../i18n';
import './knobStates.css';
import './modulation.css';

type Kind = 'chorus' | 'flanger';
type Props = {
  effect: Kind;
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
};

const BAR = Math.max(0, DELAY_DIVISIONS.findIndex((d) => Math.abs(d.beats - 4) < 1e-9));

const START = {
  chorus: {
    rate: 0.05,
    depth: 0,
    delay: 5.0,
    feedback: 0,
    voices: 1,
    spread: 0,
    mix: 0,
    throughZero: false,
    sync: false,
    division: BAR,
  },
  flanger: {
    rate: 0.05,
    depth: 0,
    delay: 0.1,
    feedback: 0,
    voices: 1,
    spread: 0,
    mix: 0,
    throughZero: false,
    sync: false,
    division: BAR,
  },
};

type State = typeof START.chorus;

const SCOPE_WINDOW_SEC = 4.0;
/** Matrix theme palette switch (read per frame / render; cheap attribute lookup). */
const isMatrixTheme = (): boolean =>
  typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'matrix';
const mx = (def: string, matrix: string): string => (isMatrixTheme() ? matrix : def);
const VOICE_COLORS_DEFAULT = ['#39ff14', '#c86bff', '#4dbeff', '#ff5cc8'] as const;
const VOICE_COLORS_MATRIX = ['#00ff41', '#8cff9e', '#00c864', '#d4ff00'] as const;
const GHOST_COLORS_DEFAULT = ['#c86bff', '#4dbeff'] as const;
const GHOST_COLORS_MATRIX = ['#8cff9e', '#00c864'] as const;
const voiceColors = () => getThemePalette().modVoices;
const ghostColors = () => {
  const pal = getThemePalette();
  return [pal.secondary, pal.tertiary] as const;
};

/**
 * Compact stepped knob matching EffectParameter compact's exact 50x50 geometry & label alignment
 * so swapping Vitesse <-> Temps (and rendering Voix) produces 0 px layout shift.
 */
function SteppedModKnob({
  label,
  value,
  min,
  max,
  initial,
  ticks,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  initial: number;
  ticks?: number;
  display: string;
  onChange: (next: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number; start: number } | null>(null);
  const activity = useControlActivity();
  const span = Math.max(1, max - min);
  const frac = Math.max(0, Math.min(1, (value - min) / span));
  const tickCount = ticks ?? Math.min(11, Math.max(4, max - min + 1));

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || node.closest('fieldset:disabled,[inert]')) return;
      const d = e.deltaY || e.deltaX;
      if (!d) return;
      e.preventDefault();
      activity.pulse();
      onChange(Math.max(min, Math.min(max, value + (d < 0 ? 1 : -1))));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [value, min, max, onChange, activity]);

  const end = () => {
    drag.current = null;
    activity.end();
  };

  return (
    <div ref={ref} className={`zonyx-parameter compact${activity.active ? ' is-adjusting' : ''}`}>
      <span>{label}</span>
      <button
        type="button"
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={display}
        onDoubleClick={() => {
          activity.pulse();
          onChange(initial);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, start: value };
          activity.begin();
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const delta = d.y - e.clientY + (e.clientX - d.x) * 0.5;
          const next = Math.max(min, Math.min(max, Math.round(d.start + (delta / 110) * span)));
          if (next !== value) onChange(next);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyDown={(e) => {
          if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          activity.pulse();
          if (e.key === 'Home') onChange(min);
          else if (e.key === 'End') onChange(max);
          else {
            const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1;
            onChange(Math.max(min, Math.min(max, value + dir)));
          }
        }}
      >
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <KnobTicks fraction={frac} count={tickCount} center={32} inner={26} outer={30} />
          <circle cx="32" cy="32" r="21" fill={mx('#533271', '#0f7a2a')} stroke="currentColor" strokeWidth="2" />
          <line
            x1="32"
            y1="19"
            x2="32"
            y2="11"
            stroke="#fff"
            strokeWidth="3"
            transform={`rotate(${-135 + frac * 270} 32 32)`}
          />
        </svg>
      </button>
      <span className="zonyx-value-entry">
        <output aria-label={`${label} valeur`}>{display}</output>
      </span>
    </div>
  );
}

/**
 * Full-width HiDPI Canvas 2D LFO & modulation visualizer with fine white grid
 * and strictly contained GPU luminous halo (zero hard border clipping).
 */
function ModulationScope({ kind, settings, lang }: { kind: Kind; settings: ModulationSettings; lang: Lang }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { active: gpuActive } = useGpuBloom();
  const liveRef = useRef(settings);
  liveRef.current = settings;
  const gpuRef = useRef(gpuActive);
  gpuRef.current = gpuActive;
  const langRef = useRef(lang);
  langRef.current = lang;
  const half = kind === 'chorus' ? 15 : 10;

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const begin = performance.now();
    let frame = 0;

    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const cw = Math.round(rect.width * dpr);
          const ch = Math.round(rect.height * dpr);
          if (canvas.width !== cw || canvas.height !== ch) {
            canvas.width = cw;
            canvas.height = ch;
          }
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const pal = getThemePalette();
            const s = liveRef.current;
            const gpuOn = gpuRef.current;
            const isFr = langRef.current === 'fr';
            const [lo, hi] = delayRangeMs(s);
            const amp = (hi - lo) / 2;
            const count = kind === 'chorus' ? Math.max(1, Math.min(4, Math.round(s.voices))) : 1;
            const time = reduced ? 0 : (now - begin) / 1000;

            ctx.save();
            ctx.scale(dpr, dpr);
            const w = rect.width;
            const h = rect.height;

            // Generous internal safe padding so even full-amplitude waves + GPU halo stay 100% inside the frame
            const padL = 58;
            const padR = 26;
            const padT = 26;
            const padB = 24;
            const plotW = Math.max(1, w - padL - padR);
            const plotH = Math.max(1, h - padT - padB);
            const midY = padT + plotH * 0.5;
            const reach = plotH * 0.39;

            ctx.fillStyle = pal.id === 'default' ? '#0d0815' : pal.scopeBgDark;
            ctx.fillRect(0, 0, w, h);

            // Fine crisp white oscilloscope grid (vertical + horizontal lines)
            const vDivs = 12;
            ctx.lineWidth = 1;
            for (let i = 0; i <= vDivs; i++) {
              const x = Math.round(padL + (i / vDivs) * plotW) + 0.5;
              ctx.strokeStyle = i % 3 === 0 ? 'rgba(255, 255, 255, 0.15)' : 'rgba(255, 255, 255, 0.075)';
              ctx.beginPath();
              ctx.moveTo(x, padT);
              ctx.lineTo(x, padT + plotH);
              ctx.stroke();
            }

            // Sub-grid horizontal lines
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
            for (const f of [-0.75, -0.25, 0.25, 0.75]) {
              const y = Math.round(midY - f * reach) + 0.5;
              ctx.beginPath();
              ctx.moveTo(padL, y);
              ctx.lineTo(padL + plotW, y);
              ctx.stroke();
            }

            // Major horizontal lines & crisp left ms axis labels
            ctx.font = '600 11px "JetBrains Mono", monospace';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            const ticks = [
              { frac: 1, text: `+${half} ms` },
              { frac: 0.5, text: `+${half / 2}` },
              { frac: 0, text: '0 ms' },
              { frac: -0.5, text: `-${half / 2}` },
              { frac: -1, text: `-${half} ms` },
            ];
            for (const tk of ticks) {
              const y = Math.round(midY - tk.frac * reach) + 0.5;
              ctx.strokeStyle = tk.frac === 0 ? 'rgba(255, 255, 255, 0.34)' : 'rgba(255, 255, 255, 0.14)';
              ctx.beginPath();
              ctx.moveTo(padL, y);
              ctx.lineTo(padL + plotW, y);
              ctx.stroke();
              ctx.fillStyle = tk.frac === 0 ? '#ffffff' : (pal.id === 'default' ? 'rgba(240, 234, 255, 0.9)' : pal.scopeAxisText);
              ctx.fillText(tk.text, padL - 8, y);
            }

            const steps = 220;
            const waveRight = padL + plotW - 4;
            const waveSpan = Math.max(1, waveRight - padL);
            const alphaBase = 0.52 + 0.48 * s.mix;

            const drawSineWave = (
              color: string,
              phaseOffset: number,
              yShift: number,
              lineWidth: number,
              alpha: number,
              withFill: boolean,
              withHead: boolean
            ) => {
              let headX = waveRight;
              let headY = midY;

              if (withFill) {
                ctx.beginPath();
                ctx.moveTo(padL, midY);
                for (let i = 0; i <= steps; i++) {
                  const u = i / steps;
                  const t = time - (1 - u) * SCOPE_WINDOW_SEC;
                  const delta = amp * Math.sin(2 * Math.PI * s.rateHz * t + phaseOffset);
                  const x = padL + u * waveSpan;
                  const y = midY - Math.max(-1, Math.min(1, delta / half)) * reach + yShift;
                  ctx.lineTo(x, y);
                }
                ctx.lineTo(waveRight, midY);
                ctx.closePath();
                const fillGrad = ctx.createLinearGradient(0, midY - reach, 0, midY + reach);
                fillGrad.addColorStop(0, `rgba(${pal.primaryRgb}, ${(0.18 * alpha).toFixed(3)})`);
                fillGrad.addColorStop(0.5, `rgba(${pal.primaryRgb}, 0.01)`);
                fillGrad.addColorStop(1, `rgba(${pal.primaryRgb}, ${(0.18 * alpha).toFixed(3)})`);
                ctx.fillStyle = fillGrad;
                ctx.fill();
              }

              const drawWavePath = () => {
                ctx.beginPath();
                for (let i = 0; i <= steps; i++) {
                  const u = i / steps;
                  const t = time - (1 - u) * SCOPE_WINDOW_SEC;
                  const delta = amp * Math.sin(2 * Math.PI * s.rateHz * t + phaseOffset);
                  const x = padL + u * waveSpan;
                  const y = Math.max(
                    padT + 8,
                    Math.min(padT + plotH - 8, midY - Math.max(-1, Math.min(1, delta / half)) * reach + yShift)
                  );
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                  if (i === steps) {
                    headX = x;
                    headY = y;
                  }
                }
              };

              ctx.save();
              ctx.lineJoin = 'round';
              ctx.lineCap = 'round';
              drawWavePath();

              // Luminous Bloom outer halo around the chorus / flanger wave
              ctx.globalAlpha = alpha * (gpuOn ? 0.52 : 0.36);
              ctx.shadowColor = color;
              ctx.shadowBlur = gpuOn ? 22 : 13;
              ctx.strokeStyle = color;
              ctx.lineWidth = lineWidth + 2.8;
              ctx.stroke();

              // Bright illuminated core wave stroke
              ctx.globalAlpha = Math.min(1, alpha * 1.1);
              ctx.shadowColor = color;
              ctx.shadowBlur = gpuOn ? 12 : 6;
              ctx.strokeStyle = color;
              ctx.lineWidth = lineWidth;
              ctx.stroke();

              if (withHead) {
                ctx.beginPath();
                ctx.arc(headX, headY, lineWidth > 2 ? 7.2 : 5.4, 0, Math.PI * 2);
                ctx.globalAlpha = gpuOn ? 0.42 : 0.28;
                ctx.fillStyle = color;
                ctx.shadowColor = color;
                ctx.shadowBlur = gpuOn ? 18 : 11;
                ctx.fill();

                ctx.beginPath();
                ctx.globalAlpha = 1;
                ctx.arc(headX, headY, lineWidth > 2 ? 4.4 : 3.4, 0, Math.PI * 2);
                ctx.fillStyle = '#ffffff';
                ctx.shadowColor = color;
                ctx.shadowBlur = gpuOn ? 14 : 9;
                ctx.fill();
                ctx.lineWidth = 1.6;
                ctx.strokeStyle = color;
                ctx.stroke();
              }
              ctx.restore();
            };

            // Flanger stereo spread ghosts behind main voice
            if (kind === 'flanger' && s.spread > 0.01) {
              const gap = reach * 0.28 * s.spread;
              const lead = 2 * Math.PI * s.spread * 0.25;
              drawSineWave(ghostColors()[0], -lead, -gap, 1.5, alphaBase * 0.65, false, true);
              drawSineWave(ghostColors()[1], lead, gap, 1.5, alphaBase * 0.65, false, true);
            }

            // Draw secondary chorus voices first, primary Voice 1 on top
            for (let v = count - 1; v >= 0; v--) {
              const phase = (2 * Math.PI * v) / count;
              drawSineWave(
                voiceColors()[v],
                phase,
                0,
                v === 0 ? 2.3 : 1.75,
                v === 0 ? alphaBase : alphaBase * 0.86,
                v === 0,
                true
              );
            }

            // Color-coded voice legend cleanly seated top-right above plot
            const legendItems: Array<{ text: string; color: string }> =
              kind === 'chorus'
                ? Array.from({ length: count }, (_, v) => ({
                    text: `${isFr ? 'Voix' : 'Voice'} ${v + 1}`,
                    color: voiceColors()[v],
                  }))
                : [
                    { text: isFr ? 'LFO principal' : 'Main LFO', color: voiceColors()[0] },
                    ...(s.spread > 0.01
                      ? [
                          { text: isFr ? 'Stéréo G' : 'Stereo L', color: ghostColors()[0] },
                          { text: isFr ? 'Stéréo D' : 'Stereo R', color: ghostColors()[1] },
                        ]
                      : []),
                  ];

            ctx.font = '700 11px "JetBrains Mono", monospace';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            const sep = '  ·  ';
            let totalLegendW = 0;
            for (let i = 0; i < legendItems.length; i++) {
              if (i > 0) totalLegendW += ctx.measureText(sep).width;
              totalLegendW += ctx.measureText(legendItems[i].text).width;
            }
            let lx = padL + plotW - totalLegendW;
            for (let i = 0; i < legendItems.length; i++) {
              if (i > 0) {
                ctx.fillStyle = pal.id === 'default' ? 'rgba(220, 210, 240, 0.55)' : pal.scopeAxisText;
                ctx.fillText(sep, lx, 6);
                lx += ctx.measureText(sep).width;
              }
              ctx.fillStyle = legendItems[i].color;
              ctx.fillText(legendItems[i].text, lx, 6);
              lx += ctx.measureText(legendItems[i].text).width;
            }

            // Bottom time axis hints
            ctx.font = '600 10.5px "JetBrains Mono", monospace';
            ctx.fillStyle = pal.id === 'default' ? 'rgba(220, 210, 242, 0.72)' : pal.scopeAxisText;
            ctx.textBaseline = 'top';
            ctx.textAlign = 'left';
            ctx.fillText(`-${SCOPE_WINDOW_SEC.toFixed(0)} s`, padL, padT + plotH + 6);
            ctx.textAlign = 'right';
            ctx.fillText(isFr ? 'maintenant' : 'now', padL + plotW, padT + plotH + 6);

            ctx.restore();
          }
        }
      }
      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [kind, half]);

  return (
    <div className="zonyx-mod-scope-box">
      <canvas
        ref={canvasRef}
        className="zonyx-mod-scope-canvas"
        role="img"
        aria-label={
          tx("Oscillateur qui fait varier le retard autour de sa valeur de base", "Modulation oscillator varying delay around its base time", lang)
        }
      />
    </div>
  );
}

export function ModulationModal(p: Props) {
  const { lang } = useI18n();
  const power = useEffectPower();
  const kind = p.effect;
  const doc = p.document;
  const initial = START[kind];
  const label = kind === 'chorus' ? 'Z-Chorus' : 'Z-Flanger';

  const [s, setS] = useState<State>(() =>
    hydrateRackParams({ ...initial }, p.rackManaged?.initialParams)
  );
  const rackSyncReadyRef = useRef(false);
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [workletFallback, setWorkletFallback] = useState(false);

  const change = (patch: Partial<State>) => {
    setTouched(true);
    setS((old) => ({ ...old, ...patch }));
  };

  const callbacks = useRef(p);
  callbacks.current = p;

  const range = useMemo(() => {
    const r = targetRange(doc.selection, doc.channels[0]?.length ?? 0);
    return { start: r.start, end: r.end };
  }, [doc]);

  const source = useMemo(() => doc.channels.map((ch) => ch.subarray(range.start, range.end)), [doc, range]);
  const n = source[0]?.length ?? 0;
  const bpm = doc.bpmInfo?.bpm ?? 0;
  const canSync = Number.isFinite(bpm) && bpm > 0;
  const synced = s.sync && canSync;
  const rateHz = synced ? 1 / ((60 / bpm) * DELAY_DIVISIONS[s.division].beats) : s.rate;

  const settings = useMemo<ModulationSettings>(
    () => ({
      kind,
      rateHz,
      depth: s.depth / 100,
      delayMs: s.delay,
      feedback: s.feedback / 100,
      voices: s.voices,
      spread: s.spread / 100,
      mix: s.mix / 100,
      throughZero: s.throughZero,
    }),
    [kind, rateHz, s]
  );

  const latestSettings = useRef(settings);
  latestSettings.current = settings;
  const latestPower = useRef(power.on);
  latestPower.current = power.on;
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const applyWorkerRef = useRef<Worker | null>(null);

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
    callbacks.current.onApply(
      channels.map((segment, i) => {
        const full = new Float32Array(doc.channels[i] ?? doc.channels[0]);
        full.set(segment, range.start);
        return full;
      }),
      label
    );
  };

  // Mount real-time AudioWorkletNode directly into audioEngine (~2.6 ms latency, zero buffer swaps)
  useEffect(() => {
    if (p.rackManaged || !n) return;
    let cancelled = false;
    let localNode: AudioWorkletNode | null = null;

    const mountWorklet = async () => {
      const node = await audioEngine.createWorkletNode(MODULATION_WORKLET_NAME, MODULATION_WORKLET_CODE, {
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

  // Zero-delay parameter push straight to AudioWorklet (~2.6 ms audio response)
  useEffect(() => {
    if (p.rackManaged) {
      if (!rackSyncReadyRef.current) {
        rackSyncReadyRef.current = true;
        return;
      }
      syncRackManagedSlot(p.rackManaged, { ...settings });
      return;
    }
    const node = workletRef.current;
    if (node) {
      node.port.postMessage({
        ...settings,
        bypass: !power.on,
      });
      return;
    }
    if (!workletFallback || !n || !touched) return;
    const timer = window.setTimeout(() => {
      try {
        const rendered = power.on ? applyModulation(source, doc.sampleRate, settings) : source;
        callbacks.current.onStartPreview(rendered, doc.sampleRate);
      } catch (e) {
        setError(String(e));
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [settings, power.on, workletFallback, n, touched, source, doc.sampleRate]);

  const apply = () => {
    if (!n || !touched || applying || error) return;
    setApplying(true);
    setError('');
    try {
      const w = new Worker(new URL('../audio/modulation.worker.ts', import.meta.url), { type: 'module' });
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
          setError(e.data.error ?? (tx("Échec du traitement audio.", "Audio processing failed.", lang)));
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
          commit.current(applyModulation(source, doc.sampleRate, latestSettings.current));
        } catch (err) {
          setError(String(err));
          setApplying(false);
        }
      };
      w.postMessage({ kind: 'render', id: 1, settings: latestSettings.current, from: 0, to: n });
    } catch {
      try {
        commit.current(applyModulation(source, doc.sampleRate, latestSettings.current));
      } catch (e) {
        setError(String(e));
        setApplying(false);
      }
    }
  };

  const [lo, hi] = delayRangeMs(settings);

  const par = (
    key: 'rate' | 'depth' | 'delay' | 'feedback' | 'spread' | 'mix',
    name: string,
    min: number,
    max: number,
    step: number,
    fine: number,
    digits: number,
    unit: string,
    logarithmic = false
  ) => {
    const isRackMix = Boolean(p.rackManaged) && key === 'mix';
    const mixNote = tx("Contrôlé par Mix du slot", "Controlled by Slot Mix", lang);
    return (
      <EffectParameter
        compact
        label={name}
        value={s[key]}
        initial={initial[key]}
        spec={{ min, max, step, fine, digits, logarithmic }}
        unit={unit}
        disabled={isRackMix}
        disabledNote={isRackMix ? mixNote : undefined}
        onChange={(v) => {
          if (isRackMix) return;
          change({ [key]: v });
        }}
      />
    );
  };

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-modulation"
        minWidth={780}
        minHeight={490}
        exactMin
        role="dialog"
        aria-modal="false"
        aria-labelledby="modulation-title"
      >
        <header>
          <h2 id="modulation-title">{label}</h2>
          <button type="button" aria-label={`${tx("Fermer", "Close", lang)} ${label}`} onClick={p.onClose}>
            ×
          </button>
        </header>

        <main>
          <fieldset className="zonyx-mod-root" disabled={applying}>
            <div className="zonyx-mod-topbar">
              <div className="zonyx-mod-hud" aria-live="off">
                <span className="zonyx-mod-badge is-delay">
                  <span className="zonyx-mod-badge-key">
                    <span className="zonyx-mod-dot" style={{ background: getThemePalette().secondary }} />
                    {tx("RET", "DLY", lang)}
                  </span>
                  <span className="zonyx-mod-badge-val">
                    {`${lo.toFixed(1)}–${hi.toFixed(1)} ms`}
                  </span>
                </span>
                <span className="zonyx-mod-badge is-osc">
                  <span className="zonyx-mod-dot" style={{ background: getThemePalette().primary }} />
                  <span className="zonyx-mod-badge-key">LFO</span>
                  <span className="zonyx-mod-badge-val">{`${rateHz.toFixed(2)} Hz`}</span>
                </span>
              </div>
            </div>

            {/* Full-width LFO scope with fine white grid & strictly contained GPU halo */}
            <ModulationScope kind={kind} settings={p.rackManaged ? { ...settings, mix: 1 } : settings} lang={lang} />

            {/* Compact, organized 3-column control bar (0 px resize when toggling Tempo!) */}
            <div className={`zonyx-mod-deck${kind === 'flanger' ? ' is-flanger' : ''}`}>
              {/* Column 1: Oscillator (in-place Rate / Tempo-synced Division + Tempo switch) */}
              <section
                className="zonyx-mod-card"
                aria-label={tx("Oscillateur et tempo", "Oscillator and tempo", lang)}
              >
                <span className="zonyx-mod-card-title">
                  {tx("Oscillateur", "Oscillator", lang)}
                </span>
                <div className="zonyx-mod-osc-body">
                  <div className="zonyx-mod-knob-slot zonyx-mod-rate-slot">
                    {synced ? (
                      <SteppedModKnob
                        label={tx("Temps", "Time", lang)}
                        value={s.division}
                        min={0}
                        max={DELAY_DIVISIONS.length - 1}
                        initial={BAR}
                        ticks={11}
                        display={DELAY_DIVISIONS[s.division].label}
                        onChange={(division) => change({ division })}
                      />
                    ) : (
                      par('rate', tx("Vitesse", "Rate", lang), 0.05, 10, 0.1, 0.01, 2, 'Hz', true)
                    )}
                  </div>

                  <div className="zonyx-mod-toggle-col">
                    <button
                      type="button"
                      className="zonyx-mod-toggle"
                      aria-pressed={synced}
                      disabled={!canSync}
                      title={
                        canSync
                          ? lang === 'fr'
                            ? `BPM détecté : ${bpm.toFixed(1)}`
                            : `Detected BPM: ${bpm.toFixed(1)}`
                          : tx("Détectez d’abord le BPM dans Audio ToolZ (Ctrl+B).", "Detect the BPM first in Audio ToolZ (Ctrl+B).", lang)
                      }
                      onClick={() => change({ sync: !s.sync })}
                    >
                      <span className="zonyx-mod-led" aria-hidden="true" />
                      <span>Tempo</span>
                    </button>
                    <span className="zonyx-mod-toggle-hint">
                      {canSync ? `${bpm.toFixed(0)} BPM` : 'BPM --'}
                    </span>
                  </div>
                </div>
              </section>

              {/* Column 2: Modulation core parameters */}
              <section
                className="zonyx-mod-card"
                aria-label={tx("Modulation", "Modulation", lang)}
              >
                <span className="zonyx-mod-card-title">Modulation</span>
                <div className="zonyx-mod-knobs">
                  <div className="zonyx-mod-knob-slot">
                    {par('depth', tx("Profondeur", "Depth", lang), 0, 100, 1, 0.1, 0, '%')}
                  </div>
                  <div className="zonyx-mod-knob-slot is-violet">
                    {kind === 'chorus'
                      ? par('delay', tx("Retard", "Delay", lang), 5, 30, 0.5, 0.1, 1, 'ms')
                      : par('delay', tx("Retard", "Delay", lang), 0.1, 10, 0.1, 0.01, 2, 'ms')}
                  </div>
                  {kind === 'chorus' ? (
                    <div className="zonyx-mod-knob-slot">
                      <SteppedModKnob
                        label={tx("Voix", "Voices", lang)}
                        value={s.voices}
                        min={1}
                        max={4}
                        initial={initial.voices}
                        ticks={4}
                        display={String(s.voices)}
                        onChange={(voices) => change({ voices })}
                      />
                    </div>
                  ) : (
                    <div className="zonyx-mod-knob-slot">
                      {par('feedback', tx("Réinjection", "Feedback", lang), -95, 95, 1, 0.1, 0, '%')}
                    </div>
                  )}
                </div>
              </section>

              {/* Column 3: Stereo & Mix (+ Through-zero for Flanger) */}
              <section
                className="zonyx-mod-card"
                aria-label={tx("Stéréo et mix", "Stereo and mix", lang)}
              >
                <span className="zonyx-mod-card-title">
                  {tx("Stéréo & Mix", "Stereo & Mix", lang)}
                </span>
                <div className="zonyx-mod-knobs">
                  <div className="zonyx-mod-knob-slot is-violet">
                    {par('spread', tx("Largeur", "Width", lang), 0, 100, 1, 0.1, 0, '%')}
                  </div>
                  <div className="zonyx-mod-knob-slot">
                    {par('mix', 'Mix', 0, 100, 1, 0.1, 0, '%')}
                  </div>
                  {kind === 'flanger' && (
                    <div className="zonyx-mod-toggle-col">
                      <button
                        type="button"
                        className="zonyx-mod-toggle is-violet"
                        aria-pressed={s.throughZero}
                        onClick={() => change({ throughZero: !s.throughZero })}
                      >
                        <span className="zonyx-mod-led" aria-hidden="true" />
                        <span>Zero</span>
                      </button>
                      <span className="zonyx-mod-toggle-hint">Through-0</span>
                    </div>
                  )}
                </div>
              </section>
            </div>

            {error && <p role="alert">{error}</p>}
          </fieldset>
        </main>

        <footer>
          <span role="status">
            {applying ? (tx("Application…", "Applying…", lang)) : ''}
          </span>
          <button type="button" onClick={p.onClose}>
            {tx("Annuler", "Cancel", lang)}
          </button>
          <button type="button" onClick={apply} disabled={!n || !touched || applying || !!error}>
            {tx("Appliquer", "Apply", lang)}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
