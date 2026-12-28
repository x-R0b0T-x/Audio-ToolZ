import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../audio/engine';
import {
  attachRackTelemetryListener,
  hydrateRackParams,
  syncRackManagedSlot,
  type RackManagedBinding,
} from '../audio/rackManagedBinding';
import {
  reverbSettings,
  type ReverbSettings,
  type ReverbSpace,
} from '../audio/reverb.mjs';
import { NEUTRAL_REVERB } from '../audio/reverbNeutral.mjs';
import {
  REVERB_WORKLET_CODE,
  REVERB_WORKLET_NAME,
  type ReverbWorkletPacket,
} from '../audio/reverbWorklet';
import { targetRange } from '../audio/effectsModel.mjs';
import { kickPulseAt } from '../utils/workspaceMath.mjs';
import { clampReverbLevels } from '../utils/effectReview.mjs';
import { BloomSceneRenderer, cssColorToRgb01 } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import { useEffectPower } from '../utils/effectPower';
import type { AudioDocument, AudioSelection } from '../audio/types';
import { EffectParameter } from './EffectParameter';
import { EffectPanel } from './EffectPanel';
import { PositionLabel } from './PositionLabel';
import { createTx, tx } from '../i18n/uiStrings';
import { getThemePalette } from '../utils/themePalette';
import { useI18n } from '../i18n';
import './effectStudioStandard.css';
import './reverbPanel.css';

type Props = {
  document: AudioDocument;
  onStopPreview: () => void;
  onClose: () => void;
  onApply: (c: Float32Array[], label: string, s?: AudioSelection) => void;
  rackManaged?: RackManagedBinding;
};

type Render = {
  id: number;
  channels: Float32Array[];
  meter: Float32Array;
  hop: number;
  peak: number;
  from?: number;
  to?: number;
  error?: string;
};

interface ReverbPreset {
  id: string;
  labelFr: string;
  labelEn: string;
  patch: Partial<ReverbSettings>;
}

const REVERB_PRESETS: ReverbPreset[] = [
  {
    id: 'room-studio',
    labelFr: 'Room Studio (Court)',
    labelEn: 'Studio Room (Tight)',
    patch: { space: 'room', size: 34, decay: 0.85, preDelay: 12, diffusion: 65, damping: 7500, lowCut: 140, modulation: 12, rate: 0.5, width: 105, direct: 100, reflections: 34, reverb: 24, ducking: 15, freeze: false },
  },
  {
    id: 'vocal-plate',
    labelFr: 'Vocal Plate (Brillant)',
    labelEn: 'Vocal Plate (Bright)',
    patch: { space: 'plate', size: 56, decay: 2.1, preDelay: 32, diffusion: 86, damping: 9500, lowCut: 240, modulation: 24, rate: 0.75, width: 125, direct: 100, reflections: 16, reverb: 34, ducking: 35, freeze: false },
  },
  {
    id: 'grand-hall',
    labelFr: 'Grand Hall (Ample)',
    labelEn: 'Grand Hall (Lush)',
    patch: { space: 'hall', size: 78, decay: 4.2, preDelay: 42, diffusion: 78, damping: 5600, lowCut: 160, modulation: 28, rate: 0.45, width: 140, direct: 100, reflections: 22, reverb: 38, ducking: 25, freeze: false },
  },
  {
    id: 'warm-chamber',
    labelFr: 'Chamber Chaleureuse',
    labelEn: 'Warm Chamber',
    patch: { space: 'chamber', size: 52, decay: 1.85, preDelay: 20, diffusion: 72, damping: 4600, lowCut: 180, modulation: 18, rate: 0.55, width: 112, direct: 100, reflections: 28, reverb: 30, ducking: 20, freeze: false },
  },
  {
    id: 'spring-vintage',
    labelFr: 'Spring Vintage (Ressort)',
    labelEn: 'Vintage Spring Tank',
    patch: { space: 'spring', engine: 'schroeder', size: 46, decay: 2.2, preDelay: 8, diffusion: 88, damping: 4200, lowCut: 220, modulation: 22, rate: 1.1, width: 118, direct: 100, reflections: 30, reverb: 34, ducking: 15, freeze: false },
  },
  {
    id: 'fdn-cathedral',
    labelFr: 'FDN 8×8 Cathédrale',
    labelEn: 'FDN 8×8 Cathedral',
    patch: { space: 'hall', engine: 'fdn', size: 84, decay: 5.5, preDelay: 38, diffusion: 86, damping: 5400, lowCut: 160, modulation: 26, rate: 0.4, width: 145, direct: 100, reflections: 22, reverb: 40, ducking: 25, freeze: false },
  },
  {
    id: 'ambient-freeze',
    labelFr: 'Nappe Ambient (Freeze)',
    labelEn: 'Ambient Pad (Freeze)',
    patch: { space: 'hall', engine: 'fdn', size: 88, decay: 8.5, preDelay: 25, diffusion: 92, damping: 6800, lowCut: 180, modulation: 40, rate: 0.35, width: 155, direct: 100, reflections: 20, reverb: 48, ducking: 40, freeze: true },
  },
  {
    id: 'neutral',
    labelFr: 'Neutre (Sec)',
    labelEn: 'Neutral (Dry)',
    patch: { ...NEUTRAL_REVERB, space: 'hall', freeze: false, ducking: 0, reflections: 0, reverb: 0 },
  },
];

const divisions = [['1/64', 0.0625], ['1/32', 0.125], ['1/16', 0.25], ['1/8', 0.5], ['1/4', 1]] as const;
const SPACES: Array<{ id: ReverbSpace; label: string }> = [
  { id: 'room', label: 'Room' },
  { id: 'hall', label: 'Hall' },
  { id: 'plate', label: 'Plate' },
  { id: 'chamber', label: 'Chamber' },
  { id: 'spring', label: 'Spring' },
];

const INITIAL_REVERB_UI: Required<ReverbSettings> = {
  ...NEUTRAL_REVERB,
  size: 0,
  decay: 0.1,
  preDelay: 0,
  diffusion: 0,
  damping: 200,
  lowCut: 20,
  modulation: 0,
  rate: 0.05,
  width: 100,
  direct: 100,
  reflections: 0,
  reverb: 0,
  space: 'hall',
  engine: 'schroeder',
  freeze: false,
  ducking: 0,
};

const RGB_GREEN = cssColorToRgb01('#39ff14');
const RGB_VIOLET = cssColorToRgb01('#b34dff');
const RGB_MINT = cssColorToRgb01('#baff9c');
const RGB_LIME = cssColorToRgb01('#b8ff57');

export function ReverbModal(p: Props) {
  const { lang } = useI18n();
  const T = createTx(lang);
  const langRef = useRef(lang);
  langRef.current = lang;
  const power = useEffectPower();
  const doc = p.document;
  const { start, end } = targetRange(doc.selection, doc.channels[0]?.length ?? 0);

  const [settings, setSettings] = useState<Required<ReverbSettings>>(() => {
    const base = { ...INITIAL_REVERB_UI };
    return reverbSettings(hydrateRackParams(base as unknown as Record<string, unknown>, p.rackManaged?.initialParams));
  });
  const [activePreset, setActivePreset] = useState<string>('custom');
  const [touched, setTouched] = useState(false);
  const [tempo, setTempo] = useState(false);
  const [division, setDivision] = useState(2);
  const bpm = doc.bpmInfo?.bpm ?? 0;
  const detected = Number.isFinite(bpm) && bpm > 0;
  const delay = detected ? (60000 / bpm) * divisions[division][1] : 0;
  const canTempo = detected && delay <= 2000;
  const enabled = tempo && canTempo;

  const [error, setError] = useState('');
  const [info, setInfo] = useState(T('Choisissez un réglage', 'Choose a setting'));
  const [applying, setApplying] = useState(false);
  const [gpuEnabled] = useGpuMode();
  const gpuActive = gpuEnabled && isWebGL2Available();
  const gpuRef = useRef(gpuActive);
  gpuRef.current = gpuActive;

  const rackSyncReadyRef = useRef(false);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const applyWorkerRef = useRef<Worker | null>(null);
  const liveTelemetryRef = useRef<ReverbWorkletPacket>({ wetRms: 0, duckGrDb: 0 });
  const hudDuckRef = useRef<HTMLSpanElement | null>(null);
  const view = useRef<SVGCircleElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const bloomCanvas = useRef<HTMLCanvasElement | null>(null);
  const bloomRenderer = useRef<BloomSceneRenderer | null>(null);
  const latest = useRef(p);
  latest.current = p;

  const effective = useMemo<Required<ReverbSettings>>(
    () =>
      reverbSettings({
        ...settings,
        ...clampReverbLevels(settings),
        preDelay: enabled ? delay : settings.preDelay,
      }),
    [settings, enabled, delay]
  );
  const effectiveRef = useRef(effective);
  effectiveRef.current = effective;
  const powerRef = useRef(power.on);
  powerRef.current = power.on;

  const visual = useRef({
    size: settings.size,
    decay: settings.decay,
    diffusion: settings.diffusion,
    reflections: settings.reflections,
    reverb: settings.reverb,
    modulation: settings.modulation,
    rate: settings.rate,
    freeze: settings.freeze,
    enabled,
    kicks: doc.bpmInfo?.kickSamples ?? [],
  });
  visual.current = {
    size: settings.size,
    decay: settings.decay,
    diffusion: settings.diffusion,
    reflections: settings.reflections,
    reverb: settings.reverb,
    modulation: settings.modulation,
    rate: settings.rate,
    freeze: settings.freeze,
    enabled,
    kicks: doc.bpmInfo?.kickSamples ?? [],
  };

  useEffect(() => {
    if (!canTempo) setTempo(false);
  }, [canTempo]);

  const update = (id: keyof ReverbSettings, value: number, label = String(id), unit = '%') => {
    const shownLabel = label === 'Stéréo' && langRef.current === 'en' ? 'Stereo' : label;
    setTouched(true);
    setActivePreset('custom');
    setInfo(
      `${shownLabel} : ${new Intl.NumberFormat(langRef.current === 'fr' ? 'fr-FR' : 'en-US', {
        maximumFractionDigits: 3,
      }).format(id === 'width' ? Math.abs(value - 100) : value)} ${unit}`
    );
    setSettings((s) => {
      const next = { ...s, [id]: value };
      if (id !== 'direct' && id !== 'reflections' && id !== 'reverb' && !s.reflections && !s.reverb) {
        next.reflections = 25;
        next.reverb = 30;
      }
      return reverbSettings(next);
    });
  };

  const applyPatch = (patch: Partial<ReverbSettings>, presetId = 'custom', statusLabel?: string) => {
    setTouched(true);
    setActivePreset(presetId);
    if (statusLabel) setInfo(statusLabel);
    setSettings((s) => {
      const next = { ...s, ...patch };
      if (patch.space && !s.reflections && !s.reverb && patch.reflections === undefined && patch.reverb === undefined) {
        next.reflections = 25;
        next.reverb = 30;
      }
      return reverbSettings(next);
    });
  };

  // Montage AudioWorklet temps réel (autonome) ou attachement télémétrie (rackManaged)
  useEffect(() => {
    let alive = true;
    const rack = latest.current.rackManaged;
    const handlePacket = (msg: ReverbWorkletPacket | null) => {
      if (!alive || !msg || typeof msg.wetRms !== 'number') return;
      liveTelemetryRef.current = msg;
      if (hudDuckRef.current) {
        hudDuckRef.current.textContent = msg.duckGrDb < 0.05 ? '0.0 dB' : `-${msg.duckGrDb.toFixed(1)} dB`;
      }
    };

    if (rack) {
      const detach = attachRackTelemetryListener(rack, (ev) => {
        handlePacket(ev.data as ReverbWorkletPacket | null);
      });
      return () => {
        alive = false;
        detach();
      };
    }

    (async () => {
      try {
        const node = await audioEngine.createWorkletNode(REVERB_WORKLET_NAME, REVERB_WORKLET_CODE, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [Math.max(1, doc.channels.length)],
        });
        if (!node) return;
        if (!alive) {
          try { node.port.postMessage({ dispose: true }); } catch { /* closed */ }
          return;
        }
        workletRef.current = node;
        node.port.onmessage = (e: MessageEvent<ReverbWorkletPacket>) => handlePacket(e.data);
        node.port.postMessage({
          ...effectiveRef.current,
          bypass: !powerRef.current,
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
      if (applyWorkerRef.current) {
        applyWorkerRef.current.terminate();
        applyWorkerRef.current = null;
      }
    };
  }, [doc.channels.length, p.rackManaged?.slotUid]);

  // Synchronisation temps réel vers Worklet ou MasteringRackController
  useEffect(() => {
    const rack = latest.current.rackManaged;
    if (rack) {
      if (!rackSyncReadyRef.current) {
        rackSyncReadyRef.current = true;
        return;
      }
      syncRackManagedSlot(rack, { ...effective });
      return;
    }
    const node = workletRef.current;
    if (!node) return;
    try {
      node.port.postMessage({
        ...effective,
        bypass: !power.on,
      });
    } catch {
      /* closed */
    }
  }, [effective, power.on]);

  // Initialisation WebGL2 Bloom pour la sphère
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

  // Animation de la sphère intégrée dans createVisualLoop (visualQuality.ts)
  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode(), { gpuCapable: gpuActive });
    let level = 0;
    const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

    const draw = (now: number, dtMs: number) => {
      const playing = audioEngine.isPlaying;
      const rms = playing ? liveTelemetryRef.current.wetRms : 0;
      const target = rms > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(rms) + 66) / 66)) : 0;
      const dt = Math.min(0.1, Math.max(0.001, dtMs / 1000));
      level += (target - level) * (1 - Math.exp(-dt / (target > level ? 0.02 : 0.18)));
      if (level < 0.002) level = 0;
      room.current?.style.setProperty('--wet', level.toFixed(3));

      const alt = document.documentElement.getAttribute('data-theme') === 'matrix' ? RGB_LIME : RGB_VIOLET;
      const v = visual.current;
      const absolute = audioEngine.getCurrentSample();
      const pulse = playing && v.enabled && !reduced.matches ? kickPulseAt(absolute, doc.sampleRate, v.kicks) : 0;
      const radius = (16 + v.size * 0.7) * (1 + 0.035 * pulse);
      view.current?.setAttribute('r', String(radius));

      const glr = gpuRef.current && budget.allowBloom ? bloomRenderer.current : null;
      const glNode = bloomCanvas.current;
      if (glr && glNode) {
        const rect = glNode.getBoundingClientRect();
        const dpr = Math.min(budget.dprCap, window.devicePixelRatio || 1);
        const gw = Math.max(1, Math.round(rect.width * dpr));
        const gh = Math.max(1, Math.round(rect.height * dpr));
        if (glNode.width !== gw || glNode.height !== gh) {
          glNode.width = gw;
          glNode.height = gh;
        }
        const cx = gw * 0.5;
        const cy = gh * 0.5;
        const scale = Math.min(gw, gh) / 200;
        const baseR = radius * scale;
        const t = now * 0.001;
        const wetGlow = Math.max(0.18, level * 1.25 + pulse * 0.4 + (v.freeze ? 0.35 : 0));
        glr.beginFrame(gw, gh);
        const waves = 3 + Math.round(v.diffusion / 34);
        const rateSpeed = v.freeze ? 0.12 : 0.35 + Math.min(1.5, v.rate * 0.35);
        for (let k = 0; k < waves; k++) {
          const phase = (t * rateSpeed + k / waves) % 1;
          const waveR = Math.max(6 * scale, baseR * (0.45 + 0.95 * phase));
          const fade = Math.pow(1 - phase, 1.35) * (0.26 + 0.5 * wetGlow);
          const col = k % 2 === 0 ? RGB_GREEN : alt;
          glr.addCircle(cx, cy, waveR, (1.6 + level * 1.6) * scale, col, fade, 56);
        }
        glr.addCircle(cx, cy, baseR, 3.0 * scale, RGB_GREEN, 0.92, 72);
        const reflDots = Math.max(4, Math.round((v.reflections + v.reverb) / 22));
        for (let i = 0; i < reflDots; i++) {
          const ang = t * (0.5 + 0.012 * v.modulation) + (i * Math.PI * 2) / reflDots;
          const dist = baseR * (0.68 + 0.36 * Math.sin(t * 1.7 + i * 1.9));
          const fx = cx + Math.cos(ang) * dist;
          const fy = cy + Math.sin(ang) * dist;
          glr.addFlare(fx, fy, (7 + 8 * wetGlow) * scale, i % 2 === 0 ? RGB_MINT : alt, 0.38 + 0.52 * wetGlow, 0.75, ang);
        }
        glr.addFlare(cx, cy, (16 + 14 * wetGlow) * scale, RGB_GREEN, 0.45 + 0.4 * wetGlow, 0.6, t * 0.5);
        glr.endFrame(1.65 + wetGlow * 0.75, 2);
      }
    };

    const loop = createVisualLoop({ targetFps: budget.targetFps, onDraw: draw });
    loop.start();
    return () => loop.stop();
  }, [doc.sampleRate, gpuActive]);

  const merge = (r: Render) =>
    start === 0 && r.channels.length === doc.channels.length && r.channels[0].length === doc.channels[0].length
      ? r.channels
      : doc.channels.map((ch, c) => {
          const out = new Float32Array(Math.max(ch.length, start + r.channels[c].length));
          out.set(ch);
          out.set(r.channels[c].subarray(0, end - start), start);
          for(let i=end-start;i<r.channels[c].length;i++) out[start + i] += r.channels[c][i];
          return out;
        });

  const cancel = () => {
    if (!latest.current.rackManaged) {
      audioEngine.setLiveInsert(null);
      latest.current.onStopPreview();
    }
    latest.current.onClose();
  };

  const startApply = () => {
    if (applying) return;
    if (latest.current.rackManaged) {
      syncRackManagedSlot(latest.current.rackManaged, { ...effectiveRef.current });
      latest.current.onClose();
      return;
    }
    if (!touched) return;
    setApplying(true);
    setError('');
    audioEngine.setLiveInsert(null);
    if (workletRef.current) {
      try { workletRef.current.port.postMessage({ dispose: true }); } catch { /* closed */ }
      workletRef.current.port.onmessage = null;
      workletRef.current = null;
    }
    try {
      const w = new Worker(new URL('../audio/reverb.worker.ts', import.meta.url), { type: 'module' });
      applyWorkerRef.current = w;
      const channels = doc.channels.map((c) => c.slice(start, end));
      w.postMessage({kind:'init',channels,sampleRate:doc.sampleRate},{transfer:channels.map((c)=>c.buffer as ArrayBuffer)});
      w.onmessage = (e: MessageEvent<Render>) => {
        w.terminate();
        applyWorkerRef.current = null;
        setApplying(false);
        const r = e.data;
        if (r.error) {
          setError(r.error);
          return;
        }
        latest.current.onApply(merge(r), langRef.current === 'fr' ? 'Z-Reverbe' : 'Z-Reverb', {
          ...latest.current.document.selection,
        });
      };
      w.onerror = () => {
        w.terminate();
        applyWorkerRef.current = null;
        setApplying(false);
        setError(T('Échec du traitement audio.', 'Audio processing failed.'));
      };
      const r={id:1,settings:effectiveRef.current,from:0,to:end-start};
      w.postMessage({kind:'render',...r});
    } catch (err) {
      setApplying(false);
      setError(String(err));
    }
  };

  const knob = (
    id: keyof ReverbSettings,
    label: string,
    min: number,
    max: number,
    unit: string,
    digits = 0,
    logarithmic = false
  ) => (
    <EffectParameter
      key={id}
      label={label}
      value={Number(settings[id])}
      initial={Number(INITIAL_REVERB_UI[id])}
      spec={{ min, max, step: (max - min) / 100, fine: (max - min) / 1000, digits, logarithmic }}
      unit={unit}
      onChange={(v) => update(id, v, label, unit)}
    />
  );

  const lv = [T('Direct', 'Direct'), T('Réflexions', 'Early reflections'), T('Réverbération', 'Reverb')];
  const ready = !applying && !error && (touched || Boolean(p.rackManaged));

  return (
    <div className="zonyx-advanced-backdrop">
      <EffectPanel
        className="zonyx-advanced zonyx-legacy zonyx-reverb"
        minWidth={780}
        minHeight={360}
        role="dialog"
        aria-modal="false"
        aria-labelledby="reverb-title"
      >
        <header>
          <h2 id="reverb-title">{T('Z-Reverbe', 'Z-Reverb')}</h2>
          <button type="button" aria-label={T('Fermer', 'Close')} onClick={cancel}>
            ×
          </button>
        </header>

        <main>
          {/* Bandeau compact studio : Préréglages + Room/Hall/Plate/Chamber + Freeze + Ducking HUD */}
          <div className="atz-studio-topbar zonyx-rv-topbar">
            <div className="atz-studio-topbar-left">
              <select
                className="atz-studio-select"
                aria-label={T('Préréglage', 'Preset')}
                value={activePreset}
                onChange={(e) => {
                  const found = REVERB_PRESETS.find((pr) => pr.id === e.target.value);
                  if (found) applyPatch(found.patch, found.id, tx(found.labelFr, found.labelEn, lang));
                }}
              >
                <option value="custom">{T('Préréglages…', 'Presets…')}</option>
                {REVERB_PRESETS.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {tx(pr.labelFr, pr.labelEn, lang)}
                  </option>
                ))}
              </select>

              <div className="atz-studio-seg" role="group" aria-label={T('Espace acoustique', 'Acoustic space')}>
                {SPACES.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    className={settings.space === sp.id ? 'is-on' : undefined}
                    aria-pressed={settings.space === sp.id}
                    onClick={() => applyPatch({ space: sp.id }, 'custom', `${T('Espace', 'Space')} : ${sp.label}`)}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>

              <div className="atz-studio-seg" role="group" aria-label={T('Moteur de réverbération', 'Reverb engine')}>
                <button
                  type="button"
                  className={settings.engine !== 'fdn' ? 'is-on' : undefined}
                  aria-pressed={settings.engine !== 'fdn'}
                  onClick={() => applyPatch({ engine: 'schroeder' }, 'custom', T('Moteur : Classique', 'Engine: Classic'))}
                >
                  {T('Classique', 'Classic')}
                </button>
                <button
                  type="button"
                  className={settings.engine === 'fdn' ? 'is-on' : undefined}
                  aria-pressed={settings.engine === 'fdn'}
                  onClick={() => applyPatch({ engine: 'fdn' }, 'custom', 'Moteur : FDN 8×8')}
                >
                  FDN 8×8
                </button>
              </div>

              <button
                type="button"
                className={`atz-studio-toggle${settings.freeze ? ' is-on' : ''}`}
                aria-pressed={settings.freeze}
                onClick={() =>
                  applyPatch(
                    { freeze: !settings.freeze },
                    'custom',
                    !settings.freeze ? T('Freeze activé (queue gelée)', 'Freeze enabled (tail held)') : T('Freeze désactivé', 'Freeze off')
                  )
                }
              >
                <span className="atz-studio-led" aria-hidden="true" />
                Freeze
              </button>
            </div>

            <div className="atz-studio-topbar-right atz-studio-hud">
              <div className="atz-studio-badge is-violet">
                <span className="k">DUCK</span>
                <span className="v" ref={hudDuckRef}>0.0 dB</span>
              </div>
            </div>
          </div>

          {/* Disposition 4 colonnes d'origine conservée intégralement */}
          <div className="zonyx-rv-rack">
            <div className="zonyx-rv-room" ref={room}>
              {gpuActive && <canvas ref={bloomCanvas} className="zonyx-rv-bloom" aria-hidden="true" />}
              <svg viewBox="0 0 200 200" role="img" aria-label={`${T('Taille de la pièce', 'Room size')} : ${Math.round(settings.size)} %`}>
                <circle ref={view} cx="100" cy="100" r={16+settings.size*.7} stroke={getThemePalette().primary} strokeWidth="3" fill="none" />
              </svg>
            </div>

            <div className="zonyx-rv-knobs">
              {enabled ? (
                <label className="zonyx-rv-division">
                  {T('Prédélai', 'Pre-delay')}
                  <select aria-label={T('Prédélai', 'Pre-delay')} value={division} onChange={(e) => setDivision(Number(e.target.value))}>
                    {divisions.map(([lbl, f], i) => (
                      <option key={lbl} value={i} disabled={(60000 / bpm) * f > 2000}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                knob('preDelay', T('Prédélai', 'Pre-delay'), 0, 250, 'ms')
              )}
              <button
                className="zonyx-rv-tempo"
                type="button"
                aria-pressed={enabled}
                disabled={!canTempo}
                title={
                  canTempo
                    ? `${T('BPM déjà détecté', 'BPM already detected')} : ${bpm.toFixed(1)}`
                    : T('Détectez d’abord le BPM et les kicks dans Audio ToolZ (Ctrl+B).', 'Detect the BPM and kicks in Audio ToolZ first (Ctrl+B).')
                }
                onClick={() => setTempo((v) => !v)}
              >
                Tempo
              </button>
              {knob('size', T('Taille', 'Size'), 0, 100, '%')}
              {knob('modulation', 'Modulation', 0, 100, '%')}
              {knob('diffusion', 'Diffusion', 0, 100, '%')}
              {knob('rate', T('Vitesse', 'Rate'), 0.05, 5, 'Hz', 2, true)}
            </div>

            <div className="zonyx-rv-colour">
              {knob('decay', T('Décroissance', 'Decay'), 0.1, 20, 's', 2, true)}
              {knob('damping', T('Amort. aigu', 'High damp.'), 200, 20000, 'Hz', 0, true)}
              {knob('lowCut', T('Coupe-bas', 'Low cut'), 20, 2000, 'Hz', 0, true)}
              {knob('ducking', 'Ducking', 0, 100, '%')}
            </div>

            <div className="zonyx-rv-levels">
              <div className="zonyx-rv-faders">
                {(['direct', 'reflections', 'reverb'] as const).map((id, i) => (
                  <label key={id}>
                    <div className="zonyx-rv-fader-track" style={{ '--zonyx-level': settings[id] / 100, '--mh-fill': `${Math.max(0, Math.min(100, settings[id]))}%` } as React.CSSProperties}>
                      <div className="zonyx-rv-ticks" aria-hidden="true">
                        {[100, 75, 50, 25, 0].map((v) => (
                          <span key={v}>{v}</span>
                        ))}
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={settings[id]}
                        aria-valuetext={`${settings[id]} %`}
                        aria-label={lv[i]}
                        aria-orientation="vertical"
                        onDoubleClick={() => update(id, NEUTRAL_REVERB[id], lv[i])}
                        onChange={(e) => update(id, Number(e.target.value), lv[i])}
                      />
                      <output className="zonyx-rv-exact" aria-hidden="true">
                        {settings[id]} %
                      </output>
                    </div>
                    <span>{[T('Direct', 'Direct'), T('Réflex.', 'Early'), T('Réverb.', 'Reverb')][i]}</span>
                  </label>
                ))}
              </div>

              <div className="zonyx-rv-stereo">
                <div className="zonyx-rv-stereo-top">
                  <PositionLabel fraction={(100 - settings.width / 2) / 100} position={0.5}>
                    {T('Panoramique', 'Panoramic')}
                  </PositionLabel>
                </div>
                <EffectParameter
                  label={T('Panoramique', 'Panoramic')}
                  displayValue={Math.abs(settings.width-100)}
                  onDisplayCommit={(v) => update('width', settings.width > 100 ? 100 + v : 100 - v, T('Panoramique', 'Panoramic'))}
                  value={100-settings.width/2}
                  initial={100-NEUTRAL_REVERB.width/2}
                  spec={{ min: 0, max: 100, step: 1, fine: 0.1, digits: 0 }}
                  unit="%"
                  onChange={(v) => update('width',200-v*2,'Panoramique')}
                />
                <div className="zonyx-rv-stereo-labels">
                  <PositionLabel fraction={(100 - settings.width / 2) / 100} position={0}>
                    {T('Stéréo', 'Stereo')}
                  </PositionLabel>
                  <PositionLabel fraction={(100 - settings.width / 2) / 100} position={1}>
                    Mono
                  </PositionLabel>
                </div>
              </div>
            </div>
          </div>

          {error && <p role="alert">{error}</p>}
          <div className="zonyx-rv-info">
            <output role="status">{info}</output>
            <span role="status">{applying ? T('Application…', 'Applying…') : ''}</span>
          </div>
        </main>

        <footer>
          <button type="button" onClick={cancel}>
            {T('Annuler', 'Cancel')}
          </button>
          <button type="button" disabled={!ready} onClick={startApply}>
            {T('Appliquer', 'Apply')}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
