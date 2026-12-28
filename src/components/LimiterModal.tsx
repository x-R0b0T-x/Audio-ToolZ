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
  DEFAULT_LIMITER_SETTINGS,
  getLimiterLatencySamples,
  LIMITER_CEILING_RANGE,
  LIMITER_LOOKAHEAD_RANGE,
  LIMITER_RELEASE_RANGE,
  NEUTRAL_LIMITER_SETTINGS,
  processLimiter,
  sanitizeLimiterSettings,
  TP_SAFETY_MARGIN_DB,
  type LimiterSettings,
} from '../audio/limiterDsp';
import {
  LIMITER_WORKLET_CODE,
  LIMITER_WORKLET_NAME,
  type LimiterWorkletPacket,
} from '../audio/limiterWorklet';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { getThemePalette } from '../utils/themePalette';
import { useEffectPower } from '../utils/effectPower';
import { createTx, tx } from '../i18n/uiStrings';
import { useI18n } from '../i18n';
import './effectStudioStandard.css';
import './limiterModal.css';

interface Props {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
}

interface LimiterPreset {
  id: string;
  labelFr: string;
  labelEn: string;
  settings: LimiterSettings;
}

const LIMITER_PRESETS: LimiterPreset[] = [
  {
    id: 'transparent',
    labelFr: 'Transparent (-0.3 dBTP)',
    labelEn: 'Transparent (-0.3 dBTP)',
    settings: { inputGainDb: 2.0, ceilingDb: -0.3, lookaheadMs: 5.0, releaseMs: 140, autoRelease: true, truePeak: true },
  },
  {
    id: 'streaming',
    labelFr: 'Streaming (-1.0 dBTP)',
    labelEn: 'Streaming (-1.0 dBTP)',
    settings: { inputGainDb: 3.0, ceilingDb: -1.0, lookaheadMs: 5.0, releaseMs: 120, autoRelease: true, truePeak: true },
  },
  {
    id: 'club',
    labelFr: 'Club Punch (-0.2 dBTP)',
    labelEn: 'Club Punch (-0.2 dBTP)',
    settings: { inputGainDb: 5.0, ceilingDb: -0.2, lookaheadMs: 3.5, releaseMs: 75, autoRelease: true, truePeak: true },
  },
  {
    id: 'broadcast',
    labelFr: 'Broadcast (-2.0 dBTP)',
    labelEn: 'Broadcast (-2.0 dBTP)',
    settings: { inputGainDb: 2.5, ceilingDb: -2.0, lookaheadMs: 6.0, releaseMs: 180, autoRelease: true, truePeak: true },
  },
  {
    id: 'neutral',
    labelFr: 'Neutre (0.0 dBTP)',
    labelEn: 'Neutral (0.0 dBTP)',
    settings: { ...NEUTRAL_LIMITER_SETTINGS },
  },
];

const HISTORY_SIZE = 240;
const MIN_DB = -36;
const MAX_DB = 0;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function dbToPct(db: number): number {
  if (!Number.isFinite(db) || db <= -60) return 0;
  return clamp(((db + 60) / 60) * 100, 0, 100);
}

export function LimiterModal(p: Props) {
  const { lang } = useI18n();
  const T = createTx(lang);
  const power = useEffectPower();
  const doc = p.document;
  const label = 'Z-Limiter';

  const [settings, setSettings] = useState<LimiterSettings>(() =>
    sanitizeLimiterSettings(
      hydrateRackParams(
        { ...NEUTRAL_LIMITER_SETTINGS },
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
  const langRef = useRef(lang);
  langRef.current = lang;

  const workletRef = useRef<AudioWorkletNode | null>(null);
  const packetQueueRef = useRef<LimiterWorkletPacket[]>([]);
  const maxTpRef = useRef(-Infinity);
  const maxGrRef = useRef(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudInRef = useRef<HTMLElement | null>(null);
  const hudOutRef = useRef<HTMLElement | null>(null);
  const hudTpMaxRef = useRef<HTMLElement | null>(null);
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

  const updateSettings = (patch: Partial<LimiterSettings>, presetId = 'custom') => {
    setTouched(true);
    setActivePreset(presetId);
    setSettings((prev) => sanitizeLimiterSettings({ ...prev, ...patch }));
  };

  const resetPeaks = () => {
    maxTpRef.current = -Infinity;
    maxGrRef.current = 0;
    if (hudTpMaxRef.current) hudTpMaxRef.current.textContent = '-∞';
  };

  // Montage AudioWorklet (autonome) ou attachement télémétrie (rackManaged)
  useEffect(() => {
    let alive = true;
    const rack = callbacks.current.rackManaged;
    const pushPacket = (msg: LimiterWorkletPacket | null) => {
      if (!alive || !msg || typeof msg.inPeakDb !== 'number' || typeof msg.outPeakDb !== 'number') return;
      const q = packetQueueRef.current;
      q.push(msg);
      if (q.length > 64) q.splice(0, q.length - 64);
    };

    if (rack) {
      const detach = attachRackTelemetryListener(rack, (ev) => {
        pushPacket(ev.data as LimiterWorkletPacket | null);
      });
      return () => {
        alive = false;
        detach();
        packetQueueRef.current.length = 0;
      };
    }

    (async () => {
      try {
        const node = await audioEngine.createWorkletNode(LIMITER_WORKLET_NAME, LIMITER_WORKLET_CODE, {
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
        node.port.onmessage = (e: MessageEvent<LimiterWorkletPacket>) => {
          pushPacket(e.data);
        };
        node.port.postMessage({
          ...latestSettingsRef.current,
          bypass: !latestPowerRef.current,
          immediate: true,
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
      packetQueueRef.current.length = 0;
    };
  }, [doc.channels.length, p.rackManaged?.slotUid]);

  // Synchronisation temps réel des paramètres vers le Worklet ou le rack Z-Mastering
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

  // Graphe temporel défilant + rail vumètres (zéro allocation par frame)
  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: true });
    const inHist = new Float32Array(HISTORY_SIZE).fill(MIN_DB);
    const outHist = new Float32Array(HISTORY_SIZE).fill(MIN_DB);
    const grHist = new Float32Array(HISTORY_SIZE).fill(0);
    let head = 0;
    let lastInDb = -90;
    let lastOutDb = -90;
    let lastGrDb = 0;
    let lastHudAt = 0;

    const draw = (now: number, dtMs: number) => {
      const node = canvasRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const q = packetQueueRef.current;
      const playing = audioEngine.isPlaying;
      if (q.length > 0) {
        for (let i = 0; i < q.length; i++) {
          const pkt = q[i];
          inHist[head] = clamp(pkt.inPeakDb, MIN_DB, 6);
          outHist[head] = clamp(pkt.outPeakDb, MIN_DB, 6);
          grHist[head] = clamp(pkt.grDb, 0, 24);
          head = (head + 1) % HISTORY_SIZE;
          lastInDb = pkt.inPeakDb;
          lastOutDb = pkt.outPeakDb;
          lastGrDb = pkt.grDb;
          if (pkt.outPeakDb > maxTpRef.current) maxTpRef.current = pkt.outPeakDb;
          if (pkt.grDb > maxGrRef.current) maxGrRef.current = pkt.grDb;
        }
        q.length = 0;
      } else if (!playing) {
        const decay = Math.exp(-Math.max(1, dtMs) / 180);
        lastInDb = -90;
        lastOutDb = -90;
        lastGrDb *= decay;
      }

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
      const pal = getThemePalette();
      const padL = 34;
      const padR = 12;
      const padT = 14;
      const padB = 18;
      const plotW = Math.max(40, w - padL - padR);
      const plotH = Math.max(40, h - padT - padB);

      const dbToY = (db: number) =>
        padT + ((MAX_DB - clamp(db, MIN_DB, MAX_DB)) / (MAX_DB - MIN_DB)) * plotH;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = pal.scopeBgDark;
      ctx.fillRect(0, 0, w, h);

      ctx.lineWidth = 1;
      ctx.font = '600 10px ui-monospace,monospace';
      ctx.textAlign = 'right';
      for (const db of [0, -6, -12, -18, -24, -30, -36]) {
        const y = dbToY(db);
        ctx.strokeStyle = db === 0 ? pal.scopeGridMajor : pal.scopeGridMinor;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillStyle = pal.scopeAxisText;
        ctx.fillText(`${db}`, padL - 5, y + 3);
      }

      // Historique Entrée
      ctx.fillStyle = pal.id === 'default' ? 'rgba(179,77,255,0.16)' : `rgba(${pal.secondaryRgb},0.16)`;
      ctx.beginPath();
      ctx.moveTo(padL, padT + plotH);
      for (let i = 0; i < HISTORY_SIZE; i++) {
        const idx = (head + i) % HISTORY_SIZE;
        ctx.lineTo(padL + (i / (HISTORY_SIZE - 1)) * plotW, dbToY(inHist[idx]));
      }
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.closePath();
      ctx.fill();

      // Historique Sortie limitée
      ctx.fillStyle = pal.id === 'default' ? `rgba(${pal.primaryRgb},0.18)` : `rgba(${pal.primaryRgb},0.20)`;
      ctx.strokeStyle = pal.id === 'default' ? pal.primary : pal.scopePrimary;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padL, padT + plotH);
      for (let i = 0; i < HISTORY_SIZE; i++) {
        const idx = (head + i) % HISTORY_SIZE;
        ctx.lineTo(padL + (i / (HISTORY_SIZE - 1)) * plotW, dbToY(outHist[idx]));
      }
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Trace GR depuis le haut
      ctx.save();
      ctx.fillStyle = `rgba(${pal.secondaryRgb},0.22)`;
      ctx.strokeStyle = pal.id === 'default' ? pal.secondary : pal.scopeSecondary;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(padL, padT);
      for (let i = 0; i < HISTORY_SIZE; i++) {
        const idx = (head + i) % HISTORY_SIZE;
        ctx.lineTo(padL + (i / (HISTORY_SIZE - 1)) * plotW, dbToY(-grHist[idx]));
      }
      ctx.lineTo(padL + plotW, padT);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Ligne Plafond
      const ceilY = dbToY(s.ceilingDb);
      const ceilColor = pal.id === 'default' ? pal.primary : pal.scopePrimary;
      ctx.save();
      ctx.strokeStyle = ceilColor;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 4]);
      if (budget.allowShadowBlur && !pal.isLight) {
        ctx.shadowColor = `rgba(${pal.primaryRgb},0.45)`;
        ctx.shadowBlur = 5;
      }
      ctx.beginPath();
      ctx.moveTo(padL, ceilY);
      ctx.lineTo(padL + plotW, ceilY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = pal.id === 'default' ? pal.primary : pal.scopeTertiary;
      ctx.font = '700 10.5px ui-monospace,monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        `${tx('PLAFOND', 'CEILING', langRef.current)} ${s.ceilingDb.toFixed(2)} ${s.truePeak ? 'dBTP' : 'dBFS'}`,
        padL + plotW - 4,
        Math.max(padT + 11, ceilY - 5)
      );

      if (now - lastHudAt >= 50) {
        lastHudAt = now;
        const unit = s.truePeak ? 'dBTP' : 'dBFS';
        const fmtShort = (db: number) => (db <= -80 ? '-∞' : db.toFixed(1));
        if (hudInRef.current) hudInRef.current.textContent = lastInDb <= -80 ? `-∞` : `${lastInDb.toFixed(1)} ${unit}`;
        if (hudOutRef.current) hudOutRef.current.textContent = lastOutDb <= -80 ? `-∞` : `${lastOutDb.toFixed(1)} ${unit}`;
        if (hudTpMaxRef.current) {
          hudTpMaxRef.current.textContent =
            !Number.isFinite(maxTpRef.current) || maxTpRef.current <= -80 ? '-∞' : maxTpRef.current.toFixed(2);
        }
        if (hudGrRef.current) hudGrRef.current.textContent = lastGrDb < 0.05 ? '0.0 dB' : `-${lastGrDb.toFixed(1)} dB`;

        if (mInBarRef.current) mInBarRef.current.style.height = `${dbToPct(lastInDb)}%`;
        if (mOutBarRef.current) mOutBarRef.current.style.height = `${dbToPct(lastOutDb)}%`;
        if (mGrBarRef.current) mGrBarRef.current.style.height = `${clamp((lastGrDb / 24) * 100, 0, 100)}%`;
        if (mInValRef.current) mInValRef.current.textContent = fmtShort(lastInDb);
        if (mOutValRef.current) mOutValRef.current.textContent = fmtShort(lastOutDb);
        if (mGrValRef.current) mGrValRef.current.textContent = lastGrDb < 0.05 ? '0.0' : `-${lastGrDb.toFixed(1)}`;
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
      const res = processLimiter(source, doc.sampleRate, settings);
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
    updateSettings(NEUTRAL_LIMITER_SETTINGS, 'neutral');
    resetPeaks();
  };

  const latencySamples = getLimiterLatencySamples(doc.sampleRate, settings);
  const latencyMs = (latencySamples / Math.max(1, doc.sampleRate)) * 1000;
  const isNeutral = Math.abs(settings.inputGainDb) < 0.05 && settings.ceilingDb >= -0.01;

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-studio-fx zonyx-limiter-panel"
        exactMin
        minWidth={860}
        minHeight={455}
        role="dialog"
        aria-modal="false"
        aria-labelledby="limiter-modal-title"
      >
        <header>
          <h2 id="limiter-modal-title">{label}</h2>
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

          {/* Bandeau supérieur unique : Preset + Toggles LED à gauche | HUD compact à droite */}
          <div className="atz-studio-topbar">
            <div className="atz-studio-topbar-left">
              <select
                className="atz-studio-select"
                aria-label={T('Préréglage', 'Preset')}
                value={activePreset}
                onChange={(e) => {
                  const found = LIMITER_PRESETS.find((pr) => pr.id === e.target.value);
                  if (found) updateSettings(found.settings, found.id);
                }}
              >
                <option value="custom">{T('Préréglages…', 'Presets…')}</option>
                {LIMITER_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {tx(preset.labelFr, preset.labelEn, lang)}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className={`atz-studio-toggle${settings.truePeak ? ' is-on' : ''}`}
                aria-pressed={settings.truePeak}
                onClick={() => updateSettings({ truePeak: !settings.truePeak })}
                title={T(
                  `Détection et protection True Peak 4x (délai causal +5 éch., marge documentée ${TP_SAFETY_MARGIN_DB.toFixed(2)} dB)`,
                  `4x True Peak detection and limiting (+5 samples causal delay, ${TP_SAFETY_MARGIN_DB.toFixed(2)} dB documented margin)`
                )}
              >
                <span className="atz-studio-led" aria-hidden="true" />
                True Peak 4x
              </button>

              <button
                type="button"
                className={`atz-studio-toggle${settings.autoRelease ? ' is-on' : ''}`}
                aria-pressed={settings.autoRelease}
                onClick={() => updateSettings({ autoRelease: !settings.autoRelease })}
                title={T(
                  'Relâchement adaptatif au programme (rapide sur transitoires, doux sur passages soutenus)',
                  'Program-dependent adaptive release (fast on transients, smooth on sustained peaks)'
                )}
              >
                <span className="atz-studio-led" aria-hidden="true" />
                Auto-Release
              </button>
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
              <button
                type="button"
                className="atz-studio-badge"
                onClick={resetPeaks}
                title={T('Cliquer pour réinitialiser le pic maximal', 'Click to reset peak hold')}
              >
                <span className="k">{settings.truePeak ? 'TP MAX' : 'MAX'}</span>
                <span className="v" ref={hudTpMaxRef}>-∞</span>
              </button>
              <div className="atz-studio-badge is-violet">
                <span className="k">GR</span>
                <span className="v" ref={hudGrRef}>0.0 dB</span>
              </div>
              <div className="atz-studio-badge" title={`${latencySamples} ${T('échantillons', 'samples')}`}>
                <span className="k">LAT</span>
                <span className="v">{latencyMs.toFixed(1)} ms</span>
              </div>
            </div>
          </div>

          {/* Zone centrale : Graphe temporel + Rail de vumètres IN / OUT / GR */}
          <div className="atz-studio-visual-row">
            <div className="atz-studio-canvas-box">
              <canvas
                ref={canvasRef}
                aria-label={T('Graphe temporel Z-Limiter True Peak et réduction de gain', 'Z-Limiter True Peak and gain reduction timeline')}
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
                <span className="lbl">GR</span>
                <div className="track"><div ref={mGrBarRef} className="fill-down" /></div>
                <span ref={mGrValRef} className="val">0.0</span>
              </div>
            </div>
          </div>

          {/* Deck horizontal unique, 2 groupes fonctionnels */}
          <div className="atz-studio-deck">
            <div className="atz-studio-group">
              <span className="atz-studio-group-title">{T('Gain & Plafond', 'Gain & Ceiling')}</span>
              <div className="atz-studio-knobs-row">
                <EffectParameter
                  compact
                  label={T('Entrée', 'Input')}
                  value={settings.inputGainDb}
                  initial={0}
                  unit="dB"
                  spec={{ min: -24, max: 24, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(inputGainDb) => updateSettings({ inputGainDb })}
                />
                <EffectParameter
                  compact
                  label={settings.truePeak ? T('Plafond', 'Ceiling') : T('Plafond', 'Ceiling')}
                  value={settings.ceilingDb}
                  initial={-0.3}
                  unit={settings.truePeak ? 'dBTP' : 'dBFS'}
                  spec={{ min: LIMITER_CEILING_RANGE.min, max: LIMITER_CEILING_RANGE.max, step: 0.1, fine: 0.05, digits: 2 }}
                  onChange={(ceilingDb) => updateSettings({ ceilingDb })}
                />
              </div>
            </div>

            <div className="atz-studio-group">
              <span className="atz-studio-group-title">{T('Enveloppe & Lookahead', 'Envelope & Lookahead')}</span>
              <div className="atz-studio-knobs-row">
                <EffectParameter
                  compact
                  label="Lookahead"
                  value={settings.lookaheadMs}
                  initial={5}
                  unit="ms"
                  spec={{ min: LIMITER_LOOKAHEAD_RANGE.min, max: LIMITER_LOOKAHEAD_RANGE.max, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(lookaheadMs) => updateSettings({ lookaheadMs })}
                />
                <div className={settings.autoRelease ? 'zonyx-lim-param-dimmed' : undefined}>
                  <EffectParameter
                    compact
                    label={T('Relâchement', 'Release')}
                    value={settings.releaseMs}
                    initial={120}
                    unit="ms"
                    spec={{ min: LIMITER_RELEASE_RANGE.min, max: LIMITER_RELEASE_RANGE.max, step: 10, fine: 1, digits: 0 }}
                    onChange={(releaseMs) => updateSettings({ releaseMs, autoRelease: false })}
                  />
                </div>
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
            disabled={!n || applying || (!touched && isNeutral && !p.rackManaged)}
          >
            {applying ? T('Traitement...', 'Processing...') : T('Appliquer', 'Apply')}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
