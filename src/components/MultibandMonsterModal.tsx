import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  compileTransferCurve,
  createNeutralMultibandSettings,
  CURVE_MAX_DB,
  CURVE_MIN_DB,
  DEFAULT_CROSSOVERS_BY_BAND_COUNT,
  evalCompiledCurve,
  getMultibandMonsterLatencySamples,
  LINEAR_TRANSFER_CURVE,
  resizeMultibandBandCount,
  sanitizeCrossovers,
  sanitizeCurvePoints,
  sanitizeMultibandMonsterSettings,
  type MultibandBandCount,
  type MultibandBandMode,
  type MultibandCurvePoint,
  type MultibandMonsterSettings,
  type MultibandSaturationMode,
  type MultibandStageSettings,
  type MultibandTelemetry,
} from '../audio/multibandMonsterCore';
import { processMultibandMonster } from '../audio/multibandMonsterDsp';
import {
  FACTORY_MULTIBAND_PRESETS,
  MultibandPresetStore,
  type MultibandMonsterPreset,
  type MultibandPresetCategory,
} from '../audio/multibandMonsterPresets';
import {
  createMultibandMonsterWorkletNode,
  MULTIBAND_MONSTER_ADAPTER_SPEC,
  type MultibandWorkletTelemetryPacket,
} from '../audio/multibandMonsterWorklet';
import {
  createVisualLoop,
  readVisualQualityMode,
  resolveVisualQualityBudget,
} from '../utils/visualQuality';
import { useEffectPower } from '../utils/effectPower';
import { getThemePalette, useThemePalette, type ThemePalette } from '../utils/themePalette';
import { useControlActivity } from '../utils/useControlActivity';
import { KnobTicks } from './KnobTicks';
import { EffectStatus } from './EffectStatus';
import { EffectPower } from './EffectPower';
import { EffectHelp } from './EffectHelp';
import { createTx, tx } from '../i18n/uiStrings';
import { useI18n } from '../i18n';
import './knobStates.css';
import './effectPower.css';
import './multibandMonsterModal.css';

interface Props {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
}

type StageSelection = number | 'master';
type MonitorViewMode = 'monitor' | 'bands';
type UiBandMode = 'on' | 'comp-off' | 'muted' | 'off';

const HISTORY_LEN = 220;
const MIN_FREQ_HZ = 20;
const MAX_FREQ_HZ = 20000;
const LOG_MIN_FREQ = Math.log10(MIN_FREQ_HZ);
const LOG_MAX_FREQ = Math.log10(MAX_FREQ_HZ);

function getBandColorsForCount(pal: ThemePalette, count: MultibandBandCount): readonly string[] {
  if (count === 3) return pal.multiband3;
  if (count === 4) return pal.multiband4;
  return pal.multiband5;
}

const BAND_LABELS_EN: Record<MultibandBandCount, readonly string[]> = {
  3: ['LOW', 'MID', 'HIGH'],
  4: ['LOW', 'L-MID', 'H-MID', 'HIGH'],
  5: ['SUB', 'LOW', 'MID', 'H-MID', 'HIGH'],
};

const BAND_LABELS_FR: Record<MultibandBandCount, readonly string[]> = {
  3: ['GRAVES', 'MÉDIUMS', 'AIGUS'],
  4: ['GRAVES', 'B-MÉD', 'H-MÉD', 'AIGUS'],
  5: ['SUB', 'GRAVES', 'MÉDIUMS', 'H-MÉD', 'AIGUS'],
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function formatFreq(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz`;
  return `${Math.round(hz)} Hz`;
}

function formatDb(v: number, digits = 1): string {
  const s = v >= 0 ? `+${v.toFixed(digits)}` : v.toFixed(digits);
  return `${s} dB`;
}

function formatMs(v: number): string {
  if (v >= 100) return `${Math.round(v)} ms`;
  if (v >= 10) return `${v.toFixed(1)} ms`;
  return `${v.toFixed(2)} ms`;
}

function freqToNorm(hz: number): number {
  return clamp((Math.log10(clamp(hz, MIN_FREQ_HZ, MAX_FREQ_HZ)) - LOG_MIN_FREQ) / (LOG_MAX_FREQ - LOG_MIN_FREQ), 0, 1);
}

function normToFreq(norm: number): number {
  return Math.pow(10, LOG_MIN_FREQ + clamp(norm, 0, 1) * (LOG_MAX_FREQ - LOG_MIN_FREQ));
}

function getBandFreqRangeLabel(idx: number, crossovers: readonly number[]): string {
  const lo = idx === 0 ? MIN_FREQ_HZ : crossovers[idx - 1] ?? MIN_FREQ_HZ;
  const hi = idx >= crossovers.length ? MAX_FREQ_HZ : crossovers[idx] ?? MAX_FREQ_HZ;
  return `${formatFreq(lo)} – ${formatFreq(hi)}`;
}

function resolveUiMode(stage: MultibandStageSettings): UiBandMode {
  if (stage.bypass) return 'off';
  if (stage.mute || stage.mode === 'mute') return 'muted';
  if (stage.mode === 'comp-off') return 'comp-off';
  return 'on';
}

function applyUiMode(mode: UiBandMode): Partial<MultibandStageSettings> {
  switch (mode) {
    case 'on':
      return { mode: 'on', mute: false, bypass: false };
    case 'comp-off':
      return { mode: 'comp-off', mute: false, bypass: false };
    case 'muted':
      return { mode: 'mute', mute: true, bypass: false };
    case 'off':
      return { mode: 'on', mute: false, bypass: true };
  }
}

/* ============================================================================
 * POTENTIOMÈTRE ROTATIF AUDIO TOOLZ (.zonyx-knob + KnobTicks à halo vert néon)
 * ============================================================================ */

interface StudioKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  display: string;
  onChange: (v: number) => void;
  log?: boolean;
  compact?: boolean;
  disabled?: boolean;
  step?: number;
}

const StudioKnob: React.FC<StudioKnobProps> = ({
  label,
  value,
  min,
  max,
  defaultValue,
  display,
  onChange,
  log = false,
  compact = false,
  disabled = false,
  step,
}) => {
  const dragRef = useRef<{ x: number; y: number; frac: number } | null>(null);
  const activity = useControlActivity();

  const toFrac = (v: number): number => {
    const c = clamp(v, min, max);
    if (log && min > 0 && max > min) {
      return (Math.log10(c) - Math.log10(min)) / (Math.log10(max) - Math.log10(min));
    }
    return (c - min) / (max - min || 1);
  };

  const fromFrac = (f: number): number => {
    const cf = clamp(f, 0, 1);
    let raw: number;
    if (log && min > 0 && max > min) {
      raw = Math.pow(10, Math.log10(min) + cf * (Math.log10(max) - Math.log10(min)));
    } else {
      raw = min + cf * (max - min);
    }
    if (step && step > 0) {
      raw = Math.round(raw / step) * step;
    }
    return clamp(raw, min, max);
  };

  const frac = toFrac(value);
  const angle = -135 + frac * 270;
  const size = compact ? 44 : 50;

  return (
    <div
      className={`zonyx-knob zmb-knob-item${compact ? ' is-compact' : ''}${activity.active ? ' is-adjusting' : ''}`}
      style={{ opacity: disabled ? 0.42 : 1 }}
      onDoubleClick={() => {
        if (disabled) return;
        activity.pulse();
        onChange(defaultValue);
      }}
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(2))}
        aria-valuetext={display}
        aria-disabled={disabled}
        style={{ width: size, height: size, touchAction: 'none', cursor: disabled ? 'default' : 'ns-resize' }}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { x: e.clientX, y: e.clientY, frac };
          activity.begin();
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          const delta = (d.y - e.clientY) + (e.clientX - d.x) * 0.4;
          const sens = e.shiftKey ? 520 : 145;
          const nextFrac = clamp(d.frac + delta / sens, 0, 1);
          onChange(fromFrac(nextFrac));
        }}
        onPointerUp={() => {
          dragRef.current = null;
          activity.end();
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          activity.end();
        }}
        onLostPointerCapture={() => {
          dragRef.current = null;
          activity.end();
        }}
        onWheel={(e) => {
          if (disabled) return;
          e.preventDefault();
          activity.pulse();
          const dir = (e.deltaY || e.deltaX) < 0 ? 1 : -1;
          const inc = e.shiftKey ? 0.005 : 0.025;
          onChange(fromFrac(frac + dir * inc));
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (!['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          activity.pulse();
          if (e.key === 'Home') {
            onChange(min);
            return;
          }
          if (e.key === 'End') {
            onChange(max);
            return;
          }
          const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1;
          const inc = e.shiftKey ? 0.005 : 0.025;
          onChange(fromFrac(frac + dir * inc));
        }}
      >
        <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
          <KnobTicks fraction={frac} count={21} center={50} inner={38} outer={46} />
          <circle cx="50" cy="50" r="31" fill={getThemePalette().knobRim} stroke={getThemePalette().knobStroke} strokeWidth="2" />
          <circle cx="50" cy="50" r="26" fill={getThemePalette().knobBody} stroke={getThemePalette().knobStroke} strokeWidth="1.2" />
          <line
            x1="50"
            y1="29"
            x2="50"
            y2="21"
            stroke={getThemePalette().primary}
            strokeWidth="3.8"
            strokeLinecap="round"
            transform={`rotate(${angle} 50 50)`}
          />
        </svg>
      </div>
      <span className="zmb-knob-label">{label}</span>
      <output className="zmb-knob-val">{display}</output>
    </div>
  );
};

/* ============================================================================
 * COMPOSANT PRINCIPAL : Z-MULTIBAND MONSTER (PROPOSITION 3 VALIDÉE)
 * ============================================================================ */

export function MultibandMonsterModal(p: Props) {
  const { lang } = useI18n();
  const T = createTx(lang);
  const themePalette = useThemePalette();
  const power = useEffectPower();
  const doc = p.document;
  const embedded = Boolean(p.rackManaged);

  const presetStore = useMemo(() => new MultibandPresetStore(), []);
  const [presets, setPresets] = useState<MultibandMonsterPreset[]>(() => presetStore.listAll());

  const [settings, setSettings] = useState<MultibandMonsterSettings>(() =>
    sanitizeMultibandMonsterSettings(
      hydrateRackParams(
        createNeutralMultibandSettings(3) as unknown as Record<string, unknown>,
        p.rackManaged?.initialParams
      )
    )
  );
  const [selectedStage, setSelectedStage] = useState<StageSelection>(1);
  const [activePresetId, setActivePresetId] = useState<string>('custom');
  const [monitorMode, setMonitorMode] = useState<MonitorViewMode>('monitor');
  const [showLevel, setShowLevel] = useState(true);
  const [showGain, setShowGain] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [curveFreeze, setCurveFreeze] = useState(false);
  const [curveSnap, setCurveSnap] = useState(true);
  const [copiedCurve, setCopiedCurve] = useState<MultibandCurvePoint[] | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const [applying, setApplying] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Refs pour synchronisation temps réel & canvas 60 fps sans ré-rendus React
  const callbacksRef = useRef(p);
  callbacksRef.current = p;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const langRef = useRef(lang);
  langRef.current = lang;
  const powerOnRef = useRef(power.on);
  powerOnRef.current = power.on;
  const selectedStageRef = useRef(selectedStage);
  selectedStageRef.current = selectedStage;
  const monitorModeRef = useRef(monitorMode);
  monitorModeRef.current = monitorMode;
  const showLevelRef = useRef(showLevel);
  showLevelRef.current = showLevel;
  const showGainRef = useRef(showGain);
  showGainRef.current = showGain;
  const showAllRef = useRef(showAll);
  showAllRef.current = showAll;

  const rackSyncReadyRef = useRef(false);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const telemetryRef = useRef<MultibandTelemetry | null>(null);
  const historyLevelRef = useRef<Float32Array[]>(
    Array.from({ length: 6 }, () => new Float32Array(HISTORY_LEN).fill(-60))
  );
  const historyGrRef = useRef<Float32Array[]>(
    Array.from({ length: 6 }, () => new Float32Array(HISTORY_LEN).fill(0))
  );
  const historyHeadRef = useRef(0);

  const panelRef = useRef<HTMLElement | null>(null);
  const curveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const monitorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudInRef = useRef<HTMLElement | null>(null);
  const hudOutRef = useRef<HTMLElement | null>(null);
  const hudGrRef = useRef<HTMLElement | null>(null);
  const hudTpRef = useRef<HTMLElement | null>(null);
  const hudCeilRef = useRef<HTMLElement | null>(null);
  const hudTpGrRef = useRef<HTMLElement | null>(null);
  const tpHoldDbRef = useRef(-Infinity);
  const tpHoldUntilRef = useRef(0);
  const bandGrRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  // État d'interaction de la courbe de transfert et des barres verticales BANDS
  const curveDragRef = useRef<
    | { kind: 'point'; index: number }
    | { kind: 'tension'; index: number; startY: number; startTension: number }
    | null
  >(null);
  const hoverCurveRef = useRef<{ kind: 'point' | 'tension'; index: number } | null>(null);
  const xoverDragRef = useRef<{ index: number } | null>(null);
  const hoverXoverRef = useRef<number | null>(null);
  const [monitorCursor, setMonitorCursor] = useState<'default' | 'col-resize' | 'pointer'>('default');
  const [curveCursor, setCurveCursor] = useState<'default' | 'grab' | 'ns-resize'>('default');

  const range = useMemo(() => {
    const r = targetRange(doc.selection, doc.channels[0]?.length ?? 0);
    return { start: r.start, end: r.end };
  }, [doc]);
  const source = useMemo(
    () => doc.channels.map((ch) => ch.subarray(range.start, range.end)),
    [doc, range]
  );
  const sampleCount = source[0]?.length ?? 0;

  // Sécurise l'index de bande sélectionné lorsque bandCount change
  const safeSelectedStage: StageSelection =
    selectedStage === 'master'
      ? 'master'
      : selectedStage < settings.bandCount
        ? selectedStage
        : settings.bandCount - 1;

  const activeStage: MultibandStageSettings =
    safeSelectedStage === 'master'
      ? settings.master
      : settings.bands[safeSelectedStage] ?? settings.bands[0];

  const bandColors = getBandColorsForCount(themePalette, settings.bandCount);
  const bandLabels = BAND_LABELS_FR[settings.bandCount].map((fr, idx) =>
    tx(fr, BAND_LABELS_EN[settings.bandCount][idx] ?? fr, lang)
  );
  const activeColor =
    safeSelectedStage === 'master'
      ? themePalette.multibandMaster
      : bandColors[safeSelectedStage] ?? themePalette.primary;
  const activeStageLabel =
    safeSelectedStage === 'master'
      ? `MASTER · ${T('Post-somme TP 4x', 'Post-sum TP 4x')}`
      : `${bandLabels[safeSelectedStage]} · ${getBandFreqRangeLabel(safeSelectedStage, settings.crossoversHz)}`;

  const latencySamples = useMemo(
    () => getMultibandMonsterLatencySamples(doc.sampleRate, settings),
    [doc.sampleRate, settings]
  );

  // Mise à jour globale des paramètres
  const commitSettings = useCallback((updater: (prev: MultibandMonsterSettings) => MultibandMonsterSettings, presetId = 'custom') => {
    setTouched(true);
    setActivePresetId(presetId);
    setSettings((prev) => sanitizeMultibandMonsterSettings(updater(prev)));
  }, []);

  const updateActiveStage = useCallback(
    (patch: Partial<MultibandStageSettings>) => {
      commitSettings((prev) => {
        if (safeSelectedStage === 'master') {
          return { ...prev, master: { ...prev.master, ...patch } };
        }
        const bands = prev.bands.map((b, idx) => (idx === safeSelectedStage ? { ...b, ...patch } : b));
        return { ...prev, bands };
      });
    },
    [commitSettings, safeSelectedStage]
  );

  const handleBandCountChange = (nextCount: MultibandBandCount) => {
    if (nextCount === settings.bandCount) return;
    commitSettings((prev) => resizeMultibandBandCount(prev, nextCount));
    if (safeSelectedStage !== 'master' && safeSelectedStage >= nextCount) {
      setSelectedStage(nextCount - 1);
    }
  };

  // Montage AudioWorklet (autonome) ou télémétrie (rackManaged Z-Mastering)
  useEffect(() => {
    let alive = true;
    const rack = callbacksRef.current.rackManaged;

    const pushTelemetry = (pkt: MultibandWorkletTelemetryPacket | null) => {
      if (!alive || !pkt || pkt.type !== 'telemetry' || !pkt.telemetry) return;
      const tel = pkt.telemetry;
      telemetryRef.current = tel;
      const head = (historyHeadRef.current + 1) % HISTORY_LEN;
      historyHeadRef.current = head;
      for (let i = 0; i < 5; i++) {
        const b = tel.bands[i];
        historyLevelRef.current[i][head] = b ? clamp(b.inDb, -60, 12) : -60;
        historyGrRef.current[i][head] = b ? clamp(b.grDb, -24, 12) : 0;
      }
      historyLevelRef.current[5][head] = clamp(tel.master.inDb, -60, 12);
      historyGrRef.current[5][head] = clamp(tel.master.grDb + tel.masterTpGrDb, -24, 12);
    };

    if (rack) {
      const detach = attachRackTelemetryListener(rack, (ev) => {
        pushTelemetry(ev.data as MultibandWorkletTelemetryPacket | null);
      });
      return () => {
        alive = false;
        detach();
      };
    }

    (async () => {
      try {
        const ctx = audioEngine.getAudioContext();
        const node = await createMultibandMonsterWorkletNode(ctx, settingsRef.current, !powerOnRef.current, false);
        if (!alive) {
          try {
            node.port.postMessage({ dispose: true });
          } catch {
            /* closed */
          }
          return;
        }
        workletRef.current = node;
        node.port.onmessage = (ev: MessageEvent<MultibandWorkletTelemetryPacket>) => {
          pushTelemetry(ev.data);
        };
        const lat = getMultibandMonsterLatencySamples(ctx.sampleRate, settingsRef.current);
        audioEngine.setLiveInsertChain([node], { latencySamples: lat, bypassed: false, rampMs: 8 });
      } catch {
        /* fallback silencieux si AudioWorklet indisponible */
      }
    })();

    return () => {
      alive = false;
      audioEngine.clearLiveInsertChain(8);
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
  }, [p.rackManaged?.slotUid]);

  // Synchronisation temps réel vers le Worklet ou Z-Mastering
  useEffect(() => {
    const rack = callbacksRef.current.rackManaged;
    if (rack) {
      if (!rackSyncReadyRef.current) {
        rackSyncReadyRef.current = true;
        return;
      }
      syncRackManagedSlot(rack, { ...settings } as unknown as Record<string, unknown>);
      return;
    }
    const node = workletRef.current;
    if (!node) return;
    try {
      const msg = MULTIBAND_MONSTER_ADAPTER_SPEC.toWorkletMessage(
        settings as unknown as Record<string, unknown>,
        { bypass: !power.on }
      );
      node.port.postMessage(msg);
      const lat = getMultibandMonsterLatencySamples(audioEngine.getContextSampleRate(), settings);
      audioEngine.setLiveInsertLatencySamples(lat);
    } catch {
      /* closed */
    }
  }, [settings, power.on]);

  // Boucle de rendu haute fluidité (createVisualLoop respectant visualQuality.ts)
  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode());
    const loop = createVisualLoop({
      targetFps: budget.targetFps,
      onDraw: (nowMs, dtMs) => {
      const s = settingsRef.current;
      const sel = selectedStageRef.current === 'master'
        ? 'master'
        : Math.min(selectedStageRef.current, s.bandCount - 1);
      const stage = sel === 'master' ? s.master : s.bands[sel] ?? s.bands[0];
      const pal = getThemePalette();
      const colors = getBandColorsForCount(pal, s.bandCount);
      const labels = BAND_LABELS_FR[s.bandCount].map((fr, idx) => tx(fr, BAND_LABELS_EN[s.bandCount][idx] ?? fr, langRef.current));
      const activeCol = sel === 'master' ? pal.multibandMaster : colors[sel] ?? pal.primary;
      const tel = telemetryRef.current;

      // Mise à jour DOM directe des valeurs numériques (zéro re-render React)
      if (tel) {
        const stTel = sel === 'master' ? tel.master : tel.bands[sel];
        if (hudInRef.current && stTel) {
          hudInRef.current.textContent = stTel.inDb > -59.5 ? `${stTel.inDb.toFixed(1)} dB` : '-∞';
        }
        if (hudOutRef.current && stTel) {
          hudOutRef.current.textContent = stTel.outDb > -59.5 ? `${stTel.outDb.toFixed(1)} dB` : '-∞';
        }
        if (hudGrRef.current && stTel) {
          const totalGr = sel === 'master' ? stTel.grDb + tel.masterTpGrDb : stTel.grDb;
          hudGrRef.current.textContent = `${totalGr.toFixed(1)} dB`;
        }
        if (hudTpRef.current) {
          const measuredTp = Number.isFinite(tel.masterOutTruePeakDb) ? tel.masterOutTruePeakDb : -120;
          if (measuredTp >= tpHoldDbRef.current) {
            tpHoldDbRef.current = measuredTp;
            tpHoldUntilRef.current = nowMs + 2000;
          } else if (nowMs > tpHoldUntilRef.current && tpHoldDbRef.current > -120) {
            tpHoldDbRef.current = Math.max(measuredTp, tpHoldDbRef.current - (dtMs / 1000) * 12);
          }
          const shownTp = tpHoldDbRef.current;
          hudTpRef.current.textContent = shownTp > -90 ? `${shownTp.toFixed(1)} dBTP` : '-∞';
          hudTpRef.current.style.color =
            shownTp > 0.05 ? 'var(--red)' : shownTp > -1.0 ? 'var(--yellow)' : 'var(--accent-secondary)';
        }
        if (hudCeilRef.current) {
          hudCeilRef.current.textContent = s.truePeakProtection
            ? `${s.masterCeilingDb.toFixed(1)} dBTP`
            : 'OFF';
        }
        if (hudTpGrRef.current) {
          const tpGr = s.truePeakProtection && Number.isFinite(tel.masterTpGrDb) ? tel.masterTpGrDb : 0;
          hudTpGrRef.current.textContent = `${tpGr.toFixed(1)} dB`;
        }
        for (let i = 0; i < s.bandCount; i++) {
          const el = bandGrRefs.current[`b${i}`];
          if (el && tel.bands[i]) {
            el.textContent = `${tel.bands[i].grDb.toFixed(1)}`;
          }
        }
        const mEl = bandGrRefs.current.master;
        if (mEl) {
          mEl.textContent = `${(tel.master.grDb + tel.masterTpGrDb).toFixed(1)}`;
        }
      }

      // 1. Dessin de la Courbe de Transfert multipoints
      const cCurve = curveCanvasRef.current;
      if (cCurve) {
        const rect = cCurve.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const W = Math.max(1, Math.round(rect.width));
        const H = Math.max(1, Math.round(rect.height));
        if (cCurve.width !== Math.round(W * dpr) || cCurve.height !== Math.round(H * dpr)) {
          cCurve.width = Math.round(W * dpr);
          cCurve.height = Math.round(H * dpr);
        }
        const ctx = cCurve.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, W, H);

          const padL = 26;
          const padR = 14;
          const padT = 14;
          const padB = 22;
          const plotW = W - padL - padR;
          const plotH = H - padT - padB;
          const dbToX = (db: number) => padL + ((db - CURVE_MIN_DB) / (CURVE_MAX_DB - CURVE_MIN_DB)) * plotW;
          const dbToY = (db: number) => padT + (1 - (db - CURVE_MIN_DB) / (CURVE_MAX_DB - CURVE_MIN_DB)) * plotH;

          // Grille dB (-60, -48, -36, -24, -12, 0)
          const gridMarks = [-60, -48, -36, -24, -12, 0];
          ctx.font = '600 9px "Cascadia Mono", Consolas, monospace';
          gridMarks.forEach((db) => {
            const gx = dbToX(db);
            const gy = dbToY(db);
            ctx.strokeStyle = db === 0 ? pal.gridMajor : pal.gridMinor;
            ctx.lineWidth = db === 0 ? 1.2 : 1;
            ctx.beginPath();
            ctx.moveTo(gx, padT);
            ctx.lineTo(gx, padT + plotH);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(padL, gy);
            ctx.lineTo(padL + plotW, gy);
            ctx.stroke();

            ctx.fillStyle = pal.axisText;
            ctx.textAlign = 'right';
            ctx.fillText(String(db), padL - 4, gy + 3);
            ctx.textAlign = 'center';
            ctx.fillText(String(db), gx, padT + plotH + 13);
          });

          // Diagonale d'unité 1:1
          ctx.strokeStyle = pal.gridMajor;
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(dbToX(CURVE_MIN_DB), dbToY(CURVE_MIN_DB));
          ctx.lineTo(dbToX(CURVE_MAX_DB), dbToY(CURVE_MAX_DB));
          ctx.stroke();
          ctx.setLineDash([]);

          // Courbe compilée exacte du cœur DSP
          const compiled = compileTransferCurve(stage.curve);
          const samples = 140;

          // Zone de compression/expansion colorée
          ctx.fillStyle = `${activeCol}22`;
          ctx.beginPath();
          for (let i = 0; i <= samples; i++) {
            const inDb = CURVE_MIN_DB + (i / samples) * (CURVE_MAX_DB - CURVE_MIN_DB);
            const outDb = evalCompiledCurve(inDb, compiled);
            const x = dbToX(inDb);
            const y = dbToY(outDb);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.lineTo(dbToX(CURVE_MAX_DB), dbToY(CURVE_MAX_DB));
          ctx.lineTo(dbToX(CURVE_MIN_DB), dbToY(CURVE_MIN_DB));
          ctx.closePath();
          ctx.fill();

          // Tracé principal lumineux
          ctx.strokeStyle = activeCol;
          ctx.lineWidth = 2.4;
          ctx.shadowColor = activeCol;
          ctx.shadowBlur = 8;
          ctx.beginPath();
          for (let i = 0; i <= samples; i++) {
            const inDb = CURVE_MIN_DB + (i / samples) * (CURVE_MAX_DB - CURVE_MIN_DB);
            const outDb = evalCompiledCurve(inDb, compiled);
            const x = dbToX(inDb);
            const y = dbToY(outDb);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.shadowBlur = 0;

          // Point de niveau temps réel sur la courbe
          const stTel = tel ? (sel === 'master' ? tel.master : tel.bands[sel]) : null;
          if (stTel && stTel.inDb > CURVE_MIN_DB + 1) {
            const liveIn = clamp(stTel.inDb, CURVE_MIN_DB, CURVE_MAX_DB);
            const liveOut = evalCompiledCurve(liveIn, compiled);
            const lx = dbToX(liveIn);
            const ly = dbToY(liveOut);
            ctx.strokeStyle = pal.gridMajor;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(lx, padT + plotH);
            ctx.lineTo(lx, ly);
            ctx.stroke();
            ctx.fillStyle = pal.textPrimary;
            ctx.shadowColor = activeCol;
            ctx.shadowBlur = pal.isLight ? 4 : 9;
            ctx.beginPath();
            ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
          }

          // Points d'ancrage et poignées de tension (masqués si FRZ actif)
          if (!curveFreeze) {
            for (let i = 0; i < stage.curve.length; i++) {
              const pt = stage.curve[i];
              const px = dbToX(pt.x);
              const py = dbToY(pt.y);
              const isHov = hoverCurveRef.current?.kind === 'point' && hoverCurveRef.current.index === i;

              if (i < stage.curve.length - 1) {
                const next = stage.curve[i + 1];
                const midDb = (pt.x + next.x) * 0.5;
                const midOut = evalCompiledCurve(midDb, compiled);
                const mx = dbToX(midDb);
                const my = dbToY(midOut);
                const isHovT = hoverCurveRef.current?.kind === 'tension' && hoverCurveRef.current.index === i;
                ctx.fillStyle = isHovT ? pal.primary : pal.textSecondary;
                ctx.beginPath();
                ctx.arc(mx, my, isHovT ? 3.8 : 2.6, 0, Math.PI * 2);
                ctx.fill();
              }

              ctx.fillStyle = pal.scopeBgAlt;
              ctx.strokeStyle = isHov ? pal.textPrimary : activeCol;
              ctx.lineWidth = isHov ? 2.5 : 2;
              ctx.beginPath();
              ctx.arc(px, py, isHov ? 5.5 : 4.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
        }
      }

      // 2. Dessin du Moniteur défilant OU de la Vue BANDS interactive
      const cMon = monitorCanvasRef.current;
      if (cMon) {
        const rect = cMon.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const W = Math.max(1, Math.round(rect.width));
        const H = Math.max(1, Math.round(rect.height));
        if (cMon.width !== Math.round(W * dpr) || cMon.height !== Math.round(H * dpr)) {
          cMon.width = Math.round(W * dpr);
          cMon.height = Math.round(H * dpr);
        }
        const ctx = cMon.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, W, H);

          const padR = 34;
          const padT = 18;
          const padB = 22;
          const plotW = W - padR;
          const plotH = H - padT - padB;
          const dbToY = (db: number) => padT + ((12 - clamp(db, -30, 12)) / 42) * plotH;
          const zeroY = dbToY(0);

          // Lignes horizontales dB + échelle à droite
          const marks = [9, 6, 3, 0, -3, -6, -12, -18, -24];
          ctx.font = '600 9.5px "Cascadia Mono", Consolas, monospace';
          marks.forEach((db) => {
            const y = dbToY(db);
            ctx.strokeStyle = db === 0 ? pal.gridMajor : pal.gridMinor;
            ctx.lineWidth = db === 0 ? 1.2 : 1;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(plotW, y);
            ctx.stroke();
            ctx.fillStyle = db === 0 ? pal.textPrimary : pal.axisText;
            ctx.textAlign = 'right';
            ctx.fillText(db > 0 ? `+${db}` : String(db), W - 6, y + 3);
          });

          if (monitorModeRef.current === 'bands') {
            // VUE BANDS : zones colorées + barres GR pendantes + barres verticales de coupure glissables !
            const edges = [0, ...s.crossoversHz.map(freqToNorm), 1];
            for (let i = 0; i < s.bandCount; i++) {
              const x0 = edges[i] * plotW;
              const x1 = edges[i + 1] * plotW;
              const colW = Math.max(4, x1 - x0);
              const col = colors[i] ?? pal.primary;
              const isSel = sel === i;
              const bandStage = s.bands[i];
              const isMutedOrOff = bandStage.mute || bandStage.bypass || bandStage.mode === 'mute';

              ctx.fillStyle = `${col}${isSel ? '24' : '12'}`;
              ctx.fillRect(x0, padT, colW, plotH);

              // Barre de réduction de gain qui descend depuis 0 dB
              const bTel = tel?.bands[i];
              const grDb = bTel ? clamp(bTel.grDb, -24, 12) : 0;
              const grY = dbToY(grDb);
              const barPad = Math.min(14, colW * 0.15);
              if (Math.abs(grY - zeroY) > 0.8) {
                ctx.fillStyle = `${col}88`;
                ctx.fillRect(x0 + barPad, Math.min(zeroY, grY), Math.max(2, colW - barPad * 2), Math.abs(grY - zeroY));
                ctx.strokeStyle = col;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(x0 + barPad, grY);
                ctx.lineTo(x1 - barPad, grY);
                ctx.stroke();
              }

              // Nom de bande et GR au centre de la zone
              if (colW > 42) {
                ctx.fillStyle = isMutedOrOff ? pal.axisText : isSel ? pal.textPrimary : col;
                ctx.font = '800 11px "Segoe UI", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(labels[i], x0 + colW * 0.5, padT + 18);
                ctx.fillStyle = pal.textSecondary;
                ctx.font = '600 9.5px "Cascadia Mono", Consolas, monospace';
                ctx.fillText(`${grDb.toFixed(1)} dB`, x0 + colW * 0.5, padT + 33);
              }
            }

            // Barres verticales de coupure glissables (pastille Hz en bas à droite de la barre)
            s.crossoversHz.forEach((hz, idx) => {
              const x = freqToNorm(hz) * plotW;
              const isActive = xoverDragRef.current?.index === idx || hoverXoverRef.current === idx;

              ctx.strokeStyle = isActive ? pal.textPrimary : pal.textSecondary;
              ctx.lineWidth = isActive ? 2.4 : 1.6;
              if (isActive && !pal.isLight) {
                ctx.shadowColor = pal.textPrimary;
                ctx.shadowBlur = 7;
              }
              ctx.beginPath();
              ctx.moveTo(x, padT);
              ctx.lineTo(x, padT + plotH);
              ctx.stroke();
              ctx.shadowBlur = 0;

              // Poignée centrale de glissement
              const handleY = padT + plotH * 0.5;
              ctx.fillStyle = isActive ? pal.primary : pal.textPrimary;
              ctx.strokeStyle = pal.scopeBgAlt;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.roundRect(x - 5, handleY - 13, 10, 26, 4);
              ctx.fill();
              ctx.stroke();

              // Pastille de fréquence en bas à droite de la barre (jamais traversée par la ligne)
              const lbl = formatFreq(hz);
              ctx.font = '700 9.5px "Cascadia Mono", Consolas, monospace';
              const tw = ctx.measureText(lbl).width + 10;
              const bx = x + 6 + tw <= plotW - 4 ? x + 6 : Math.max(4, x - tw - 6);
              const by = padT + plotH - 22;
              ctx.fillStyle = pal.tooltipBg;
              ctx.strokeStyle = isActive ? pal.primary : pal.border;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.roundRect(bx, by, tw, 17, 4);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = pal.tooltipText;
              ctx.textAlign = 'center';
              ctx.fillText(lbl, bx + tw * 0.5, by + 12);
            });

            // Axe fréquentiel logarithmique (20 Hz -> 20 kHz)
            const freqTicks = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
            ctx.fillStyle = pal.axisText;
            ctx.font = '600 9px "Cascadia Mono", Consolas, monospace';
            ctx.textAlign = 'center';
            freqTicks.forEach((f) => {
              const fx = freqToNorm(f) * plotW;
              ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), clamp(fx, 12, plotW - 12), H - 6);
            });
            return;
          }

          // VUE MONITOR : historique défilant LEVEL + GAIN + ALL
          const head = historyHeadRef.current;
          const stageIdx = sel === 'master' ? 5 : sel;

          if (showLevelRef.current) {
            const buf = historyLevelRef.current[stageIdx];
            ctx.beginPath();
            ctx.moveTo(0, padT + plotH);
            for (let i = 0; i < HISTORY_LEN; i++) {
              const idx = (head + 1 + i) % HISTORY_LEN;
              const x = (i / (HISTORY_LEN - 1)) * plotW;
              const y = dbToY(clamp(buf[idx] * 0.55 + 2, -30, 12));
              ctx.lineTo(x, y);
            }
            ctx.lineTo(plotW, padT + plotH);
            ctx.closePath();
            const grad = ctx.createLinearGradient(0, zeroY, 0, padT + plotH);
            grad.addColorStop(0, `${activeCol}45`);
            grad.addColorStop(1, `${activeCol}08`);
            ctx.fillStyle = grad;
            ctx.fill();
          }

          if (showGainRef.current) {
            const indicesToDraw = showAllRef.current
              ? [...Array.from({ length: s.bandCount }, (_, i) => i), 5]
              : [stageIdx];

            indicesToDraw.forEach((idxStage) => {
              const buf = historyGrRef.current[idxStage];
              const col = idxStage === 5 ? pal.multibandMaster : colors[idxStage] ?? pal.primary;
              const isPrimary = idxStage === stageIdx;
              ctx.strokeStyle = col;
              ctx.lineWidth = isPrimary ? 2.2 : 1.35;
              if (isPrimary) {
                ctx.shadowColor = col;
                ctx.shadowBlur = 7;
              }
              ctx.beginPath();
              for (let i = 0; i < HISTORY_LEN; i++) {
                const idx = (head + 1 + i) % HISTORY_LEN;
                const x = (i / (HISTORY_LEN - 1)) * plotW;
                const y = dbToY(clamp(buf[idx], -24, 12));
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
              ctx.shadowBlur = 0;
            });
          }
        }
      }
      },
    });

    loop.start();
    return () => loop.stop();
  }, [curveFreeze]);

  /* ---------------- INTERACTIONS COURBE DE TRANSFERT ---------------- */

  const getCurveCoords = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 26;
    const padR = 14;
    const padT = 14;
    const padB = 22;
    const plotW = Math.max(1, rect.width - padL - padR);
    const plotH = Math.max(1, rect.height - padT - padB);
    const xPx = e.clientX - rect.left;
    const yPx = e.clientY - rect.top;
    const dbX = CURVE_MIN_DB + clamp((xPx - padL) / plotW, 0, 1) * (CURVE_MAX_DB - CURVE_MIN_DB);
    const dbY = CURVE_MIN_DB + (1 - clamp((yPx - padT) / plotH, 0, 1)) * (CURVE_MAX_DB - CURVE_MIN_DB);
    const dbToX = (db: number) => padL + ((db - CURVE_MIN_DB) / (CURVE_MAX_DB - CURVE_MIN_DB)) * plotW;
    const dbToY = (db: number) => padT + (1 - (db - CURVE_MIN_DB) / (CURVE_MAX_DB - CURVE_MIN_DB)) * plotH;
    return { xPx, yPx, dbX, dbY, dbToX, dbToY };
  };

  const hitTestCurve = (xPx: number, yPx: number, dbToX: (d: number) => number, dbToY: (d: number) => number) => {
    const pts = activeStage.curve;
    for (let i = 0; i < pts.length; i++) {
      const dx = xPx - dbToX(pts[i].x);
      const dy = yPx - dbToY(pts[i].y);
      if (dx * dx + dy * dy <= 100) return { kind: 'point' as const, index: i };
    }
    const compiled = compileTransferCurve(pts);
    for (let i = 0; i < pts.length - 1; i++) {
      const midDb = (pts[i].x + pts[i + 1].x) * 0.5;
      const midOut = evalCompiledCurve(midDb, compiled);
      const dx = xPx - dbToX(midDb);
      const dy = yPx - dbToY(midOut);
      if (dx * dx + dy * dy <= 81) return { kind: 'tension' as const, index: i };
    }
    return null;
  };

  const onCurvePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (curveFreeze) return;
    const { xPx, yPx, dbToX, dbToY } = getCurveCoords(e);
    const hit = hitTestCurve(xPx, yPx, dbToX, dbToY);
    if (e.button === 1 && hit?.kind === 'tension') {
      e.preventDefault();
      const next = activeStage.curve.map((pt, idx) => (idx === hit.index ? { ...pt, tension: 0 } : pt));
      updateActiveStage({ curve: sanitizeCurvePoints(next) });
      return;
    }
    if (e.button !== 0 || !hit) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit.kind === 'point') {
      curveDragRef.current = { kind: 'point', index: hit.index };
    } else {
      curveDragRef.current = {
        kind: 'tension',
        index: hit.index,
        startY: yPx,
        startTension: activeStage.curve[hit.index]?.tension ?? 0,
      };
    }
  };

  const onCurvePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (curveFreeze) return;
    const { xPx, yPx, dbX, dbY, dbToX, dbToY } = getCurveCoords(e);
    const drag = curveDragRef.current;
    if (!drag) {
      const hit = hitTestCurve(xPx, yPx, dbToX, dbToY);
      hoverCurveRef.current = hit;
      setCurveCursor(hit ? (hit.kind === 'tension' ? 'ns-resize' : 'grab') : 'default');
      return;
    }
    if (drag.kind === 'point') {
      const pts = activeStage.curve.map((pt) => ({ ...pt }));
      const idx = drag.index;
      const snap = (v: number) => (curveSnap && !e.shiftKey ? Math.round(v) : Math.round(v * 2) / 2);
      const nextY = clamp(snap(dbY), CURVE_MIN_DB, CURVE_MAX_DB);
      if (idx === 0) {
        pts[0].x = CURVE_MIN_DB;
        pts[0].y = nextY;
      } else if (idx === pts.length - 1) {
        pts[idx].x = CURVE_MAX_DB;
        pts[idx].y = nextY;
      } else {
        const minX = pts[idx - 1].x + 1;
        const maxX = pts[idx + 1].x - 1;
        pts[idx].x = clamp(snap(dbX), minX, maxX);
        pts[idx].y = nextY;
      }
      updateActiveStage({ curve: sanitizeCurvePoints(pts) });
    } else {
      const delta = (drag.startY - yPx) / 80;
      const nextT = clamp(drag.startTension + delta, -1, 1);
      const pts = activeStage.curve.map((pt, idx) => (idx === drag.index ? { ...pt, tension: nextT } : pt));
      updateActiveStage({ curve: sanitizeCurvePoints(pts) });
    }
  };

  const onCurvePointerUp = () => {
    curveDragRef.current = null;
  };

  const onCurveDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (curveFreeze) return;
    const { xPx, yPx, dbX, dbY, dbToX, dbToY } = getCurveCoords(e);
    const hit = hitTestCurve(xPx, yPx, dbToX, dbToY);
    if (hit?.kind === 'tension') {
      const next = activeStage.curve.map((pt, idx) => (idx === hit.index ? { ...pt, tension: 0 } : pt));
      updateActiveStage({ curve: sanitizeCurvePoints(next) });
      return;
    }
    if (hit) return;
    const nx = clamp(curveSnap ? Math.round(dbX) : dbX, CURVE_MIN_DB + 2, CURVE_MAX_DB - 2);
    const ny = clamp(curveSnap ? Math.round(dbY) : dbY, CURVE_MIN_DB, CURVE_MAX_DB);
    const next = [...activeStage.curve, { x: nx, y: ny, tension: 0 }].sort((a, b) => a.x - b.x);
    updateActiveStage({ curve: sanitizeCurvePoints(next) });
  };

  const onCurveContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (curveFreeze) return;
    const { xPx, yPx, dbX, dbY, dbToX, dbToY } = getCurveCoords(e);
    const hit = hitTestCurve(xPx, yPx, dbToX, dbToY);
    if (hit?.kind === 'point' && hit.index > 0 && hit.index < activeStage.curve.length - 1) {
      const next = activeStage.curve.filter((_, idx) => idx !== hit.index);
      updateActiveStage({ curve: sanitizeCurvePoints(next) });
    } else if (!hit) {
      const nx = clamp(curveSnap ? Math.round(dbX) : dbX, CURVE_MIN_DB + 2, CURVE_MAX_DB - 2);
      const ny = clamp(curveSnap ? Math.round(dbY) : dbY, CURVE_MIN_DB, CURVE_MAX_DB);
      const next = [...activeStage.curve, { x: nx, y: ny, tension: 0 }].sort((a, b) => a.x - b.x);
      updateActiveStage({ curve: sanitizeCurvePoints(next) });
    }
  };

  /* -------- INTERACTIONS VUE BANDS : BARRES VERTICALES GLISSABLES -------- */

  const hitTestXover = (e: React.PointerEvent<HTMLCanvasElement>): { xoverIdx: number | null; bandIdx: number; plotW: number; xPx: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    const plotW = Math.max(1, rect.width - 34);
    const xPx = clamp(e.clientX - rect.left, 0, plotW);
    let bestIdx: number | null = null;
    let bestDist = 11;
    settings.crossoversHz.forEach((hz, idx) => {
      const d = Math.abs(xPx - freqToNorm(hz) * plotW);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    const norm = xPx / plotW;
    const edges = [0, ...settings.crossoversHz.map(freqToNorm), 1];
    let bandIdx = settings.bandCount - 1;
    for (let i = 0; i < settings.bandCount; i++) {
      if (norm >= edges[i] && norm <= edges[i + 1]) {
        bandIdx = i;
        break;
      }
    }
    return { xoverIdx: bestIdx, bandIdx, plotW, xPx };
  };

  const onMonitorPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (monitorMode !== 'bands' || e.button !== 0) return;
    const { xoverIdx, bandIdx } = hitTestXover(e);
    if (xoverIdx !== null) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      xoverDragRef.current = { index: xoverIdx };
      setMonitorCursor('col-resize');
    } else {
      setSelectedStage(bandIdx);
    }
  };

  const onMonitorPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (monitorMode !== 'bands') {
      if (monitorCursor !== 'default') setMonitorCursor('default');
      return;
    }
    const { xoverIdx, plotW, xPx } = hitTestXover(e);
    const drag = xoverDragRef.current;
    if (!drag) {
      hoverXoverRef.current = xoverIdx;
      setMonitorCursor(xoverIdx !== null ? 'col-resize' : 'pointer');
      return;
    }
    const hz = normToFreq(xPx / plotW);
    commitSettings((prev) => {
      const next = [...prev.crossoversHz];
      const loBound = drag.index === 0 ? 30 : Math.max(30, next[drag.index - 1] * 1.15);
      const hiBound =
        drag.index === next.length - 1
          ? 16000
          : Math.min(16000, next[drag.index + 1] / 1.15);
      next[drag.index] = Math.round(clamp(hz, loBound, hiBound));
      return { ...prev, crossoversHz: sanitizeCrossovers(prev.bandCount, next) };
    });
  };

  const onMonitorPointerUp = () => {
    xoverDragRef.current = null;
  };

  /* ---------------- ACTIONS PRESETS / A-B / APPLY ---------------- */

  const handleSelectPreset = (id: string) => {
    if (id === 'custom') return;
    const found = presets.find((pr) => pr.id === id);
    if (!found) return;
    commitSettings(() => sanitizeMultibandMonsterSettings(found.settings), found.id);
    if (safeSelectedStage !== 'master' && safeSelectedStage >= found.settings.bandCount) {
      setSelectedStage(found.settings.bandCount - 1);
    }
  };

  const handleSaveUserPreset = () => {
    const rawName = window.prompt(
      T('Nom du preset personnel :', 'User preset name:'),
      T('Mon preset Multiband', 'My Multiband Preset')
    );
    if (rawName === null) return;
    const cleanName = rawName.trim();
    if (!cleanName) {
      setStatusMsg(T('Le nom du preset ne peut pas être vide.', 'Preset name cannot be empty.'));
      return;
    }
    const lower = cleanName.toLowerCase();
    if (presets.some((pr) => pr.nameFr.toLowerCase() === lower || pr.nameEn.toLowerCase() === lower)) {
      setStatusMsg(tx('Un preset nommé « {name} » existe déjà.', 'A preset named "{name}" already exists.', lang, { name: cleanName }));
      return;
    }
    const created = presetStore.createUserPreset(
      cleanName,
      settings,
      T('Preset personnel Z-Multiband Monster', 'Custom Z-Multiband Monster preset')
    );
    setPresets(presetStore.listAll());
    setActivePresetId(created.id);
    setStatusMsg(tx('Preset « {name} » sauvegardé.', 'Preset "{name}" saved.', lang, { name: created.nameFr }));
  };

  const selectedPresetObj = useMemo(
    () => presets.find((pr) => pr.id === activePresetId) ?? null,
    [presets, activePresetId]
  );
  const canManageSelectedPreset = Boolean(selectedPresetObj && !selectedPresetObj.factory);

  const handleRenameUserPreset = () => {
    if (!selectedPresetObj || selectedPresetObj.factory) return;
    const currentName = tx(selectedPresetObj.nameFr, selectedPresetObj.nameEn, lang);
    const rawName = window.prompt(
      T('Nouveau nom du preset personnel :', 'New user preset name:'),
      currentName
    );
    if (rawName === null) return;
    const cleanName = rawName.trim();
    if (!cleanName) {
      setStatusMsg(T('Le nom du preset ne peut pas être vide.', 'Preset name cannot be empty.'));
      return;
    }
    if (cleanName.toLowerCase() === currentName.toLowerCase() && cleanName === currentName) {
      return;
    }
    const lower = cleanName.toLowerCase();
    if (
      presets.some(
        (pr) =>
          pr.id !== selectedPresetObj.id &&
          (pr.nameFr.toLowerCase() === lower || pr.nameEn.toLowerCase() === lower)
      )
    ) {
      setStatusMsg(tx('Un preset nommé « {name} » existe déjà.', 'A preset named "{name}" already exists.', lang, { name: cleanName }));
      return;
    }
    const renamed = presetStore.renameUserPreset(selectedPresetObj.id, cleanName);
    setPresets(presetStore.listAll());
    setActivePresetId(renamed.id);
    setStatusMsg(tx('Preset renommé en « {name} ».', 'Preset renamed to "{name}".', lang, { name: renamed.nameFr }));
  };

  const handleDeleteUserPreset = () => {
    if (!selectedPresetObj || selectedPresetObj.factory) return;
    const currentName = tx(selectedPresetObj.nameFr, selectedPresetObj.nameEn, lang);
    const confirmed = window.confirm(
      tx(
        'Supprimer définitivement le preset personnel « {name} » ?',
        'Permanently delete user preset "{name}"?',
        lang,
        { name: currentName }
      )
    );
    if (!confirmed) return;
    const removed = presetStore.deleteUserPreset(selectedPresetObj.id);
    if (removed) {
      setPresets(presetStore.listAll());
      setActivePresetId('custom');
      setStatusMsg(T(`Preset « ${currentName} » supprimé.`, `Preset "${currentName}" deleted.`));
    }
  };

  const handleResetAll = () => {
    commitSettings(() => createNeutralMultibandSettings(settings.bandCount), 'factory-neutral');
    setStatusMsg(T('Tous les étages réinitialisés à l’état neutre.', 'All stages reset to neutral.'));
  };

  const handleApplyOffline = () => {
    if (!sampleCount || applying) return;
    setApplying(true);
    window.setTimeout(() => {
      try {
        const exportSettings: MultibandMonsterSettings = {
          ...settings,
          bands: settings.bands.map((b) => ({ ...b, solo: false })),
          master: { ...settings.master, solo: false },
        };
        const res = processMultibandMonster(source, doc.sampleRate, exportSettings);
        const fullChannels = res.channels.map((seg, i) => {
          const full = new Float32Array(doc.channels[i] ?? doc.channels[0]);
          full.set(seg, range.start);
          return full;
        });
        p.onApply(fullChannels, 'Z-Multiband Monster');
      } finally {
        setApplying(false);
      }
    }, 10);
  };

  const groupedPresets = useMemo(() => {
    const order: MultibandPresetCategory[] = ['neutral', 'mastering', 'styles', 'technical', 'user'];
    const labels: Record<MultibandPresetCategory, string> = {
      neutral: T('Neutre', 'Neutral'),
      mastering: T('Mastering', 'Mastering'),
      styles: T('Styles musicaux', 'Musical styles'),
      technical: T('Traitements techniques', 'Technical'),
      user: T('Mes presets', 'My presets'),
    };
    return order
      .map((cat) => ({ cat, label: labels[cat], items: presets.filter((pr) => pr.category === cat) }))
      .filter((g) => g.items.length > 0);
  }, [presets, lang]);

  const activeUiMode = resolveUiMode(activeStage);
  const satModes: MultibandSaturationMode[] = ['off', 'soft', 'hard'];
  const cycleSatMode = () => {
    const idx = satModes.indexOf(activeStage.saturationMode);
    updateActiveStage({ saturationMode: satModes[(idx + 1) % satModes.length] });
  };

  const content = (
    <section
      ref={panelRef}
      className={`zmb-shell${embedded ? ' is-embedded' : ''}`}
      data-effect-power={power.on ? 'on' : 'off'}
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : false}
      aria-label="Z-Multiband Monster"
    >
      {/* EN-TÊTE : Presets + Sauver à gauche | Titre halo vert/violet au centre | Latence + 3B/4B/5B + STD/HQ + A/B + Options + Aide ZØNYX à droite */}
      <header className="zmb-header">
        <div className="zmb-header-left">
          <select
            className="zmb-preset-select"
            aria-label={T('Préréglage Z-Multiband Monster', 'Z-Multiband Monster preset')}
            value={activePresetId}
            onChange={(e) => handleSelectPreset(e.target.value)}
          >
            <option value="custom">{T('— Personnalisé —', '— Custom —')}</option>
            {groupedPresets.map((g) => (
              <optgroup key={g.cat} label={g.label}>
                {g.items.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {tx(pr.nameFr, pr.nameEn, lang)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button type="button" className="zmb-mini-btn" onClick={handleSaveUserPreset}>
            {T('Sauver', 'Save')}
          </button>
          {canManageSelectedPreset && (
            <>
              <button
                type="button"
                className="zmb-mini-btn"
                title={T('Renommer ce preset personnel', 'Rename this user preset')}
                onClick={handleRenameUserPreset}
              >
                {T('Renommer', 'Rename')}
              </button>
              <button
                type="button"
                className="zmb-mini-btn is-danger"
                title={T('Supprimer ce preset personnel', 'Delete this user preset')}
                onClick={handleDeleteUserPreset}
              >
                {T('Supprimer', 'Delete')}
              </button>
            </>
          )}
        </div>

        <div className="zmb-header-center">
          <h2 className="zmb-title-halo">
            <span className="zonyx-effect-name">
              <span className="zonyx-name-z">Z</span>
              <span className="zonyx-name-dash">-</span>
              <span style={{ color: '#ffffff' }}>Multiband</span>
              <span aria-hidden="true">&nbsp;</span>
              <span className="zonyx-name-effect">Monster</span>
            </span>
          </h2>
        </div>

        <div className="zmb-header-right">
          <span
            className="zmb-latency-chip"
            title={T('Latence totale compensée du processeur', 'Total compensated processor latency')}
          >
            {latencySamples} {T('éch.', 'smp')} · {((latencySamples / Math.max(1, doc.sampleRate)) * 1000).toFixed(1)} ms
          </span>

          <div className="zmb-seg" role="group" aria-label={T('Nombre de bandes', 'Band count')}>
            {([3, 4, 5] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                className={`zmb-seg-btn${settings.bandCount === cnt ? ' is-active' : ''}`}
                aria-pressed={settings.bandCount === cnt}
                onClick={() => handleBandCountChange(cnt)}
              >
                {cnt}B
              </button>
            ))}
          </div>

          <div className="zmb-seg" role="group" aria-label={T('Qualité de suréchantillonnage', 'Oversampling quality')}>
            <button
              type="button"
              className={`zmb-seg-btn${settings.quality === 'standard' ? ' is-active' : ''}`}
              aria-pressed={settings.quality === 'standard'}
              onClick={() => commitSettings((prev) => ({ ...prev, quality: 'standard' }))}
            >
              STD
            </button>
            <button
              type="button"
              className={`zmb-seg-btn${settings.quality === 'hq' ? ' is-active' : ''}`}
              aria-pressed={settings.quality === 'hq'}
              onClick={() => commitSettings((prev) => ({ ...prev, quality: 'hq' }))}
            >
              HQ
            </button>
          </div>

          <div className="zmb-popover-wrap">
            <button
              type="button"
              className={`zmb-circle-btn${optionsOpen ? ' is-active' : ''}`}
              title={T('Options DSP', 'DSP Options')}
              onClick={() => setOptionsOpen((v) => !v)}
            >
              ⚙
            </button>
            {optionsOpen && (
              <div className="zmb-popover">
                <div className="zmb-popover-row">
                  <span>{T('Suréchantillonnage 2x Sat.', '2x Sat. Oversampling')}</span>
                  <button
                    type="button"
                    className={`zmb-pill${settings.oversample ? ' is-on' : ''}`}
                    onClick={() => commitSettings((prev) => ({ ...prev, oversample: !prev.oversample }))}
                  >
                    {settings.oversample ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="zmb-popover-row">
                  <span>{T('Protecteur True Peak 4x', '4x True Peak Guard')}</span>
                  <button
                    type="button"
                    className={`zmb-pill${settings.truePeakProtection ? ' is-on' : ''}`}
                    onClick={() =>
                      commitSettings((prev) => ({ ...prev, truePeakProtection: !prev.truePeakProtection }))
                    }
                  >
                    {settings.truePeakProtection ? 'ON' : 'OFF'}
                  </button>
                </div>
                <button type="button" className="zmb-btn" onClick={handleResetAll}>
                  {T('Tout réinitialiser (Neutre)', 'Reset all (Neutral)')}
                </button>
              </div>
            )}
          </div>

          <EffectHelp panelRef={panelRef} />

          {!embedded && (
            <button
              type="button"
              className="zmb-close-btn"
              aria-label={T('Fermer', 'Close')}
              onClick={p.onClose}
            >
              ×
            </button>
          )}
        </div>
      </header>

      <main>
      {/* MOITIÉ SUPÉRIEURE : 2 GRANDS ÉCRANS PLEINE LARGEUR */}
      <div className="zmb-upper">
        {/* Gauche : Courbe de transfert multipoints */}
        <div className="zmb-display-col">
          <div className="zmb-screen">
            <canvas
              ref={curveCanvasRef}
              style={{ cursor: curveCursor }}
              onPointerDown={onCurvePointerDown}
              onPointerMove={onCurvePointerMove}
              onPointerUp={onCurvePointerUp}
              onPointerCancel={onCurvePointerUp}
              onDoubleClick={onCurveDoubleClick}
              onContextMenu={onCurveContextMenu}
            />
            <span className="zmb-screen-tag-tl">OUT</span>
            <span className="zmb-screen-tag-br">IN</span>
          </div>
          <div className="zmb-subbar">
            <div className="zmb-subbar-group">
              <button
                type="button"
                className="zmb-pill"
                onClick={() => setCopiedCurve(activeStage.curve.map((pt) => ({ ...pt })))}
              >
                {T('Copier', 'Copy')}
              </button>
              <button
                type="button"
                className="zmb-pill"
                disabled={!copiedCurve}
                onClick={() => {
                  if (copiedCurve) updateActiveStage({ curve: sanitizeCurvePoints(copiedCurve) });
                }}
              >
                {T('Coller', 'Paste')}
              </button>
              <button
                type="button"
                className="zmb-pill"
                onClick={() => updateActiveStage({ curve: LINEAR_TRANSFER_CURVE.map((pt) => ({ ...pt })) })}
              >
                1:1
              </button>
              <span className="zmb-curve-hint">
                {activeStage.curve.length} {T('pts', 'pts')}
              </span>
            </div>
            <div className="zmb-subbar-group">
              <button
                type="button"
                className={`zmb-pill${curveFreeze ? ' is-on' : ''}`}
                aria-pressed={curveFreeze}
                title={T('Verrouiller les points de la courbe', 'Freeze curve points')}
                onClick={() => setCurveFreeze((v) => !v)}
              >
                FRZ
              </button>
              <button
                type="button"
                className={`zmb-pill${curveSnap ? ' is-on' : ''}`}
                aria-pressed={curveSnap}
                title={T('Aimanter les points à la grille dB', 'Snap points to dB grid')}
                onClick={() => setCurveSnap((v) => !v)}
              >
                SNP
              </button>
            </div>
          </div>
        </div>

        {/* Droite : Moniteur défilant / Vue BANDS interactive avec barres verticales glissables */}
        <div className="zmb-display-col">
          <div className="zmb-screen">
            <canvas
              ref={monitorCanvasRef}
              style={{ cursor: monitorCursor }}
              onPointerDown={onMonitorPointerDown}
              onPointerMove={onMonitorPointerMove}
              onPointerUp={onMonitorPointerUp}
              onPointerCancel={onMonitorPointerUp}
            />
            {monitorMode === 'monitor' && (
              <div
                className="zmb-hud"
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                title={T('Cliquer pour réinitialiser le maintien de crête True Peak', 'Click to reset True Peak hold')}
                onClick={() => {
                  tpHoldDbRef.current = -Infinity;
                  tpHoldUntilRef.current = 0;
                  if (hudTpRef.current) hudTpRef.current.textContent = '-∞';
                }}
              >
                <span>
                  <span className="zmb-hud-lbl">IN</span>
                  <strong ref={hudInRef} style={{ color: 'var(--violet-hover)' }}>-∞</strong>
                </span>
                <span>
                  <span className="zmb-hud-lbl">OUT</span>
                  <strong ref={hudOutRef} style={{ color: 'var(--text-primary)' }}>-∞</strong>
                </span>
                <span>
                  <span className="zmb-hud-lbl">GR</span>
                  <strong ref={hudGrRef} style={{ color: 'var(--accent-secondary)' }}>0.0 dB</strong>
                </span>
                <span>
                  <span className="zmb-hud-lbl">TP</span>
                  <strong ref={hudTpRef} style={{ color: 'var(--accent-secondary)' }}>-∞</strong>
                </span>
                <span>
                  <span className="zmb-hud-lbl">CEIL</span>
                  <strong ref={hudCeilRef} style={{ color: 'var(--text-secondary)' }}>
                    {settings.truePeakProtection ? `${settings.masterCeilingDb.toFixed(1)} dBTP` : 'OFF'}
                  </strong>
                </span>
                <span>
                  <span className="zmb-hud-lbl">TP GR</span>
                  <strong ref={hudTpGrRef} style={{ color: 'var(--yellow)' }}>0.0 dB</strong>
                </span>
              </div>
            )}
          </div>
          <div className="zmb-subbar">
            <div className="zmb-subbar-group">
              <button
                type="button"
                className={`zmb-pill${showLevel ? ' is-on' : ''}`}
                aria-pressed={showLevel}
                onClick={() => setShowLevel((v) => !v)}
              >
                LEVEL
              </button>
              <button
                type="button"
                className={`zmb-pill${showGain ? ' is-on' : ''}`}
                aria-pressed={showGain}
                onClick={() => setShowGain((v) => !v)}
              >
                GAIN
              </button>
              <button
                type="button"
                className={`zmb-pill${showAll ? ' is-on' : ''}`}
                aria-pressed={showAll}
                onClick={() => setShowAll((v) => !v)}
              >
                ALL
              </button>
            </div>
            <div className="zmb-seg" role="tablist" aria-label={T('Mode du moniteur', 'Monitor view mode')}>
              <button
                type="button"
                role="tab"
                aria-selected={monitorMode === 'monitor'}
                className={`zmb-seg-btn${monitorMode === 'monitor' ? ' is-active' : ''}`}
                onClick={() => setMonitorMode('monitor')}
              >
                MONITOR
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={monitorMode === 'bands'}
                className={`zmb-seg-btn${monitorMode === 'bands' ? ' is-active' : ''}`}
                onClick={() => setMonitorMode('bands')}
              >
                BANDS
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* MOITIÉ INFÉRIEURE : 5 CARTES ARRONDIES (Architecture Press × Audio ToolZ) */}
      <div className="zmb-deck">
        {/* Carte 1 : Bloc unifié Bandes (LOW/MID/HIGH/MASTER) + États (ON/COMP OFF/MUTED/OFF) + SOLO */}
        <div className="zmb-band-col">
          <div className="zmb-band-unified-top">
            <div
              className="zmb-band-list"
              onWheel={(e) => {
                e.preventDefault();
                const order: StageSelection[] = [
                  ...Array.from({ length: settings.bandCount }, (_, i) => i),
                  'master',
                ];
                const cur = order.indexOf(safeSelectedStage);
                const next = (cur + (e.deltaY > 0 ? 1 : -1) + order.length) % order.length;
                setSelectedStage(order[next]);
              }}
            >
              {Array.from({ length: settings.bandCount }, (_, idx) => {
                const st = settings.bands[idx];
                const isAct = safeSelectedStage === idx;
                const isMuted = st.mute || st.bypass || st.mode === 'mute';
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`zmb-band-tab${isAct ? ' is-active' : ''}${isMuted ? ' is-muted' : ''}`}
                    style={{ ['--zmb-band-color' as string]: bandColors[idx] }}
                    onClick={() => setSelectedStage(idx)}
                  >
                    <span className="zmb-band-tab-left">
                      <span className="zmb-band-bar" />
                      <span className="zmb-band-name">{bandLabels[idx]}</span>
                    </span>
                    <span
                      className="zmb-band-gr"
                      ref={(el) => {
                        bandGrRefs.current[`b${idx}`] = el;
                      }}
                    >
                      0.0
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                className={`zmb-band-tab${safeSelectedStage === 'master' ? ' is-active' : ''}${settings.master.bypass ? ' is-muted' : ''}`}
                style={{ ['--zmb-band-color' as string]: themePalette.multibandMaster }}
                onClick={() => setSelectedStage('master')}
              >
                <span className="zmb-band-tab-left">
                  <span className="zmb-band-bar" />
                  <span className="zmb-band-name">MASTER</span>
                </span>
                <span
                  className="zmb-band-gr"
                  ref={(el) => {
                    bandGrRefs.current.master = el;
                  }}
                >
                  0.0
                </span>
              </button>
            </div>

            <div className="zmb-radio-stack" role="radiogroup" aria-label={T('État de l’étage', 'Stage mode')}>
              {(
                [
                  { id: 'on', label: 'ON' },
                  { id: 'comp-off', label: 'COMP OFF' },
                  { id: 'muted', label: 'MUTED' },
                  { id: 'off', label: 'OFF' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={activeUiMode === m.id}
                  className={`zmb-radio-btn${activeUiMode === m.id ? ' is-active' : ''}`}
                  onClick={() => updateActiveStage(applyUiMode(m.id))}
                >
                  <span className="zmb-radio-box" aria-hidden="true" />
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="zmb-solo-wrap">
            <button
              type="button"
              className={`zmb-solo-btn${activeStage.solo ? ' is-on' : ''}`}
              aria-pressed={activeStage.solo}
              disabled={safeSelectedStage === 'master'}
              onClick={() => updateActiveStage({ solo: !activeStage.solo })}
            >
              <span className="zmb-solo-led" aria-hidden="true" />
              SOLO
            </button>
          </div>
        </div>

        {/* Carte 2 : Potentiomètres de la bande active (titre centré au-dessus) */}
        <div className="zmb-card">
          <div className="zmb-card-title" style={{ color: activeColor }}>
            {activeStageLabel}
          </div>
          <div className="zmb-band-knobs-only">
            <div className="zmb-knob-row">
                <StudioKnob
                  label="PRE"
                  value={activeStage.preGainDb}
                  min={-12}
                  max={12}
                  step={0.1}
                  defaultValue={0}
                  display={formatDb(activeStage.preGainDb)}
                  onChange={(preGainDb) => updateActiveStage({ preGainDb })}
                />
                <StudioKnob
                  label="POST"
                  value={activeStage.postGainDb}
                  min={-12}
                  max={12}
                  step={0.1}
                  defaultValue={0}
                  display={formatDb(activeStage.postGainDb)}
                  onChange={(postGainDb) => updateActiveStage({ postGainDb })}
                />
                {safeSelectedStage === 'master' ? (
                  <StudioKnob
                    label="CEILING"
                    value={settings.masterCeilingDb}
                    min={-12}
                    max={0}
                    step={0.1}
                    defaultValue={-0.3}
                    display={`${settings.masterCeilingDb.toFixed(1)} TP`}
                    onChange={(masterCeilingDb) => commitSettings((prev) => ({ ...prev, masterCeilingDb }))}
                  />
                ) : (
                  <StudioKnob
                    label="BAND MIX"
                    value={activeStage.mix}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={100}
                    display={`${Math.round(activeStage.mix)} %`}
                    onChange={(mix) => updateActiveStage({ mix })}
                  />
                )}
              </div>

              <div className="zmb-knob-row">
                <StudioKnob
                  label={T('STÉRÉO', 'STEREO')}
                  value={activeStage.stereoSeparation}
                  min={-100}
                  max={100}
                  step={1}
                  defaultValue={0}
                  display={`${activeStage.stereoSeparation > 0 ? '+' : ''}${Math.round(activeStage.stereoSeparation)} %`}
                  onChange={(stereoSeparation) => updateActiveStage({ stereoSeparation })}
                />
                <div className="zmb-sat-group">
                  <button
                    type="button"
                    className={`zmb-sat-badge${activeStage.saturationMode !== 'off' ? ' is-active' : ''}`}
                    title={T('Cliquer pour changer le mode de saturation (OFF / SOFT / HARD)', 'Click to cycle saturation mode (OFF / SOFT / HARD)')}
                    onClick={cycleSatMode}
                  >
                    SAT · {activeStage.saturationMode.toUpperCase()}
                  </button>
                  <StudioKnob
                    label="THRES"
                    value={activeStage.saturationThresholdDb}
                    min={-12}
                    max={0}
                    step={0.1}
                    defaultValue={0}
                    disabled={activeStage.saturationMode === 'off'}
                    display={`${activeStage.saturationThresholdDb.toFixed(1)} dB`}
                    onChange={(saturationThresholdDb) => updateActiveStage({ saturationThresholdDb })}
                  />
                  <StudioKnob
                    label="UPFLOOR"
                    value={activeStage.upwardFloorDb}
                    min={-72}
                    max={-36}
                    step={1}
                    defaultValue={-54}
                    display={`${Math.round(activeStage.upwardFloorDb)} dB`}
                    onChange={(upwardFloorDb) => updateActiveStage({ upwardFloorDb })}
                  />
                </div>
              </div>
          </div>
        </div>

        {/* Carte 3 : ENVELOPE */}
        <div className="zmb-card">
          <div className="zmb-card-title">ENVELOPE</div>
          <div className="zmb-knob-rows">
            <div className="zmb-knob-row">
              <StudioKnob
                label="ATT"
                value={activeStage.attackMs}
                min={0.1}
                max={200}
                log
                defaultValue={10}
                display={formatMs(activeStage.attackMs)}
                onChange={(attackMs) => updateActiveStage({ attackMs })}
              />
              <StudioKnob
                label="REL"
                value={activeStage.release1Ms}
                min={5}
                max={2000}
                log
                defaultValue={100}
                display={formatMs(activeStage.release1Ms)}
                onChange={(release1Ms) => updateActiveStage({ release1Ms })}
              />
              <StudioKnob
                label="SUSTAIN"
                value={activeStage.sustainMs}
                min={0}
                max={200}
                step={0.5}
                defaultValue={0}
                display={formatMs(activeStage.sustainMs)}
                onChange={(sustainMs) => updateActiveStage({ sustainMs })}
              />
            </div>
            <div className="zmb-env-bottom">
              <StudioKnob
                label="REL 2"
                value={activeStage.release2Ms}
                min={0}
                max={4000}
                step={5}
                defaultValue={0}
                display={activeStage.release2Ms <= 0.5 ? 'OFF' : formatMs(activeStage.release2Ms)}
                onChange={(release2Ms) => updateActiveStage({ release2Ms })}
              />
              <StudioKnob
                label="RMS WIN"
                value={activeStage.rmsWindowMs}
                min={1}
                max={50}
                step={0.5}
                defaultValue={10}
                disabled={activeStage.detector !== 'rms'}
                display={formatMs(activeStage.rmsWindowMs)}
                onChange={(rmsWindowMs) => updateActiveStage({ rmsWindowMs })}
              />
              <div className="zmb-det-box" role="radiogroup" aria-label={T('Détecteur', 'Detector')}>
                {(['peak', 'rms'] as const).map((det) => (
                  <button
                    key={det}
                    type="button"
                    role="radio"
                    aria-checked={activeStage.detector === det}
                    className={`zmb-radio-btn${activeStage.detector === det ? ' is-active' : ''}`}
                    onClick={() => updateActiveStage({ detector: det })}
                  >
                    <span className="zmb-radio-box" aria-hidden="true" />
                    {det.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Carte 4 : LMH (Lookahead + LMH Mix) */}
        <div className="zmb-card">
          <div className="zmb-card-title">LMH</div>
          <div className="zmb-lmh-col">
            <StudioKnob
              label="DELAY"
              value={safeSelectedStage === 'master' ? settings.masterLookaheadMs : settings.bandLookaheadMs}
              min={0}
              max={10}
              step={0.1}
              defaultValue={2}
              display={formatMs(safeSelectedStage === 'master' ? settings.masterLookaheadMs : settings.bandLookaheadMs)}
              onChange={(v) =>
                commitSettings((prev) =>
                  safeSelectedStage === 'master'
                    ? { ...prev, masterLookaheadMs: v }
                    : { ...prev, bandLookaheadMs: v }
                )
              }
            />
            <StudioKnob
              label="LMH MIX"
              value={settings.lmhMix}
              min={0}
              max={100}
              step={1}
              defaultValue={100}
              display={`${Math.round(settings.lmhMix)} %`}
              onChange={(lmhMix) => commitSettings((prev) => ({ ...prev, lmhMix }))}
            />
          </div>
        </div>

        {/* Carte 5 : CROSSOVER & MASTER */}
        <div className="zmb-card">
          <div className="zmb-card-title">CROSSOVER &amp; MASTER</div>
          <div className="zmb-knob-rows">
            <div className="zmb-knob-row">
              {settings.crossoversHz.map((hz, idx) => {
                const loBound = idx === 0 ? 30 : Math.max(30, settings.crossoversHz[idx - 1] * 1.15);
                const hiBound =
                  idx === settings.crossoversHz.length - 1
                    ? 16000
                    : Math.min(16000, settings.crossoversHz[idx + 1] / 1.15);
                return (
                  <StudioKnob
                    key={`xover-${idx}`}
                    label={`F${idx + 1}`}
                    value={hz}
                    min={loBound}
                    max={hiBound}
                    log
                    compact={settings.crossoversHz.length >= 4}
                    defaultValue={DEFAULT_CROSSOVERS_BY_BAND_COUNT[settings.bandCount][idx]}
                    display={formatFreq(hz)}
                    onChange={(nextHz) =>
                      commitSettings((prev) => {
                        const arr = [...prev.crossoversHz];
                        arr[idx] = Math.round(nextHz);
                        return { ...prev, crossoversHz: sanitizeCrossovers(prev.bandCount, arr) };
                      })
                    }
                  />
                );
              })}
            </div>

            <div className="zmb-xover-strip">
              <span>LR4 · 24 dB/oct</span>
              <button
                type="button"
                className={`zmb-pill${settings.truePeakProtection ? ' is-on' : ''}`}
                aria-pressed={settings.truePeakProtection}
                onClick={() =>
                  commitSettings((prev) => ({ ...prev, truePeakProtection: !prev.truePeakProtection }))
                }
              >
                TP 4x {settings.truePeakProtection ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="zmb-knob-row">
              <StudioKnob
                label="CEILING"
                value={settings.masterCeilingDb}
                min={-12}
                max={0}
                step={0.1}
                defaultValue={-0.3}
                display={`${settings.masterCeilingDb.toFixed(1)} TP`}
                onChange={(masterCeilingDb) => commitSettings((prev) => ({ ...prev, masterCeilingDb }))}
              />
              <StudioKnob
                label="MASTER"
                value={settings.master.postGainDb}
                min={-12}
                max={12}
                step={0.1}
                defaultValue={0}
                display={formatDb(settings.master.postGainDb)}
                onChange={(postGainDb) =>
                  commitSettings((prev) => ({ ...prev, master: { ...prev.master, postGainDb } }))
                }
              />
              <div
                title={
                  embedded
                    ? T('Contrôlé par Mix du slot Z-Mastering', 'Controlled by Z-Mastering Slot Mix')
                    : undefined
                }
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}
              >
                <StudioKnob
                  label="GLOBAL"
                  value={settings.globalMix}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={100}
                  disabled={embedded}
                  display={embedded ? T('Mix du slot', 'Slot Mix') : `${Math.round(settings.globalMix)} %`}
                  onChange={(globalMix) => {
                    if (embedded) return;
                    commitSettings((prev) => ({ ...prev, globalMix }));
                  }}
                />
                {embedded && (
                  <span
                    style={{
                      fontSize: '8.5px',
                      color: 'var(--text-muted)',
                      marginTop: '2px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {T('Contrôlé par Mix du slot', 'Controlled by Slot Mix')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      </main>

      {/* PIED DE FENÊTRE (Mode autonome uniquement) */}
      {!embedded && (
        <footer className="zmb-footer">
          <div className="zmb-footer-left">
            <EffectStatus panelRef={panelRef} />
            {statusMsg && <span style={{ color: 'var(--accent-secondary)', fontSize: '10.5px' }}>{statusMsg}</span>}
          </div>
          <div className="zmb-footer-actions">
            <EffectPower />
            <button type="button" className="zmb-btn" onClick={handleResetAll}>
              {T('Réinitialiser', 'Reset')}
            </button>
            <button type="button" className="zmb-btn" onClick={p.onClose}>
              {T('Annuler', 'Cancel')}
            </button>
            <button
              type="button"
              className="zmb-btn is-primary"
              disabled={!sampleCount || applying || !touched || !power.on}
              onClick={handleApplyOffline}
            >
              {applying ? T('Traitement…', 'Processing…') : T('Appliquer', 'Apply')}
            </button>
          </div>
        </footer>
      )}
    </section>
  );

  if (embedded) return content;

  return (
    <div className="zmb-backdrop">
      {content}
    </div>
  );
}
