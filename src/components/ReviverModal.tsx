import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine, type PreviewBand } from '../audio/engine';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import {
  DEFAULT_REVIVER_SETTINGS,
  isReviverNeutral,
  renderReviverSlice,
  renderReviverWindowWithScope,
  type ReviverScopeCache,
  type ReviverSettings,
} from '../audio/reviverDsp';
import {
  REVIVER_WORKLET_CODE,
  REVIVER_WORKLET_NAME,
  type ReviverWorkletPacket,
} from '../audio/reviverWorklet';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { useI18n } from '../i18n';
import { useGpuBloom } from '../utils/gpuBloom';
import { useEffectPower } from '../utils/effectPower';
import './reviver.css';

const mx = (def: string, matrix: string): string =>
  typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'matrix'
    ? matrix
    : def;

type Props = {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
};

const RING_SIZE = 840;
const STATIC_PREVIEW_SECONDS = 1.8;

const INITIAL_REVIVER_UI: ReviverSettings = {
  input: 0,
  shape: 0,
  life: 0,
  mix: 0,
  output: 0,
  oversample: false,
};

function formatPositiveDb(v: number): string {
  const clean = Math.abs(v) < 0.05 ? 0 : Math.max(0, v);
  return `+${clean.toFixed(1)} dB`;
}

export function ReviverModal(p: Props) {
  const { lang } = useI18n();
  const { active: gpuActive } = useGpuBloom();
  const power = useEffectPower();
  const doc = p.document;
  const label = 'Z-Reviver';

  const [settings, setSettings] = useState<ReviverSettings>(() => ({ ...INITIAL_REVIVER_UI }));
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [workletFallback, setWorkletFallback] = useState(false);

  const mixTouchedRef = useRef(false);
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

  const ringRef = useRef({
    inMin: new Float32Array(RING_SIZE),
    inMax: new Float32Array(RING_SIZE),
    outMin: new Float32Array(RING_SIZE),
    outMax: new Float32Array(RING_SIZE),
    clarity: new Float32Array(RING_SIZE),
    bodyDb: 0,
    clarityDb: 0,
    airDb: 0,
    head: 0,
    filled: 0,
    lastPacketMs: 0,
  });

  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudBodyRef = useRef<HTMLSpanElement | null>(null);
  const hudClarityRef = useRef<HTMLSpanElement | null>(null);
  const hudAirRef = useRef<HTMLSpanElement | null>(null);

  const commit = useRef((channels: Float32Array[]) => {
    void channels;
  });
  commit.current = (channels) => {
    audioEngine.setLiveInsert(null);
    if (workletRef.current) {
      try { workletRef.current.port.postMessage({ dispose: true }); } catch { /* closed */ }
      workletRef.current.port.onmessage = null;
      workletRef.current = null;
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

  useEffect(() => {
    if (!n) return;
    let cancelled = false;
    let localNode: AudioWorkletNode | null = null;

    const mountWorklet = async () => {
      const node = await audioEngine.createWorkletNode(REVIVER_WORKLET_NAME, REVIVER_WORKLET_CODE, {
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
      node.port.onmessage = (event: MessageEvent<ReviverWorkletPacket>) => {
        const pkt = event.data;
        if (!pkt || !Array.isArray(pkt.outMax)) return;
        const ring = ringRef.current;
        for (let k = 0; k < pkt.outMax.length; k++) {
          const h = ring.head;
          ring.inMin[h] = pkt.inMin[k] ?? 0;
          ring.inMax[h] = pkt.inMax[k] ?? 0;
          ring.outMin[h] = pkt.outMin[k] ?? 0;
          ring.outMax[h] = pkt.outMax[k] ?? 0;
          ring.clarity[h] = pkt.clarity[k] ?? 0;
          ring.head = (h + 1) % RING_SIZE;
          if (ring.filled < RING_SIZE) ring.filled++;
        }
        ring.bodyDb = pkt.bodyDb;
        ring.clarityDb = pkt.clarityDb;
        ring.airDb = pkt.airDb;
        ring.lastPacketMs = performance.now();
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
  }, [n]);

  useEffect(() => {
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
        const rendered = power.on ? renderReviverSlice(source, doc.sampleRate, settings) : source;
        callbacks.current.onStartPreview(rendered, doc.sampleRate);
      } catch (e) {
        setError(String(e));
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [settings, power.on, workletFallback, n, touched, source, doc.sampleRate]);

  useEffect(() => {
    let raf = 0;
    let lastStaticKey = '';
    let staticCache: ReviverScopeCache | null = null;
    let prevNow = performance.now();
    let smoothBody = 0;
    let smoothClarity = 0;
    let smoothAir = 0;

    const findAudibleStart = (spanSamples: number): number => {
      const ch0 = source[0];
      if (!ch0 || spanSamples <= 0 || n <= spanSamples) return 0;
      const cur = Math.max(0, Math.min(n - spanSamples, Math.floor(audioEngine.getCurrentSample() - range.start)));
      let peak = 0;
      for (let i = cur; i < cur + spanSamples; i += 48) {
        const a = Math.abs(ch0[i]);
        if (a > peak) peak = a;
      }
      if (peak > 0.02) return cur;
      for (let i = 0; i < n - spanSamples; i += Math.max(512, Math.floor(n / 30))) {
        let p2 = 0;
        for (let k = i; k < i + spanSamples; k += 96) {
          const a = Math.abs(ch0[k]);
          if (a > p2) p2 = a;
        }
        if (p2 > 0.03) return i;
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
        const hasLiveStream = playing && ring.filled >= 4 && now - ring.lastPacketMs < 600;

        const rect = canvas.getBoundingClientRect();
        if (!hasLiveStream && rect.width > 0) {
          const targetBins = Math.max(480, Math.min(900, Math.round(rect.width)));
          const staticKey = `${bypassed}|${s.input}|${s.shape}|${s.life}|${s.mix}|${s.output}|${s.oversample}|${targetBins}`;
          if (staticKey !== lastStaticKey) {
            lastStaticKey = staticKey;
            const span = Math.min(n, Math.round(doc.sampleRate * STATIC_PREVIEW_SECONDS));
            const from = findAudibleStart(span);
            const effective = bypassed ? DEFAULT_REVIVER_SETTINGS : s;
            staticCache = renderReviverWindowWithScope(
              source,
              doc.sampleRate,
              effective,
              from,
              Math.min(n, from + span),
              targetBins
            ).scope;
          }
        }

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
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const w = rect.width;
            const h = rect.height;
            const midY = h * 0.5;
            const ampPx = h * 0.43;

            const isMatrix = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'matrix';

            // Dark background & fine white reference grid
            const bg = ctx.createLinearGradient(0, 0, 0, h);
            bg.addColorStop(0, isMatrix ? '#000000' : '#090711');
            bg.addColorStop(0.5, isMatrix ? '#020804' : '#0e0918');
            bg.addColorStop(1, isMatrix ? '#000000' : '#090711');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, w, h);

            ctx.lineWidth = 1;
            const vCols = 8;
            for (let g = 1; g < vCols; g++) {
              const gx = (g / vCols) * w;
              ctx.strokeStyle = g % 2 === 0 ? 'rgba(255, 255, 255, 0.13)' : 'rgba(255, 255, 255, 0.055)';
              ctx.beginPath();
              ctx.moveTo(gx, 0);
              ctx.lineTo(gx, h);
              ctx.stroke();
            }
            for (const [ry, a] of [[0.14, 0.06], [0.3, 0.09], [0.5, 0.2], [0.7, 0.09], [0.86, 0.06]] as const) {
              ctx.strokeStyle = `rgba(255, 255, 255, ${a})`;
              ctx.beginPath();
              ctx.moveTo(0, h * ry);
              ctx.lineTo(w, h * ry);
              ctx.stroke();
            }

            const count = hasLiveStream ? RING_SIZE : (staticCache?.bins ?? 0);
            if (count > 1) {
              const inPtsTop = new Float32Array(count);
              const inPtsBot = new Float32Array(count);
              const outPtsTop = new Float32Array(count);
              const outPtsBot = new Float32Array(count);
              const clarityPts = new Float32Array(count);

              const scaleSigned = (v: number): number =>
                v === 0 ? 0 : Math.sign(v) * Math.min(1, Math.pow(Math.abs(v), 0.92));

              let maxBody = 0;
              let maxClarity = 0;
              let maxAir = 0;

              if (hasLiveStream) {
                maxBody = ring.bodyDb;
                maxClarity = ring.clarityDb;
                maxAir = ring.airDb;
              } else if (staticCache) {
                maxBody = staticCache.bodyDb;
                maxClarity = staticCache.clarityDb;
                maxAir = staticCache.airDb;
              }

              for (let i = 0; i < count; i++) {
                let mnIn = 0;
                let mxIn = 0;
                let mnOut = 0;
                let mxOut = 0;
                let cl = 0;
                if (hasLiveStream) {
                  const idx = (ring.head + i) % RING_SIZE;
                  mnIn = ring.inMin[idx];
                  mxIn = ring.inMax[idx];
                  mnOut = ring.outMin[idx];
                  mxOut = ring.outMax[idx];
                  cl = ring.clarity[idx];
                } else if (staticCache) {
                  mnIn = staticCache.inMin[i];
                  mxIn = staticCache.inMax[i];
                  mnOut = staticCache.outMin[i];
                  mxOut = staticCache.outMax[i];
                  cl = staticCache.clarity[i];
                }

                inPtsTop[i] = midY - scaleSigned(mxIn) * ampPx;
                inPtsBot[i] = midY - scaleSigned(mnIn) * ampPx;
                outPtsTop[i] = midY - scaleSigned(mxOut) * ampPx;
                outPtsBot[i] = midY - scaleSigned(mnOut) * ampPx;
                clarityPts[i] = cl;
              }

              const lerpHud = Math.min(1, dtSec * 14);
              smoothBody += (maxBody - smoothBody) * lerpHud;
              smoothClarity += (maxClarity - smoothClarity) * lerpHud;
              smoothAir += (maxAir - smoothAir) * lerpHud;

              const colStep = w / count;
              const barW = Math.max(1, colStep * 0.92);

              // Layer 1: High-detail muted original bipolar waveform ("Avant")
              ctx.save();
              ctx.strokeStyle = isMatrix ? 'rgba(65, 130, 82, 0.36)' : 'rgba(155, 130, 200, 0.34)';
              ctx.lineWidth = barW;
              ctx.beginPath();
              for (let i = 0; i < count; i++) {
                const x = (i + 0.5) * colStep;
                const y0 = inPtsTop[i];
                const y1 = Math.max(y0 + 1, inPtsBot[i]);
                ctx.moveTo(x, y0);
                ctx.lineTo(x, y1);
              }
              ctx.stroke();
              ctx.restore();

              // Overall clarification radiance factor from active settings
              const mixFactor = bypassed ? 0 : s.mix / 100;
              const liftNorm = Math.min(1, mixFactor * ((s.shape * 0.45 + s.life * 0.55 + s.input * 0.2) / 100));
              const waveGreen = '#39ff14';
              const flareColor = isMatrix ? '#00ff41' : '#b34dff';
              const flareRgb = isMatrix ? '0, 255, 65' : '179, 77, 255';
              const flareSparkRgb = isMatrix ? '125, 255, 160' : '200, 77, 255';

              const strokeWaveEdges = () => {
                ctx.beginPath();
                for (let i = 0; i < count; i++) {
                  const x = (i + 0.5) * colStep;
                  if (i === 0) ctx.moveTo(x, outPtsTop[i]);
                  else ctx.lineTo(x, outPtsTop[i]);
                }
                ctx.stroke();

                ctx.beginPath();
                for (let i = 0; i < count; i++) {
                  const x = (i + 0.5) * colStep;
                  if (i === 0) ctx.moveTo(x, outPtsBot[i]);
                  else ctx.lineTo(x, outPtsBot[i]);
                }
                ctx.stroke();
              };

              // Layer 2: Luminous violet halo / flare behind the detailed waveform
              ctx.save();
              ctx.lineJoin = 'round';
              ctx.lineCap = 'round';
              ctx.shadowColor = flareColor;
              ctx.shadowBlur = (gpuOn ? 16 : 10) + liftNorm * 14;
              ctx.strokeStyle = `rgba(${flareRgb}, ${(0.42 + liftNorm * 0.46).toFixed(3)})`;
              ctx.lineWidth = 2.6 + liftNorm * 1.1;
              strokeWaveEdges();
              ctx.restore();

              // Layer 3: Pixel-crisp neon green (#39ff14) bipolar columns matching loaded track detail
              const waveGrad = ctx.createLinearGradient(0, midY - ampPx, 0, midY + ampPx);
              waveGrad.addColorStop(0, '#39ff14');
              waveGrad.addColorStop(0.5, '#1ed410');
              waveGrad.addColorStop(1, '#39ff14');

              ctx.save();
              ctx.strokeStyle = waveGrad;
              ctx.lineWidth = barW;
              ctx.beginPath();
              for (let i = 0; i < count; i++) {
                const x = (i + 0.5) * colStep;
                const y0 = outPtsTop[i];
                const y1 = Math.max(y0 + 1, outPtsBot[i]);
                ctx.moveTo(x, y0);
                ctx.lineTo(x, y1);
              }
              ctx.stroke();

              // Razor-sharp neon green edge trace along exact top/bottom waveform peaks
              ctx.shadowColor = waveGreen;
              ctx.shadowBlur = (gpuOn ? 5 : 2) + liftNorm * 3;
              ctx.strokeStyle = waveGreen;
              ctx.lineWidth = 1.15;
              strokeWaveEdges();
              ctx.restore();

              // Luminous violet crest flare spikes on high-clarity transients
              if (liftNorm > 0.04) {
                ctx.save();
                ctx.shadowColor = flareColor;
                ctx.shadowBlur = 9;
                const step = Math.max(2, Math.round(count / 240));
                for (let i = 0; i < count; i += step) {
                  const cl = clarityPts[i];
                  if (cl < 0.045) continue;
                  const x = (i + 0.5) * colStep;
                  const alpha = Math.min(0.9, cl * (0.42 + liftNorm * 0.55));
                  ctx.strokeStyle = `rgba(${flareSparkRgb}, ${alpha.toFixed(3)})`;
                  ctx.lineWidth = 1.25;
                  ctx.beginPath();
                  ctx.moveTo(x, outPtsTop[i]);
                  ctx.lineTo(x, Math.max(2, outPtsTop[i] - cl * 7));
                  ctx.moveTo(x, outPtsBot[i]);
                  ctx.lineTo(x, Math.min(h - 2, outPtsBot[i] + cl * 7));
                  ctx.stroke();
                }
                ctx.restore();
              }

              // Subtle legend top-left
              ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
              ctx.fillStyle = isMatrix ? '#8ec99c' : '#c6b3e8';
              ctx.fillText(latestLang.current === 'fr' ? '● Avant' : '● Before', 12, 16);
              ctx.fillStyle = waveGreen;
              ctx.fillText(
                latestLang.current === 'fr' ? '● Onde éclaircie' : '● Clarified wave',
                72,
                16
              );
            }

            if (hudBodyRef.current) hudBodyRef.current.textContent = formatPositiveDb(smoothBody);
            if (hudClarityRef.current) hudClarityRef.current.textContent = formatPositiveDb(smoothClarity);
            if (hudAirRef.current) hudAirRef.current.textContent = formatPositiveDb(smoothAir);
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [source, n, doc.sampleRate, range.start]);

  const update = (patch: Partial<ReviverSettings>) => {
    setTouched(true);
    setSettings((prev) => {
      const next: ReviverSettings = { ...prev, ...patch };
      if (patch.mix !== undefined) {
        mixTouchedRef.current = true;
      } else if (
        !mixTouchedRef.current &&
        prev.mix === 0 &&
        ((patch.input ?? 0) > 0 || (patch.shape ?? 0) > 0 || (patch.life ?? 0) > 0)
      ) {
        next.mix = 100;
      }
      return next;
    });
  };

  const apply = () => {
    if (!n || applying || isReviverNeutral(settings)) return;
    setApplying(true);
    setError('');
    try {
      const worker = new Worker(new URL('../audio/reviver.worker.ts', import.meta.url), { type: 'module' });
      applyWorkerRef.current = worker;
      worker.postMessage({ kind: 'init', channels: source, sampleRate: doc.sampleRate });
      worker.onmessage = (
        e: MessageEvent<{ id: number; channels?: Float32Array[]; error?: string }>
      ) => {
        worker.terminate();
        if (applyWorkerRef.current === worker) applyWorkerRef.current = null;
        if (e.data.error || !e.data.channels) {
          setError(
            e.data.error ??
              (latestLang.current === 'fr' ? 'Échec du traitement audio.' : 'Audio processing failed.')
          );
          setApplying(false);
          return;
        }
        commit.current(e.data.channels);
      };
      worker.onerror = () => {
        worker.terminate();
        if (applyWorkerRef.current === worker) applyWorkerRef.current = null;
        try {
          commit.current(renderReviverSlice(source, doc.sampleRate, settings));
        } catch (err) {
          setError(String(err));
          setApplying(false);
        }
      };
      worker.postMessage({ kind: 'render', id: 1, settings, from: 0, to: n });
    } catch {
      try {
        commit.current(renderReviverSlice(source, doc.sampleRate, settings));
      } catch (err) {
        setError(String(err));
        setApplying(false);
      }
    }
  };

  const canApply = Boolean(n && touched && !isReviverNeutral(settings) && !applying && !error);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
      <EffectPanel
        className="zonyx-advanced zonyx-reviver"
        role="dialog"
        aria-modal="true"
        aria-labelledby="zonyx-reviver-title"
        minWidth={830}
        minHeight={485}
        exactMin
      >
        <header>
          <h2 id="zonyx-reviver-title">{label}</h2>
          <button
            type="button"
            aria-label={`${lang === 'fr' ? 'Fermer' : 'Close'} ${label}`}
            onClick={p.onClose}
          >
            ×
          </button>
        </header>

        <main>
          <fieldset disabled={applying} className="zonyx-rev-root">
            <div className="zonyx-rev-topbar">
              <div className="zonyx-rev-hud">
                <span className="zonyx-rev-badge">
                  <span className="zonyx-rev-badge-key">
                    <span className="zonyx-rev-dot" style={{ background: mx('#c86bff', '#7dffa0') }} />
                    {lang === 'fr' ? 'COFFRE' : 'BODY'}
                  </span>
                  <span ref={hudBodyRef} className="zonyx-rev-badge-val">+0.0 dB</span>
                </span>
                <span className="zonyx-rev-badge">
                  <span className="zonyx-rev-badge-key">
                    <span className="zonyx-rev-dot" style={{ background: '#39ff14' }} />
                    {lang === 'fr' ? 'CLARTÉ' : 'CLARITY'}
                  </span>
                  <span ref={hudClarityRef} className="zonyx-rev-badge-val">+0.0 dB</span>
                </span>
                <span className="zonyx-rev-badge">
                  <span className="zonyx-rev-badge-key">
                    <span className="zonyx-rev-dot" style={{ background: '#e8fff2' }} />
                    {lang === 'fr' ? 'ÉCLAT' : 'AIR'}
                  </span>
                  <span ref={hudAirRef} className="zonyx-rev-badge-val">+0.0 dB</span>
                </span>
              </div>
            </div>

            <div
              className="zonyx-rev-scope-box"
              role="img"
              aria-label={
                lang === 'fr'
                  ? 'Cadre onde audio : comparaison en temps réel avant et après éclaircissement'
                  : 'Audio waveform frame: live comparison before and after clarification'
              }
            >
              <canvas ref={scopeCanvasRef} className="zonyx-rev-scope-canvas" />
            </div>

            <div className="zonyx-rev-deck">
              <section className="zonyx-rev-card" aria-label={lang === 'fr' ? 'Revitalisation' : 'Enhancement'}>
                <span className="zonyx-rev-card-title">
                  {lang === 'fr' ? 'Coffre & Éclat' : 'Body & Life'}
                </span>
                <div className="zonyx-rev-knobs">
                  <div className="zonyx-rev-knob-slot is-violet">
                    <EffectParameter
                      compact
                      label={lang === 'fr' ? 'Entrée' : 'Input'}
                      value={settings.input}
                      initial={INITIAL_REVIVER_UI.input}
                      spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ input: Math.round(v) })}
                    />
                  </div>
                  <div className="zonyx-rev-knob-slot">
                    <EffectParameter
                      compact
                      label={lang === 'fr' ? 'Forme' : 'Shape'}
                      value={settings.shape}
                      initial={INITIAL_REVIVER_UI.shape}
                      spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ shape: Math.round(v) })}
                    />
                  </div>
                  <div className="zonyx-rev-knob-slot">
                    <EffectParameter
                      compact
                      label={lang === 'fr' ? 'Vie' : 'Life'}
                      value={settings.life}
                      initial={INITIAL_REVIVER_UI.life}
                      spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ life: Math.round(v) })}
                    />
                  </div>
                </div>
              </section>

              <section className="zonyx-rev-card" aria-label={lang === 'fr' ? 'Dosage et sortie' : 'Mix and output'}>
                <span className="zonyx-rev-card-title">
                  {lang === 'fr' ? 'Mix & Sortie' : 'Mix & Output'}
                </span>
                <div className="zonyx-rev-knobs">
                  <div className="zonyx-rev-knob-slot">
                    <EffectParameter
                      compact
                      label="Mix"
                      value={settings.mix}
                      initial={INITIAL_REVIVER_UI.mix}
                      spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                      unit="%"
                      onChange={(v) => update({ mix: Math.round(v) })}
                    />
                  </div>
                  <div className="zonyx-rev-knob-slot is-violet">
                    <EffectParameter
                      compact
                      label={lang === 'fr' ? 'Sortie' : 'Output'}
                      value={settings.output}
                      initial={INITIAL_REVIVER_UI.output}
                      spec={{ min: -12, max: 12, step: 0.2, fine: 0.05, digits: 1 }}
                      unit="dB"
                      onChange={(v) => update({ output: Number(v.toFixed(2)) })}
                    />
                  </div>
                </div>
              </section>

              <section className="zonyx-rev-card zonyx-rev-os-card" aria-label={lang === 'fr' ? 'Suréchantillonnage 4x' : '4x Oversampling'}>
                <span className="zonyx-rev-card-title">HQ</span>
                <div className="zonyx-rev-os-wrap">
                  <button
                    type="button"
                    className="zonyx-rev-os-btn"
                    aria-pressed={settings.oversample}
                    onClick={() => update({ oversample: !settings.oversample })}
                  >
                    <span className="zonyx-rev-os-led" aria-hidden="true" />
                    <span>4x OS</span>
                  </button>
                  <span className="zonyx-rev-os-hint">
                    {settings.oversample ? (lang === 'fr' ? 'Actif' : 'Active') : (lang === 'fr' ? 'Standard' : 'Off')}
                  </span>
                </div>
              </section>
            </div>

            {error && <p role="alert">{error}</p>}
          </fieldset>
        </main>

        <footer>
          <span role="status">
            {applying ? (lang === 'fr' ? 'Application…' : 'Applying…') : ''}
          </span>
          <button type="button" onClick={p.onClose}>
            {lang === 'fr' ? 'Annuler' : 'Cancel'}
          </button>
          <button type="button" onClick={apply} disabled={!canApply}>
            {lang === 'fr' ? 'Appliquer' : 'Apply'}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
