import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine, type PreviewBand } from '../audio/engine';
import {
  attachRackTelemetryListener,
  hydrateRackParams,
  syncRackManagedSlot,
  type RackManagedBinding,
} from '../audio/rackManagedBinding';
import type { AudioDocument } from '../audio/types';
import { targetRange } from '../audio/effectsModel.mjs';
import {
  DEFAULT_SOFTCLIP_SETTINGS,
  getSoftClipLatencySamples,
  isSoftClipNeutral,
  processSoftClip,
  sanitizeSoftClipSettings,
  softClipTransferLinear,
  type SoftClipCurve,
  type SoftClipSettings,
} from '../audio/softClipDsp';
import {
  SOFTCLIP_WORKLET_CODE,
  SOFTCLIP_WORKLET_NAME,
  type SoftClipWorkletPacket,
} from '../audio/softClipWorklet';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { getThemePalette } from '../utils/themePalette';
import { useEffectPower } from '../utils/effectPower';
import { createTx, tx } from '../i18n/uiStrings';
import { useI18n } from '../i18n';
import './effectStudioStandard.css';
import './softClipModal.css';

interface Props {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
}

interface SoftClipPreset {
  id: string;
  labelFr: string;
  labelEn: string;
  settings: SoftClipSettings;
}

const SOFTCLIP_PRESETS: SoftClipPreset[] = [
  {
    id: 'warm',
    labelFr: 'Chaleur Bus (Soft · Chaud)',
    labelEn: 'Bus Warmth (Soft · Warm)',
    settings: { driveDb: 5.0, thresholdDb: -2.5, outputGainDb: -1.5, mode: 'soft', curve: 'warm', oversample: true, oversamplingFactor: 2, mix: 80 },
  },
  {
    id: 'tape',
    labelFr: 'Bande Douce (Soft · Tanh)',
    labelEn: 'Tape Soft (Soft · Tanh)',
    settings: { driveDb: 3.5, thresholdDb: -1.5, outputGainDb: -1.0, mode: 'soft', curve: 'soft', oversample: true, oversamplingFactor: 2, mix: 85 },
  },
  {
    id: 'master',
    labelFr: 'Clipper Master (Soft · Serré)',
    labelEn: 'Master Clip (Soft · Tight)',
    settings: { driveDb: 4.0, thresholdDb: -0.5, outputGainDb: 0, mode: 'soft', curve: 'tight', oversample: true, oversamplingFactor: 4, mix: 100 },
  },
  {
    id: 'hard-punch',
    labelFr: 'Hard Clip Punch (-1.0 dB)',
    labelEn: 'Hard Clip Punch (-1.0 dB)',
    settings: { driveDb: 3.0, thresholdDb: -1.0, outputGainDb: 0, mode: 'hard', curve: 'tight', oversample: true, oversamplingFactor: 4, mix: 100 },
  },
  {
    id: 'hard-master',
    labelFr: 'Hard Clip Master (-0.3 dB)',
    labelEn: 'Hard Clip Master (-0.3 dB)',
    settings: { driveDb: 2.0, thresholdDb: -0.3, outputGainDb: 0, mode: 'hard', curve: 'tight', oversample: true, oversamplingFactor: 4, mix: 100 },
  },
  {
    id: 'hot',
    labelFr: 'Saturé (+10 dB)',
    labelEn: 'Hot Drive (+10 dB)',
    settings: { driveDb: 10.0, thresholdDb: -3.0, outputGainDb: -2.0, mode: 'soft', curve: 'warm', oversample: true, oversamplingFactor: 2, mix: 90 },
  },
  {
    id: 'neutral',
    labelFr: 'Neutre (0 dB)',
    labelEn: 'Neutral (0 dB)',
    settings: { driveDb: 0, thresholdDb: 0, outputGainDb: 0, mode: 'soft', curve: 'soft', oversample: true, oversamplingFactor: 2, mix: 100 },
  },
];

const CURVE_SAMPLES = 161;

function dbToPct(db: number): number {
  if (!Number.isFinite(db) || db <= -60) return 0;
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
}

export function SoftClipModal(p: Props) {
  const { lang } = useI18n();
  const T = createTx(lang);
  const power = useEffectPower();
  const doc = p.document;
  const label = 'Z-Clipper';

  const [settings, setSettings] = useState<SoftClipSettings>(() =>
    sanitizeSoftClipSettings(
      hydrateRackParams({ ...DEFAULT_SOFTCLIP_SETTINGS }, p.rackManaged?.initialParams)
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
  const langRef = useRef(lang);
  langRef.current = lang;

  const workletRef = useRef<AudioWorkletNode | null>(null);
  const latestPacketRef = useRef<SoftClipWorkletPacket | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudInRef = useRef<HTMLElement | null>(null);
  const hudOutRef = useRef<HTMLElement | null>(null);
  const hudGrRef = useRef<HTMLElement | null>(null);
  const mInBarRef = useRef<HTMLDivElement | null>(null);
  const mOutBarRef = useRef<HTMLDivElement | null>(null);
  const mGrBarRef = useRef<HTMLDivElement | null>(null);
  const mInValRef = useRef<HTMLSpanElement | null>(null);
  const mOutValRef = useRef<HTMLSpanElement | null>(null);
  const mGrValRef = useRef<HTMLSpanElement | null>(null);

  const range = useMemo(() => {
    const r = targetRange(doc.selection, doc.channels[0]?.length ?? 0);
    return { start: r.start, end: r.end };
  }, [doc]);

  const source = useMemo(
    () => doc.channels.map((ch) => ch.subarray(range.start, range.end)),
    [doc, range]
  );
  const n = source[0]?.length ?? 0;

  const updateSettings = (patch: Partial<SoftClipSettings>, presetId = 'custom') => {
    setTouched(true);
    setActivePreset(presetId);
    setSettings((prev) => sanitizeSoftClipSettings({ ...prev, ...patch }));
  };

  // Montage AudioWorklet (autonome) ou attachement télémétrie (rackManaged)
  useEffect(() => {
    let alive = true;
    const rack = callbacks.current.rackManaged;
    if (rack) {
      const detach = attachRackTelemetryListener(rack, (ev) => {
        if (!alive) return;
        const msg = ev.data as SoftClipWorkletPacket | null;
        if (msg && typeof msg.inPeakDb === 'number' && typeof msg.outPeakDb === 'number' && typeof msg.clipGrDb === 'number') {
          latestPacketRef.current = msg;
        }
      });
      return () => {
        alive = false;
        detach();
      };
    }

    (async () => {
      try {
        const node = await audioEngine.createWorkletNode(SOFTCLIP_WORKLET_NAME, SOFTCLIP_WORKLET_CODE, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [Math.max(1, doc.channels.length)],
        });
        if (!node) return;
        if (!alive) {
          try {
            node.port.postMessage({ dispose: true });
          } catch {
            /* closed */
          }
          return;
        }
        workletRef.current = node;
        node.port.onmessage = (e: MessageEvent<SoftClipWorkletPacket>) => {
          if (!alive) return;
          const msg = e.data;
          if (msg && typeof msg.inPeakDb === 'number' && typeof msg.outPeakDb === 'number' && typeof msg.clipGrDb === 'number') {
            latestPacketRef.current = msg;
          }
        };
        node.port.postMessage({
          ...latestSettingsRef.current,
          bypass: !latestPowerRef.current,
        });
        audioEngine.setLiveInsert(node);
      } catch {
        /* fallback silencieux si AudioWorklet indisponible */
      }
    })();

    return () => {
      alive = false;
      audioEngine.setLiveInsert(null);
      if (workletRef.current) {
        try {
          workletRef.current.port.postMessage({ dispose: true });
        } catch {
          /* closed */
        }
        workletRef.current.port.onmessage = null;
        workletRef.current = null;
      }
    };
  }, [doc.channels.length, p.rackManaged?.slotUid]);

  // Synchronisation temps réel vers Worklet ou MasteringRackController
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

  // Boucle de rendu de la courbe de transfert bipolaire (-1..+1) + rail vumètres (zéro allocation par frame)
  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: true });
    const xs = new Float32Array(CURVE_SAMPLES);
    const ys = new Float32Array(CURVE_SAMPLES);
    let smoothInDb = -90;
    let smoothOutDb = -90;
    let smoothGrDb = 0;
    let lastHudAt = 0;

    const draw = (now: number, dtMs: number) => {
      const node = canvasRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const dpr = Math.min(budget.dprCap, window.devicePixelRatio || 1);
      const w = rect.width;
      const h = rect.height;
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (node.width !== pw || node.height !== ph) {
        node.width = pw;
        node.height = ph;
      }
      const ctx = node.getContext('2d');
      if (!ctx) return;

      const s = latestSettingsRef.current;
      const isMatrix = document.documentElement.getAttribute('data-theme') === 'matrix';
      const padL = 34;
      const padR = 14;
      const padT = 14;
      const padB = 20;
      const plotW = Math.max(40, w - padL - padR);
      const plotH = Math.max(40, h - padT - padB);
      const cx = padL + plotW * 0.5;
      const cy = padT + plotH * 0.5;

      const mapX = (v: number) => cx + v * (plotW * 0.5);
      const mapY = (v: number) => cy - Math.max(-1.05, Math.min(1.05, v)) * (plotH * 0.5);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const pal = getThemePalette();
      ctx.fillStyle = pal.scopeBgDark;
      ctx.fillRect(0, 0, w, h);

      // Grille bipolaire (-1, -0.5, 0, +0.5, +1)
      ctx.lineWidth = 1;
      for (const v of [-1, -0.5, 0, 0.5, 1]) {
        const gx = mapX(v);
        const gy = mapY(v);
        ctx.strokeStyle = v === 0 ? pal.scopeGridMajor : pal.scopeGridMinor;
        ctx.beginPath();
        ctx.moveTo(gx, padT);
        ctx.lineTo(gx, padT + plotH);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(padL, gy);
        ctx.lineTo(padL + plotW, gy);
        ctx.stroke();
      }

      // Diagonale de référence 1:1
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(mapX(-1), mapY(-1));
      ctx.lineTo(mapX(1), mapY(1));
      ctx.stroke();
      ctx.restore();

      // Lignes de seuil ±Threshold
      const threshLin = Math.pow(10, s.thresholdDb / 20);
      ctx.save();
      ctx.strokeStyle = isMatrix ? 'rgba(125,255,160,0.45)' : pal.id === 'default' ? 'rgba(179,77,255,0.55)' : pal.scopeSecondary;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.2;
      for (const sign of [-1, 1]) {
        const ty = mapY(sign * threshLin);
        ctx.beginPath();
        ctx.moveTo(padL, ty);
        ctx.lineTo(padL + plotW, ty);
        ctx.stroke();
      }
      ctx.restore();

      // Courbe de transfert exacte (en mode rackManaged, le Mix effectif interne est forcé à 100 %)
      const curveSettings = callbacks.current.rackManaged ? { ...s, mix: 100 } : s;
      for (let i = 0; i < CURVE_SAMPLES; i++) {
        const x = -1 + (2 * i) / (CURVE_SAMPLES - 1);
        const y = softClipTransferLinear(x, curveSettings);
        xs[i] = mapX(x);
        ys[i] = mapY(y);
      }

      ctx.save();
      ctx.strokeStyle = pal.id === 'default' ? pal.primary : pal.scopePrimary;
      ctx.lineWidth = 2.3;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (budget.allowShadowBlur && !pal.isLight) {
        ctx.shadowColor = `rgba(${pal.primaryRgb},0.5)`;
        ctx.shadowBlur = 7;
      }
      ctx.beginPath();
      ctx.moveTo(xs[0], ys[0]);
      for (let i = 1; i < CURVE_SAMPLES; i++) {
        ctx.lineTo(xs[i], ys[i]);
      }
      ctx.stroke();
      ctx.restore();

      // Télémétrie temps réel
      const pkt = latestPacketRef.current;
      const playing = audioEngine.isPlaying;
      const decay = Math.exp(-Math.max(1, dtMs) / 140);
      if (playing && pkt) {
        smoothInDb = pkt.inPeakDb > smoothInDb ? pkt.inPeakDb : smoothInDb * decay + pkt.inPeakDb * (1 - decay);
        smoothOutDb = pkt.outPeakDb > smoothOutDb ? pkt.outPeakDb : smoothOutDb * decay + pkt.outPeakDb * (1 - decay);
        smoothGrDb = pkt.clipGrDb > smoothGrDb ? pkt.clipGrDb : smoothGrDb * decay + pkt.clipGrDb * (1 - decay);

        const inLin = Math.min(1, Math.pow(10, smoothInDb / 20));
        const outLin = Math.min(1, Math.pow(10, smoothOutDb / 20));
        if (inLin > 0.01) {
          const px = mapX(inLin);
          const py = mapY(outLin);
          ctx.save();
          ctx.fillStyle = pal.secondary;
          ctx.strokeStyle = pal.textPrimary;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(px, py, 5.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      } else {
        smoothInDb = -90;
        smoothOutDb = -90;
        smoothGrDb *= decay;
      }

      ctx.fillStyle = pal.scopeAxisText;
      ctx.font = '600 10px ui-monospace,monospace';
      ctx.textAlign = 'right';
      ctx.fillText('+1', padL - 5, padT + 6);
      ctx.fillText('0', padL - 5, cy + 3);
      ctx.fillText('-1', padL - 5, padT + plotH);

      ctx.fillStyle = pal.id === 'default' ? '#d68fff' : pal.scopeTertiary;
      ctx.fillText(
        `${tx('SEUIL', 'THRESH', langRef.current)} ±${s.thresholdDb.toFixed(1)} dB`,
        padL + plotW - 4,
        Math.max(padT + 11, mapY(threshLin) - 5)
      );

      if (now - lastHudAt >= 50) {
        lastHudAt = now;
        const fmt = (db: number) => (db <= -80 ? '-∞' : db.toFixed(1));
        if (hudInRef.current) hudInRef.current.textContent = smoothInDb <= -80 ? '-∞' : `${smoothInDb.toFixed(1)} dB`;
        if (hudOutRef.current) hudOutRef.current.textContent = smoothOutDb <= -80 ? '-∞' : `${smoothOutDb.toFixed(1)} dB`;
        if (hudGrRef.current) hudGrRef.current.textContent = smoothGrDb < 0.05 ? '0.0 dB' : `-${smoothGrDb.toFixed(1)} dB`;

        if (mInBarRef.current) mInBarRef.current.style.height = `${dbToPct(smoothInDb)}%`;
        if (mOutBarRef.current) mOutBarRef.current.style.height = `${dbToPct(smoothOutDb)}%`;
        if (mGrBarRef.current) mGrBarRef.current.style.height = `${Math.max(0, Math.min(100, (smoothGrDb / 18) * 100))}%`;
        if (mInValRef.current) mInValRef.current.textContent = fmt(smoothInDb);
        if (mOutValRef.current) mOutValRef.current.textContent = fmt(smoothOutDb);
        if (mGrValRef.current) mGrValRef.current.textContent = smoothGrDb < 0.05 ? '0.0' : `-${smoothGrDb.toFixed(1)}`;
      }
    };

    const loop = createVisualLoop({ targetFps: budget.targetFps, onDraw: draw });
    loop.start();
    return () => loop.stop();
  }, []);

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
        try {
          workletRef.current.port.postMessage({ dispose: true });
        } catch {
          /* closed */
        }
        workletRef.current.port.onmessage = null;
        workletRef.current = null;
      }
      const res = processSoftClip(source, doc.sampleRate, settings);
      const outCount = Math.max(doc.channels.length, res.channels.length);
      const fullChannels = Array.from({ length: outCount }, (_, i) => {
        const full = new Float32Array(doc.channels[i] ?? doc.channels[0]);
        full.set(res.channels[i] ?? res.channels[0], range.start);
        return full;
      });
      setApplying(false);
      callbacks.current.onApply(fullChannels, label);
    } catch (err) {
      setApplying(false);
      setError(err instanceof Error ? err.message : 'Erreur DSP');
    }
  };

  const reset = () => {
    updateSettings(DEFAULT_SOFTCLIP_SETTINGS, 'neutral');
  };

  const modes: Array<{ id: 'soft' | 'hard'; labelFr: string; labelEn: string }> = [
    { id: 'soft', labelFr: 'Soft', labelEn: 'Soft' },
    { id: 'hard', labelFr: 'Hard', labelEn: 'Hard' },
  ];
  const curves: Array<{ id: SoftClipCurve; labelFr: string; labelEn: string }> = [
    { id: 'soft', labelFr: 'Doux', labelEn: 'Soft' },
    { id: 'warm', labelFr: 'Chaud', labelEn: 'Warm' },
    { id: 'tight', labelFr: 'Serré', labelEn: 'Tight' },
  ];
  const osFactors: Array<1 | 2 | 4> = [1, 2, 4];
  const activeMode: 'soft' | 'hard' = settings.mode === 'hard' ? 'hard' : 'soft';
  const activeOs: 1 | 2 | 4 = settings.oversample ? (settings.oversamplingFactor === 4 ? 4 : 2) : 1;

  const latencySamples = getSoftClipLatencySamples(settings);

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-studio-fx zonyx-softclip-panel"
        exactMin
        minWidth={840}
        minHeight={455}
        role="dialog"
        aria-modal="false"
        aria-labelledby="softclip-modal-title"
      >
        <header>
          <h2 id="softclip-modal-title">{label}</h2>
          <button type="button" aria-label={T('Fermer', 'Close')} onClick={p.onClose}>
            ×
          </button>
        </header>

        <main>
          {error && (
            <p className="zonyx-error" role="alert">
              {error}
            </p>
          )}

          {/* Bandeau supérieur unique : Preset + Sélecteur courbe 3 modes + 2x OS | HUD compact */}
          <div className="atz-studio-topbar">
            <div className="atz-studio-topbar-left">
              <select
                className="atz-studio-select"
                aria-label={T('Préréglage', 'Preset')}
                value={activePreset}
                onChange={(e) => {
                  const found = SOFTCLIP_PRESETS.find((pr) => pr.id === e.target.value);
                  if (found) updateSettings(found.settings, found.id);
                }}
              >
                <option value="custom">{T('Préréglages…', 'Presets…')}</option>
                {SOFTCLIP_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {tx(preset.labelFr, preset.labelEn, lang)}
                  </option>
                ))}
              </select>

              <div className="atz-studio-seg" role="group" aria-label={T('Mode de clipping', 'Clipping mode')}>
                {modes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={activeMode === m.id ? 'is-on' : undefined}
                    aria-pressed={activeMode === m.id}
                    title={
                      m.id === 'hard'
                        ? T('Hard Clip : coupe franche des crêtes instantanées (batteries, loudness maximal)', 'Hard Clip: crisp instantaneous peak shaving (drums, maximum loudness)')
                        : T('Soft Clip : arrondi harmonique doux (chaleur bande/tube, différent d’un compresseur)', 'Soft Clip: smooth harmonic rounding (tape/tube warmth, unlike a compressor)')
                    }
                    onClick={() => updateSettings({ mode: m.id })}
                  >
                    {tx(m.labelFr, m.labelEn, lang)}
                  </button>
                ))}
              </div>

              {activeMode === 'soft' && (
                <div className="atz-studio-seg" role="group" aria-label={T('Courbe Soft Clip', 'Soft Clip curve')}>
                  {curves.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={settings.curve === c.id ? 'is-on' : undefined}
                      aria-pressed={settings.curve === c.id}
                      onClick={() => updateSettings({ curve: c.id })}
                    >
                      {tx(c.labelFr, c.labelEn, lang)}
                    </button>
                  ))}
                </div>
              )}

              <div
                className="atz-studio-seg"
                role="group"
                aria-label={T('Suréchantillonnage anti-aliasing', 'Anti-aliasing oversampling')}
                title={T('Suréchantillonnage 2x/4x anti-aliasing (latence : 12 échantillons)', '2x/4x anti-aliasing oversampling (latency: 12 samples)')}
              >
                {osFactors.map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    className={activeOs === factor ? 'is-on' : undefined}
                    aria-pressed={activeOs === factor}
                    onClick={() => updateSettings({ oversample: factor > 1, oversamplingFactor: factor })}
                  >
                    {factor}x
                  </button>
                ))}
              </div>
            </div>

            <div className="atz-studio-topbar-right atz-studio-hud">
              <div className="atz-studio-badge">
                <span className="k">IN</span>
                <span className="v" ref={hudInRef}>-∞</span>
              </div>
              <div className="atz-studio-badge is-green">
                <span className="k">OUT</span>
                <span className="v" ref={hudOutRef}>-∞</span>
              </div>
              <div className="atz-studio-badge is-violet">
                <span className="k">CLIP</span>
                <span className="v" ref={hudGrRef}>0.0 dB</span>
              </div>
              <div className="atz-studio-badge">
                <span className="k">LAT</span>
                <span className="v">{latencySamples} {T('éch.', 'smp')}</span>
              </div>
            </div>
          </div>

          {/* Zone centrale : Courbe bipolaire + Rail de vumètres IN / OUT / CLIP */}
          <div className="atz-studio-visual-row">
            <div className="atz-studio-canvas-box">
              <canvas
                ref={canvasRef}
                aria-label={T('Courbe de transfert Z-Clipper', 'Z-Clipper transfer curve')}
              />
            </div>

            <div className="atz-studio-meter-rail" aria-hidden="true">
              <div className="atz-studio-vmeter">
                <span className="lbl">IN</span>
                <div className="track"><div ref={mInBarRef} className="fill-up" /></div>
                <span ref={mInValRef} className="val">-∞</span>
              </div>
              <div className="atz-studio-vmeter">
                <span className="lbl">OUT</span>
                <div className="track"><div ref={mOutBarRef} className="fill-up" /></div>
                <span ref={mOutValRef} className="val">-∞</span>
              </div>
              <div className="atz-studio-vmeter is-gr">
                <span className="lbl">CLIP</span>
                <div className="track"><div ref={mGrBarRef} className="fill-down" /></div>
                <span ref={mGrValRef} className="val">0.0</span>
              </div>
            </div>
          </div>

          <p className="zonyx-clip-hint">
            {activeMode === 'hard'
              ? T(
                  'Hard Clip : écrêtage instantané des crêtes (sans enveloppe Attack/Release, idéal sur percussions).',
                  'Hard Clip: instantaneous peak shaving (no Attack/Release envelope, ideal on drums).'
                )
              : T(
                  'Soft Clip : saturation progressive arrondissant les pointes avant le plafond (sans pompage de compresseur).',
                  'Soft Clip: smooth progressive saturation rounding peaks before the ceiling (no compressor pumping).'
                )}
          </p>

          {/* Deck horizontal unique, 2 groupes fonctionnels */}
          <div className="atz-studio-deck">
            <div className="atz-studio-group">
              <span className="atz-studio-group-title">{T('Saturation', 'Saturation')}</span>
              <div className="atz-studio-knobs-row">
                <EffectParameter
                  compact
                  label="Drive"
                  value={settings.driveDb}
                  initial={0}
                  unit="dB"
                  spec={{ min: 0, max: 24, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(driveDb) => updateSettings({ driveDb })}
                />
                <EffectParameter
                  compact
                  label={T('Seuil', 'Threshold')}
                  value={settings.thresholdDb}
                  initial={0}
                  unit="dB"
                  spec={{ min: -18, max: 0, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(thresholdDb) => updateSettings({ thresholdDb })}
                />
              </div>
            </div>

            <div className="atz-studio-group">
              <span className="atz-studio-group-title">{T('Sortie & Mix', 'Output & Mix')}</span>
              <div className="atz-studio-knobs-row">
                <EffectParameter
                  compact
                  label={T('Sortie', 'Output')}
                  value={settings.outputGainDb}
                  initial={0}
                  unit="dB"
                  spec={{ min: -12, max: 12, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(outputGainDb) => updateSettings({ outputGainDb })}
                />
                <EffectParameter
                  compact
                  label="Mix"
                  value={settings.mix}
                  initial={100}
                  unit="%"
                  spec={{ min: 0, max: 100, step: 1, fine: 0.5, digits: 0 }}
                  disabled={Boolean(p.rackManaged)}
                  disabledNote={
                    p.rackManaged
                      ? T('Contrôlé par Mix du slot', 'Controlled by Slot Mix')
                      : undefined
                  }
                  onChange={(mix) => {
                    if (p.rackManaged) return;
                    updateSettings({ mix });
                  }}
                />
              </div>
            </div>
          </div>
        </main>

        <footer>
          <button type="button" onClick={reset} disabled={applying}>
            {T('Réinitialiser', 'Reset')}
          </button>
          <button type="button" onClick={p.onClose} disabled={applying}>
            {T('Annuler', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={apply}
            disabled={!n || applying || (!touched && isSoftClipNeutral(settings) && !p.rackManaged)}
          >
            {applying ? T('Traitement...', 'Processing...') : T('Appliquer', 'Apply')}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
