import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createTx, formatDelayDivision, tx } from '../i18n/uiStrings';
import { audioEngine, type PreviewBand } from '../audio/engine';
import {
  attachRackTelemetryListener,
  hydrateRackParams,
  syncRackManagedSlot,
  type RackManagedBinding,
} from '../audio/rackManagedBinding';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import { DELAY_DIVISIONS } from '../audio/musicalDelay';
import {
  applyDelayToDocumentRange,
  DEFAULT_DELAY_SETTINGS,
  processDelay,
  resolveDelayTimesMs,
  sanitizeDelaySettings,
  type DelaySettings,
} from '../audio/delayDsp';
import {
  DELAY_WORKLET_CODE,
  DELAY_WORKLET_NAME,
  type DelayWorkletPacket,
} from '../audio/delayWorklet';
import { BloomSceneRenderer, cssColorToRgb01 } from '../utils/webglBloom';
import { getThemePalette } from '../utils/themePalette';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import { DelayModeSwitch, Knob } from './EffectControls';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { useEffectPower } from '../utils/effectPower';
import { useI18n } from '../i18n';
import './effectStudioStandard.css';
import './delayPanel.css';

interface Props {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
}

interface DelayPreset {
  id: string;
  labelFr: string;
  labelEn: string;
  patch: Partial<DelaySettings>;
}

const DELAY_PRESETS: DelayPreset[] = [
  {
    id: 'slapback',
    labelFr: 'Slapback (95 ms)',
    labelEn: 'Slapback (95 ms)',
    patch: { mode: 'stereo', syncBpm: false, timeMsL: 95, timeMsR: 112, linkLR: false, feedback: 18, lowCutHz: 180, highCutHz: 6500, tapeDrive: 25, ducking: 20, width: 120, wet: 32 },
  },
  {
    id: 'vocal',
    labelFr: 'Écho Vocal (1/4 · Duck)',
    labelEn: 'Vocal Echo (1/4 · Duck)',
    patch: { mode: 'stereo', syncBpm: true, divisionL: 10, divisionR: 10, linkLR: true, feedback: 38, lowCutHz: 260, highCutHz: 5200, tapeDrive: 20, ducking: 55, width: 115, wet: 35 },
  },
  {
    id: 'pingpong',
    labelFr: 'Ping-Pong Club (1/8 pt)',
    labelEn: 'Club Ping-Pong (1/8 dot)',
    patch: { mode: 'ping-pong', syncBpm: true, divisionL: 9, divisionR: 9, linkLR: true, feedback: 52, lowCutHz: 200, highCutHz: 7500, tapeDrive: 18, ducking: 35, width: 150, pan: -45, wet: 42 },
  },
  {
    id: 'dub',
    labelFr: 'Dub Tape Filtré',
    labelEn: 'Filtered Tape Dub',
    patch: { mode: 'ping-pong', syncBpm: true, divisionL: 7, divisionR: 10, linkLR: false, feedback: 68, lowCutHz: 320, highCutHz: 3400, tapeDrive: 55, wow: 28, flutter: 18, ducking: 30, width: 135, wet: 48 },
  },
  {
    id: 'lofi-wow',
    labelFr: 'Tape Lo-Fi Wow/Flutter',
    labelEn: 'Lo-Fi Tape Wow/Flutter',
    patch: { mode: 'stereo', syncBpm: false, timeMsL: 265, timeMsR: 285, linkLR: false, feedback: 52, lowCutHz: 280, highCutHz: 4200, tapeDrive: 48, wow: 62, flutter: 38, ducking: 20, width: 145, wet: 42 },
  },
  {
    id: 'wide',
    labelFr: 'Stéréo G/D Large',
    labelEn: 'Wide Dual Stereo',
    patch: { mode: 'stereo', syncBpm: false, timeMsL: 240, timeMsR: 360, linkLR: false, feedback: 42, lowCutHz: 140, highCutHz: 9000, tapeDrive: 15, ducking: 20, width: 165, wet: 36 },
  },
  {
    id: 'neutral',
    labelFr: 'Neutre (Off)',
    labelEn: 'Neutral (Off)',
    patch: { ...DEFAULT_DELAY_SETTINGS, mode: 'off', wet: 0 },
  },
];

const DELAY_GREEN = cssColorToRgb01('#39ff14');
const DELAY_VIOLET = cssColorToRgb01('#c84dff');
const DELAY_MATRIX_MINT = cssColorToRgb01('#7dffa0');
const DELAY_WHITE = cssColorToRgb01('#ffffff');

function DelayScope({ settings }: { settings: DelaySettings }) {
  const { lang } = useI18n();
  const canvas2d = useRef<HTMLCanvasElement | null>(null);
  const bloomCanvas = useRef<HTMLCanvasElement | null>(null);
  const bloomRenderer = useRef<BloomSceneRenderer | null>(null);
  const [gpuEnabled] = useGpuMode();
  const gpuActive = gpuEnabled && isWebGL2Available();
  const live = useRef({ settings, gpuActive, lang });
  live.current = { settings, gpuActive, lang };

  useEffect(() => {
    const node = bloomCanvas.current;
    if (!gpuActive || !node) {
      bloomRenderer.current?.dispose();
      bloomRenderer.current = null;
      return;
    }
    try {
      bloomRenderer.current = new BloomSceneRenderer(node);
    } catch {
      bloomRenderer.current = null;
    }
    return () => {
      bloomRenderer.current?.dispose();
      bloomRenderer.current = null;
    };
  }, [gpuActive]);

  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: gpuActive });
    const draw = (now: number) => {
      const c2 = canvas2d.current;
      if (!c2) return;
      const rect = c2.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const dpr = Math.min(budget.dprCap, window.devicePixelRatio || 1);
      const w = rect.width;
      const h = rect.height;
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (c2.width !== pw || c2.height !== ph) {
        c2.width = pw;
        c2.height = ph;
      }
      const ctx = c2.getContext('2d');
      const pal = getThemePalette();
      const darkCustomScope = pal.id !== 'default';
      const evenHex = darkCustomScope ? pal.scopeSecondary : pal.delayEven;
      const oddHex = darkCustomScope ? pal.scopePrimary : pal.delayOdd;
      const evenRgb = cssColorToRgb01(evenHex);
      const oddRgb = cssColorToRgb01(oddHex);
      const scopeBg = darkCustomScope ? pal.scopeBgDark : pal.scopeBg;
      const scopeGridMajor = darkCustomScope ? pal.scopeGridMajor : pal.gridMajor;
      const scopeGridMinor = darkCustomScope ? pal.scopeGridMinor : pal.gridMinor;
      const scopeAxisText = darkCustomScope ? pal.scopeAxisText : pal.axisText;
      const scopeWireHex = darkCustomScope ? pal.scopeTertiary : pal.textPrimary;
      const wireRgb = cssColorToRgb01(scopeWireHex);

      const { settings: st, lang: curLang, gpuActive: curGpu } = live.current;
      const t = now * 0.001;
      const active = st.mode !== 'off' && st.wet > 0;
      const fb = Math.max(0, Math.min(0.95, st.feedback / 100));
      const count = active ? Math.max(1, Math.min(12, fb > 0.05 ? Math.round(2 + fb * 10) : 1)) : 0;
      const padX = 24;
      const spanW = Math.max(20, w - padX);
      const midY = h * 0.5;
      const slots = count > 0 ? count + 1 : 8;
      const { msL, msR } = resolveDelayTimesMs(st);
      const stepMs = Math.max(60, (msL + msR) * 0.5);
      const phase = audioEngine.isPlaying ? ((now) / stepMs) % 1 : (t * 1.2) % 1;

      const pts: Array<{ x: number; y0: number; y1: number; cy: number; ampNorm: number; dotHex: string; dotRgb: [number, number, number] }> = [];
      if (count > 0) {
        const panNorm = st.pan / 100;
        const decay = Math.max(0.35, fb || 0.5);
        for (let r = 1; r <= count; r++) {
          const x = padX + (r / slots) * spanW;
          const ampNorm = (st.wet / 100) * Math.pow(decay, r - 1);
          const amp = ampNorm * (h * 0.39);
          const pulse = 0.85 + 0.15 * Math.sin(t * 5 - r * 0.7 + phase * Math.PI * 2);
          const hBar = Math.max(3, amp * pulse);
          const dest = (panNorm > 0 ? 1 : 0) ^ ((r - 1) % 2);
          let y0 = midY - hBar;
          let y1 = midY + hBar;
          if (st.mode === 'ping-pong') {
            if (dest === 0) {
              y0 = midY - hBar * 1.12;
              y1 = midY - 3;
            } else {
              y0 = midY + 3;
              y1 = midY + hBar * 1.12;
            }
          } else if (st.mode === 'stereo') {
            const asym = !st.linkLR ? ((msR - msL) / Math.max(msL, msR)) * 0.35 : 0;
            const lW = Math.max(0.2, (panNorm <= 0 ? 1 : 1 - panNorm) - asym);
            const rW = Math.max(0.2, (panNorm >= 0 ? 1 : 1 + panNorm) + asym);
            y0 = midY - hBar * lW;
            y1 = midY + hBar * rW;
          }
          const isOdd = r % 2 === 1;
          pts.push({ x, y0, y1, cy: (y0 + y1) * 0.5, ampNorm, dotHex: isOdd ? oddHex : evenHex, dotRgb: isOdd ? oddRgb : evenRgb });
        }
      }

      const wire2d: Array<[number, number]> = [[padX, midY], ...pts.map((p) => [p.x, p.cy] as [number, number]), [w, midY]];
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = scopeBg;
        ctx.fillRect(0, 0, w, h);
        ctx.lineWidth = 1;
        for (let s = 0; s < slots; s++) {
          const sx = padX + ((s + 0.5) / slots) * spanW;
          ctx.strokeStyle = scopeGridMinor;
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
          ctx.stroke();
        }
        for (let s = 1; s < slots; s++) {
          const gx = padX + (s / slots) * spanW;
          ctx.strokeStyle = scopeGridMajor;
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, h);
          ctx.stroke();
        }
        for (const [ry] of [[0.25, 0.14], [0.5, 0.22], [0.75, 0.14]] as const) {
          ctx.strokeStyle = ry === 0.5 ? scopeGridMajor : scopeGridMinor;
          ctx.beginPath();
          ctx.moveTo(padX, h * ry);
          ctx.lineTo(w, h * ry);
          ctx.stroke();
        }
        ctx.fillStyle = scopeAxisText;
        ctx.font = '600 10px system-ui,sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(tx("G", "L", curLang), 8, h * 0.25);
        ctx.fillText(tx("D", "R", curLang), 8, h * 0.75);

        const dryH = h * 0.36;
        ctx.strokeStyle = scopeWireHex;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(padX, midY - dryH);
        ctx.lineTo(padX, midY + dryH);
        ctx.stroke();

        ctx.save();
        ctx.strokeStyle = scopeWireHex;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.9;
        if (budget.allowShadowBlur && (!pal.isLight || darkCustomScope)) {
          ctx.shadowColor = scopeWireHex;
          ctx.shadowBlur = 6;
        }
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(wire2d[0][0], wire2d[0][1]);
        for (let i = 1; i < wire2d.length; i++) ctx.lineTo(wire2d[i][0], wire2d[i][1]);
        ctx.stroke();
        ctx.restore();

        for (const p of pts) {
          ctx.save();
          ctx.fillStyle = p.dotHex;
          if (budget.allowShadowBlur) {
            ctx.shadowColor = p.dotHex;
            ctx.shadowBlur = pal.isLight ? 6 : 12;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.cy, 4.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(p.x, p.cy, 1.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      const glr = curGpu && budget.allowBloom && (!pal.isLight || darkCustomScope) ? bloomRenderer.current : null;
      const glNode = bloomCanvas.current;
      if (glr && glNode) {
        if (glNode.width !== pw || glNode.height !== ph) {
          glNode.width = pw;
          glNode.height = ph;
        }
        glr.beginFrame(pw, ph);
        const dryH = h * 0.36;
        glr.addLine(padX * dpr, (midY - dryH) * dpr, padX * dpr, (midY + dryH) * dpr, 2.4 * dpr, wireRgb, 0.78);
        const trail = [
          { x: padX * dpr, y: midY * dpr, color: wireRgb },
          ...pts.map((p) => ({ x: p.x * dpr, y: p.cy * dpr, color: wireRgb })),
          { x: w * dpr, y: midY * dpr, color: wireRgb },
        ];
        if (trail.length >= 2) glr.addPolyline(trail, 2.0 * dpr, wireRgb, 0.9);
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          glr.addFlare(p.x * dpr, p.cy * dpr, (14 + 8 * p.ampNorm) * dpr, p.dotRgb, 1.2, 0.95, t + (i + 1) * 0.4);
        }
        glr.endFrame(count > 0 ? 1.9 : 1.1, 2);
      }
    };

    const loop = createVisualLoop({ targetFps: budget.targetFps, onDraw: draw });
    loop.start();
    return () => loop.stop();
  }, [gpuActive]);

  return (
    <div className="zonyx-delay-scope-wrap">
      <canvas ref={canvas2d} className="zonyx-delay-scope" aria-hidden="true" />
      {gpuActive && <canvas ref={bloomCanvas} className="zonyx-scope-bloom" aria-hidden="true" />}
    </div>
  );
}

export function DelayModal(p: Props) {
  const { lang } = useI18n();
  const T = createTx(lang);
  const power = useEffectPower();
  const doc = p.document;
  const label = 'Z-Delay';

  const [detectedBpm, setDetectedBpm] = useState(0);
  const docBpm = doc.bpmInfo?.bpm ?? 0;
  const effectiveBpm = detectedBpm > 0 ? detectedBpm : docBpm > 0 ? docBpm : 120;

  const [settings, setSettings] = useState<DelaySettings>(() =>
    sanitizeDelaySettings(
      hydrateRackParams(
        {
          ...DEFAULT_DELAY_SETTINGS,
          bpm: docBpm > 0 ? docBpm : 120,
          mode: p.rackManaged ? 'stereo' : 'off',
          wet: 0,
        },
        p.rackManaged?.initialParams
      )
    )
  );
  const [activePreset, setActivePreset] = useState<string>('custom');
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');

  const rackSyncReadyRef = useRef(false);
  const callbacks = useRef(p);
  callbacks.current = p;

  const latestSettingsRef = useRef(settings);
  latestSettingsRef.current = settings;
  const latestPowerRef = useRef(power.on);
  latestPowerRef.current = power.on;
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const hudDuckRef = useRef<HTMLSpanElement | null>(null);

  const range = useMemo(() => {
    const r = targetRange(doc.selection, doc.channels[0]?.length ?? 0);
    return { start: r.start, end: r.end };
  }, [doc]);

  const source = useMemo(
    () => doc.channels.map((ch) => ch.subarray(range.start, range.end)),
    [doc, range]
  );
  const n = source[0]?.length ?? 0;

  // Détection BPM en arrière-plan si non déjà détecté sur le document
  useEffect(() => {
    if (docBpm > 0 || detectedBpm > 0 || !n) return;
    let cancelled = false;
    let worker: Worker | null = null;
    let guard = 0;
    try {
      worker = new Worker(new URL('../audio/delayBpm.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<{ bpm?: number }>) => {
        if (cancelled) return;
        const value = event.data.bpm;
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
          setDetectedBpm(value);
          setSettings((prev) => sanitizeDelaySettings({ ...prev, bpm: value }));
        }
        window.clearTimeout(guard);
        worker?.terminate();
        worker = null;
      };
      worker.onerror = () => {
        window.clearTimeout(guard);
        worker?.terminate();
        worker = null;
      };
      const rate = doc.sampleRate;
      const total = doc.channels[0].length;
      const span = Math.round(rate * 45);
      const centre = audioEngine.isPlaying ? Math.floor(audioEngine.getCurrentSample()) : Math.floor((range.start + range.end) / 2);
      const from = total <= span ? 0 : Math.max(0, Math.min(total - span, centre - (span >> 1)));
      const to = Math.min(total, from + span);
      guard = window.setTimeout(() => {
        worker?.terminate();
        worker = null;
      }, 30000);
      worker.postMessage({ channels: doc.channels.map((ch) => ch.slice(from, to)), sampleRate: rate });
    } catch {
      /* fallback 120 BPM */
    }
    return () => {
      cancelled = true;
      window.clearTimeout(guard);
      worker?.terminate();
      worker = null;
    };
  }, [doc, docBpm, detectedBpm, n, range.start, range.end]);

  const updateSettings = (patch: Partial<DelaySettings>, presetId = 'custom') => {
    setTouched(true);
    setActivePreset(presetId);
    setSettings((prev) => {
      const next = { ...prev, ...patch, bpm: patch.bpm ?? effectiveBpm };
      if (next.mode === 'off' && (patch.wet ?? 0) > 0 && patch.mode === undefined) {
        next.mode = 'stereo';
      }
      if (next.linkLR) {
        if (patch.divisionL !== undefined) next.divisionR = patch.divisionL;
        if (patch.timeMsL !== undefined) next.timeMsR = patch.timeMsL;
      }
      return sanitizeDelaySettings(next);
    });
  };

  // Montage AudioWorklet (autonome) ou attachement télémétrie (rackManaged)
  useEffect(() => {
    let alive = true;
    const rack = callbacks.current.rackManaged;
    const handlePacket = (msg: DelayWorkletPacket | null) => {
      if (!alive || !msg || typeof msg.duckGrDb !== 'number') return;
      if (hudDuckRef.current) {
        hudDuckRef.current.textContent = msg.duckGrDb < 0.05 ? '0.0 dB' : `-${msg.duckGrDb.toFixed(1)} dB`;
      }
    };

    if (rack) {
      const detach = attachRackTelemetryListener(rack, (ev) => {
        handlePacket(ev.data as DelayWorkletPacket | null);
      });
      return () => {
        alive = false;
        detach();
      };
    }

    (async () => {
      try {
        const node = await audioEngine.createWorkletNode(DELAY_WORKLET_NAME, DELAY_WORKLET_CODE, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        if (!node) return;
        if (!alive) {
          try { node.port.postMessage({ dispose: true }); } catch { /* closed */ }
          return;
        }
        workletRef.current = node;
        node.port.onmessage = (e: MessageEvent<DelayWorkletPacket>) => handlePacket(e.data);
        node.port.postMessage({
          ...latestSettingsRef.current,
          bypass: !latestPowerRef.current,
          immediate: true,
        });
        audioEngine.setLiveInsert(node);
      } catch {
        /* fallback */
      }
    })();

    return () => {
      alive = false;
      audioEngine.setLiveInsert(null);
      if (workletRef.current) {
        try { workletRef.current.port.postMessage({ dispose: true }); } catch { /* closed */ }
        workletRef.current.port.onmessage = null;
        workletRef.current = null;
      }
    };
  }, [p.rackManaged?.slotUid]);

  // Synchronisation temps réel vers Worklet ou Z-Mastering
  useEffect(() => {
    const rack = callbacks.current.rackManaged;
    if (rack) {
      if (!rackSyncReadyRef.current) {
        rackSyncReadyRef.current = true;
        return;
      }
      syncRackManagedSlot(rack, { ...settings });
      return;
    }
    const node = workletRef.current;
    if (!node) return;
    try {
      node.port.postMessage({
        ...settings,
        bypass: !power.on,
      });
    } catch {
      /* closed */
    }
  }, [settings, power.on]);

  const apply = () => {
    if (!n || applying) return;
    if (callbacks.current.rackManaged) {
      syncRackManagedSlot(callbacks.current.rackManaged, { ...settings });
      callbacks.current.onClose();
      return;
    }
    setApplying(true);
    setError('');
    try {
      audioEngine.setLiveInsert(null);
      if (workletRef.current) {
        try { workletRef.current.port.postMessage({ dispose: true }); } catch { /* closed */ }
        workletRef.current.port.onmessage = null;
        workletRef.current = null;
      }
      const res = applyDelayToDocumentRange(doc.channels, doc.sampleRate, range.start, range.end, settings);
      setApplying(false);
      callbacks.current.onApply(res.channels, label);
    } catch (err) {
      setApplying(false);
      setError(err instanceof Error ? err.message : 'Erreur DSP');
    }
  };

  const { msL, msR } = resolveDelayTimesMs(settings);

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-legacy zonyx-delay-panel"
        exactMin
        minWidth={740}
        minHeight={520}
        role="dialog"
        aria-modal="false"
        aria-labelledby="delay-title"
      >
        <header>
          <h2 id="delay-title">{label}</h2>
          <button type="button" aria-label={T('Fermer', 'Close')} onClick={p.onClose}>
            ×
          </button>
        </header>

        <main>
          {error && <p role="alert">{error}</p>}
          <div className="zonyx-delay-controls">
            {/* Bandeau supérieur compact (Presets + Sync BPM/ms + Link G/D + Infos temps/Ducking) */}
            <div className="atz-studio-topbar zonyx-delay-topbar">
              <div className="atz-studio-topbar-left">
                <select
                  className="atz-studio-select"
                  aria-label={T('Préréglage', 'Preset')}
                  value={activePreset}
                  onChange={(e) => {
                    const found = DELAY_PRESETS.find((pr) => pr.id === e.target.value);
                    if (found) updateSettings({ ...found.patch, bpm: effectiveBpm }, found.id);
                  }}
                >
                  <option value="custom">{T('Préréglages…', 'Presets…')}</option>
                  {DELAY_PRESETS.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {tx(pr.labelFr, pr.labelEn, lang)}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className={`atz-studio-toggle${settings.syncBpm ? ' is-on' : ''}`}
                  aria-pressed={settings.syncBpm}
                  onClick={() => updateSettings({ syncBpm: !settings.syncBpm })}
                >
                  <span className="atz-studio-led" aria-hidden="true" />
                  {settings.syncBpm ? `BPM ${Math.round(effectiveBpm)}` : T('Libre (ms)', 'Free (ms)')}
                </button>

                <button
                  type="button"
                  className={`atz-studio-toggle${settings.linkLR ? ' is-on' : ''}`}
                  aria-pressed={settings.linkLR}
                  onClick={() =>
                    updateSettings({
                      linkLR: !settings.linkLR,
                      divisionR: settings.divisionL,
                      timeMsR: settings.timeMsL,
                    })
                  }
                >
                  <span className="atz-studio-led" aria-hidden="true" />
                  {T('Link G/D', 'Link L/R')}
                </button>
              </div>

              <div className="atz-studio-topbar-right atz-studio-hud">
                <div className="atz-studio-badge is-green">
                  <span className="k">{settings.linkLR ? 'T' : 'G/D'}</span>
                  <span className="v">
                    {settings.linkLR ? `${Math.round(msL)} ms` : `${Math.round(msL)} / ${Math.round(msR)} ms`}
                  </span>
                </div>
                <div className="atz-studio-badge is-violet">
                  <span className="k">DUCK</span>
                  <span className="v" ref={hudDuckRef}>0.0 dB</span>
                </div>
              </div>
            </div>

            {/* Scope visuel d'origine conservé */}
            <DelayScope settings={settings} />

            {/* Rangée principale fixe : Temps (BPM/ms, G/D groupés), Feedback, Volume effet, Mode 4 diodes, Panoramique */}
            <div className="zonyx-delay-row">
              <div className="zonyx-delay-time-cell">
                {settings.syncBpm ? (
                  <Knob
                    small={!settings.linkLR}
                    label={settings.linkLR ? T('Temps (BPM)', 'Time (BPM)') : T('Div. G', 'Div. L')}
                    value={settings.divisionL}
                    max={DELAY_DIVISIONS.length - 1}
                    defaultValue={10}
                    display={formatDelayDivision(DELAY_DIVISIONS[settings.divisionL].label, DELAY_DIVISIONS[settings.divisionL].labelEn, lang)}
                    onChange={(divisionL) => updateSettings({ divisionL })}
                  />
                ) : (
                  <Knob
                    small={!settings.linkLR}
                    label={settings.linkLR ? T('Temps (ms)', 'Time (ms)') : T('Temps G', 'Time L')}
                    value={Math.round(settings.timeMsL)}
                    min={1}
                    max={2000}
                    step={5}
                    defaultValue={375}
                    display={`${Math.round(settings.timeMsL)} ms`}
                    onChange={(timeMsL) => updateSettings({ timeMsL })}
                  />
                )}

                {!settings.linkLR &&
                  (settings.syncBpm ? (
                    <Knob
                      small
                      label={T('Div. D', 'Div. R')}
                      value={settings.divisionR}
                      max={DELAY_DIVISIONS.length - 1}
                      defaultValue={10}
                      display={formatDelayDivision(DELAY_DIVISIONS[settings.divisionR].label, DELAY_DIVISIONS[settings.divisionR].labelEn, lang)}
                      onChange={(divisionR) => updateSettings({ divisionR })}
                    />
                  ) : (
                    <Knob
                      small
                      label={T('Temps D', 'Time R')}
                      value={Math.round(settings.timeMsR)}
                      min={1}
                      max={2000}
                      step={5}
                      defaultValue={375}
                      display={`${Math.round(settings.timeMsR)} ms`}
                      onChange={(timeMsR) => updateSettings({ timeMsR })}
                    />
                  ))}
              </div>

              <Knob
                label="Feedback"
                value={Math.round(settings.feedback)}
                min={0}
                max={95}
                step={1}
                defaultValue={42}
                display={`${Math.round(settings.feedback)} %`}
                onChange={(feedback) => updateSettings({ feedback })}
              />

              <Knob
                label={T('Volume effet', 'Effect level')}
                value={Math.round(settings.wet)}
                max={100}
                defaultValue={0}
                display={`${Math.round(settings.wet)} %`}
                onChange={(wet) => updateSettings({ wet })}
              />

              <DelayModeSwitch value={settings.mode} onChange={(mode) => updateSettings({ mode })} />

              <Knob
                small
                label={T('Panoramique', 'Start pan')}
                value={Math.round(settings.pan)}
                min={-100}
                max={100}
                step={5}
                ticks={3}
                defaultValue={0}
                display={
                  settings.pan === 0
                    ? T('0 : Centre', '0: Center')
                    : settings.pan < 0
                      ? `${T('Gauche', 'Left')} ${-Math.round(settings.pan)} %`
                      : `${T('Droite', 'Right')} ${Math.round(settings.pan)} %`
                }
                onChange={(pan) => updateSettings({ pan })}
              />
            </div>

            {/* Barre secondaire compacte : Filtrage de boucle, Tape, Ducking, Largeur */}
            <div className="atz-studio-deck zonyx-delay-pro-strip">
              <div className="atz-studio-group">
                <span className="atz-studio-group-title">{T('Filtres boucle', 'Loop Filters')}</span>
                <div className="atz-studio-knobs-row">
                  <EffectParameter
                    compact
                    label={T('Coupe-bas', 'Low cut')}
                    value={settings.lowCutHz}
                    initial={120}
                    unit="Hz"
                    spec={{ min: 20, max: 2000, step: 10, fine: 1, digits: 0, logarithmic: true }}
                    onChange={(lowCutHz) => updateSettings({ lowCutHz })}
                  />
                  <EffectParameter
                    compact
                    label={T('Coupe-haut', 'High cut')}
                    value={settings.highCutHz}
                    initial={8000}
                    unit="Hz"
                    spec={{ min: 800, max: 20000, step: 100, fine: 10, digits: 0, logarithmic: true }}
                    onChange={(highCutHz) => updateSettings({ highCutHz })}
                  />
                </div>
              </div>

              <div className="atz-studio-group" style={{ flex: 1.5 }}>
                <span className="atz-studio-group-title">{T('Couleur & Espace', 'Tone & Space')}</span>
                <div className="atz-studio-knobs-row">
                  <EffectParameter
                    compact
                    label="Tape"
                    value={settings.tapeDrive}
                    initial={15}
                    unit="%"
                    spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                    onChange={(tapeDrive) => updateSettings({ tapeDrive })}
                  />
                  <EffectParameter
                    compact
                    label="Wow"
                    value={settings.wow ?? 0}
                    initial={0}
                    unit="%"
                    spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                    onChange={(wow) => updateSettings({ wow })}
                  />
                  <EffectParameter
                    compact
                    label="Flutter"
                    value={settings.flutter ?? 0}
                    initial={0}
                    unit="%"
                    spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                    onChange={(flutter) => updateSettings({ flutter })}
                  />
                  <EffectParameter
                    compact
                    label="Ducking"
                    value={settings.ducking}
                    initial={0}
                    unit="%"
                    spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                    onChange={(ducking) => updateSettings({ ducking })}
                  />
                  <EffectParameter
                    compact
                    label={T('Largeur', 'Width')}
                    value={settings.width}
                    initial={100}
                    unit="%"
                    spec={{ min: 0, max: 200, step: 2, fine: 1, digits: 0 }}
                    onChange={(width) => updateSettings({ width })}
                  />
                </div>
              </div>
            </div>
          </div>
        </main>

        <footer>
          <button type="button" onClick={p.onClose} disabled={applying}>
            {T('Annuler', 'Cancel')}
          </button>
          <button type="button" onClick={apply} disabled={!n || applying || (!touched && !p.rackManaged)}>
            {applying ? T('Traitement...', 'Processing...') : T('Appliquer', 'Apply')}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
