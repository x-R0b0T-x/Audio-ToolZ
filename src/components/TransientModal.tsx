import React, { useEffect, useMemo, useRef, useState } from 'react';
import { tx } from '../i18n/uiStrings';
import { getThemePalette } from '../utils/themePalette';
import { audioEngine, type PreviewBand } from '../audio/engine';
import { attachRackTelemetryListener, hydrateRackParams, syncRackManagedSlot, type RackManagedBinding } from '../audio/rackManagedBinding';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import {
  DEFAULT_TRANSIENT_SETTINGS,
  isTransientNeutral,
  renderTransientSlice,
  renderTransientWindowWithScope,
  type TransientScopeCache,
  type TransientShaperSettings,
} from '../audio/transientShaperDsp';
import {
  TRANSIENT_WORKLET_CODE,
  TRANSIENT_WORKLET_NAME,
  type TransientWorkletPacket,
} from '../audio/transientWorklet';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { useI18n } from '../i18n';
import { useGpuBloom } from '../utils/gpuBloom';
import { useEffectPower } from '../utils/effectPower';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import './transientShaper.css';

/** Matrix theme palette switch (read per frame / render; cheap attribute lookup). */
const mx = (def: string, matrix: string): string =>
  typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'matrix'
    ? matrix
    : def;

type Props = {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
};

const RING_SIZE = 840;
const STATIC_PREVIEW_SECONDS = 1.6;

const INITIAL_TRANSIENT_UI: TransientShaperSettings = {
  attack: 0,
  pump: 0,
  sustain: 0,
  speed: 10,
  clip: false,
  outputGain: 0,
  mix: 0,
};

function formatSignedDb(v: number): string {
  const r = Math.abs(v) < 0.05 ? 0 : v;
  return `${r > 0 ? '+' : ''}${r.toFixed(1)} dB`;
}

export function TransientModal(p: Props) {
  const { lang } = useI18n();
  const { active: gpuActive } = useGpuBloom();
  const power = useEffectPower();
  const doc = p.document;
  const label = 'Z-Transient';

  const [settings, setSettings] = useState<TransientShaperSettings>(() =>
    hydrateRackParams({ ...INITIAL_TRANSIENT_UI }, p.rackManaged?.initialParams)
  );
  const rackSyncReadyRef = useRef(false);
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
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

  // Live real-time AudioWorklet node (~2.6 ms latency on the Web Audio rendering thread)
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const applyWorkerRef = useRef<Worker | null>(null);

  // Zero-allocation circular ring buffer fed live at ~750 cols/s by the AudioWorkletProcessor
  const ringRef = useRef({
    inMin: new Float32Array(RING_SIZE),
    inMax: new Float32Array(RING_SIZE),
    outMin: new Float32Array(RING_SIZE),
    outMax: new Float32Array(RING_SIZE),
    gainDb: new Float32Array(RING_SIZE),
    atkDb: 0,
    pumpDb: 0,
    susDb: 0,
    head: 0,
    filled: 0,
    lastPacketMs: 0,
    clipHoldUntilMs: 0,
  });

  // Direct 60fps DOM refs for canvas and HUD (zero React re-renders during playback)
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudAtkRef = useRef<HTMLSpanElement | null>(null);
  const hudPumpRef = useRef<HTMLSpanElement | null>(null);
  const hudSusRef = useRef<HTMLSpanElement | null>(null);
  const hudClipRef = useRef<HTMLSpanElement | null>(null);
  const clipDotRef = useRef<HTMLSpanElement | null>(null);

  const commit = useRef((channels: Float32Array[]) => {
    void channels;
  });
  commit.current = (channels) => {
    if (!callbacks.current.rackManaged) {
      // Always detach live worklet insert BEFORE committing rendered audio so it is never double-processed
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

  // Mount real-time AudioWorkletNode directly into audioEngine's live signal chain
  useEffect(() => {
    if (p.rackManaged) {
      return attachRackTelemetryListener(p.rackManaged, (event: MessageEvent<TransientWorkletPacket>) => {
        const pkt = event.data;
        if (!pkt || !Array.isArray(pkt.outMax)) return;
        const ring = ringRef.current;
        for (let k = 0; k < pkt.outMax.length; k++) {
          const h = ring.head;
          ring.inMin[h] = pkt.inMin[k] ?? 0;
          ring.inMax[h] = pkt.inMax[k] ?? 0;
          ring.outMin[h] = pkt.outMin[k] ?? 0;
          ring.outMax[h] = pkt.outMax[k] ?? 0;
          ring.gainDb[h] = pkt.gainDb[k] ?? 0;
          ring.head = (h + 1) % RING_SIZE;
          if (ring.filled < RING_SIZE) ring.filled++;
        }
        ring.atkDb = pkt.atkDb;
        ring.pumpDb = pkt.pumpDb;
        ring.susDb = pkt.susDb;
        const now = performance.now();
        ring.lastPacketMs = now;
        if (pkt.clipped) ring.clipHoldUntilMs = now + 400;
      });
    }
    if (!n) return;
    let cancelled = false;
    let localNode: AudioWorkletNode | null = null;

    const mountWorklet = async () => {
      const node = await audioEngine.createWorkletNode(TRANSIENT_WORKLET_NAME, TRANSIENT_WORKLET_CODE, {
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
      ringRef.current.head = 0;
      ringRef.current.filled = 0;
      ringRef.current.lastPacketMs = 0;
      node.port.onmessage = (event: MessageEvent<TransientWorkletPacket>) => {
        const pkt = event.data;
        if (!pkt || !Array.isArray(pkt.outMax)) return;
        const ring = ringRef.current;
        for (let k = 0; k < pkt.outMax.length; k++) {
          const h = ring.head;
          ring.inMin[h] = pkt.inMin[k] ?? 0;
          ring.inMax[h] = pkt.inMax[k] ?? 0;
          ring.outMin[h] = pkt.outMin[k] ?? 0;
          ring.outMax[h] = pkt.outMax[k] ?? 0;
          ring.gainDb[h] = pkt.gainDb[k] ?? 0;
          ring.head = (h + 1) % RING_SIZE;
          if (ring.filled < RING_SIZE) ring.filled++;
        }
        ring.atkDb = pkt.atkDb;
        ring.pumpDb = pkt.pumpDb;
        ring.susDb = pkt.susDb;
        const now = performance.now();
        ring.lastPacketMs = now;
        if (pkt.clipped) ring.clipHoldUntilMs = now + 400;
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

  // Zero-delay parameter push straight to the AudioWorklet (~2.6 ms audio response!)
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
    // Graceful fallback ONLY if browser lacks AudioWorklet support
    if (!workletFallback || !n || !touched) return;
    const timer = window.setTimeout(() => {
      try {
        const rendered = power.on ? renderTransientSlice(source, doc.sampleRate, settings) : source;
        callbacks.current.onStartPreview(rendered, doc.sampleRate);
      } catch (e) {
        setError(String(e));
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [settings, power.on, workletFallback, n, touched, source, doc.sampleRate]);

  // Oscilloscope temps réel cadencé par visualQuality.ts (pause hors écran, plafond FPS, zéro GC)
  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: latestGpu.current });
    let lastStaticKey = '';
    let staticCache: TransientScopeCache | null = null;
    let prevNow = performance.now();
    let smoothAtk = 0;
    let smoothPump = 0;
    let smoothSus = 0;

    const findAudibleStart = (spanSamples: number): number => {
      const ch0 = source[0];
      if (!ch0 || spanSamples <= 0 || n <= spanSamples) return 0;
      const cur = Math.max(0, Math.min(n - spanSamples, Math.floor(audioEngine.getCurrentSample() - range.start)));
      let peak = 0;
      for (let i = cur; i < cur + spanSamples; i += 48) {
        const a = Math.abs(ch0[i]);
        if (a > peak) peak = a;
      }
      if (peak > 0.025) return cur;
      for (let i = 0; i < n - spanSamples; i += Math.max(512, Math.floor(n / 30))) {
        let p2 = 0;
        for (let k = i; k < i + spanSamples; k += 96) {
          const a = Math.abs(ch0[k]);
          if (a > p2) p2 = a;
        }
        if (p2 > 0.04) return i;
      }
      return cur;
    };

    const draw = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0.001, (now - prevNow) / 1000));
      prevNow = now;

      const canvas = scopeCanvasRef.current;
      if (canvas && n > 0) {
        const playing = audioEngine.isPlaying;
        const s = latestSettings.current;
        const bypassed = !latestPower.current;
        const gpuOn = latestGpu.current;
        const ring = ringRef.current;
        const nowMs = performance.now();
        const hasLiveStream = playing && ring.filled >= 4 && nowMs - ring.lastPacketMs < 600;

        const rect = canvas.getBoundingClientRect();
        // Only compute a single static preview snapshot while PAUSED and settings actually change
        if (!hasLiveStream && rect.width > 0) {
          const targetBins = Math.max(480, Math.min(900, Math.round(rect.width)));
          const binsPerSec = Math.max(200, Math.round(targetBins / STATIC_PREVIEW_SECONDS));
          const effectiveMix = callbacks.current.rackManaged ? 100 : s.mix;
          const staticKey = `${bypassed}|${s.attack}|${s.pump}|${s.sustain}|${s.speed}|${s.clip}|${s.outputGain}|${effectiveMix}|${binsPerSec}`;
          if (staticKey !== lastStaticKey) {
            lastStaticKey = staticKey;
            const span = Math.min(n, Math.round(doc.sampleRate * STATIC_PREVIEW_SECONDS));
            const from = findAudibleStart(span);
            const effective = bypassed ? DEFAULT_TRANSIENT_SETTINGS : { ...s, mix: effectiveMix };
            staticCache = renderTransientWindowWithScope(
              source,
              doc.sampleRate,
              effective,
              from,
              Math.min(n, from + span),
              binsPerSec,
              true
            ).scope;
          }
        }

        if (rect.width > 0 && rect.height > 0) {
          const dpr = Math.min(budget.dprCap, window.devicePixelRatio || 1);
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
            const padL = 48;
            const padR = 14;
            const padT = 22;
            const padB = 14;
            const plotW = Math.max(1, w - padL - padR);
            const plotH = Math.max(1, h - padT - padB);
            const midY = padT + plotH * 0.5;
            const maxAmpPx = plotH * 0.45;

            ctx.fillStyle = mx('#0d0815', '#000000');
            ctx.fillRect(0, 0, w, h);

            // Fine crisp white oscilloscope grid (vertical + horizontal lines, matching other Audio ToolZ effects)
            const vDivs = 12;
            ctx.lineWidth = 1;
            for (let v = 0; v <= vDivs; v++) {
              const x = Math.round(padL + (v / vDivs) * plotW) + 0.5;
              ctx.strokeStyle = v % 3 === 0 ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.08)';
              ctx.beginPath();
              ctx.moveTo(x, padT);
              ctx.lineTo(x, padT + plotH);
              ctx.stroke();
            }

            // Sub-grid horizontal lines (+15, +9, +3, -3, -9, -15 dB)
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
            for (const subDb of [15, 9, 3, -3, -9, -15]) {
              const y = Math.round(midY - (subDb / 18) * maxAmpPx) + 0.5;
              ctx.beginPath();
              ctx.moveTo(padL, y);
              ctx.lineTo(w - padR, y);
              ctx.stroke();
            }

            // Major horizontal grid lines (+12, +6, 0, -6, -12 dB) + legible labels
            const dbTicks = [12, 6, 0, -6, -12];
            ctx.font = '600 11px "JetBrains Mono", monospace';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'right';
            for (const db of dbTicks) {
              const y = Math.round(midY - (db / 18) * maxAmpPx) + 0.5;
              ctx.strokeStyle = db === 0 ? 'rgba(255, 255, 255, 0.34)' : 'rgba(255, 255, 255, 0.15)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(padL, y);
              ctx.lineTo(w - padR, y);
              ctx.stroke();
              ctx.fillStyle = db === 0 ? '#ffffff' : mx('rgba(240, 234, 255, 0.9)', 'rgba(184, 255, 160, 0.9)');
              ctx.fillText(`${db > 0 ? '+' : ''}${db} dB`, padL - 7, y);
            }

            // Unified zero-allocation accessors over either live AudioWorklet ring or paused static snapshot
            const drawCount = hasLiveStream
              ? RING_SIZE
              : staticCache
                ? staticCache.inMin.length
                : 0;

            if (drawCount >= 2) {
              const invSpan = 1 / (drawCount - 1);
              const liveStart = (ring.head - ring.filled + RING_SIZE) % RING_SIZE;
              const liveOffset = RING_SIZE - ring.filled;
              const colW = Math.max(1.0, plotW / drawCount + 0.15);

              const readRing = (arr: Float32Array, staticArr: Float32Array, i: number): number => {
                if (hasLiveStream) {
                  if (i < liveOffset) return 0;
                  return arr[(liveStart + (i - liveOffset)) % RING_SIZE];
                }
                return staticArr[i];
              };
              const sc = staticCache;
              const readInMin = (i: number): number => readRing(ring.inMin, sc ? sc.inMin : ring.inMin, i);
              const readInMax = (i: number): number => readRing(ring.inMax, sc ? sc.inMax : ring.inMax, i);
              const readOutMin = (i: number): number => readRing(ring.outMin, sc ? sc.outMin : ring.outMin, i);
              const readOutMax = (i: number): number => readRing(ring.outMax, sc ? sc.outMax : ring.outMax, i);
              const readGain = (i: number): number => readRing(ring.gainDb, sc ? sc.gainDb : ring.gainDb, i);

              // 1. Original dry input bipolar waveform columns (faithful high-detail silhouette)
              ctx.fillStyle = mx('rgba(164, 142, 206, 0.34)', 'rgba(0, 200, 58, 0.28)');
              for (let i = 0; i < drawCount; i++) {
                const lo = Math.max(-1.0, Math.min(1.0, readInMin(i)));
                const hi = Math.max(lo, Math.min(1.0, readInMax(i)));
                if (hi - lo < 0.002 && Math.abs(hi) < 0.002) continue;
                const x = padL + i * invSpan * plotW;
                const yTop = midY - hi * maxAmpPx;
                const yBot = midY - lo * maxAmpPx;
                ctx.fillRect(x, yTop, colW, Math.max(1.0, yBot - yTop));
              }

              // 2. Carved / attenuated zones in vivid VIOLET (where |out| < |in| on either positive or negative lobe)
              const vioTop = ctx.createLinearGradient(0, padT, 0, midY);
              vioTop.addColorStop(0, mx('rgba(218, 130, 255, 0.85)', 'rgba(184, 255, 87, 0.85)'));
              vioTop.addColorStop(1, mx('rgba(150, 48, 240, 0.42)', 'rgba(100, 190, 40, 0.42)'));
              const vioBot = ctx.createLinearGradient(0, midY, 0, padT + plotH);
              vioBot.addColorStop(0, mx('rgba(150, 48, 240, 0.42)', 'rgba(100, 190, 40, 0.42)'));
              vioBot.addColorStop(1, mx('rgba(218, 130, 255, 0.85)', 'rgba(184, 255, 87, 0.85)'));

              for (let i = 0; i < drawCount; i++) {
                const inHi = Math.max(-1.0, Math.min(1.0, readInMax(i)));
                const inLo = Math.max(-1.0, Math.min(inHi, readInMin(i)));
                const outHi = Math.max(-1.04, Math.min(1.04, readOutMax(i)));
                const outLo = Math.max(-1.04, Math.min(outHi, readOutMin(i)));
                const x = padL + i * invSpan * plotW;
                if (inHi > outHi + 0.004) {
                  const y1 = midY - inHi * maxAmpPx;
                  const y2 = midY - Math.max(outHi, inLo) * maxAmpPx;
                  if (y2 > y1 + 0.5) {
                    ctx.fillStyle = vioTop;
                    ctx.fillRect(x, y1, colW, y2 - y1);
                  }
                }
                if (inLo < outLo - 0.004) {
                  const y1 = midY - Math.min(outLo, inHi) * maxAmpPx;
                  const y2 = midY - inLo * maxAmpPx;
                  if (y2 > y1 + 0.5) {
                    ctx.fillStyle = vioBot;
                    ctx.fillRect(x, y1, colW, y2 - y1);
                  }
                }
              }

              // 3. Shaped live output bipolar waveform in vivid NEON GREEN (+ GPU luminous halo when active)
              const outFill = ctx.createLinearGradient(0, padT, 0, padT + plotH);
              outFill.addColorStop(0.0, 'rgba(57, 255, 20, 0.88)');
              outFill.addColorStop(0.5, 'rgba(57, 255, 20, 0.52)');
              outFill.addColorStop(1.0, 'rgba(57, 255, 20, 0.88)');
              ctx.save();
              ctx.fillStyle = outFill;
              if (gpuOn) {
                ctx.shadowColor = 'rgba(57, 255, 20, 0.55)';
                ctx.shadowBlur = 7;
              }
              for (let i = 0; i < drawCount; i++) {
                const lo = Math.max(-1.04, Math.min(1.04, readOutMin(i)));
                const hi = Math.max(lo, Math.min(1.04, readOutMax(i)));
                const x = padL + i * invSpan * plotW;
                const yTop = midY - hi * maxAmpPx;
                const yBot = midY - lo * maxAmpPx;
                ctx.fillRect(x, yTop, colW, Math.max(1.2, yBot - yTop));
              }
              ctx.restore();

              const strokeOutputEdge = (isTop: boolean) => {
                ctx.save();
                ctx.beginPath();
                for (let i = 0; i < drawCount; i++) {
                  const v = isTop
                    ? Math.max(-1.04, Math.min(1.04, readOutMax(i)))
                    : Math.max(-1.04, Math.min(1.04, readOutMin(i)));
                  const x = padL + i * invSpan * plotW;
                  const y = midY - v * maxAmpPx;
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.lineJoin = 'miter';
                ctx.miterLimit = 4;
                if (gpuOn && !getThemePalette().isLight) {
                  ctx.strokeStyle = `rgba(${getThemePalette().primaryRgb}, 0.45)`;
                  ctx.lineWidth = 2.4;
                  ctx.shadowColor = getThemePalette().primary;
                  ctx.shadowBlur = 9;
                  ctx.stroke();
                  ctx.shadowBlur = 3;
                }
                ctx.strokeStyle = getThemePalette().primary;
                ctx.lineWidth = 1.15;
                ctx.stroke();
                ctx.restore();
              };
              strokeOutputEdge(true);
              strokeOutputEdge(false);

              // 4. Bold dynamic gain-shaping curve around 0 dB
              ctx.save();
              ctx.beginPath();
              for (let i = 0; i < drawCount; i++) {
                const g = Math.max(-18, Math.min(18, readGain(i)));
                const x = padL + i * invSpan * plotW;
                const y = midY - (g / 18) * maxAmpPx;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              const palT = getThemePalette();
              const gainGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
              gainGrad.addColorStop(0.0, palT.primary);
              gainGrad.addColorStop(0.45, palT.tertiary);
              gainGrad.addColorStop(0.5, palT.textPrimary);
              gainGrad.addColorStop(0.55, palT.secondary);
              gainGrad.addColorStop(1.0, '#ff1a2e');
              ctx.lineJoin = 'miter';
              ctx.miterLimit = 4;
              if (gpuOn) {
                ctx.shadowColor = 'rgba(255, 255, 255, 0.55)';
                ctx.shadowBlur = 6;
              }
              ctx.strokeStyle = gainGrad;
              ctx.lineWidth = 1.8;
              ctx.stroke();
              ctx.restore();

              // 5. Real-time HUD telemetry (direct DOM refs, zero React re-renders)
              let peakAtk = 0;
              let peakPump = 0;
              let peakSus = 0;
              if (hasLiveStream) {
                peakAtk = ring.atkDb;
                peakPump = ring.pumpDb;
                peakSus = ring.susDb;
                const rel = Math.exp(-dtSec / 0.14);
                smoothAtk = Math.abs(peakAtk) >= Math.abs(smoothAtk) ? peakAtk : peakAtk + (smoothAtk - peakAtk) * rel;
                smoothPump = Math.abs(peakPump) >= Math.abs(smoothPump) ? peakPump : peakPump + (smoothPump - peakPump) * rel;
                smoothSus = Math.abs(peakSus) >= Math.abs(smoothSus) ? peakSus : peakSus + (smoothSus - peakSus) * rel;
              } else if (staticCache) {
                for (let i = 0; i < staticCache.atkDb.length; i++) {
                  if (Math.abs(staticCache.atkDb[i]) > Math.abs(peakAtk)) peakAtk = staticCache.atkDb[i];
                  if (Math.abs(staticCache.pumpDb[i]) > Math.abs(peakPump)) peakPump = staticCache.pumpDb[i];
                  if (Math.abs(staticCache.susDb[i]) > Math.abs(peakSus)) peakSus = staticCache.susDb[i];
                }
                smoothAtk = peakAtk;
                smoothPump = peakPump;
                smoothSus = peakSus;
              }

              if (hudAtkRef.current) hudAtkRef.current.textContent = formatSignedDb(smoothAtk);
              if (hudPumpRef.current) hudPumpRef.current.textContent = formatSignedDb(smoothPump);
              if (hudSusRef.current) hudSusRef.current.textContent = formatSignedDb(smoothSus);

              const isClipping = hasLiveStream
                ? Boolean(s.clip && !bypassed && nowMs < ring.clipHoldUntilMs)
                : Boolean(s.clip && !bypassed && staticCache?.clipped);
              if (hudClipRef.current) hudClipRef.current.classList.toggle('is-clip', isClipping);
              if (clipDotRef.current) {
                clipDotRef.current.style.background = isClipping ? '#ff1a2e' : s.clip ? '#ff6b7a' : mx('#5b4c72', '#0b3d17');
              }
            }

            // Crisp color-coded legend top-right above plot
            const palLg = getThemePalette();
            const isFr = latestLang.current === 'fr';
            const outLabel = palLg.id === 'foundry' ? (isFr ? 'Orange' : 'Orange') : palLg.id === 'candy' ? (isFr ? 'Rose' : 'Pink') : palLg.id === 'dream' ? (isFr ? 'Bleu' : 'Blue') : palLg.id === 'metallic' ? 'Cyan' : (isFr ? 'Vert' : 'Green');
            const cutLabel = palLg.id === 'foundry' ? (isFr ? 'Ambre' : 'Amber') : palLg.id === 'candy' ? (isFr ? 'Ciel' : 'Sky') : palLg.id === 'dream' ? (isFr ? 'Glacier' : 'Glacier') : palLg.id === 'metallic' ? (isFr ? 'Ambre' : 'Amber') : palLg.id === 'matrix' ? (isFr ? 'Citron' : 'Lime') : (isFr ? 'Violet' : 'Violet');
            const legendParts: Array<{ text: string; color: string; bold?: boolean }> = isFr
              ? [
                  { text: outLabel, color: palLg.primary, bold: true },
                  { text: ' : sortie  ·  ', color: palLg.textSecondary },
                  { text: cutLabel, color: palLg.secondary, bold: true },
                  { text: ' : atténuation  ·  ', color: palLg.textSecondary },
                  { text: palLg.isLight ? 'Courbe' : 'Courbe blanche', color: palLg.textPrimary, bold: true },
                  { text: ' : gain', color: palLg.textSecondary },
                ]
              : [
                  { text: outLabel, color: palLg.primary, bold: true },
                  { text: ': output  ·  ', color: palLg.textSecondary },
                  { text: cutLabel, color: palLg.secondary, bold: true },
                  { text: ': cut  ·  ', color: palLg.textSecondary },
                  { text: palLg.isLight ? 'Curve' : 'White curve', color: palLg.textPrimary, bold: true },
                  { text: ': gain', color: palLg.textSecondary },
                ];

            const regularFont = '500 11px "JetBrains Mono", monospace';
            const boldFont = '800 11px "JetBrains Mono", monospace';
            let totalLegendW = 0;
            for (const part of legendParts) {
              ctx.font = part.bold ? boldFont : regularFont;
              totalLegendW += ctx.measureText(part.text).width;
            }
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            let lx = w - padR - totalLegendW;
            for (const part of legendParts) {
              ctx.font = part.bold ? boldFont : regularFont;
              ctx.fillStyle = part.color;
              ctx.fillText(part.text, lx, 5);
              lx += ctx.measureText(part.text).width;
            }

            ctx.restore();
          }
        }
      }
    };

    const loop = createVisualLoop({
      targetFps: budget.targetFps,
      onDraw: (now) => draw(now),
    });
    loop.start();
    return () => loop.stop();
  }, [source, doc.sampleRate, n, range.start]);

  const update = (patch: Partial<TransientShaperSettings>) => {
    setTouched(true);
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const apply = () => {
    if (!n || applying || isTransientNeutral(settings)) return;
    setApplying(true);
    setError('');
    try {
      const w = new Worker(new URL('../audio/transientShaper.worker.ts', import.meta.url), { type: 'module' });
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
          commit.current(renderTransientSlice(source, doc.sampleRate, settings));
        } catch (err) {
          setError(String(err));
          setApplying(false);
        }
      };
      w.postMessage({ kind: 'render', id: 1, settings, from: 0, to: n, binsPerSec: 0, scopeOnly: false });
    } catch {
      try {
        commit.current(renderTransientSlice(source, doc.sampleRate, settings));
      } catch (err) {
        setError(String(err));
        setApplying(false);
      }
    }
  };

  const canApply = Boolean(n && touched && !isTransientNeutral(settings) && !applying && !error);

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-transient"
        role="dialog"
        aria-modal="false"
        aria-labelledby="zonyx-transient-title"
        minWidth={830}
        minHeight={480}
        exactMin
      >
        <header>
          <h2 id="zonyx-transient-title">{label}</h2>
          <button
            type="button"
            aria-label={`${tx("Fermer", "Close", lang)} ${label}`}
            onClick={p.onClose}
          >
            ×
          </button>
        </header>

        <main>
          <fieldset disabled={applying} className="zonyx-tr-root">
            {/* Centered zero-jitter real-time HUD bar */}
            <div className="zonyx-tr-topbar">
              <div className="zonyx-tr-hud">
                <span className="zonyx-tr-badge is-atk">
                  <span className="zonyx-tr-badge-key">
                    <span className="zonyx-tr-dot" style={{ background: getThemePalette().primary }} />
                    ATK
                  </span>
                  <span ref={hudAtkRef} className="zonyx-tr-badge-val">0.0 dB</span>
                </span>
                <span className="zonyx-tr-badge is-pump">
                  <span className="zonyx-tr-badge-key">
                    <span className="zonyx-tr-dot" style={{ background: getThemePalette().secondary }} />
                    PUMP
                  </span>
                  <span ref={hudPumpRef} className="zonyx-tr-badge-val">0.0 dB</span>
                </span>
                <span className="zonyx-tr-badge is-sus">
                  <span className="zonyx-tr-badge-key">
                    <span className="zonyx-tr-dot" style={{ background: getThemePalette().tertiary }} />
                    SUS
                  </span>
                  <span ref={hudSusRef} className="zonyx-tr-badge-val">0.0 dB</span>
                </span>
                <span
                  ref={hudClipRef}
                  className={`zonyx-tr-badge is-clip-pill${settings.clip ? '' : ' is-off'}`}
                >
                  <span
                    ref={clipDotRef}
                    className="zonyx-tr-dot"
                    style={{ background: settings.clip ? '#ff6b7a' : getThemePalette().id === 'foundry' ? '#4c5360' : mx('#5b4c72', '#0b3d17') }}
                  />
                  <span>CLIP</span>
                </span>
              </div>
            </div>

            {/* Large real-time 60fps AudioWorklet-fed transient oscilloscope */}
            <div className="zonyx-tr-scope-box">
              <canvas ref={scopeCanvasRef} className="zonyx-tr-scope-canvas" />
            </div>

            {/* Slim, compact, aligned 3-compartment control bar */}
            <div className="zonyx-tr-deck">
              <section className="zonyx-tr-card" aria-label={tx("Transitoires", "Transients", lang)}>
                <span className="zonyx-tr-card-title">
                  {tx("Attaque & Maintien", "Attack & Sustain", lang)}
                </span>
                <div className="zonyx-tr-knobs">
                  <div
                    className="zonyx-tr-knob-slot"
                    title={tx("Renforce (+) ou adoucit (-) l'impact initial des transitoires", "Boost (+) or soften (-) initial transient punch", lang)}
                  >
                    <EffectParameter
                      compact
                      label={tx("Attaque", "Attack", lang)}
                      value={settings.attack}
                      initial={DEFAULT_TRANSIENT_SETTINGS.attack}
                      spec={{ min: -100, max: 100, step: 1, fine: 0.1, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ attack: Math.round(v) })}
                    />
                  </div>
                  <div
                    className="zonyx-tr-knob-slot is-violet"
                    title={tx("Accentue ou réduit le rebond juste après le transitoire", "Emphasize or tame the rebound right after the transient", lang)}
                  >
                    <EffectParameter
                      compact
                      label="Pump"
                      value={settings.pump}
                      initial={DEFAULT_TRANSIENT_SETTINGS.pump}
                      spec={{ min: -100, max: 100, step: 1, fine: 0.1, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ pump: Math.round(v) })}
                    />
                  </div>
                  <div
                    className="zonyx-tr-knob-slot"
                    title={tx("Allonge (+) ou raccourcit (-) le corps et le déclin du son", "Lengthen (+) or tighten (-) the body and tail of the sound", lang)}
                  >
                    <EffectParameter
                      compact
                      label="Sustain"
                      value={settings.sustain}
                      initial={DEFAULT_TRANSIENT_SETTINGS.sustain}
                      spec={{ min: -100, max: 100, step: 1, fine: 0.1, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ sustain: Math.round(v) })}
                    />
                  </div>
                </div>
              </section>

              <section className="zonyx-tr-card" aria-label={tx("Relâchement et sortie", "Release and output", lang)}>
                <span className="zonyx-tr-card-title">
                  {tx("Relâchement & Sortie", "Release & Output", lang)}
                </span>
                <div className="zonyx-tr-knobs">
                  <div
                    className="zonyx-tr-knob-slot"
                    title={tx("Vitesse de retour de l'enveloppe (10 % lent -> 200 % rapide)", "Envelope release speed (10% slow -> 200% fast)", lang)}
                  >
                    <EffectParameter
                      compact
                      label={tx("Relâch.", "Release", lang)}
                      value={settings.speed}
                      initial={INITIAL_TRANSIENT_UI.speed}
                      spec={{ min: 10, max: 200, step: 1, fine: 0.5, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ speed: Math.round(v) })}
                    />
                  </div>
                  <div
                    className="zonyx-tr-knob-slot is-violet"
                    title={tx("Gain de sortie après façonnage des transitoires", "Output makeup gain after transient shaping", lang)}
                  >
                    <EffectParameter
                      compact
                      label={tx("Sortie", "Output", lang)}
                      value={settings.outputGain}
                      initial={INITIAL_TRANSIENT_UI.outputGain}
                      spec={{ min: -12, max: 12, step: 0.2, fine: 0.05, digits: 1 }}
                      unit="dB"
                      onChange={(v) => update({ outputGain: Number(v.toFixed(2)) })}
                    />
                  </div>
                  <div
                    className="zonyx-tr-knob-slot"
                    title={tx("Mélange entre signal original (0 %) et transitoires traités (100 %)", "Blend between original (0%) and shaped signal (100%)", lang)}
                  >
                    <EffectParameter
                      compact
                      label="Mix"
                      value={settings.mix}
                      initial={INITIAL_TRANSIENT_UI.mix}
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

              <section className="zonyx-tr-card zonyx-tr-clip-card" aria-label={tx("Plafond 0 dBFS", "0 dBFS ceiling", lang)}>
                <span className="zonyx-tr-card-title">Clip</span>
                <div className="zonyx-tr-clip-wrap">
                  <button
                    type="button"
                    className="zonyx-tr-clip-btn"
                    aria-pressed={settings.clip}
                    title={tx("Limite doucement les crêtes au-delà de 0 dBFS", "Softly clamps peaks above 0 dBFS", lang)}
                    onClick={() => update({ clip: !settings.clip })}
                  >
                    <span className="zonyx-tr-clip-led" aria-hidden="true" />
                    <span>{settings.clip ? 'ON' : 'OFF'}</span>
                  </button>
                  <span className="zonyx-tr-clip-hint">0 dBFS</span>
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
          <button type="button" onClick={apply} disabled={!canApply}>
            {tx("Appliquer", "Apply", lang)}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
