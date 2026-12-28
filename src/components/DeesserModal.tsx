import React, { useEffect, useMemo, useRef, useState } from 'react';
import { tx } from '../i18n/uiStrings';
import { audioEngine, type PreviewBand } from '../audio/engine';
import { attachRackTelemetryListener, hydrateRackParams, syncRackManagedSlot, type RackManagedBinding } from '../audio/rackManagedBinding';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import {
  computeDeesserTelemetry,
  DEESSER_BANDS,
  getDeesserBandSpec,
  isDeesserNeutral,
  measureDeesserInstantGr,
  renderDeesserSlice,
  type DeesserBandId,
  type DeesserListenMode,
  type DeesserSettings,
} from '../audio/deesserDsp';
import {
  DEESSER_WORKLET_CODE,
  DEESSER_WORKLET_NAME,
  type DeesserWorkletPacket,
} from '../audio/deesserWorklet';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { useI18n } from '../i18n';
import { getThemePalette } from '../utils/themePalette';
import { useGpuBloom } from '../utils/gpuBloom';
import { useEffectPower } from '../utils/effectPower';
import foundryKnobUrl from '../assets/themes/foundry/knob-1.webp';
import './deesser.css';

const INITIAL_DEESSER_UI: DeesserSettings = {
  band: 'high',
  processing: 0,
  intensity: 0,
  sharpness: 0,
  listenMode: 'normal',
  mix: 0,
};

type Props = {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
};

const SPEC_MIN_HZ = 60;
const SPEC_MAX_HZ = 20000;
const SPEC_TICKS = [100, 500, 1000, 2000, 4000, 5000, 10000, 20000] as const;

function hzToNormX(hz: number): number {
  const f = Math.max(SPEC_MIN_HZ, Math.min(SPEC_MAX_HZ, hz));
  return Math.log(f / SPEC_MIN_HZ) / Math.log(SPEC_MAX_HZ / SPEC_MIN_HZ);
}

function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  if (Math.abs(endDeg - startDeg) < 0.2) return '';
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x0 = cx + r * Math.cos(toRad(startDeg));
  const y0 = cy + r * Math.sin(toRad(startDeg));
  const x1 = cx + r * Math.cos(toRad(endDeg));
  const y1 = cy + r * Math.sin(toRad(endDeg));
  const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  const sweep = endDeg > startDeg ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** Linearly interpolate spectrum magnitude at exact horizontal pixel `targetX`. */
function sampleMagAtX(points: Array<{ x: number; mag: number }>, targetX: number): number {
  if (points.length === 0) return 0;
  if (targetX <= points[0].x) return points[0].mag;
  if (targetX >= points[points.length - 1].x) return points[points.length - 1].mag;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (targetX >= a.x && targetX <= b.x) {
      const spanX = b.x - a.x;
      const t = spanX > 1e-4 ? (targetX - a.x) / spanX : 0;
      return a.mag + (b.mag - a.mag) * t;
    }
  }
  return 0;
}

const PUNCHY_RED = '#ff1a2e';

/** Matrix theme palette switch (read per frame / render; cheap attribute lookup). */
const mx = (def: string, matrix: string): string =>
  typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'matrix'
    ? matrix
    : def;

interface ProcessingDialProps {
  value: number;
  grDb: number;
  label: string;
  onChange: (next: number) => void;
}

function ProcessingDial({ value, grDb, label, onChange }: ProcessingDialProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startY: number; startX: number; startVal: number } | null>(null);
  const [active, setActive] = useState(false);
  const [hovered, setHovered] = useState(false);

  const norm = Math.max(0, Math.min(1, value / 100));
  const startDeg = -135;
  const endDeg = 135;
  const valDeg = startDeg + norm * (endDeg - startDeg);
  const grNorm = Math.max(0, Math.min(1, grDb / 24));
  const grSpan = Math.max(8, grNorm * Math.max(24, norm * 270));
  const grStartDeg = Math.max(startDeg, valDeg - grSpan);
  const lit = active || hovered;

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || node.closest('fieldset:disabled,[inert]')) return;
      const d = e.deltaY || e.deltaX;
      if (!d) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.5 : 3;
      onChange(Math.max(0, Math.min(100, Number((value + (d < 0 ? step : -step)).toFixed(1)))));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [value, onChange]);

  const endDrag = () => {
    dragRef.current = null;
    setActive(false);
  };

  const threshDb = -0.48 * value;
  const pal = getThemePalette();
  const isFoundry = pal.id === 'foundry';
  const isDefault = pal.id === 'default';
  const isMatrix = pal.id === 'matrix';
  const foundryTickCount = 21;
  const activeTickIdx = Math.round(norm * (foundryTickCount - 1));

  return (
    <div ref={wrapRef} className="zonyx-de-dial-wrap">
      <button
        type="button"
        role="slider"
        className={`zonyx-de-dial${active ? ' is-active' : ''}`}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value)}
        aria-valuetext={`${Math.round(value)}%`}
        onDoubleClick={() => onChange(0)}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { startY: e.clientY, startX: e.clientX, startVal: value };
          setActive(true);
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          const delta = (d.startY - e.clientY) + (e.clientX - d.startX) * 0.5;
          const scale = e.shiftKey ? 1200 : 180;
          const next = Math.max(0, Math.min(100, d.startVal + (delta / scale) * 100));
          onChange(Number(next.toFixed(1)));
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={(e) => {
          if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          if (e.key === 'Home') {
            onChange(0);
            return;
          }
          if (e.key === 'End') {
            onChange(100);
            return;
          }
          const step = e.shiftKey ? 0.5 : 3;
          const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1;
          onChange(Math.max(0, Math.min(100, Number((value + dir * step).toFixed(1)))));
        }}
      >
        <svg viewBox="0 0 156 156" aria-hidden="true">
          <defs>
            {isFoundry ? (
              <>
                <filter id="zonyx-de-foundry-tick-hot" x="-120%" y="-120%" width="340%" height="340%">
                  <feGaussianBlur in="SourceGraphic" stdDeviation="2.2" result="fh1" />
                  <feGaussianBlur in="SourceGraphic" stdDeviation="4.8" result="fh2" />
                  <feMerge>
                    <feMergeNode in="fh2" />
                    <feMergeNode in="fh1" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="zonyx-de-foundry-tick-mid" x="-100%" y="-100%" width="300%" height="300%">
                  <feGaussianBlur in="SourceGraphic" stdDeviation="2.0" result="fm1" />
                  <feMerge>
                    <feMergeNode in="fm1" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="zonyx-de-foundry-tick-soft" x="-90%" y="-90%" width="280%" height="280%">
                  <feGaussianBlur in="SourceGraphic" stdDeviation="1.4" result="fs1" />
                  <feMerge>
                    <feMergeNode in="fs1" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </>
            ) : (
              <>
                <radialGradient id="zonyx-de-body" cx="50%" cy="38%" r="65%">
                  <stop offset="0%" stopColor={isDefault ? '#3d245a' : isMatrix ? '#0f7a2a' : pal.knobBody} />
                  <stop offset="72%" stopColor={isDefault ? '#211334' : isMatrix ? '#06180b' : pal.scopeBgDark} />
                  <stop offset="100%" stopColor={isDefault ? '#140b21' : isMatrix ? '#030d06' : pal.scopeBgDark} />
                </radialGradient>
                {/* Bloom halo strictly on primary progress arc */}
                <filter id="zonyx-de-green-bloom" x="-45%" y="-45%" width="190%" height="190%">
                  <feGaussianBlur in="SourceGraphic" stdDeviation={lit ? '3.4' : '2.4'} result="g1" />
                  <feGaussianBlur in="SourceGraphic" stdDeviation={lit ? '7.5' : '5.0'} result="g2" />
                  <feMerge>
                    <feMergeNode in="g2" />
                    <feMergeNode in="g1" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </>
            )}
            {/* Bloom halo strictly on red gain-reduction contour arc */}
            <filter id="zonyx-de-red-bloom" x="-45%" y="-45%" width="190%" height="190%">
              <feGaussianBlur in="SourceGraphic" stdDeviation="3.0" result="r1" />
              <feGaussianBlur in="SourceGraphic" stdDeviation="6.8" result="r2" />
              <feMerge>
                <feMergeNode in="r2" />
                <feMergeNode in="r1" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {isFoundry ? (
            <>
              {/* Subtle outer red GR functional track */}
              <path
                d={arcPath(78, 78, 69, startDeg, endDeg)}
                fill="none"
                stroke="rgba(255, 42, 42, 0.16)"
                strokeWidth="3"
                strokeLinecap="round"
              />

              {/* 21 radial Foundry graduation ticks with 5-tick moving orange furnace glow */}
              {Array.from({ length: foundryTickCount }, (_, idx) => {
                const tickDeg = startDeg + (idx / (foundryTickCount - 1)) * (endDeg - startDeg);
                const rad = ((tickDeg - 90) * Math.PI) / 180;
                const x1 = 78 + 55.5 * Math.cos(rad);
                const y1 = 78 + 55.5 * Math.sin(rad);
                const x2 = 78 + 62.5 * Math.cos(rad);
                const y2 = 78 + 62.5 * Math.sin(rad);
                const dist = Math.abs(idx - activeTickIdx);
                const stroke =
                  dist === 0 ? '#f8cf9b' : dist === 1 ? '#f4941b' : dist === 2 ? '#d86410' : '#505764';
                const strokeWidth = dist === 0 ? 2.8 : dist === 1 ? 2.3 : dist === 2 ? 2.0 : 1.6;
                const opacity = dist === 0 ? 1 : dist === 1 ? 0.94 : dist === 2 ? 0.8 : 0.82;
                const filter =
                  dist === 0
                    ? 'url(#zonyx-de-foundry-tick-hot)'
                    : dist === 1
                      ? 'url(#zonyx-de-foundry-tick-mid)'
                      : dist === 2
                        ? 'url(#zonyx-de-foundry-tick-soft)'
                        : undefined;
                return (
                  <line
                    key={idx}
                    x1={x1.toFixed(2)}
                    y1={y1.toFixed(2)}
                    x2={x2.toFixed(2)}
                    y2={y2.toFixed(2)}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    opacity={opacity}
                    filter={filter}
                  />
                );
              })}

              {/* Functional real-time red gain-reduction outer contour arc */}
              {grDb > 0.15 && (
                <path
                  d={arcPath(78, 78, 69, grStartDeg, valDeg)}
                  fill="none"
                  stroke={PUNCHY_RED}
                  strokeWidth="4.4"
                  strokeLinecap="round"
                  filter="url(#zonyx-de-red-bloom)"
                />
              )}

              {/* Real top-down knurled blackened steel P5 machine knob */}
              <image
                href={foundryKnobUrl}
                x="30"
                y="30"
                width="96"
                height="96"
                transform={`rotate(${valDeg} 78 78)`}
                style={{ pointerEvents: 'none' }}
              />

              {/* Crisp rotating pointer notch on the knob rim */}
              <line
                x1="78"
                y1="44"
                x2="78"
                y2="35"
                stroke="#f2e6d4"
                strokeWidth="2.6"
                strokeLinecap="round"
                transform={`rotate(${valDeg} 78 78)`}
              />

              {/* Dark matte steel center bezel holding the digital percentage */}
              <circle cx="78" cy="78" r="23" fill="#0c0e11" stroke="#454c59" strokeWidth="1.4" />
              <text
                x="78"
                y="78.5"
                textAnchor="middle"
                dominantBaseline="central"
                fill="#ffad48"
                fontSize="16"
                fontWeight="700"
                fontFamily="'FoundryDseg7', 'JetBrains Mono', monospace"
              >
                {Math.round(value)}%
              </text>
            </>
          ) : (
            <>
              {/* Subtle dark tracks for primary & red outer rings */}
              <path
                d={arcPath(78, 78, 60, startDeg, endDeg)}
                fill="none"
                stroke={isDefault ? '#2f2144' : isMatrix ? '#0b3d17' : pal.border}
                strokeWidth="6.5"
                strokeLinecap="round"
              />
              <path
                d={arcPath(78, 78, 69, startDeg, endDeg)}
                fill="none"
                stroke="rgba(255, 26, 46, 0.28)"
                strokeWidth="3.2"
                strokeLinecap="round"
              />

              {/* Glowing progress contour arc */}
              {norm > 0.005 && (
                <path
                  d={arcPath(78, 78, 60, startDeg, valDeg)}
                  fill="none"
                  stroke={pal.primary}
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  filter="url(#zonyx-de-green-bloom)"
                />
              )}

              {/* Glowing punchy red gain-reduction outer contour arc (exact same red as GR meter) */}
              {grDb > 0.15 && (
                <path
                  d={arcPath(78, 78, 69, grStartDeg, valDeg)}
                  fill="none"
                  stroke={PUNCHY_RED}
                  strokeWidth="4.4"
                  strokeLinecap="round"
                  filter="url(#zonyx-de-red-bloom)"
                />
              )}

              {/* Unlit calm central dial cap (never lights up when moved) */}
              <circle
                cx="78"
                cy="78"
                r="46"
                fill="url(#zonyx-de-body)"
                stroke={isDefault ? '#7c56a8' : isMatrix ? '#00c83a' : pal.border}
                strokeWidth="1.8"
              />
              <circle cx="78" cy="78" r="40" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />

              {/* Crisp pointer needle */}
              <line
                x1="78"
                y1="43"
                x2="78"
                y2="34"
                stroke={isDefault || isMatrix ? '#ffffff' : pal.textPrimary}
                strokeWidth="3.2"
                strokeLinecap="round"
                transform={`rotate(${valDeg} 78 78)`}
              />

              {/* Large high-contrast readout centered inside dial (no space before %) */}
              <text
                x="78"
                y="78"
                textAnchor="middle"
                dominantBaseline="central"
                fill={isDefault || isMatrix ? '#ffffff' : pal.textPrimary}
                fontSize="26"
                fontWeight="700"
                fontFamily="'JetBrains Mono', ui-monospace, monospace"
              >
                {Math.round(value)}%
              </text>
            </>
          )}
        </svg>
      </button>

      <div className="zonyx-de-dial-meta">
        <span className="zonyx-de-thresh-tag">
          {threshDb.toFixed(1)} dBFS
        </span>
      </div>
    </div>
  );
}

export function DeesserModal(p: Props) {
  const { lang } = useI18n();
  const { active: gpuActive } = useGpuBloom();
  const power = useEffectPower();
  const doc = p.document;
  const label = 'Z-Deesser';

  const [settings, setSettings] = useState<DeesserSettings>(() =>
    hydrateRackParams({ ...INITIAL_DEESSER_UI }, p.rackManaged?.initialParams)
  );
  const rackSyncReadyRef = useRef(false);
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [liveGrDb, setLiveGrDb] = useState(0);
  const [workletFallback, setWorkletFallback] = useState(false);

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
  const latestLang = useRef(lang);
  latestLang.current = lang;
  const latestGpu = useRef(gpuActive);
  latestGpu.current = gpuActive;

  const workletRef = useRef<AudioWorkletNode | null>(null);
  const applyWorkerRef = useRef<Worker | null>(null);
  const workletGrRef = useRef({ grDb: 0, lastPacketMs: 0 });

  const commit = useRef((channels: Float32Array[]) => {
    void channels;
  });
  commit.current = (channels) => {
    if (!callbacks.current.rackManaged) {
      // Detach live AudioWorklet before committing rendered audio so it is never double-processed
      audioEngine.setLiveInsert(null);
      if (workletRef.current) {
        try { workletRef.current.port.postMessage({ dispose: true }); } catch { /* closed */ }
        workletRef.current.port.onmessage = null;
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

  // Mount real-time AudioWorkletNode directly into audioEngine (~2.6 ms latency, zero buffer swaps)
  useEffect(() => {
    if (p.rackManaged) {
      return attachRackTelemetryListener(p.rackManaged, (event: MessageEvent<DeesserWorkletPacket>) => {
        const pkt = event.data;
        if (!pkt || typeof pkt.grDb !== 'number') return;
        workletGrRef.current.grDb = pkt.grDb;
        workletGrRef.current.lastPacketMs = performance.now();
      });
    }
    if (!n) return;
    let cancelled = false;
    let localNode: AudioWorkletNode | null = null;

    const mountWorklet = async () => {
      const node = await audioEngine.createWorkletNode(DEESSER_WORKLET_NAME, DEESSER_WORKLET_CODE, {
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
      node.port.onmessage = (event: MessageEvent<DeesserWorkletPacket>) => {
        const pkt = event.data;
        if (!pkt || typeof pkt.grDb !== 'number') return;
        workletGrRef.current.grDb = pkt.grDb;
        workletGrRef.current.lastPacketMs = performance.now();
      };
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
        localNode.port.onmessage = null;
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

  // Zero-delay parameter push straight to the AudioWorklet (~2.6 ms audio response)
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
        const rendered = power.on ? renderDeesserSlice(source, doc.sampleRate, settings) : source;
        callbacks.current.onStartPreview(rendered, doc.sampleRate);
      } catch (e) {
        setError(String(e));
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [settings, power.on, workletFallback, n, touched, source, doc.sampleRate]);

  // Real-time Frequency Target Band Spectrum + 60fps zero-lag DOM-driven GR meter
  const monitorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const grFillRef = useRef<HTMLDivElement | null>(null);
  const grPeakRef = useRef<HTMLDivElement | null>(null);
  const grValRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let raf = 0;
    let prevNow = performance.now();
    let lastDialMs = 0;
    let lastStaticKey = '';
    let smoothBins = new Float32Array(512);
    let smoothGrDb = 0;
    let peakHoldGr = 0;
    let peakHoldUntilMs = 0;
    let lastStateGrDb = -1;
    let pausedGrDb = 0;

    const draw = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0.001, (now - prevNow) / 1000));
      prevNow = now;

      const canvas = monitorCanvasRef.current;
      if (canvas && n > 0) {
        const playing = audioEngine.isPlaying;
        const s = latestSettings.current;
        const gpuOn = latestGpu.current;
        const effectiveMix = callbacks.current.rackManaged ? 100 : s.mix;
        const mixScale = effectiveMix / 100;
        const effectiveSettings = callbacks.current.rackManaged ? { ...s, mix: 100 } : s;
        const staticKey = `${s.band}|${s.processing}|${s.intensity}|${s.sharpness}|${effectiveMix}`;

        if (playing) {
          const wGr = workletGrRef.current;
          let targetGrDb: number;
          if (now - wGr.lastPacketMs < 350) {
            // Live sample-accurate GR directly from the AudioWorklet (0.00 ms DSP on main thread!)
            targetGrDb = wGr.grDb;
          } else {
            const cur = Math.max(0, Math.min(n, Math.floor(audioEngine.getCurrentSample() - range.start)));
            const probe = measureDeesserInstantGr(source, doc.sampleRate, effectiveSettings, cur);
            targetGrDb = latestPower.current ? Math.max(probe.instantGrDb, probe.peakGrDb * 0.88) * mixScale : 0;
          }

          // Ultra-reactive ballistics: near-instant attack on sibilants, fast fluid release
          if (targetGrDb >= smoothGrDb) {
            smoothGrDb += (targetGrDb - smoothGrDb) * 0.92;
          } else {
            smoothGrDb = targetGrDb + (smoothGrDb - targetGrDb) * Math.exp(-dtSec / 0.085);
          }
          if (smoothGrDb < 0.02) smoothGrDb = 0;

          if (smoothGrDb >= peakHoldGr) {
            peakHoldGr = smoothGrDb;
            peakHoldUntilMs = now + 450;
          } else if (now > peakHoldUntilMs) {
            peakHoldGr = Math.max(smoothGrDb, peakHoldGr - dtSec * 18);
          }
        } else {
          if (staticKey !== lastStaticKey) {
            lastStaticKey = staticKey;
            const cur = Math.max(0, Math.min(n, Math.floor(audioEngine.getCurrentSample() - range.start)));
            const winSamples = Math.min(n, Math.round(doc.sampleRate * 1.5));
            const from = Math.max(0, Math.min(n - winSamples, cur));
            const to = Math.min(n, from + winSamples);
            const tel = computeDeesserTelemetry(source, doc.sampleRate, effectiveSettings, from, to, 48);
            pausedGrDb = tel.peakGrDb * mixScale;
          }
          smoothGrDb = pausedGrDb;
          peakHoldGr = 0;
        }

        // Direct 60fps DOM updates for the GR meter (zero CSS transition delay, zero React re-render lag)
        const grPct = Math.max(0, Math.min(100, (smoothGrDb / 24) * 100));
        if (grFillRef.current) {
          grFillRef.current.style.height = `${grPct.toFixed(2)}%`;
        }
        if (grPeakRef.current) {
          if (playing && peakHoldGr > 0.35 && peakHoldGr > smoothGrDb + 0.25) {
            const peakPct = Math.max(0, Math.min(98, (peakHoldGr / 24) * 100));
            grPeakRef.current.style.top = `${peakPct.toFixed(2)}%`;
            grPeakRef.current.style.opacity = '1';
          } else {
            grPeakRef.current.style.opacity = '0';
          }
        }
        if (grValRef.current) {
          grValRef.current.textContent = smoothGrDb > 0.05 ? `-${smoothGrDb.toFixed(1)} dB` : '0.0 dB';
        }

        if (
          (now - lastDialMs >= 20 && Math.abs(smoothGrDb - lastStateGrDb) >= 0.08) ||
          (smoothGrDb === 0 && lastStateGrDb !== 0)
        ) {
          lastDialMs = now;
          lastStateGrDb = smoothGrDb;
          setLiveGrDb(smoothGrDb);
        }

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
            ctx.save();
            ctx.scale(dpr, dpr);
            const w = rect.width;
            const h = rect.height;
            const padL = 44;
            const padR = 14;
            const padT = 26;
            const padB = 26;
            const plotW = Math.max(1, w - padL - padR);
            const plotH = Math.max(1, h - padT - padB);
            const baseY = padT + plotH;

            const dePal = getThemePalette();
            ctx.fillStyle = dePal.id === 'default' ? '#0d0815' : dePal.scopeBgDark;
            ctx.fillRect(0, 0, w, h);

            // Sharp rectangular highlight of active target frequency band window
            const bandSpec = getDeesserBandSpec(s.band);
            const xLow = padL + hzToNormX(bandSpec.lowHz) * plotW;
            const xHigh = padL + hzToNormX(bandSpec.highHz) * plotW;
            const bandRight = bandSpec.openTop ? padL + plotW : xHigh;
            const bandGrad = ctx.createLinearGradient(0, padT, 0, baseY);
            bandGrad.addColorStop(0, dePal.id === 'default' ? 'rgba(179, 77, 255, 0.15)' : `rgba(${dePal.secondaryRgb}, 0.18)`);
            bandGrad.addColorStop(0.65, dePal.id === 'default' ? 'rgba(179, 77, 255, 0.07)' : `rgba(${dePal.secondaryRgb}, 0.09)`);
            bandGrad.addColorStop(1, dePal.id === 'default' ? 'rgba(179, 77, 255, 0.02)' : `rgba(${dePal.secondaryRgb}, 0.02)`);
            ctx.fillStyle = bandGrad;
            ctx.fillRect(xLow, padT, Math.max(2, bandRight - xLow), plotH);

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(Math.round(xLow) + 0.5, padT);
            ctx.lineTo(Math.round(xLow) + 0.5, baseY);
            if (!bandSpec.openTop) {
              ctx.moveTo(Math.round(xHigh) + 0.5, padT);
              ctx.lineTo(Math.round(xHigh) + 0.5, baseY);
            }
            ctx.stroke();

            // Vertical frequency grid + legible bottom Hz labels
            ctx.font = '600 11.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            for (const hz of SPEC_TICKS) {
              const x = Math.round(padL + hzToNormX(hz) * plotW) + 0.5;
              ctx.strokeStyle = dePal.scopeGridMinor;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x, padT);
              ctx.lineTo(x, baseY);
              ctx.stroke();
              ctx.fillStyle = dePal.scopeAxisText;
              ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : String(hz), x, baseY + 6);
            }

            // Horizontal dB scale (0, -6, -12, -18, -24 dB)
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            for (const grTick of [0, 6, 12, 18, 24]) {
              const y = Math.round(padT + (grTick / 24) * plotH) + 0.5;
              ctx.strokeStyle = grTick === 0 ? dePal.scopeGridMajor : dePal.scopeGridMinor;
              ctx.beginPath();
              ctx.moveTo(padL, y);
              ctx.lineTo(w - padR, y);
              ctx.stroke();
              ctx.fillStyle = dePal.scopeAxisText;
              ctx.fillText(grTick === 0 ? '0 dB' : `-${grTick}`, padL - 6, y);
            }

            // Live spectrum wave: sharp triangular peaks from 60 Hz -> 20 kHz
            if (playing) {
              const spec = audioEngine.readStereoSpectrumSnapshots();
              const bins = spec.left.length;
              if (smoothBins.length !== bins) smoothBins = new Float32Array(bins);
              const nyquist = doc.sampleRate * 0.5;

              for (let k = 0; k < bins; k++) {
                const raw = Math.max(spec.left[k] ?? 0, spec.right[k] ?? 0) / 255;
                smoothBins[k] += (raw - smoothBins[k]) * (raw > smoothBins[k] ? 0.62 : 0.24);
              }

              // True bin-vertex points (pure triangular peaks everywhere, zero staircases)
              const pts: Array<{ x: number; hz: number; mag: number }> = [];
              let prevX = -1e9;
              let bucketMax = 0;
              let bucketHz = SPEC_MIN_HZ;
              let bucketX = padL;
              let hasBucket = false;

              for (let k = 1; k < bins; k++) {
                const hz = (k / bins) * nyquist;
                if (hz < SPEC_MIN_HZ * 0.75) continue;
                if (hz > SPEC_MAX_HZ) break;
                const x = padL + hzToNormX(Math.max(SPEC_MIN_HZ, hz)) * plotW;
                const mag = smoothBins[k];
                if (x - prevX >= 2.6) {
                  if (hasBucket) {
                    pts.push({ x: bucketX, hz: bucketHz, mag: bucketMax });
                    hasBucket = false;
                  }
                  pts.push({ x, hz, mag });
                  prevX = x;
                } else {
                  if (!hasBucket || mag > bucketMax) {
                    bucketMax = mag;
                    bucketHz = hz;
                    bucketX = x;
                    hasBucket = true;
                  }
                }
              }
              if (hasBucket) pts.push({ x: bucketX, hz: bucketHz, mag: bucketMax });

              if (pts.length >= 2) {
                const activeGr = s.listenMode === 'normal' ? smoothGrDb : 0;
                const isDiff = s.listenMode === 'diff';

                // 1. Live wave under-fill (neon green in Normal/Filter, violet in Diff)
                ctx.beginPath();
                ctx.moveTo(pts[0].x, baseY);
                for (let i = 0; i < pts.length; i++) {
                  ctx.lineTo(pts[i].x, baseY - pts[i].mag * plotH * 0.9);
                }
                ctx.lineTo(pts[pts.length - 1].x, baseY);
                ctx.closePath();
                const waveFill = ctx.createLinearGradient(0, padT, 0, baseY);
                if (isDiff) {
                  waveFill.addColorStop(0, dePal.id === 'default' ? 'rgba(196, 102, 255, 0.38)' : `rgba(${dePal.secondaryRgb}, 0.40)`);
                  waveFill.addColorStop(1, dePal.id === 'default' ? 'rgba(140, 42, 240, 0.04)' : `rgba(${dePal.secondaryRgb}, 0.04)`);
                } else {
                  waveFill.addColorStop(0, dePal.id === 'default' ? 'rgba(57, 255, 20, 0.25)' : `rgba(${dePal.primaryRgb}, 0.32)`);
                  waveFill.addColorStop(1, dePal.id === 'default' ? 'rgba(57, 255, 20, 0.02)' : `rgba(${dePal.primaryRgb}, 0.03)`);
                }
                ctx.fillStyle = waveFill;
                ctx.fill();

                // 2. Treated / de-essed zone in vivid VIOLET strictly hugging the triangular wave inside [xLow, bandRight]
                // Zero rounded bell curve: sharp mitered peaks directly on top of the attenuated green wave.
                if (activeGr > 0.08) {
                  const bandPts: Array<{ x: number; mag: number }> = [];
                  bandPts.push({ x: xLow, mag: sampleMagAtX(pts, xLow) });
                  for (let i = 0; i < pts.length; i++) {
                    if (pts[i].x > xLow && pts[i].x < bandRight) {
                      bandPts.push({ x: pts[i].x, mag: pts[i].mag });
                    }
                  }
                  bandPts.push({ x: bandRight, mag: sampleMagAtX(pts, bandRight) });

                  if (bandPts.length >= 2) {
                    const grLift = Math.min(0.62, (activeGr / 24) * 0.85);
                    const carved = bandPts.map((pt) => {
                      const presence = pt.mag > 0.008 ? 0.30 + 0.70 * Math.sqrt(pt.mag) : 0;
                      const origMag = Math.min(0.98, pt.mag + grLift * presence);
                      return {
                        x: pt.x,
                        yLive: baseY - pt.mag * plotH * 0.9,
                        yOrig: baseY - origMag * plotH * 0.9,
                      };
                    });

                    // Violet filled polygon bounded sharply by pre-deessed peaks (top) and green wave (bottom)
                    ctx.beginPath();
                    ctx.moveTo(carved[0].x, carved[0].yOrig);
                    for (let i = 1; i < carved.length; i++) {
                      ctx.lineTo(carved[i].x, carved[i].yOrig);
                    }
                    for (let i = carved.length - 1; i >= 0; i--) {
                      ctx.lineTo(carved[i].x, carved[i].yLive);
                    }
                    ctx.closePath();
                    const vioFill = ctx.createLinearGradient(0, padT, 0, baseY);
                    vioFill.addColorStop(0, dePal.id === 'default' ? 'rgba(216, 128, 255, 0.84)' : `rgba(${dePal.secondaryRgb}, 0.82)`);
                    vioFill.addColorStop(0.55, dePal.id === 'default' ? 'rgba(176, 66, 255, 0.58)' : `rgba(${dePal.secondaryRgb}, 0.54)`);
                    vioFill.addColorStop(1, dePal.id === 'default' ? 'rgba(136, 36, 232, 0.32)' : `rgba(${dePal.secondaryRgb}, 0.28)`);
                    ctx.fillStyle = vioFill;
                    ctx.fill();

                    // Crisp angular upper peak outline
                    const deSec = dePal.id === 'default' ? dePal.secondary : dePal.scopeSecondary;
                    ctx.save();
                    ctx.beginPath();
                    for (let i = 0; i < carved.length; i++) {
                      if (i === 0) ctx.moveTo(carved[i].x, carved[i].yOrig);
                      else ctx.lineTo(carved[i].x, carved[i].yOrig);
                    }
                    ctx.lineJoin = 'miter';
                    ctx.miterLimit = 4;
                    if (gpuOn) {
                      ctx.shadowColor = deSec;
                      ctx.shadowBlur = 7;
                    }
                    ctx.strokeStyle = deSec;
                    ctx.lineWidth = 1.75;
                    ctx.stroke();
                    ctx.restore();
                  }
                }

                // 3. Crisp live playback wave stroke
                const deWaveStroke = isDiff
                  ? (dePal.id === 'default' ? dePal.secondary : dePal.scopeSecondary)
                  : (dePal.id === 'default' ? dePal.primary : dePal.scopePrimary);
                ctx.save();
                ctx.beginPath();
                for (let i = 0; i < pts.length; i++) {
                  const y = baseY - pts[i].mag * plotH * 0.9;
                  if (i === 0) ctx.moveTo(pts[i].x, y);
                  else ctx.lineTo(pts[i].x, y);
                }
                ctx.lineJoin = 'miter';
                ctx.miterLimit = 4;
                if (gpuOn) {
                  ctx.strokeStyle = isDiff ? `rgba(${dePal.secondaryRgb}, 0.54)` : `rgba(${dePal.primaryRgb}, 0.54)`;
                  ctx.lineWidth = 3.2;
                  ctx.shadowColor = deWaveStroke;
                  ctx.shadowBlur = 12;
                  ctx.stroke();
                  ctx.shadowBlur = 5;
                }
                ctx.strokeStyle = deWaveStroke;
                ctx.lineWidth = 1.85;
                ctx.stroke();
                ctx.restore();
              }
            }

            // Target band label cleanly seated above the 0 dB line
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillStyle = getThemePalette().primary;
            ctx.font = 'bold 12px "JetBrains Mono", monospace';
            const bandCenter = Math.max(padL + 66, Math.min(w - padR - 66, (xLow + bandRight) * 0.5));
            ctx.fillText(`${tx(bandSpec.labelFr, bandSpec.labelEn, latestLang.current)} (${bandSpec.rangeText})`, bandCenter, 6);

            ctx.restore();
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [source, doc.sampleRate, n, range.start]);

  const update = (patch: Partial<DeesserSettings>) => {
    setTouched(true);
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const setBand = (band: DeesserBandId) => update({ band });
  const setListenMode = (listenMode: DeesserListenMode) => {
    setSettings((prev) => ({ ...prev, listenMode }));
  };

  const apply = () => {
    if (!n || applying || settings.processing <= 0.05 || settings.mix <= 0.05) return;
    // Safety: committing to the document ALWAYS uses normal de-essed output (never Filter/Diff audition!)
    const commitSettings: DeesserSettings = { ...settings, listenMode: 'normal' };
    setApplying(true);
    setError('');
    try {
      const w = new Worker(new URL('../audio/deesser.worker.ts', import.meta.url), { type: 'module' });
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
            e.data.error ??
              (latestLang.current === 'fr' ? 'Échec du traitement audio.' : 'Audio processing failed.')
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
          commit.current(renderDeesserSlice(source, doc.sampleRate, commitSettings));
        } catch (err) {
          setError(String(err));
          setApplying(false);
        }
      };
      w.postMessage({ kind: 'render', id: 1, settings: commitSettings, from: 0, to: n });
    } catch {
      try {
        commit.current(renderDeesserSlice(source, doc.sampleRate, commitSettings));
      } catch (e) {
        setError(String(e));
        setApplying(false);
      }
    }
  };

  const canApply = Boolean(
    n && touched && !isDeesserNeutral({ ...settings, listenMode: 'normal' }) && !applying && !error
  );

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-deesser"
        role="dialog"
        aria-modal="false"
        aria-labelledby="zonyx-deesser-title"
        minWidth={750}
        minHeight={520}
        exactMin
      >
        <header>
          <h2 id="zonyx-deesser-title">{label}</h2>
          <button
            type="button"
            aria-label={`${tx("Fermer", "Close", lang)} ${label}`}
            onClick={p.onClose}
          >
            ×
          </button>
        </header>

        <main>
          <fieldset disabled={applying} className="zonyx-de-root">
            <div className="zonyx-de-monitor-box">
              <canvas ref={monitorCanvasRef} className="zonyx-de-monitor-canvas" />
              {settings.listenMode !== 'normal' && (
                <div className="zonyx-de-audition-banner" role="status">
                  {settings.listenMode === 'filter'
                    ? tx("Écoute Filtre active : bande ciblée seule (Appliquer rendra le mix complet)", "Filter Listen active: target band only (Apply commits full de-essed audio)", lang)
                    : tx("Écoute Diff active : sibilances retirées seules (Appliquer rendra le mix complet)", "Diff Listen active: removed sibilance only (Apply commits full de-essed audio)", lang)}
                </div>
              )}
            </div>

            <div className="zonyx-de-hero">
              {/* Left: Compact Band Selector & Audition */}
              <section className="zonyx-de-card" aria-label={tx("Plage de fréquences et écoute", "Frequency range and listen", lang)}>
                <span className="zonyx-de-card-title">
                  {tx("Bande ciblée", "Frequency Range", lang)}
                </span>
                <div className="zonyx-de-bands" role="group" aria-label={tx("Bandes de fréquences", "Frequency bands", lang)}>
                  {DEESSER_BANDS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className="zonyx-de-band-btn"
                      aria-pressed={settings.band === b.id}
                      onClick={() => setBand(b.id)}
                    >
                      <strong>{tx(b.labelFr, b.labelEn, lang)}</strong>
                      <small>{b.rangeText}</small>
                    </button>
                  ))}
                </div>

                <div className="zonyx-de-listen-block">
                  <span className="zonyx-de-card-title">
                    {tx("Mode d’écoute", "Listen Mode", lang)}
                  </span>
                  <div className="zonyx-de-listen-group" role="group" aria-label={tx("Mode d’écoute", "Listen mode", lang)}>
                    <button
                      type="button"
                      className="zonyx-de-listen-btn"
                      aria-pressed={settings.listenMode === 'normal'}
                      onClick={() => setListenMode('normal')}
                    >
                      Normal
                    </button>
                    <button
                      type="button"
                      className="zonyx-de-listen-btn is-audition"
                      aria-pressed={settings.listenMode === 'filter'}
                      onClick={() => setListenMode('filter')}
                    >
                      {tx("Filtre", "Filter", lang)}
                    </button>
                    <button
                      type="button"
                      className="zonyx-de-listen-btn is-audition"
                      aria-pressed={settings.listenMode === 'diff'}
                      onClick={() => setListenMode('diff')}
                    >
                      Diff
                    </button>
                  </div>
                </div>
              </section>

              {/* Center: Compact Processing dial (only green & red contours bloom) */}
              <section className="zonyx-de-card zonyx-de-center" aria-label={tx("Traitement principal", "Main processing", lang)}>
                <span className="zonyx-de-card-title">
                  {tx("Traitement", "Processing", lang)}
                </span>
                <ProcessingDial
                  value={settings.processing}
                  grDb={liveGrDb}
                  label={tx("Traitement", "Processing", lang)}
                  onChange={(v) => update({ processing: v })}
                />
              </section>

              {/* Card 3: Dedicated Shaping knobs (Intensité, Netteté, Mix) */}
              <section className="zonyx-de-card zonyx-de-shaping" aria-label={tx("Réglages", "Shaping", lang)}>
                <span className="zonyx-de-card-title">
                  {tx("Réglages", "Shaping", lang)}
                </span>
                <div className="zonyx-de-knobs">
                  <div className="zonyx-de-knob-slot">
                    <EffectParameter
                      compact
                      label={tx("Intensité", "Intensity", lang)}
                      value={settings.intensity}
                      initial={INITIAL_DEESSER_UI.intensity}
                      spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ intensity: Math.round(v) })}
                    />
                  </div>
                  <div className="zonyx-de-knob-slot is-violet">
                    <EffectParameter
                      compact
                      label={tx("Netteté", "Sharpness", lang)}
                      value={settings.sharpness}
                      initial={INITIAL_DEESSER_UI.sharpness}
                      spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ sharpness: Math.round(v) })}
                    />
                  </div>
                  <div className="zonyx-de-knob-slot">
                    <EffectParameter
                      compact
                      label="Mix"
                      value={settings.mix}
                      initial={INITIAL_DEESSER_UI.mix}
                      spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                      unit="%"
                      disabled={Boolean(p.rackManaged)}
                      disabledNote={
                        p.rackManaged
                          ? tx("Contrôlé par Mix du slot", "Controlled by Slot Mix", lang)
                          : undefined
                      }
                      onChange={(v) => {
                        if (p.rackManaged) return;
                        update({ mix: Math.round(v) });
                      }}
                    />
                  </div>
                </div>
              </section>

              {/* Card 4: Dedicated ultra-reactive real-time GR meter compartment */}
              <section
                className="zonyx-de-card zonyx-de-gr-card"
                aria-label={tx("Réduction de gain (dB)", "Gain reduction (dB)", lang)}
                title={tx("GR = Réduction de gain en temps réel (dB retirés sur les sibilances)", "GR = Real-time Gain Reduction (dB attenuated on sibilance)", lang)}
              >
                <span className="zonyx-de-card-title">GR</span>
                <div className="zonyx-de-gr-meter">
                  <div className="zonyx-de-gr-scale" aria-hidden="true">
                    <span>0</span>
                    <span>-6</span>
                    <span>-12</span>
                    <span>-18</span>
                    <span>-24</span>
                  </div>
                  <div className="zonyx-de-gr-track">
                    <span className="zonyx-de-gr-tick" style={{ top: '25%' }} />
                    <span className="zonyx-de-gr-tick" style={{ top: '50%' }} />
                    <span className="zonyx-de-gr-tick" style={{ top: '75%' }} />
                    <div ref={grFillRef} className="zonyx-de-gr-fill" style={{ height: '0%' }} />
                    <div ref={grPeakRef} className="zonyx-de-gr-peak" style={{ opacity: 0 }} />
                  </div>
                </div>
                <span ref={grValRef} className="zonyx-de-gr-val">
                  0.0 dB
                </span>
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
          <button type="button" onClick={apply} disabled={!canApply}>
            {tx("Appliquer", "Apply", lang)}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
