import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createTx, tx } from '../i18n/uiStrings';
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
  CEILING_RANGE,
  dynamics,
  dynamicsDefault,
  type Dynamics,
} from '../audio/advancedDsp';
import {
  ADVANCED_WORKLET_CODE,
  ADVANCED_WORKLET_NAME,
  type DynamicsWorkletPacket,
} from '../audio/advancedWorklet';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import { EffectPanel } from './EffectPanel';
import { EffectParameter } from './EffectParameter';
import { CompressorTransferGraph } from './CompressorTransferGraph';
import { useEffectPower } from '../utils/effectPower';
import { useI18n } from '../i18n';
import './effectStudioStandard.css';
import './compressorModal.css';

interface Props {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
}

interface CompressorPreset {
  id: string;
  labelFr: string;
  labelEn: string;
  params: Omit<Dynamics, 'mode'>;
}

const NEUTRAL_COMP: Dynamics = {
  mode: 'compressor',
  input: 0,
  ceiling: 0,
  threshold: 0,
  ratio: 1,
  knee: 0,
  attack: 10,
  release: 120,
  makeup: 0,
};

const COMP_PRESETS: CompressorPreset[] = [
  {
    id: 'glue',
    labelFr: 'Bus Glue (2.2:1 · Soft)',
    labelEn: 'Bus Glue (2.2:1 · Soft)',
    params: { input: 0, threshold: -14, ratio: 2.2, knee: 10, attack: 22, release: 180, makeup: 2, ceiling: -0.3 },
  },
  {
    id: 'vocal',
    labelFr: 'Voix Douce (3.2:1)',
    labelEn: 'Vocal Smooth (3.2:1)',
    params: { input: 0, threshold: -18, ratio: 3.2, knee: 8, attack: 8, release: 110, makeup: 3, ceiling: -0.5 },
  },
  {
    id: 'drums',
    labelFr: 'Punch Batterie (4.5:1)',
    labelEn: 'Drum Punch (4.5:1)',
    params: { input: 0, threshold: -16, ratio: 4.5, knee: 3, attack: 18, release: 85, makeup: 3.5, ceiling: -0.2 },
  },
  {
    id: 'master',
    labelFr: 'Master Précis (1.8:1)',
    labelEn: 'Master Gentle (1.8:1)',
    params: { input: 0, threshold: -12, ratio: 1.8, knee: 12, attack: 30, release: 240, makeup: 1.5, ceiling: -0.3 },
  },
  {
    id: 'club',
    labelFr: 'Pompage Club (6.0:1)',
    labelEn: 'Club Pump (6.0:1)',
    params: { input: 1.5, threshold: -22, ratio: 6.0, knee: 4, attack: 4, release: 75, makeup: 5, ceiling: -0.2 },
  },
  {
    id: 'neutral',
    labelFr: 'Neutre (1:1)',
    labelEn: 'Neutral (1:1)',
    params: { input: 0, threshold: 0, ratio: 1, knee: 0, attack: 10, release: 120, makeup: 0, ceiling: 0 },
  },
];

function sanitizeCompressorParams(raw: Partial<Dynamics>): Dynamics {
  const base = NEUTRAL_COMP;
  return {
    mode: 'compressor',
    input: Number.isFinite(raw.input) ? Math.max(-24, Math.min(24, Number(raw.input))) : base.input,
    threshold: Number.isFinite(raw.threshold) ? Math.max(-60, Math.min(0, Number(raw.threshold))) : base.threshold,
    ratio: Number.isFinite(raw.ratio) ? Math.max(1, Math.min(20, Number(raw.ratio))) : base.ratio,
    knee: Number.isFinite(raw.knee) ? Math.max(0, Math.min(24, Number(raw.knee))) : base.knee,
    attack: Number.isFinite(raw.attack) ? Math.max(0, Math.min(100, Number(raw.attack))) : base.attack,
    release: Number.isFinite(raw.release) ? Math.max(10, Math.min(2000, Number(raw.release))) : base.release,
    makeup: Number.isFinite(raw.makeup) ? Math.max(-24, Math.min(24, Number(raw.makeup))) : base.makeup,
    ceiling: Number.isFinite(raw.ceiling)
      ? Math.max(CEILING_RANGE.min, Math.min(CEILING_RANGE.max, Number(raw.ceiling)))
      : base.ceiling,
  };
}

function toDb(peak: number): number {
  return peak > 1e-6 ? 20 * Math.log10(peak) : -120;
}

function dbToPct(db: number): number {
  if (!Number.isFinite(db) || db <= -60) return 0;
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
}

export function CompressorModal(p: Props) {
  const { lang } = useI18n();
  const T = createTx(lang);
  const power = useEffectPower();
  const doc = p.document;
  const label = tx("Z-Compresseur", "Z-Compressor", lang);

  const [params, setParams] = useState<Dynamics>(() => {
    const hydrated = hydrateRackParams(
      { ...NEUTRAL_COMP },
      p.rackManaged?.initialParams
    );
    return sanitizeCompressorParams(hydrated);
  });
  const [activePreset, setActivePreset] = useState<string>('custom');
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');

  const rackSyncReadyRef = useRef(false);
  const callbacks = useRef(p);
  callbacks.current = p;

  const latestParamsRef = useRef(params);
  latestParamsRef.current = params;
  const latestPowerRef = useRef(power.on);
  latestPowerRef.current = power.on;

  const workletRef = useRef<AudioWorkletNode | null>(null);
  const applyWorkerRef = useRef<Worker | null>(null);
  const latestPacketRef = useRef<DynamicsWorkletPacket | null>(null);
  const maxGrRef = useRef(0);

  const hudInRef = useRef<HTMLElement | null>(null);
  const hudOutRef = useRef<HTMLElement | null>(null);
  const hudGrRef = useRef<HTMLElement | null>(null);
  const hudGrMaxRef = useRef<HTMLElement | null>(null);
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

  const updateParams = (patch: Partial<Dynamics>, presetId = 'custom') => {
    setTouched(true);
    setActivePreset(presetId);
    setParams((prev) => sanitizeCompressorParams({ ...prev, ...patch, mode: 'compressor' }));
  };

  const resetMaxGr = () => {
    maxGrRef.current = 0;
    if (hudGrMaxRef.current) hudGrMaxRef.current.textContent = '0.0 dB';
  };

  // Montage AudioWorklet (autonome) ou écoute de télémétrie (rackManaged)
  useEffect(() => {
    let alive = true;
    const rack = callbacks.current.rackManaged;
    if (rack) {
      const detach = attachRackTelemetryListener(rack, (ev) => {
        if (!alive) return;
        const msg = ev.data as DynamicsWorkletPacket | null;
        if (msg && typeof msg.input === 'number' && typeof msg.output === 'number' && typeof msg.reduction === 'number') {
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
        const node = await audioEngine.createWorkletNode(ADVANCED_WORKLET_NAME, ADVANCED_WORKLET_CODE, {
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
        node.port.onmessage = (e: MessageEvent<DynamicsWorkletPacket>) => {
          if (!alive) return;
          const msg = e.data;
          if (msg && typeof msg.input === 'number' && typeof msg.output === 'number' && typeof msg.reduction === 'number') {
            latestPacketRef.current = msg;
          }
        };
        node.port.postMessage({
          kind: 'dynamics',
          params: latestParamsRef.current,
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
      if (applyWorkerRef.current) {
        applyWorkerRef.current.terminate();
        applyWorkerRef.current = null;
      }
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
      syncRackManagedSlot(rack, { ...params, mode: 'compressor' });
      return;
    }
    const node = workletRef.current;
    if (!node) return;
    try {
      node.port.postMessage({
        kind: 'dynamics',
        params: { ...params, mode: 'compressor' },
        bypass: !power.on,
      });
    } catch {
      /* closed */
    }
  }, [params, power.on]);

  // Mise à jour DOM directe du rail vumètre vertical + HUD topbar via visualQuality.ts (zéro re-render React)
  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: true });
    let smoothInDb = -90;
    let smoothOutDb = -90;
    let smoothGrDb = 0;

    const loop = createVisualLoop({
      targetFps: Math.min(30, budget.targetFps),
      onDraw: (_now, dtMs) => {
        const pkt = latestPacketRef.current;
        const playing = audioEngine.isPlaying;
        const decay = Math.exp(-Math.max(1, dtMs) / 140);
        if (playing && pkt) {
          const inDb = toDb(pkt.input);
          const outDb = toDb(pkt.output);
          const grDb = Math.max(0, pkt.reduction);
          smoothInDb = inDb > smoothInDb ? inDb : smoothInDb * decay + inDb * (1 - decay);
          smoothOutDb = outDb > smoothOutDb ? outDb : smoothOutDb * decay + outDb * (1 - decay);
          smoothGrDb = grDb > smoothGrDb ? grDb : smoothGrDb * decay + grDb * (1 - decay);
          if (grDb > maxGrRef.current) maxGrRef.current = grDb;
        } else {
          smoothInDb = -90;
          smoothOutDb = -90;
          smoothGrDb *= decay;
        }

        const fmt = (db: number) => (db <= -80 ? '-∞' : db.toFixed(1));
        if (hudInRef.current) hudInRef.current.textContent = smoothInDb <= -80 ? '-∞' : `${smoothInDb.toFixed(1)} dB`;
        if (hudOutRef.current) hudOutRef.current.textContent = smoothOutDb <= -80 ? '-∞' : `${smoothOutDb.toFixed(1)} dB`;
        if (hudGrRef.current) hudGrRef.current.textContent = smoothGrDb < 0.05 ? '0.0 dB' : `-${smoothGrDb.toFixed(1)} dB`;
        if (hudGrMaxRef.current) hudGrMaxRef.current.textContent = maxGrRef.current < 0.05 ? '0.0 dB' : `-${maxGrRef.current.toFixed(1)} dB`;

        if (mInBarRef.current) mInBarRef.current.style.height = `${dbToPct(smoothInDb)}%`;
        if (mOutBarRef.current) mOutBarRef.current.style.height = `${dbToPct(smoothOutDb)}%`;
        if (mGrBarRef.current) mGrBarRef.current.style.height = `${Math.max(0, Math.min(100, (smoothGrDb / 24) * 100))}%`;
        if (mInValRef.current) mInValRef.current.textContent = fmt(smoothInDb);
        if (mOutValRef.current) mOutValRef.current.textContent = fmt(smoothOutDb);
        if (mGrValRef.current) mGrValRef.current.textContent = smoothGrDb < 0.05 ? '0.0' : `-${smoothGrDb.toFixed(1)}`;
      },
    });
    loop.start();
    return () => loop.stop();
  }, []);

  const commitChannels = (rendered: Float32Array[]) => {
    if (!callbacks.current.rackManaged) {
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
    }
    const outCount = Math.max(doc.channels.length, rendered.length);
    const fullChannels = Array.from({ length: outCount }, (_, i) => {
      const full = new Float32Array(doc.channels[i] ?? doc.channels[0]);
      full.set(rendered[i] ?? rendered[0], range.start);
      return full;
    });
    callbacks.current.onApply(fullChannels, label);
  };

  const apply = () => {
    if (!n || applying) return;
    if (callbacks.current.rackManaged) {
      syncRackManagedSlot(callbacks.current.rackManaged, { ...params, mode: 'compressor' });
      callbacks.current.onClose();
      return;
    }
    setApplying(true);
    setError('');
    try {
      const worker = new Worker(new URL('../audio/advanced.worker.ts', import.meta.url), { type: 'module' });
      applyWorkerRef.current = worker;
      worker.onmessage = (ev: MessageEvent<{ channels?: Float32Array[]; error?: string }>) => {
        worker.terminate();
        applyWorkerRef.current = null;
        setApplying(false);
        if (ev.data.error) {
          setError(ev.data.error);
          return;
        }
        if (ev.data.channels) {
          commitChannels(ev.data.channels);
        }
      };
      worker.onerror = () => {
        worker.terminate();
        applyWorkerRef.current = null;
        try {
          const res = dynamics(source, doc.sampleRate, { ...params, mode: 'compressor' });
          setApplying(false);
          commitChannels(res.channels);
        } catch (err) {
          setApplying(false);
          setError(err instanceof Error ? err.message : 'Erreur DSP');
        }
      };
      worker.postMessage({
        id: 1,
        kind: 'dynamics',
        channels: source.map((ch) => ch.slice()),
        sampleRate: doc.sampleRate,
        params: { ...params, mode: 'compressor' },
      });
    } catch {
      try {
        const res = dynamics(source, doc.sampleRate, { ...params, mode: 'compressor' });
        setApplying(false);
        commitChannels(res.channels);
      } catch (err) {
        setApplying(false);
        setError(err instanceof Error ? err.message : 'Erreur DSP');
      }
    }
  };

  const reset = () => {
    updateParams(NEUTRAL_COMP, 'neutral');
    resetMaxGr();
  };

  const isNeutral =
    params.ratio <= 1.001 &&
    Math.abs(params.input) < 0.05 &&
    Math.abs(params.makeup) < 0.05 &&
    params.ceiling >= -0.01;

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-studio-fx zonyx-compressor-panel"
        exactMin
        minWidth={860}
        minHeight={465}
        role="dialog"
        aria-modal="false"
        aria-labelledby="comp-modal-title"
      >
        <header>
          <h2 id="comp-modal-title">{label}</h2>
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

          {/* Bandeau supérieur unique : Preset + Ratio/Knee à gauche | HUD dynamique à droite */}
          <div className="atz-studio-topbar">
            <div className="atz-studio-topbar-left">
              <select
                className="atz-studio-select"
                aria-label={T('Préréglage', 'Preset')}
                value={activePreset}
                onChange={(e) => {
                  const found = COMP_PRESETS.find((pr) => pr.id === e.target.value);
                  if (found) updateParams(found.params, found.id);
                }}
              >
                <option value="custom">{T('Préréglages…', 'Presets…')}</option>
                {COMP_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {tx(preset.labelFr, preset.labelEn, lang)}
                  </option>
                ))}
              </select>
              <div className="atz-studio-badge is-violet">
                <span className="k">RATIO</span>
                <span className="v">{params.ratio.toFixed(1)}:1</span>
              </div>
              <div className="atz-studio-badge">
                <span className="k">KNEE</span>
                <span className="v">{params.knee.toFixed(0)} dB</span>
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
                <span className="k">GR</span>
                <span className="v" ref={hudGrRef}>0.0 dB</span>
              </div>
              <button
                type="button"
                className="atz-studio-badge"
                onClick={resetMaxGr}
                title={T('Cliquer pour réinitialiser la GR maximale', 'Click to reset max GR')}
              >
                <span className="k">MAX</span>
                <span className="v" ref={hudGrMaxRef}>0.0 dB</span>
              </button>
            </div>
          </div>

          {/* Zone centrale : Courbe de transfert interactive + Rail de vumètres IN / OUT / GR */}
          <div className="atz-studio-visual-row">
            <div className="atz-studio-canvas-box zonyx-comp-transfer-host">
              <CompressorTransferGraph
                params={params}
                latestPacketRef={latestPacketRef}
                onParamsChange={(patch) => updateParams(patch)}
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

          {/* Deck horizontal UNIQUE : 8 potards regroupés en 3 familles fonctionnelles */}
          <div className="atz-studio-deck zonyx-comp-deck">
            <div className="atz-studio-group" style={{ flex: 1.5 }} title={T('Seuil : niveau de déclenchement · Ratio : intensité · Knee : progressivité du coude', 'Threshold: trigger level · Ratio: strength · Knee: corner smoothness')}>
              <span className="atz-studio-group-title">{T('Compression', 'Compression')}</span>
              <div className="atz-studio-knobs-row">
                <EffectParameter
                  compact
                  label={T('Seuil', 'Threshold')}
                  value={params.threshold}
                  initial={-6}
                  unit="dB"
                  spec={{ min: -60, max: 0, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(threshold) => updateParams({ threshold })}
                />
                <EffectParameter
                  compact
                  label="Ratio"
                  value={params.ratio}
                  initial={4}
                  unit=":1"
                  spec={{ min: 1, max: 20, step: 0.2, fine: 0.05, digits: 2 }}
                  onChange={(ratio) => updateParams({ ratio })}
                />
                <EffectParameter
                  compact
                  label="Knee"
                  value={params.knee}
                  initial={6}
                  unit="dB"
                  spec={{ min: 0, max: 24, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(knee) => updateParams({ knee })}
                />
              </div>
            </div>

            <div className="atz-studio-group" style={{ flex: 1 }} title={T('Attaque : vitesse de réaction · Relâchement : retour vers 0 dB GR', 'Attack: reaction speed · Release: recovery back to 0 dB GR')}>
              <span className="atz-studio-group-title">{T('Enveloppe', 'Envelope')}</span>
              <div className="atz-studio-knobs-row">
                <EffectParameter
                  compact
                  label={T('Attaque', 'Attack')}
                  value={params.attack}
                  initial={10}
                  unit="ms"
                  spec={{ min: 0, max: 100, step: 1, fine: 0.1, digits: 1 }}
                  onChange={(attack) => updateParams({ attack })}
                />
                <EffectParameter
                  compact
                  label={T('Relâch.', 'Release')}
                  value={params.release}
                  initial={120}
                  unit="ms"
                  spec={{ min: 10, max: 2000, step: 10, fine: 1, digits: 0 }}
                  onChange={(release) => updateParams({ release })}
                />
              </div>
            </div>

            <div className="atz-studio-group" style={{ flex: 1.5 }} title={T('Entrée : niveau avant compression · Makeup : compensation · Plafond : limite de sortie', 'Input: pre-compression level · Makeup: gain recovery · Ceiling: output limit')}>
              <span className="atz-studio-group-title">{T('Niveaux', 'Levels')}</span>
              <div className="atz-studio-knobs-row">
                <EffectParameter
                  compact
                  label={T('Entrée', 'Input')}
                  value={params.input}
                  initial={0}
                  unit="dB"
                  spec={{ min: -18, max: 18, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(input) => updateParams({ input })}
                />
                <EffectParameter
                  compact
                  label="Makeup"
                  value={params.makeup}
                  initial={0}
                  unit="dB"
                  spec={{ min: -12, max: 24, step: 0.5, fine: 0.1, digits: 1 }}
                  onChange={(makeup) => updateParams({ makeup })}
                />
                <EffectParameter
                  compact
                  label={T('Plafond', 'Ceiling')}
                  value={params.ceiling}
                  initial={0}
                  unit="dB"
                  spec={{ min: CEILING_RANGE.min, max: CEILING_RANGE.max, step: 0.2, fine: 0.05, digits: 1 }}
                  onChange={(ceiling) => updateParams({ ceiling })}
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
          <button type="button" onClick={apply} disabled={!n || applying || (!touched && isNeutral && !p.rackManaged)}>
            {applying ? T('Traitement...', 'Processing...') : T('Appliquer', 'Apply')}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
