import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getThemePalette } from '../utils/themePalette';
import { audioEngine, type PreviewBand } from '../audio/engine';
import {
  hydrateRackParams,
  syncRackManagedSlot,
  type RackManagedBinding,
} from '../audio/rackManagedBinding';
import type { AudioDocument } from '../audio/types';
import { response as eqBandResponse } from '../audio/advancedDsp';
import { targetRange } from '../audio/effectsModel.mjs';
import {
  buildVoxChainFromMacros,
  buildVoxEqBands,
  DEFAULT_VOX_SETTINGS,
  isVoxNeutral,
  processVox,
  sanitizeVoxSettings,
  VOX_PRESETS,
  type VoxModuleId,
  type VoxModuleSlot,
  type VoxSettings,
  type VoxSfxType,
} from '../audio/voxDsp';
import {
  VOX_DIVISIONS,
  VOX_MOD_DIVISIONS,
  voxDivisionToLfoHz,
  voxDivisionToMs,
} from '../audio/voxRhythm';
import { createVoxRealtimeChain, type VoxCompositeSlotHandle } from '../audio/voxRealtimeChain';
import { Knob } from './EffectControls';
import { EffectPanel } from './EffectPanel';
import { VoxModeGlyph } from './voxIcons';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import { useEffectPower } from '../utils/effectPower';
import { createTx, tx } from '../i18n/uiStrings';
import { useI18n } from '../i18n';
import './effectStudioStandard.css';
import './voxModal.css';

interface Props {
  document: AudioDocument;
  onStartPreview: (channels: Float32Array[], rate: number, gain?: number, bands?: PreviewBand[]) => void;
  onStopPreview: () => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
  rackManaged?: RackManagedBinding;
}

type ColId = 'dyn' | 'tone' | 'space' | 'sfx';

interface BlockMode {
  id: string;
  fr: string;
  en: string;
  enabled: boolean;
  mix?: number;
  params: Record<string, unknown>;
}

interface SpaceMode {
  id: string;
  fr: string;
  en: string;
  delayEnabled: boolean;
  delayMix: number;
  delayParams: Record<string, unknown>;
  reverbEnabled: boolean;
  reverbMix: number;
  reverbParams: Record<string, unknown>;
}

interface UserVoxPreset {
  id: string;
  name: string;
  settings: VoxSettings;
}

const MAX_HISTORY = 10;
const USER_PRESETS_KEY = 'audio-toolz:vox-user-presets-v1';
const LED_COUNT = 20;

const DYN_MODES: BlockMode[] = [
  { id: 'opto-fet', fr: 'OPTO + FET', en: 'OPTO + FET', enabled: true, mix: 100, params: { threshold: -18, ratio: 3.5, knee: 6, attack: 8, release: 120, makeup: 3 } },
  { id: 'smooth', fr: 'SMOOTH', en: 'SMOOTH', enabled: true, mix: 100, params: { threshold: -14, ratio: 2.2, knee: 10, attack: 16, release: 160, makeup: 2 } },
  { id: 'vca-fet', fr: 'VCA + FET', en: 'VCA + FET', enabled: true, mix: 100, params: { threshold: -22, ratio: 5.0, knee: 4, attack: 4, release: 85, makeup: 5 } },
  { id: 'mobius', fr: 'MOBIUS', en: 'MOBIUS', enabled: true, mix: 70, params: { threshold: -26, ratio: 6.5, knee: 4, attack: 3, release: 95, makeup: 6 } },
  { id: 'vox-bus', fr: 'VOX BUS', en: 'VOX BUS', enabled: true, mix: 100, params: { threshold: -16, ratio: 2.8, knee: 8, attack: 12, release: 130, makeup: 2.5 } },
  { id: 'tube-fet', fr: 'TUBE + FET', en: 'TUBE + FET', enabled: true, mix: 100, params: { threshold: -20, ratio: 4.0, knee: 7, attack: 10, release: 140, makeup: 4 } },
  { id: 'fet', fr: 'FET', en: 'FET', enabled: true, mix: 100, params: { threshold: -21, ratio: 4.8, knee: 3, attack: 3, release: 75, makeup: 4.5 } },
];

const TONE_MODES: BlockMode[] = [
  { id: 'modern', fr: 'MODERNE', en: 'MODERN', enabled: true, mix: 100, params: { lowCutHz: 85, highCutHz: 0, lowShelfDb: -1.0, lowMidDb: -2.4, presenceDb: 3.0, airDb: 3.0 } },
  { id: 'clear', fr: 'CLAIR', en: 'CLEAR', enabled: true, mix: 100, params: { lowCutHz: 95, highCutHz: 0, lowShelfDb: -1.5, lowMidDb: -3.0, presenceDb: 3.6, airDb: 4.2 } },
  { id: 'vintage', fr: 'VINTAGE', en: 'VINTAGE', enabled: true, mix: 100, params: { lowCutHz: 60, highCutHz: 0, lowShelfDb: 2.0, lowMidDb: 1.5, presenceDb: 1.2, airDb: 1.4 } },
  { id: 'brit-clean', fr: 'BRIT CLEAN', en: 'BRIT CLEAN', enabled: true, mix: 100, params: { lowCutHz: 80, highCutHz: 0, lowShelfDb: 0.4, lowMidDb: -1.6, presenceDb: 2.6, airDb: 3.4 } },
  { id: 'vintage-tube', fr: 'TUBE VINTAGE', en: 'VINTAGE TUBE', enabled: true, mix: 100, params: { lowCutHz: 65, highCutHz: 0, lowShelfDb: 2.4, lowMidDb: 1.8, presenceDb: 0.8, airDb: 2.0 } },
  { id: 'nyc', fr: 'NYC', en: 'NYC', enabled: true, mix: 100, params: { lowCutHz: 90, highCutHz: 0, lowShelfDb: 1.5, lowMidDb: -2.2, presenceDb: 4.2, airDb: 2.8 } },
  { id: 'shaper', fr: 'SHAPER', en: 'SHAPER', enabled: true, mix: 100, params: { lowCutHz: 75, highCutHz: 0, lowShelfDb: 0.8, lowMidDb: -1.2, presenceDb: -0.8, airDb: 3.8 } },
];

/**
 * 14 modes SPACE avec espaces Reverb valides (`room`, `hall`, `plate`, `chamber`, `spring`),
 * mode Delay `'ping-pong'` (avec tiret conforme à delayDsp.ts) et niveaux `wet` / `reverb` réels.
 */
const SPACE_MODES: SpaceMode[] = [
  { id: 'dark-hall', fr: 'DARK HALL', en: 'DARK HALL', delayEnabled: true, delayMix: 34, delayParams: { mode: 'ping-pong', feedback: 40, wet: 80, ducking: 25, width: 135, pan: 0 }, reverbEnabled: true, reverbMix: 46, reverbParams: { space: 'hall', engine: 'schroeder', size: 80, decay: 2.3, preDelay: 30, direct: 100, reflections: 22, reverb: 62, ducking: 27, damping: 4200, width: 130 } },
  { id: 'plate', fr: 'PLATE', en: 'PLATE', delayEnabled: false, delayMix: 0, delayParams: { mode: 'stereo', wet: 75 }, reverbEnabled: true, reverbMix: 50, reverbParams: { space: 'plate', engine: 'schroeder', size: 68, decay: 3.6, preDelay: 24, direct: 100, reflections: 24, reverb: 66, ducking: 20, width: 125 } },
  { id: 'large-room', fr: 'LARGE ROOM', en: 'LARGE ROOM', delayEnabled: false, delayMix: 0, delayParams: { mode: 'stereo', wet: 75 }, reverbEnabled: true, reverbMix: 40, reverbParams: { space: 'room', engine: 'schroeder', size: 66, decay: 1.6, preDelay: 18, direct: 100, reflections: 32, reverb: 52, ducking: 18, width: 120 } },
  { id: 'vibrant', fr: 'VIBRANT', en: 'VIBRANT', delayEnabled: true, delayMix: 28, delayParams: { mode: 'stereo', feedback: 34, wet: 78, ducking: 22, width: 125 }, reverbEnabled: true, reverbMix: 54, reverbParams: { space: 'hall', engine: 'fdn', size: 78, decay: 4.1, preDelay: 28, direct: 100, reflections: 28, reverb: 68, ducking: 25, width: 140 } },
  { id: 'digital', fr: 'DIGITAL', en: 'DIGITAL', delayEnabled: true, delayMix: 38, delayParams: { mode: 'stereo', feedback: 42, wet: 82, ducking: 28, width: 120 }, reverbEnabled: true, reverbMix: 42, reverbParams: { space: 'plate', engine: 'fdn', size: 60, decay: 2.8, preDelay: 20, direct: 100, reflections: 20, reverb: 58, ducking: 20, width: 130 } },
  { id: 'room', fr: 'ROOM', en: 'ROOM', delayEnabled: false, delayMix: 0, delayParams: { mode: 'stereo', wet: 75 }, reverbEnabled: true, reverbMix: 34, reverbParams: { space: 'room', engine: 'schroeder', size: 48, decay: 1.1, preDelay: 12, direct: 100, reflections: 34, reverb: 46, ducking: 12, width: 115 } },
  { id: 'chamber', fr: 'CHAMBER', en: 'CHAMBER', delayEnabled: false, delayMix: 0, delayParams: { mode: 'stereo', wet: 75 }, reverbEnabled: true, reverbMix: 44, reverbParams: { space: 'chamber', engine: 'schroeder', size: 62, decay: 1.9, preDelay: 22, direct: 100, reflections: 28, reverb: 58, ducking: 18, width: 125 } },
  { id: 'short-plate', fr: 'SHORT PLATE', en: 'SHORT PLATE', delayEnabled: true, delayMix: 26, delayParams: { mode: 'stereo', feedback: 24, wet: 76, ducking: 20, width: 115 }, reverbEnabled: true, reverbMix: 38, reverbParams: { space: 'plate', engine: 'schroeder', size: 46, decay: 1.4, preDelay: 14, direct: 100, reflections: 22, reverb: 52, ducking: 15, width: 120 } },
  { id: 'crystal', fr: 'CRYSTAL', en: 'CRYSTAL', delayEnabled: true, delayMix: 32, delayParams: { mode: 'ping-pong', feedback: 36, wet: 80, ducking: 24, width: 145, pan: 0 }, reverbEnabled: true, reverbMix: 48, reverbParams: { space: 'hall', engine: 'fdn', size: 70, decay: 2.2, preDelay: 26, direct: 100, reflections: 26, reverb: 64, ducking: 22, damping: 12000, width: 140 } },
  { id: 'bright-hall', fr: 'BRIGHT HALL', en: 'BRIGHT HALL', delayEnabled: false, delayMix: 0, delayParams: { mode: 'stereo', wet: 75 }, reverbEnabled: true, reverbMix: 52, reverbParams: { space: 'hall', engine: 'fdn', size: 76, decay: 3.4, preDelay: 32, direct: 100, reflections: 26, reverb: 68, ducking: 24, damping: 11500, width: 135 } },
  { id: 'infini', fr: 'INFINIVERB', en: 'INFINIVERB', delayEnabled: true, delayMix: 36, delayParams: { mode: 'ping-pong', feedback: 58, wet: 84, ducking: 32, width: 150, pan: 0 }, reverbEnabled: true, reverbMix: 62, reverbParams: { space: 'hall', engine: 'fdn', size: 94, decay: 5.2, preDelay: 40, direct: 100, reflections: 28, reverb: 78, ducking: 32, width: 150 } },
  { id: 'retro', fr: 'RETRO', en: 'RETRO', delayEnabled: true, delayMix: 34, delayParams: { mode: 'stereo', feedback: 34, wet: 78, ducking: 20, tapeDrive: 35, width: 115 }, reverbEnabled: true, reverbMix: 44, reverbParams: { space: 'spring', engine: 'schroeder', size: 55, decay: 2.6, preDelay: 22, direct: 100, reflections: 24, reverb: 58, ducking: 18, damping: 5500, width: 115 } },
  { id: 'ambiance', fr: 'AMBIANCE', en: 'AMBIANCE', delayEnabled: false, delayMix: 0, delayParams: { mode: 'stereo', wet: 75 }, reverbEnabled: true, reverbMix: 30, reverbParams: { space: 'room', engine: 'schroeder', size: 42, decay: 0.9, preDelay: 10, direct: 100, reflections: 34, reverb: 40, ducking: 10, width: 115 } },
  { id: 'massive', fr: 'MASSIVE', en: 'MASSIVE', delayEnabled: true, delayMix: 40, delayParams: { mode: 'ping-pong', feedback: 54, wet: 85, ducking: 30, width: 150, pan: 0 }, reverbEnabled: true, reverbMix: 66, reverbParams: { space: 'hall', engine: 'fdn', size: 92, decay: 4.8, preDelay: 38, direct: 100, reflections: 30, reverb: 76, ducking: 28, width: 150 } },
];

const SFX_MODES: BlockMode[] = [
  { id: 'pitch-widener', fr: 'PITCH WIDENER', en: 'PITCH WIDENER', enabled: true, mix: 70, params: { sfxType: 'widen', sfxDepth: 68 } },
  { id: 'chorus', fr: 'CHORUS', en: 'CHORUS', enabled: true, mix: 55, params: { sfxType: 'chorus', sfxDepth: 62 } },
  { id: 'tape-sat', fr: 'TAPE SAT', en: 'TAPE SAT', enabled: true, mix: 72, params: { sfxType: 'sat', mode: 'soft', curve: 'warm', driveDb: 7.5, thresholdDb: -2.0, outputGainDb: -2.0 } },
  { id: 'mega-mod', fr: 'MEGA MOD', en: 'MEGA MOD', enabled: true, mix: 65, params: { sfxType: 'chorus', sfxDepth: 92 } },
  { id: 'phaser', fr: 'PHASER', en: 'PHASER', enabled: true, mix: 52, params: { sfxType: 'phaser', sfxDepth: 65 } },
  { id: 'unison', fr: 'UNISON', en: 'UNISON', enabled: true, mix: 78, params: { sfxType: 'widen', sfxDepth: 88 } },
  { id: 'amp', fr: 'AMPLI', en: 'AMP', enabled: true, mix: 82, params: { sfxType: 'amp', mode: 'soft', curve: 'warm', driveDb: 9.5, thresholdDb: -3.0, outputGainDb: -2.5 } },
  { id: 'analog-xl', fr: 'ANALOG XL', en: 'ANALOG XL', enabled: true, mix: 80, params: { sfxType: 'sat', mode: 'soft', curve: 'warm', driveDb: 10.5, thresholdDb: -3.0, outputGainDb: -3.0 } },
  { id: 'tube-xl', fr: 'TUBE XL', en: 'TUBE XL', enabled: true, mix: 82, params: { sfxType: 'sat', mode: 'soft', curve: 'warm', driveDb: 12.0, thresholdDb: -3.5, outputGainDb: -3.2 } },
  { id: 'tape-xl', fr: 'TAPE XL', en: 'TAPE XL', enabled: true, mix: 84, params: { sfxType: 'sat', mode: 'hard', curve: 'tight', driveDb: 11.0, thresholdDb: -3.2, outputGainDb: -3.0 } },
  { id: 'telephone', fr: 'TÉLÉPHONE', en: 'TELEPHONE', enabled: true, mix: 100, params: { sfxType: 'telephone', mode: 'hard', curve: 'tight', driveDb: 6.5, thresholdDb: -3.5, outputGainDb: -1.5 } },
  { id: 'radio', fr: 'RADIO', en: 'RADIO', enabled: true, mix: 100, params: { sfxType: 'radio', mode: 'soft', curve: 'warm', driveDb: 7.5, thresholdDb: -3.0, outputGainDb: -2.0 } },
  { id: 'mic', fr: 'MICRO', en: 'MIC', enabled: true, mix: 100, params: { sfxType: 'mic', mode: 'soft', curve: 'warm', driveDb: 4.5, thresholdDb: -2.0, outputGainDb: -1.0 } },
];

function loadUserPresets(): UserVoxPreset[] {
  try {
    const raw = window.localStorage.getItem(USER_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string' && x.settings);
  } catch {
    return [];
  }
}

function saveUserPresets(list: UserVoxPreset[]) {
  try {
    window.localStorage.setItem(USER_PRESETS_KEY, JSON.stringify(list));
  } catch {
    /* ignore storage quota */
  }
}

function buildInitialVoxState(initialParams?: Record<string, unknown>): VoxSettings {
  const hydrated = sanitizeVoxSettings(
    hydrateRackParams(
      {
        mode: 'advanced',
        macros: { ...DEFAULT_VOX_SETTINGS.macros },
        modules: DEFAULT_VOX_SETTINGS.modules.map((m) => ({ ...m, params: { ...m.params } })),
        inputGainDb: 0,
        outputGainDb: 0,
      },
      initialParams
    )
  );
  if (hydrated.mode === 'simple') {
    return {
      ...hydrated,
      mode: 'advanced',
      modules: buildVoxChainFromMacros(hydrated.macros),
    };
  }
  return hydrated;
}

function cloneVoxSettings(s: VoxSettings): VoxSettings {
  return {
    mode: 'advanced',
    macros: { ...DEFAULT_VOX_SETTINGS.macros },
    inputGainDb: s.inputGainDb ?? 0,
    outputGainDb: s.outputGainDb,
    modules: s.modules.map((m) => ({ ...m, params: { ...m.params } })),
  };
}

function dbToPct(db: number): number {
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
}

function fmtSignedDb(db: number): string {
  const r = Math.round(db * 2) / 2;
  if (Math.abs(r) < 0.05) return '0.0 dB';
  return `${r > 0 ? '+' : ''}${r.toFixed(1)} dB`;
}

function updateLedRail(dots: (HTMLSpanElement | null)[], db: number) {
  const lit = db <= -60 ? 0 : Math.max(0, Math.min(LED_COUNT, Math.round((dbToPct(db) / 100) * LED_COUNT)));
  for (let i = 0; i < LED_COUNT; i++) {
    dots[i]?.classList.toggle('is-on', i < lit);
  }
}

/**
 * Fader vertical Audio ToolZ avec véritable effet de survol sur le curseur :
 * cercle blanc net (3px) + halo lumineux subtil au survol / glissement / molette,
 * identique à la convention de Z-Stéréo et faderRings.css.
 */
function VoxVerticalFader({
  value,
  min,
  max,
  step,
  defaultValue,
  label,
  glowColor = '#39ff14',
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  label: string;
  glowColor?: string;
  onChange: (v: number) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const wheelTimerRef = useRef<number | null>(null);
  const [overThumb, setOverThumb] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [wheelActive, setWheelActive] = useState(false);

  const range = Math.max(0.0001, max - min);
  const norm = Math.max(0, Math.min(1, (value - min) / range));
  const quantize = (v: number) => {
    const clamped = Math.max(min, Math.min(max, v));
    return Number((Math.round(clamped / step) * step).toFixed(4));
  };

  useEffect(() => () => {
    if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
  }, []);

  useEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const d = e.deltaY || e.deltaX;
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      setWheelActive(true);
      if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = window.setTimeout(() => {
        setWheelActive(false);
        wheelTimerRef.current = null;
      }, 650);
      const deltaStep = e.shiftKey ? step : step * (range > 40 ? 2 : 1);
      onChange(quantize(value + (d < 0 ? deltaStep : -deltaStep)));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [value, min, max, step, range, onChange]);

  const isPointerOnThumb = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const usable = Math.max(24, rect.height - 20);
    const thumbY = rect.top + 10 + usable * (1 - norm);
    const thumbX = rect.left + rect.width / 2;
    return Math.abs(e.clientY - thumbY) <= 13 && Math.abs(e.clientX - thumbX) <= 14;
  };

  const updateFromPointer = (clientY: number, shiftKey: boolean) => {
    const node = hostRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const usable = Math.max(24, rect.height - 20);
    if (shiftKey && dragRef.current) {
      const dy = dragRef.current.startY - clientY;
      onChange(quantize(dragRef.current.startVal + (dy / usable) * range * 0.2));
    } else {
      const rel = 1 - (clientY - (rect.top + 10)) / usable;
      onChange(quantize(min + Math.max(0, Math.min(1, rel)) * range));
    }
  };

  return (
    <div
      ref={hostRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      className={`xvp-vfader${overThumb ? ' is-thumb-hover' : ''}${dragging || wheelActive ? ' is-active' : ''}`}
      style={{ '--fader-glow': glowColor } as React.CSSProperties}
      onDoubleClick={() => onChange(defaultValue)}
      onPointerMove={(e) => {
        if (dragRef.current) {
          updateFromPointer(e.clientY, e.shiftKey);
        } else {
          setOverThumb(isPointerOnThumb(e));
        }
      }}
      onPointerLeave={() => {
        if (!dragRef.current) setOverThumb(false);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { startY: e.clientY, startVal: value };
        setDragging(true);
        setOverThumb(true);
        if (!e.shiftKey) updateFromPointer(e.clientY, false);
      }}
      onPointerUp={(e) => {
        dragRef.current = null;
        setDragging(false);
        setOverThumb(isPointerOnThumb(e));
      }}
      onPointerCancel={() => {
        dragRef.current = null;
        setDragging(false);
        setOverThumb(false);
      }}
      onLostPointerCapture={() => {
        dragRef.current = null;
        setDragging(false);
      }}
      onKeyDown={(e) => {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        if (e.key === 'Home') { onChange(min); return; }
        if (e.key === 'End') { onChange(max); return; }
        const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1;
        onChange(quantize(value + dir * step));
      }}
    >
      <div className="xvp-vfader-rail" aria-hidden="true">
        <div className="xvp-vfader-fill" style={{ height: `${norm * 100}%` }} />
        <div className="xvp-vfader-thumb" style={{ bottom: `${norm * 100}%` }} />
      </div>
    </div>
  );
}

export function VoxModal(p: Props) {
  const { lang } = useI18n();
  const T = createTx(lang);
  const power = useEffectPower();
  const doc = p.document;
  const label = 'Z-VoX';

  const panelHostRef = useRef<HTMLDivElement | null>(null);
  const [settings, setSettings] = useState<VoxSettings>(() => buildInitialVoxState(p.rackManaged?.initialParams));
  const [userPresets, setUserPresets] = useState<UserVoxPreset[]>(() => loadUserPresets());
  const [activePreset, setActivePreset] = useState<string>('neutral');
  const [savingPreset, setSavingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [presetHighlightIdx, setPresetHighlightIdx] = useState(0);
  const [duckFlash, setDuckFlash] = useState<{ rev: boolean; dly: boolean }>({ rev: false, dly: false });
  const presetDropdownRef = useRef<HTMLDivElement | null>(null);
  const presetTriggerRef = useRef<HTMLButtonElement | null>(null);
  const duckTimerRef = useRef<{ rev: number | null; dly: number | null }>({ rev: null, dly: null });

  const flashDuck = (which: 'rev' | 'dly') => {
    setDuckFlash((prev) => ({ ...prev, [which]: true }));
    const prevTimer = duckTimerRef.current[which];
    if (prevTimer !== null) window.clearTimeout(prevTimer);
    duckTimerRef.current[which] = window.setTimeout(() => {
      setDuckFlash((prev) => ({ ...prev, [which]: false }));
      duckTimerRef.current[which] = null;
    }, 950);
  };

  useEffect(() => () => {
    if (duckTimerRef.current.rev !== null) window.clearTimeout(duckTimerRef.current.rev);
    if (duckTimerRef.current.dly !== null) window.clearTimeout(duckTimerRef.current.dly);
  }, []);

  useEffect(() => {
    if (!presetMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (presetDropdownRef.current && !presetDropdownRef.current.contains(e.target as Node)) {
        setPresetMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPresetMenuOpen(false);
        presetTriggerRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [presetMenuOpen]);

  const [blockModes, setBlockModes] = useState({
    dyn: 'opto-fet',
    tone: 'modern',
    space: 'dark-hall',
    sfx: 'pitch-widener',
  });
  const [soloCol, setSoloCol] = useState<ColId | null>(null);

  // Moteur BPM interne silencieux (aucun affichage BPM en haut à droite, synchro rythmique préservée)
  const docBpm = doc.bpmInfo?.bpm ?? 0;
  const [syncBpm, setSyncBpm] = useState<number>(() => Math.max(20, Math.min(320, Math.round(docBpm > 0 ? docBpm : 120))));
  const [delaySync, setDelaySync] = useState(true);
  const [delayDivIdx, setDelayDivIdx] = useState(() => Math.max(0, VOX_DIVISIONS.findIndex((d) => d.id === '1/4')));
  const [modSync, setModSync] = useState(false);
  const [modDiv, setModDiv] = useState('1/2');

  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [pastLen, setPastLen] = useState(0);
  const [futureLen, setFutureLen] = useState(0);

  const pastRef = useRef<VoxSettings[]>([]);
  const futureRef = useRef<VoxSettings[]>([]);
  const soloSavedRef = useRef<Record<VoxModuleId, boolean> | null>(null);
  const rackSyncReadyRef = useRef(false);
  const callbacks = useRef(p);
  callbacks.current = p;
  const liveChainRef = useRef<VoxCompositeSlotHandle | null>(null);
  const eqCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const grBarRef = useRef<HTMLDivElement | null>(null);
  const dsBarRef = useRef<HTMLDivElement | null>(null);
  const vrbInRef = useRef<HTMLDivElement | null>(null);
  const vrbDuckRef = useRef<HTMLDivElement | null>(null);
  const vrbOutRef = useRef<HTMLDivElement | null>(null);
  const dlyInRef = useRef<HTMLDivElement | null>(null);
  const dlyDuckRef = useRef<HTMLDivElement | null>(null);
  const dlyOutRef = useRef<HTMLDivElement | null>(null);
  const inDbRef = useRef<HTMLSpanElement | null>(null);
  const outDbRef = useRef<HTMLSpanElement | null>(null);
  const inLedsRef = useRef<(HTMLSpanElement | null)[]>([]);
  const outLedsRef = useRef<(HTMLSpanElement | null)[]>([]);
  const latestSettingsRef = useRef(settings);
  latestSettingsRef.current = settings;
  const latestPowerRef = useRef(power.on);
  latestPowerRef.current = power.on;
  const delaySyncRef = useRef(delaySync);
  delaySyncRef.current = delaySync;
  const delayDivIdxRef = useRef(delayDivIdx);
  delayDivIdxRef.current = delayDivIdx;
  const wheelNumHandlersRef = useRef<Record<string, (dir: 1 | -1, fine: boolean) => void>>({});

  const range = useMemo(() => {
    const r = targetRange(doc.selection, doc.channels[0]?.length ?? 0);
    return { start: r.start, end: r.end };
  }, [doc]);
  const source = useMemo(() => doc.channels.map((ch) => ch.subarray(range.start, range.end)), [doc, range]);
  const n = source[0]?.length ?? 0;

  // Molette déterministe sur TOUS les potentiomètres `.zonyx-knob` (y compris les 4 petits potards d'en-tête)
  // Bloque le scroll de la fenêtre et transmet la commande au slider natif de Knob (`EffectControls.tsx`).
  useEffect(() => {
    const host = panelHostRef.current;
    if (!host) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.deltaY === 0 || !(e.target instanceof Element)) return;
      const numWrap = e.target.closest<HTMLElement>('[data-xvp-wheel-num]');
      if (numWrap) {
        const key = numWrap.getAttribute('data-xvp-wheel-num');
        const handler = key ? wheelNumHandlersRef.current[key] : undefined;
        if (!handler) return;
        e.preventDefault();
        e.stopPropagation();
        handler(e.deltaY < 0 ? 1 : -1, e.shiftKey);
        return;
      }
      const knobWrap = e.target.closest<HTMLElement>('.zonyx-knob');
      if (!knobWrap) return;
      const slider = knobWrap.querySelector<HTMLElement>('[role="slider"]');
      if (!slider || slider.getAttribute('aria-disabled') === 'true') return;
      e.preventDefault();
      e.stopPropagation();
      const key = e.deltaY < 0 ? 'ArrowUp' : 'ArrowDown';
      slider.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
    };
    host.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => host.removeEventListener('wheel', onWheel, true);
  }, []);

  // Historique strictement limité à 10 étapes Undo / 10 étapes Redo
  const pushHistory = (prev: VoxSettings) => {
    pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), cloneVoxSettings(prev)];
    futureRef.current = [];
    setPastLen(pastRef.current.length);
    setFutureLen(0);
  };

  const commitSettings = (updater: (prev: VoxSettings) => VoxSettings) => {
    setSettings((prev) => {
      pushHistory(prev);
      return updater(prev);
    });
  };

  const handleUndo = () => {
    if (pastRef.current.length === 0) return;
    const prev = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [cloneVoxSettings(latestSettingsRef.current), ...futureRef.current].slice(0, MAX_HISTORY);
    setPastLen(pastRef.current.length);
    setFutureLen(futureRef.current.length);
    setSettings(prev);
  };

  const handleRedo = () => {
    if (futureRef.current.length === 0) return;
    const next = futureRef.current[0];
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), cloneVoxSettings(latestSettingsRef.current)];
    setPastLen(pastRef.current.length);
    setFutureLen(futureRef.current.length);
    setSettings(next);
  };

  const getSlot = (id: VoxModuleId): VoxModuleSlot =>
    settings.modules.find((m) => m.id === id) ?? DEFAULT_VOX_SETTINGS.modules.find((m) => m.id === id)!;

  // Détection BPM automatique en arrière-plan (référence Z-Delay, sans affichage encombrant en haut à droite)
  useEffect(() => {
    const applyBpm = (bpmVal: number) => {
      const rounded = Math.max(20, Math.min(320, Math.round(bpmVal)));
      setSyncBpm(rounded);
      if (delaySyncRef.current) {
        const divId = VOX_DIVISIONS[delayDivIdxRef.current]?.id ?? '1/4';
        const ms = Math.max(1, Math.min(2000, voxDivisionToMs(divId, rounded, '4/4')));
        setSettings((prev) => ({
          ...prev,
          mode: 'advanced',
          modules: prev.modules.map((m) =>
            m.id === 'delay' ? { ...m, params: { ...m.params, bpm: rounded, syncBpm: false, timeMsL: ms, timeMsR: ms } } : m
          ),
        }));
      }
    };
    if (docBpm > 0) {
      applyBpm(docBpm);
      return;
    }
    if (!n) return;
    let cancelled = false;
    let worker: Worker | null = null;
    let guard = 0;
    try {
      worker = new Worker(new URL('../audio/delayBpm.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<{ bpm?: number }>) => {
        if (cancelled) return;
        const val = event.data.bpm;
        if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
          applyBpm(val);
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
      guard = window.setTimeout(() => { worker?.terminate(); worker = null; }, 30000);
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
  }, [doc, docBpm, n, range.start, range.end]);

  // Chaîne temps réel persistante (lecture continue sans coupure)
  useEffect(() => {
    const rack = callbacks.current.rackManaged;
    if (rack) return;
    let alive = true;
    let handle: VoxCompositeSlotHandle | null = null;
    (async () => {
      const created = await createVoxRealtimeChain(audioEngine, { ...latestSettingsRef.current, mode: 'advanced' });
      if (!alive) {
        created?.dispose();
        return;
      }
      if (!created) return;
      handle = created;
      liveChainRef.current = created;
      created.updateParams({ ...latestSettingsRef.current, mode: 'advanced' }, { immediate: true, bypass: !latestPowerRef.current });
      audioEngine.setLiveInsertEndpoints(created.input, created.output, {
        latencySamples: created.getLatencySamples(),
        bypassed: !latestPowerRef.current,
        rampMs: 0,
      });
    })();
    return () => {
      alive = false;
      audioEngine.clearLiveInsertChain(0);
      if (handle) {
        handle.dispose();
        if (liveChainRef.current === handle) liveChainRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const rack = callbacks.current.rackManaged;
    if (rack) {
      if (!rackSyncReadyRef.current) {
        rackSyncReadyRef.current = true;
        return;
      }
      syncRackManagedSlot(rack, { ...settings, mode: 'advanced' });
      return;
    }
    const chain = liveChainRef.current;
    if (chain) {
      chain.updateParams({ ...settings, mode: 'advanced' }, { bypass: !power.on });
      audioEngine.setLiveInsertLatencySamples(chain.getLatencySamples());
      audioEngine.setLiveInsertBypass(!power.on, 8);
    }
  }, [settings, power.on]);

  // Boucle graphique : courbe EQ + halo lumineux AIR+ coin haut-droit + vumètres live
  useEffect(() => {
    const budget = resolveVisualQualityBudget(readVisualQualityMode());
    let lastEqDraw = 0;
    let lastHud = 0;

    const draw = (now: number) => {
      const s = latestSettingsRef.current;
      const enabled = latestPowerRef.current;
      const playing = audioEngine.isPlaying;
      const eq = s.modules.find((m) => m.id === 'eq');
      const comp = s.modules.find((m) => m.id === 'compressor');
      const deess = s.modules.find((m) => m.id === 'deesser');
      const dly = s.modules.find((m) => m.id === 'delay');
      const rev = s.modules.find((m) => m.id === 'reverb');

      if (now - lastEqDraw > 48) {
        lastEqDraw = now;
        const cv = eqCanvasRef.current;
        if (cv && eq) {
          const rect = cv.getBoundingClientRect();
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const w = Math.max(120, Math.round(rect.width));
          const h = Math.max(60, Math.round(rect.height));
          if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
            cv.width = Math.round(w * dpr);
            cv.height = Math.round(h * dpr);
          }
          const ctx = cv.getContext('2d');
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.fillStyle = '#06040a';
            ctx.fillRect(0, 0, w, h);

            const airVal = Number(eq.params.airDb ?? 0);
            const activeEq = eq.enabled && enabled && eq.mix > 0.001;
            if (activeEq && airVal > 0.05) {
              const norm = Math.max(0, Math.min(1, airVal / 12));
              const gx = w * 0.94;
              const gy = h * 0.08;
              const halo = ctx.createRadialGradient(gx, gy, 2, gx, gy, w * 0.72);
              halo.addColorStop(0, `rgba(255, 246, 232, ${(0.3 * norm).toFixed(3)})`);
              halo.addColorStop(0.24, `rgba(255, 153, 0, ${(0.38 * norm).toFixed(3)})`);
              halo.addColorStop(0.58, `rgba(57, 255, 20, ${(0.16 * norm).toFixed(3)})`);
              halo.addColorStop(1, 'rgba(6, 4, 10, 0)');
              ctx.fillStyle = halo;
              ctx.fillRect(0, 0, w, h);

              const rim = ctx.createLinearGradient(w * 0.45, 0, w, 0);
              rim.addColorStop(0, 'rgba(255, 153, 0, 0)');
              rim.addColorStop(1, `rgba(255, 246, 232, ${(0.65 * norm).toFixed(3)})`);
              ctx.strokeStyle = rim;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(w * 0.45, 0.5);
              ctx.lineTo(w - 0.5, 0.5);
              ctx.stroke();
            }

            ctx.strokeStyle = 'rgba(255, 153, 0, 0.16)';
            ctx.lineWidth = 1;
            for (let i = 1; i <= 3; i++) {
              const x = (w / 4) * i;
              ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
            }
            ctx.beginPath(); ctx.moveTo(0, h * 0.5); ctx.lineTo(w, h * 0.5); ctx.stroke();

            if (playing && enabled) {
              const snap = audioEngine.readWaveformSnapshot();
              if (snap && snap.length > 2) {
                ctx.strokeStyle = 'rgba(255, 184, 77, 0.42)';
                ctx.lineWidth = 1.1;
                ctx.beginPath();
                for (let i = 0; i < snap.length; i += 4) {
                  const x = (i / (snap.length - 1)) * w;
                  const y = h * 0.5 - Math.max(-1, Math.min(1, snap[i])) * h * 0.34;
                  if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                }
                ctx.stroke();
              }
            }

            const bands = buildVoxEqBands(doc.sampleRate || 48000, eq.params);
            ctx.beginPath();
            for (let x = 0; x <= w; x += 2) {
              const f = 40 * Math.pow(20000 / 40, x / w);
              const db = activeEq ? eqBandResponse(bands, doc.sampleRate || 48000, f) * (eq.mix / 100) : 0;
              const y = h * 0.5 - (Math.max(-14, Math.min(14, db)) / 14) * (h * 0.42);
              if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = activeEq ? '#ff9900' : '#655680';
            ctx.lineWidth = 2.2;
            ctx.stroke();

            ctx.font = '700 8px system-ui,sans-serif';
            ctx.fillStyle = 'rgba(220,210,245,0.62)';
            ctx.fillText('+12 dB', 4, 10);
            ctx.fillText('0 dB', 4, h * 0.5 - 3);
            ctx.fillText('-12 dB', 4, h - 14);
            ctx.fillStyle = '#ff9900';
            ctx.fillText('ANALYSEUR', 4, h - 4);
            ctx.fillStyle = 'rgba(220,210,245,0.58)';
            ctx.fillText('180Hz', w * 0.28, h - 4);
            ctx.fillText('1kHz', w * 0.56, h - 4);
            ctx.fillText('5kHz', w * 0.8, h - 4);
          }
        }
      }

      if (now - lastHud > 75) {
        lastHud = now;
        const m = audioEngine.readLiveMeters();
        const pkIn = Math.max(m.leftPeak, m.rightPeak);
        const inLin = Math.pow(10, (s.inputGainDb ?? 0) / 20);
        const inDb = playing && pkIn > 1e-5 ? 20 * Math.log10(pkIn * inLin) : -120;
        const outDb = playing && liveChainRef.current ? liveChainRef.current.getOutputPeakDb() : inDb;
        const sigNorm = dbToPct(inDb) / 100;

        const th = Number(comp?.params.threshold ?? 0);
        const ratio = Math.max(1, Number(comp?.params.ratio ?? 1));
        const overDb = comp?.enabled && enabled ? Math.max(0, inDb - th) : 0;
        const grPct = Math.min(100, (overDb * (1 - 1 / ratio) / 24) * 100);
        const dsAmt = deess?.enabled && enabled ? Number(deess.params.processing ?? 0) : 0;
        const dsPct = Math.min(100, (dsAmt / 100) * sigNorm * 95);

        if (grBarRef.current) grBarRef.current.style.height = `${grPct}%`;
        if (dsBarRef.current) dsBarRef.current.style.height = `${dsPct}%`;

        const revOn = Boolean(rev?.enabled && enabled && rev.mix > 0);
        const dlyOn = Boolean(dly?.enabled && enabled && dly.mix > 0);
        const revLvl = revOn ? Math.min(100, sigNorm * (rev?.mix ?? 0)) : 0;
        const dlyLvl = dlyOn ? Math.min(100, sigNorm * (dly?.mix ?? 0)) : 0;
        const revDuckPct = revOn ? Math.min(100, sigNorm * Number(rev?.params.ducking ?? 0)) : 0;
        const dlyDuckPct = dlyOn ? Math.min(100, sigNorm * Number(dly?.params.ducking ?? 0)) : 0;

        if (vrbInRef.current) vrbInRef.current.style.height = `${revOn ? sigNorm * 90 : 0}%`;
        if (vrbDuckRef.current) vrbDuckRef.current.style.height = `${revDuckPct}%`;
        if (vrbOutRef.current) vrbOutRef.current.style.height = `${revLvl}%`;
        if (dlyInRef.current) dlyInRef.current.style.height = `${dlyOn ? sigNorm * 90 : 0}%`;
        if (dlyDuckRef.current) dlyDuckRef.current.style.height = `${dlyDuckPct}%`;
        if (dlyOutRef.current) dlyOutRef.current.style.height = `${dlyLvl}%`;

        updateLedRail(inLedsRef.current, inDb);
        updateLedRail(outLedsRef.current, outDb);
        if (inDbRef.current) inDbRef.current.textContent = inDb <= -80 ? '-∞ dB' : `${inDb.toFixed(1)} dB`;
        if (outDbRef.current) outDbRef.current.textContent = outDb <= -80 ? '-∞ dB' : `${outDb.toFixed(1)} dB`;
      }
    };

    const loop = createVisualLoop({ targetFps: budget.targetFps, onDraw: draw });
    loop.start();
    return () => loop.stop();
  }, [doc.sampleRate]);

  // Presets globaux & personnels
  const allPresetOptions = useMemo(
    () => [
      { id: 'neutral', label: T('Défaut (neutre)', 'Default (neutral)'), kind: 'factory' as const },
      ...VOX_PRESETS.filter((pr) => pr.id !== 'neutral').map((pr) => ({
        id: pr.id,
        label: tx(pr.labelFr, pr.labelEn, lang),
        kind: 'factory' as const,
      })),
      ...userPresets.map((up) => ({ id: up.id, label: `★ ${up.name}`, kind: 'user' as const })),
    ],
    [lang, userPresets]
  );

  const applyPreset = (id: string) => {
    const userFound = userPresets.find((up) => up.id === id);
    if (userFound) {
      setActivePreset(id);
      setSoloCol(null);
      soloSavedRef.current = null;
      commitSettings(() => cloneVoxSettings(userFound.settings));
      return;
    }
    if (id === 'neutral') {
      setActivePreset('neutral');
      setSoloCol(null);
      soloSavedRef.current = null;
      setBlockModes({ dyn: 'opto-fet', tone: 'modern', space: 'dark-hall', sfx: 'pitch-widener' });
      commitSettings(() => ({
        mode: 'advanced',
        macros: { ...DEFAULT_VOX_SETTINGS.macros },
        modules: DEFAULT_VOX_SETTINGS.modules.map((m) => ({ ...m, params: { ...m.params } })),
        inputGainDb: 0,
        outputGainDb: 0,
      }));
      return;
    }
    const found = VOX_PRESETS.find((pr) => pr.id === id);
    if (!found) return;
    setActivePreset(id);
    setSoloCol(null);
    soloSavedRef.current = null;
    commitSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      macros: { ...DEFAULT_VOX_SETTINGS.macros },
      modules: buildVoxChainFromMacros(found.macros),
      outputGainDb: found.outputGainDb,
    }));
  };

  const stepGlobalPreset = (dir: -1 | 1) => {
    const idx = allPresetOptions.findIndex((o) => o.id === activePreset);
    const nextIdx = idx < 0
      ? (dir > 0 ? 0 : allPresetOptions.length - 1)
      : (idx + dir + allPresetOptions.length) % allPresetOptions.length;
    applyPreset(allPresetOptions[nextIdx].id);
  };

  const confirmSaveUserPreset = () => {
    const trimmed = newPresetName.trim();
    if (!trimmed) {
      setSavingPreset(false);
      return;
    }
    const id = `user-${Date.now()}`;
    const nextList = [...userPresets, { id, name: trimmed, settings: cloneVoxSettings(settings) }];
    setUserPresets(nextList);
    saveUserPresets(nextList);
    setActivePreset(id);
    setNewPresetName('');
    setSavingPreset(false);
  };

  const updateModule = (id: VoxModuleId, patch: Partial<VoxModuleSlot>) => {
    setActivePreset('custom');
    commitSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
  };

  const updateModuleParam = (id: VoxModuleId, key: string, value: number | string | boolean, autoEnable = false) => {
    setActivePreset('custom');
    setSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) =>
        m.id === id ? { ...m, enabled: autoEnable ? true : m.enabled, params: { ...m.params, [key]: value } } : m
      ),
    }));
  };

  const applyDynMode = (id: string) => {
    const mode = DYN_MODES.find((x) => x.id === id);
    if (!mode) return;
    setBlockModes((prev) => ({ ...prev, dyn: id }));
    setActivePreset('custom');
    commitSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) =>
        m.id === 'compressor' ? { ...m, enabled: mode.enabled, mix: mode.mix ?? m.mix, params: { ...m.params, ...mode.params } } : m
      ),
    }));
  };

  const applyToneMode = (id: string) => {
    const mode = TONE_MODES.find((x) => x.id === id);
    if (!mode) return;
    setBlockModes((prev) => ({ ...prev, tone: id }));
    setActivePreset('custom');
    commitSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) =>
        m.id === 'eq' ? { ...m, enabled: mode.enabled, mix: mode.mix ?? m.mix, params: { ...m.params, ...mode.params } } : m
      ),
    }));
  };

  const applySpaceMode = (id: string) => {
    const mode = SPACE_MODES.find((x) => x.id === id);
    if (!mode) return;
    setBlockModes((prev) => ({ ...prev, space: id }));
    setActivePreset('custom');
    const divId = VOX_DIVISIONS[delayDivIdx]?.id ?? '1/4';
    const syncMs = Math.max(1, Math.min(2000, voxDivisionToMs(divId, syncBpm, '4/4')));
    commitSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) => {
        if (m.id === 'delay') {
          return {
            ...m,
            enabled: mode.delayEnabled,
            mix: mode.delayMix,
            params: { ...m.params, ...mode.delayParams, syncBpm: false, bpm: syncBpm, timeMsL: syncMs, timeMsR: syncMs },
          };
        }
        if (m.id === 'reverb') {
          return { ...m, enabled: mode.reverbEnabled, mix: mode.reverbMix, params: { ...m.params, ...mode.reverbParams } };
        }
        return m;
      }),
    }));
  };

  const applySfxMode = (id: string) => {
    const mode = SFX_MODES.find((x) => x.id === id);
    if (!mode) return;
    setBlockModes((prev) => ({ ...prev, sfx: id }));
    setActivePreset('custom');
    commitSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) =>
        m.id === 'clipper' ? { ...m, enabled: mode.enabled, mix: mode.mix ?? m.mix, params: { ...m.params, ...mode.params } } : m
      ),
    }));
  };

  const stepBlockMode = (col: ColId, dir: -1 | 1) => {
    if (col === 'dyn') {
      const i = Math.max(0, DYN_MODES.findIndex((x) => x.id === blockModes.dyn));
      applyDynMode(DYN_MODES[(i + dir + DYN_MODES.length) % DYN_MODES.length].id);
    } else if (col === 'tone') {
      const i = Math.max(0, TONE_MODES.findIndex((x) => x.id === blockModes.tone));
      applyToneMode(TONE_MODES[(i + dir + TONE_MODES.length) % TONE_MODES.length].id);
    } else if (col === 'space') {
      const i = Math.max(0, SPACE_MODES.findIndex((x) => x.id === blockModes.space));
      applySpaceMode(SPACE_MODES[(i + dir + SPACE_MODES.length) % SPACE_MODES.length].id);
    } else {
      const i = Math.max(0, SFX_MODES.findIndex((x) => x.id === blockModes.sfx));
      applySfxMode(SFX_MODES[(i + dir + SFX_MODES.length) % SFX_MODES.length].id);
    }
  };

  const colModules: Record<ColId, VoxModuleId[]> = {
    dyn: ['compressor', 'deesser'],
    tone: ['eq'],
    space: ['delay', 'reverb'],
    sfx: ['clipper'],
  };

  const toggleSolo = (col: ColId) => {
    if (soloCol === col) {
      const saved = soloSavedRef.current;
      soloSavedRef.current = null;
      setSoloCol(null);
      if (saved) {
        setSettings((prev) => ({
          ...prev,
          mode: 'advanced',
          modules: prev.modules.map((m) => ({ ...m, enabled: saved[m.id] ?? m.enabled })),
        }));
      }
      return;
    }
    if (!soloSavedRef.current) {
      const map = {} as Record<VoxModuleId, boolean>;
      for (const m of settings.modules) map[m.id] = m.enabled;
      soloSavedRef.current = map;
    }
    const targetIds = new Set<VoxModuleId>(colModules[col]);
    setSoloCol(col);
    setSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) => ({ ...m, enabled: targetIds.has(m.id) })),
    }));
  };

  // Réglages SPACE garantissant un signal wet réel (Reverb & Delay Stéréo / Ping-Pong / Mono)
  const setReverbMix = (v: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(v)));
    const mode = SPACE_MODES.find((x) => x.id === blockModes.space) ?? SPACE_MODES[0];
    setActivePreset('custom');
    setSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) => {
        if (m.id !== 'reverb') return m;
        const curRev = Number(m.params.reverb ?? 0);
        const curRefl = Number(m.params.reflections ?? 0);
        const needInit = curRev <= 0.001 && curRefl <= 0.001;
        return {
          ...m,
          enabled: pct > 0,
          mix: pct,
          params: needInit ? { ...m.params, ...mode.reverbParams, direct: 100 } : { ...m.params, direct: 100 },
        };
      }),
    }));
  };

  const setDelayMix = (v: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(v)));
    const divId = VOX_DIVISIONS[delayDivIdx]?.id ?? '1/4';
    const ms = delaySync
      ? Math.max(1, Math.min(2000, voxDivisionToMs(divId, syncBpm, '4/4')))
      : Math.max(1, Math.min(2000, Number(getSlot('delay').params.timeMsL ?? 250)));
    setActivePreset('custom');
    setSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) => {
        if (m.id !== 'delay') return m;
        const curWet = Number(m.params.wet ?? 0);
        const rawMode = m.params.mode === 'pingpong' ? 'ping-pong' : (m.params.mode || 'stereo');
        return {
          ...m,
          enabled: pct > 0,
          mix: pct,
          params: {
            ...m.params,
            mode: rawMode,
            syncBpm: false,
            bpm: syncBpm,
            timeMsL: ms,
            timeMsR: ms,
            wet: curWet > 0.001 ? curWet : 80,
          },
        };
      }),
    }));
  };

  const syncDelayTime = (nextSync: boolean, nextIdx: number, nextBpm: number, ensureAudible = false) => {
    const divId = VOX_DIVISIONS[nextIdx]?.id ?? '1/4';
    const ms = nextSync
      ? Math.max(1, Math.min(2000, voxDivisionToMs(divId, nextBpm, '4/4')))
      : Math.max(1, Math.min(2000, Number(getSlot('delay').params.timeMsL ?? 250)));
    setActivePreset('custom');
    setSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) => {
        if (m.id !== 'delay') return m;
        const curWet = Number(m.params.wet ?? 0);
        const rawMode = m.params.mode === 'pingpong' ? 'ping-pong' : (m.params.mode || 'stereo');
        const nextEnabled = ensureAudible ? true : m.enabled;
        const nextMix = ensureAudible && (!m.enabled || m.mix <= 0) ? 35 : m.mix;
        return {
          ...m,
          enabled: nextEnabled,
          mix: nextMix,
          params: {
            ...m.params,
            mode: rawMode,
            syncBpm: false,
            bpm: nextBpm,
            timeMsL: ms,
            timeMsR: ms,
            wet: nextEnabled ? (curWet > 0.001 ? curWet : 80) : curWet,
          },
        };
      }),
    }));
  };

  const cycleDelayMode = () => {
    const curRaw = getSlot('delay').params.mode;
    const cur = curRaw === 'pingpong' ? 'ping-pong' : curRaw;
    const next = cur === 'stereo' ? 'ping-pong' : cur === 'ping-pong' ? 'mono' : 'stereo';
    const divId = VOX_DIVISIONS[delayDivIdx]?.id ?? '1/4';
    const ms = delaySync
      ? Math.max(1, Math.min(2000, voxDivisionToMs(divId, syncBpm, '4/4')))
      : Math.max(1, Math.min(2000, Number(getSlot('delay').params.timeMsL ?? 250)));
    setActivePreset('custom');
    setSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) => {
        if (m.id !== 'delay') return m;
        const curWet = Number(m.params.wet ?? 0);
        return {
          ...m,
          enabled: true,
          mix: !m.enabled || m.mix <= 0 ? 35 : m.mix,
          params: {
            ...m.params,
            mode: next,
            syncBpm: false,
            bpm: syncBpm,
            timeMsL: ms,
            timeMsR: ms,
            pan: 0,
            width: next === 'ping-pong' ? 135 : Number(m.params.width ?? 115),
            wet: curWet > 0.001 ? curWet : 80,
          },
        };
      }),
    }));
  };

  const syncModRate = (nextSync: boolean, nextDiv: string, nextBpm: number) => {
    const sfxType = (getSlot('clipper').params.sfxType as VoxSfxType) ?? 'sat';
    const hz = nextSync ? voxDivisionToLfoHz(nextDiv, nextBpm, '4/4') : (sfxType === 'chorus' ? 0.65 : 0.45);
    setActivePreset('custom');
    setSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) =>
        m.id === 'clipper' ? { ...m, params: { ...m.params, rateHz: hz } } : m
      ),
    }));
  };

  const apply = () => {
    if (callbacks.current.rackManaged) {
      syncRackManagedSlot(callbacks.current.rackManaged, { ...settings, mode: 'advanced' });
      callbacks.current.onClose();
      return;
    }
    if (!n || applying || isVoxNeutral(settings)) return;
    setApplying(true);
    setError('');
    try {
      audioEngine.clearLiveInsertChain(0);
      if (liveChainRef.current) {
        try { liveChainRef.current.dispose(); } catch { /* ignore */ }
        liveChainRef.current = null;
      }
      const res = processVox(source, doc.sampleRate, { ...settings, mode: 'advanced' });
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

  const compSlot = getSlot('compressor');
  const deessSlot = getSlot('deesser');
  const eqSlot = getSlot('eq');
  const delaySlot = getSlot('delay');
  const reverbSlot = getSlot('reverb');
  const sfxSlot = getSlot('clipper');

  const sfxType = (sfxSlot.params.sfxType as VoxSfxType) ?? 'widen';
  const sfxIsMod = sfxType === 'chorus' || sfxType === 'phaser';
  const sfxIsModOrWide = sfxIsMod || sfxType === 'widen';
  const dynEnabled = compSlot.enabled || deessSlot.enabled;
  const spaceEnabled = (delaySlot.enabled && delaySlot.mix > 0) || (reverbSlot.enabled && reverbSlot.mix > 0);
  const spaceMix = Math.max(delaySlot.enabled ? delaySlot.mix : 0, reverbSlot.enabled ? reverbSlot.mix : 0);
  const compDisplayMix = compSlot.enabled ? Math.round(compSlot.mix) : 0;
  const eqDisplayMix = eqSlot.enabled ? Math.round(eqSlot.mix) : 0;
  const reverbDisplayMix = reverbSlot.enabled ? Math.round(reverbSlot.mix) : 0;
  const delayDisplayMix = delaySlot.enabled ? Math.round(delaySlot.mix) : 0;
  const sfxDisplayMix = sfxSlot.enabled ? Math.round(sfxSlot.mix) : 0;

  const compPct = Math.round(Math.max(0, Math.min(100, (Math.abs(Math.min(0, Number(compSlot.params.threshold ?? 0))) / 42) * 100)));
  const deessPct = Math.round(Math.max(0, Math.min(100, Number(deessSlot.params.processing ?? 0))));
  const sfxPct = sfxIsModOrWide
    ? Math.round(Math.max(0, Math.min(100, Number(sfxSlot.params.sfxDepth ?? 0))))
    : Math.round(Math.max(0, Math.min(100, (Number(sfxSlot.params.driveDb ?? 0) / 18) * 100)));
  const delayDiv = VOX_DIVISIONS[delayDivIdx] ?? VOX_DIVISIONS[4];
  const delayMsFree = Math.round(Math.max(1, Math.min(2000, Number(delaySlot.params.timeMsL ?? 250))));
  const rawDelayMode = delaySlot.params.mode === 'pingpong' ? 'ping-pong' : (delaySlot.params.mode as string) || 'stereo';
  const delayModeLabel = rawDelayMode === 'ping-pong' ? 'PP' : rawDelayMode === 'mono' ? 'MN' : 'ST';

  const toggleColPower = (col: ColId) => {
    if (soloCol === col) { toggleSolo(col); return; }
    if (col === 'dyn') {
      const next = !dynEnabled;
      commitSettings((prev) => ({
        ...prev,
        mode: 'advanced',
        modules: prev.modules.map((m) => (m.id === 'compressor' || m.id === 'deesser' ? { ...m, enabled: next } : m)),
      }));
    } else if (col === 'tone') {
      updateModule('eq', { enabled: !eqSlot.enabled });
    } else if (col === 'space') {
      const next = !spaceEnabled;
      const mode = SPACE_MODES.find((x) => x.id === blockModes.space) ?? SPACE_MODES[0];
      const divId = VOX_DIVISIONS[delayDivIdx]?.id ?? '1/4';
      const ms = Math.max(1, Math.min(2000, voxDivisionToMs(divId, syncBpm, '4/4')));
      commitSettings((prev) => ({
        ...prev,
        mode: 'advanced',
        modules: prev.modules.map((m) => {
          if (m.id === 'delay') {
            const wetNow = Number(m.params.wet ?? 0);
            return {
              ...m,
              enabled: next,
              mix: next ? (m.mix <= 0 ? 35 : m.mix) : m.mix,
              params: next
                ? { ...m.params, ...mode.delayParams, syncBpm: false, bpm: syncBpm, timeMsL: ms, timeMsR: ms, wet: wetNow > 0.001 ? wetNow : 80 }
                : m.params,
            };
          }
          if (m.id === 'reverb') {
            const revNow = Number(m.params.reverb ?? 0);
            return {
              ...m,
              enabled: next,
              mix: next ? (m.mix <= 0 ? 45 : m.mix) : m.mix,
              params: next && revNow <= 0.001 ? { ...m.params, ...mode.reverbParams, direct: 100 } : m.params,
            };
          }
          return m;
        }),
      }));
    } else {
      updateModule('clipper', { enabled: !sfxSlot.enabled });
    }
  };

  // Mini-potard de volume SPACE : déverrouille et active proprement Reverb & Delay avec paramètres wet valides
  const setSpaceMix = (v: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(v)));
    const mode = SPACE_MODES.find((x) => x.id === blockModes.space) ?? SPACE_MODES[0];
    const divId = VOX_DIVISIONS[delayDivIdx]?.id ?? '1/4';
    const ms = Math.max(1, Math.min(2000, voxDivisionToMs(divId, syncBpm, '4/4')));
    setActivePreset('custom');
    setSettings((prev) => ({
      ...prev,
      mode: 'advanced',
      modules: prev.modules.map((m) => {
        if (m.id === 'reverb') {
          if (pct <= 0) return { ...m, enabled: false, mix: 0 };
          const curRev = Number(m.params.reverb ?? 0);
          const nextMix = spaceMix > 0 && m.enabled ? Math.min(100, Math.round((m.mix / spaceMix) * pct)) : pct;
          return {
            ...m,
            enabled: nextMix > 0,
            mix: nextMix,
            params: curRev <= 0.001 ? { ...m.params, ...mode.reverbParams, direct: 100 } : { ...m.params, direct: 100 },
          };
        }
        if (m.id === 'delay') {
          if (pct <= 0) return { ...m, enabled: false, mix: 0 };
          const curWet = Number(m.params.wet ?? 0);
          const nextMix = spaceMix > 0 && m.enabled ? Math.min(100, Math.round((m.mix / spaceMix) * pct)) : Math.round(pct * 0.75);
          const rawMode = m.params.mode === 'pingpong' ? 'ping-pong' : (m.params.mode || mode.delayParams.mode || 'stereo');
          return {
            ...m,
            enabled: nextMix > 0,
            mix: nextMix,
            params: {
              ...m.params,
              mode: rawMode,
              syncBpm: false,
              bpm: syncBpm,
              timeMsL: ms,
              timeMsR: ms,
              wet: curWet > 0.001 ? curWet : 80,
            },
          };
        }
        return m;
      }),
    }));
  };

  const compRatioVal = Math.max(1, Math.min(12, Number(Number(compSlot.params.ratio ?? 2.5).toFixed(1))));
  const compMakeupVal = Math.max(0, Math.min(16, Number(Number(compSlot.params.makeup ?? 0).toFixed(1))));
  const reverbDuckVal = Math.max(0, Math.min(100, Math.round(Number(reverbSlot.params.ducking ?? 0))));
  const delayDuckVal = Math.max(0, Math.min(100, Math.round(Number(delaySlot.params.ducking ?? 0))));
  const reverbDecayVal = Math.max(0.2, Math.min(6, Number(Number(reverbSlot.params.decay ?? 2.3).toFixed(1))));

  const ratioProg = (compRatioVal - 1) / (12 - 1);
  const makeupProg = compMakeupVal / 16;
  const reverbDuckProg = reverbDuckVal / 100;
  const delayDuckProg = delayDuckVal / 100;
  const reverbDecayProg = (reverbDecayVal - 0.2) / (6 - 0.2);

  const progStyle = (prog: number): React.CSSProperties => {
    const p = Math.max(0, Math.min(1, prog));
    return {
      '--xvp-prog': p.toFixed(3),
      '--xvp-prog-pct': `${(p * 100).toFixed(1)}%`,
    } as React.CSSProperties;
  };

  wheelNumHandlersRef.current = {
    'dyn-rat': (dir, fine) => {
      const step = fine ? 0.1 : 0.5;
      const next = Math.max(1, Math.min(12, Number((compRatioVal + dir * step).toFixed(1))));
      updateModuleParam('compressor', 'ratio', next, true);
    },
    'dyn-mk': (dir, fine) => {
      const step = fine ? 0.1 : 0.5;
      const next = Math.max(0, Math.min(16, Number((compMakeupVal + dir * step).toFixed(1))));
      updateModuleParam('compressor', 'makeup', next, true);
    },
    'space-vrb-duck': (dir, fine) => {
      const step = fine ? 1 : 5;
      const next = Math.max(0, Math.min(100, Math.round(reverbDuckVal + dir * step)));
      updateModuleParam('reverb', 'ducking', next);
      flashDuck('rev');
    },
    'space-dly-duck': (dir, fine) => {
      const step = fine ? 1 : 5;
      const next = Math.max(0, Math.min(100, Math.round(delayDuckVal + dir * step)));
      updateModuleParam('delay', 'ducking', next);
      flashDuck('dly');
    },
    'space-vrb-time': (dir) => {
      const next = Math.max(0.2, Math.min(6, Number((reverbDecayVal + dir * 0.1).toFixed(1))));
      updateModuleParam('reverb', 'decay', next);
    },
  };

  const activeDynMode = DYN_MODES.find((x) => x.id === blockModes.dyn) ?? DYN_MODES[0];
  const activeToneMode = TONE_MODES.find((x) => x.id === blockModes.tone) ?? TONE_MODES[0];
  const activeSpaceMode = SPACE_MODES.find((x) => x.id === blockModes.space) ?? SPACE_MODES[0];
  const activeSfxMode = SFX_MODES.find((x) => x.id === blockModes.sfx) ?? SFX_MODES[0];

  const lowShelfDb = Number(eqSlot.params.lowShelfDb ?? 0);
  const lowMidDb = Number(eqSlot.params.lowMidDb ?? 0);
  const presenceDb = Number(eqSlot.params.presenceDb ?? 0);
  const airDb = Number(eqSlot.params.airDb ?? 0);
  const lowCutHz = Number(eqSlot.params.lowCutHz ?? 0);
  const highCutHz = Number(eqSlot.params.highCutHz ?? 0);
  const inGainSteps = Math.round((settings.inputGainDb ?? 0) * 2);
  const outGainSteps = Math.round(settings.outputGainDb * 2);
  const activePresetLabel =
    activePreset === 'custom'
      ? T('Personnalisé *', 'Custom *')
      : (allPresetOptions.find((o) => o.id === activePreset)?.label ?? T('Défaut (neutre)', 'Default (neutral)'));

  const openPresetMenu = () => {
    const idx = Math.max(0, allPresetOptions.findIndex((o) => o.id === activePreset));
    setPresetHighlightIdx(idx);
    setPresetMenuOpen(true);
  };

  const handlePresetTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!presetMenuOpen) {
        openPresetMenu();
        return;
      }
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setPresetHighlightIdx((i) => (i + delta + allPresetOptions.length) % allPresetOptions.length);
    } else if (e.key === 'Home' && presetMenuOpen) {
      e.preventDefault();
      setPresetHighlightIdx(0);
    } else if (e.key === 'End' && presetMenuOpen) {
      e.preventDefault();
      setPresetHighlightIdx(Math.max(0, allPresetOptions.length - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (presetMenuOpen) {
        const chosen = allPresetOptions[presetHighlightIdx];
        if (chosen) applyPreset(chosen.id);
        setPresetMenuOpen(false);
      } else {
        openPresetMenu();
      }
    } else if (e.key === 'Escape' && presetMenuOpen) {
      e.preventDefault();
      setPresetMenuOpen(false);
    }
  };

  return (
    <div className="zonyx-advanced-backdrop" ref={panelHostRef}>
      <EffectPanel
        className="zonyx-advanced zonyx-studio-fx zonyx-vox-panel xvox-pro"
        exactMin
        minWidth={1020}
        minHeight={580}
        role="dialog"
        aria-modal="false"
        aria-labelledby="vox-modal-title"
      >
        <header>
          <h2 id="vox-modal-title">{label}</h2>
          <button type="button" aria-label={T('Fermer', 'Close')} onClick={p.onClose}>×</button>
        </header>

        <main>
          {error && <p className="zonyx-error" role="alert">{error}</p>}

          {/* ========== TOP CONSOLE BAR (Undo/Redo à gauche des presets | Liste arrondie | ‹ › + espacés) ========== */}
          <div className="xvp-topbar">
            <div className="xvp-top-cluster">
              <div className="xvp-undo-group" role="group" aria-label={T('Historique', 'History')}>
                <button
                  type="button"
                  className="xvp-icon-btn"
                  onClick={handleUndo}
                  disabled={pastLen === 0}
                  title={T(`Annuler (${pastLen}/10)`, `Undo (${pastLen}/10)`)}
                  aria-label={T('Annuler', 'Undo')}
                >
                  ↶
                </button>
                <button
                  type="button"
                  className="xvp-icon-btn"
                  onClick={handleRedo}
                  disabled={futureLen === 0}
                  title={T(`Rétablir (${futureLen}/10)`, `Redo (${futureLen}/10)`)}
                  aria-label={T('Rétablir', 'Redo')}
                >
                  ↷
                </button>
              </div>

              <div className="xvp-preset-area">
                {savingPreset ? (
                  <div className="xvp-preset-save-row">
                    <input
                      className="xvp-preset-save-input"
                      type="text"
                      autoFocus
                      maxLength={40}
                      placeholder={T('Nom du preset…', 'Preset name…')}
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') confirmSaveUserPreset();
                        if (e.key === 'Escape') { setSavingPreset(false); setNewPresetName(''); }
                      }}
                    />
                    <div className="xvp-preset-nav">
                      <button type="button" className="xvp-preset-step" onClick={confirmSaveUserPreset} aria-label={T('Enregistrer le preset', 'Save preset')}>✓</button>
                      <button type="button" className="xvp-preset-step" onClick={() => { setSavingPreset(false); setNewPresetName(''); }} aria-label={T('Annuler', 'Cancel')}>×</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className={`xvp-preset-dropdown${presetMenuOpen ? ' is-open' : ''}`} ref={presetDropdownRef}>
                      <button
                        ref={presetTriggerRef}
                        type="button"
                        role="combobox"
                        aria-label={T('Préréglage global Z-VoX', 'Global Z-VoX preset')}
                        aria-expanded={presetMenuOpen}
                        aria-haspopup="listbox"
                        aria-controls="xvp-preset-listbox"
                        className="xvp-preset-trigger"
                        onClick={() => (presetMenuOpen ? setPresetMenuOpen(false) : openPresetMenu())}
                        onKeyDown={handlePresetTriggerKeyDown}
                      >
                        <span className="xvp-preset-trigger-label">{activePresetLabel}</span>
                        <span className="xvp-preset-chevron" aria-hidden="true">▾</span>
                      </button>
                      {presetMenuOpen && (
                        <div
                          id="xvp-preset-listbox"
                          role="listbox"
                          aria-label={T('Liste des préréglages Z-VoX', 'Z-VoX presets list')}
                          className="xvp-preset-popover"
                        >
                          {allPresetOptions.map((o, idx) => {
                            const selected = o.id === activePreset;
                            const highlighted = idx === presetHighlightIdx;
                            return (
                              <button
                                key={o.id}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                className={`xvp-preset-option${selected ? ' is-selected' : ''}${highlighted ? ' is-highlighted' : ''}`}
                                onMouseEnter={() => setPresetHighlightIdx(idx)}
                                onClick={() => {
                                  applyPreset(o.id);
                                  setPresetMenuOpen(false);
                                  presetTriggerRef.current?.focus();
                                }}
                              >
                                <span className="xvp-preset-option-text">{o.label}</span>
                                {selected && <span className="xvp-preset-option-check" aria-hidden="true">●</span>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="xvp-preset-nav" role="group" aria-label={T('Navigation des presets', 'Preset navigation')}>
                      <button type="button" className="xvp-preset-step" onClick={() => { setPresetMenuOpen(false); stepGlobalPreset(-1); }} title={T('Preset précédent', 'Previous preset')} aria-label={T('Preset précédent', 'Previous preset')}>‹</button>
                      <button type="button" className="xvp-preset-step" onClick={() => { setPresetMenuOpen(false); stepGlobalPreset(1); }} title={T('Preset suivant', 'Next preset')} aria-label={T('Preset suivant', 'Next preset')}>›</button>
                      <button type="button" className="xvp-preset-step is-add" onClick={() => { setPresetMenuOpen(false); setSavingPreset(true); }} title={T('Enregistrer un preset personnel', 'Save personal preset')} aria-label={T('Enregistrer un preset personnel', 'Save personal preset')}>+</button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* ========== 4-COLUMN SPLIT RACK (Rose | Orange | Vert | Bleu — référence Z-Stéréo) ========== */}
          <div className="xvp-rack" role="region" aria-label={T('Console Z-VoX en 4 tranches', 'Z-VoX 4-column console')}>
            {/* ---------- COL 1 : DYNAMICS (Rose) ---------- */}
            <section className={`xvp-col is-dyn ${dynEnabled ? 'is-on' : 'is-off'}`}>
              <div className="xvp-hero">
                <div className="xvp-hero-top">
                  <button type="button" className={`xvp-round-btn is-power ${dynEnabled ? 'is-on' : ''}`} aria-pressed={dynEnabled} aria-label={T('Activer Dynamics', 'Toggle Dynamics')} onClick={() => toggleColPower('dyn')}>⏻</button>
                  <div className="xvp-hero-title-badge"><span className="xvp-hero-title">DYNAMICS</span></div>
                  <button type="button" className={`xvp-round-btn is-solo ${soloCol === 'dyn' ? 'is-on' : ''}`} aria-pressed={soloCol === 'dyn'} aria-label="Solo Dynamics" onClick={() => toggleSolo('dyn')}>S</button>
                </div>
                <div className="xvp-hero-mid">
                  <button type="button" className="xvp-chevron-btn" onClick={() => stepBlockMode('dyn', -1)} aria-label={T('Mode Dynamics précédent', 'Previous Dynamics mode')}>‹</button>
                  <div className="xvp-hero-glyph"><VoxModeGlyph col="dyn" modeId={blockModes.dyn} /></div>
                  <button type="button" className="xvp-chevron-btn" onClick={() => stepBlockMode('dyn', 1)} aria-label={T('Mode Dynamics suivant', 'Next Dynamics mode')}>›</button>
                </div>
                <div className="xvp-hero-bot">
                  <div className="xvp-mode-select-wrap">
                    <span className="xvp-mode-label">≡ {tx(activeDynMode.fr, activeDynMode.en, lang)}</span>
                    <select className="xvp-mode-select" aria-label={T('Modes Dynamics', 'Dynamics modes')} value={blockModes.dyn} onChange={(e) => applyDynMode(e.target.value)}>
                      {DYN_MODES.map((m) => <option key={m.id} value={m.id}>{tx(m.fr, m.en, lang)}</option>)}
                    </select>
                  </div>
                  <div className="xvp-mini-knob" title={T('Volume Dynamics (molette ou glisser)', 'Dynamics Volume (wheel or drag)')}>
                    <Knob
                      small
                      label="Volume Dynamics"
                      value={compDisplayMix}
                      min={0}
                      max={100}
                      step={2}
                      ticks={11}
                      defaultValue={0}
                      display={`${compDisplayMix}%`}
                      onChange={(v) => updateModule('compressor', { mix: v, enabled: v > 0 })}
                    />
                  </div>
                </div>
              </div>

              <div className="xvp-deck">
                <div className="xvp-dyn-layout">
                  <div className="xvp-dyn-meters">
                    <div className="xvp-scale-col" aria-hidden="true">
                      <span>0</span><span>6</span><span>12</span><span>18</span><span>24</span><span>30</span>
                    </div>
                    <div className="xvp-vbar-col" title={T('Réduction de gain compresseur', 'Compressor gain reduction')}>
                      <span className="xvp-vbar-lbl">GR</span>
                      <div className="xvp-vbar-body">
                        <div className="xvp-vbar-track"><div className="xvp-vbar-fill is-down" ref={grBarRef} /></div>
                      </div>
                    </div>
                    <div className="xvp-vbar-col" title={T('Activité De-Esser', 'De-Esser activity')}>
                      <span className="xvp-vbar-lbl">DS</span>
                      <div className="xvp-vbar-body">
                        <div className="xvp-vbar-track"><div className="xvp-vbar-fill is-down" ref={dsBarRef} /></div>
                      </div>
                    </div>
                  </div>

                  <div className="xvp-dyn-knobs">
                    <div className="xvp-knob-stack xvp-knob-sm">
                      <Knob
                        small
                        label="COMP"
                        value={compPct}
                        min={0}
                        max={100}
                        step={2}
                        defaultValue={0}
                        display={`${compPct}%`}
                        onChange={(pct) => updateModuleParam('compressor', 'threshold', -(pct / 100) * 42, pct > 0)}
                      />
                      <div className="xvp-pill-box xvp-dyn-pill-group">
                        <label
                          className={`xvp-inline-slider xvp-wheel-num is-dyn-num${ratioProg > 0 ? ' is-lit' : ''}`}
                          data-xvp-wheel-num="dyn-rat"
                          style={progStyle(ratioProg)}
                          title={T('Ratio compresseur (molette ou saisie)', 'Compressor ratio (mouse wheel or input)')}
                        >
                          <span>RAT</span>
                          <input className="xvp-inline-input" type="number" min={1} max={12} step={0.5} value={compRatioVal} onChange={(e) => updateModuleParam('compressor', 'ratio', Math.max(1, Math.min(12, Number(e.target.value) || 1)), true)} />
                        </label>
                        <span className="xvp-pill-sep">|</span>
                        <label
                          className={`xvp-inline-slider xvp-wheel-num is-dyn-num${makeupProg > 0 ? ' is-lit' : ''}`}
                          data-xvp-wheel-num="dyn-mk"
                          style={progStyle(makeupProg)}
                          title={T('Makeup Gain compresseur (molette ou saisie)', 'Compressor makeup gain (mouse wheel or input)')}
                        >
                          <span>MK</span>
                          <input className="xvp-inline-input" type="number" min={0} max={16} step={0.5} value={compMakeupVal} onChange={(e) => updateModuleParam('compressor', 'makeup', Math.max(0, Math.min(16, Number(e.target.value) || 0)), true)} />
                        </label>
                      </div>
                    </div>

                    <div className="xvp-knob-stack xvp-knob-sm">
                      <Knob
                        small
                        label="DE-ESS"
                        value={deessPct}
                        min={0}
                        max={100}
                        step={2}
                        defaultValue={0}
                        display={`${deessPct}%`}
                        onChange={(pct) => updateModuleParam('deesser', 'processing', pct, pct > 0)}
                      />
                      <button
                        type="button"
                        className={`xvp-deess-band-btn${deessSlot.params.band === 'mid' ? ' is-on' : ''}`}
                        onClick={() => updateModuleParam('deesser', 'band', deessSlot.params.band === 'mid' ? 'high' : 'mid', true)}
                        title={T('Bande ciblée De-Esser (MID / HIGH)', 'De-Esser target band (MID / HIGH)')}
                      >
                        {deessSlot.params.band === 'mid' ? 'MID' : 'HIGH'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ---------- COL 2 : TONE (Orange) ---------- */}
            <section className={`xvp-col is-tone ${eqSlot.enabled ? 'is-on' : 'is-off'}`}>
              <div className="xvp-hero">
                <div className="xvp-hero-top">
                  <button type="button" className={`xvp-round-btn is-power ${eqSlot.enabled ? 'is-on' : ''}`} aria-pressed={eqSlot.enabled} aria-label={T('Activer Tone', 'Toggle Tone')} onClick={() => toggleColPower('tone')}>⏻</button>
                  <div className="xvp-hero-title-badge"><span className="xvp-hero-title">TONE</span></div>
                  <button type="button" className={`xvp-round-btn is-solo ${soloCol === 'tone' ? 'is-on' : ''}`} aria-pressed={soloCol === 'tone'} aria-label="Solo Tone" onClick={() => toggleSolo('tone')}>S</button>
                </div>
                <div className="xvp-hero-mid">
                  <button type="button" className="xvp-chevron-btn" onClick={() => stepBlockMode('tone', -1)} aria-label={T('Mode Tone précédent', 'Previous Tone mode')}>‹</button>
                  <div className="xvp-hero-glyph"><VoxModeGlyph col="tone" modeId={blockModes.tone} /></div>
                  <button type="button" className="xvp-chevron-btn" onClick={() => stepBlockMode('tone', 1)} aria-label={T('Mode Tone suivant', 'Next Tone mode')}>›</button>
                </div>
                <div className="xvp-hero-bot">
                  <div className="xvp-mode-select-wrap">
                    <span className="xvp-mode-label">≡ {tx(activeToneMode.fr, activeToneMode.en, lang)}</span>
                    <select className="xvp-mode-select" aria-label={T('Modes Tone', 'Tone modes')} value={blockModes.tone} onChange={(e) => applyToneMode(e.target.value)}>
                      {TONE_MODES.map((m) => <option key={m.id} value={m.id}>{tx(m.fr, m.en, lang)}</option>)}
                    </select>
                  </div>
                  <div className="xvp-mini-knob" title={T('Volume Tone (molette ou glisser)', 'Tone Volume (wheel or drag)')}>
                    <Knob
                      small
                      label="Volume Tone"
                      value={eqDisplayMix}
                      min={0}
                      max={100}
                      step={2}
                      ticks={11}
                      defaultValue={0}
                      display={`${eqDisplayMix}%`}
                      onChange={(v) => updateModule('eq', { mix: v, enabled: v > 0 })}
                    />
                  </div>
                </div>
              </div>

              <div className="xvp-deck">
                <div className="xvp-eq-screen">
                  <canvas ref={eqCanvasRef} aria-label={T('Courbe EQ et halo AIR+', 'EQ curve and AIR+ halo')} />
                </div>

                <div className="xvp-eq-faders">
                  {([
                    ['lowShelfDb', T('GRAVES', 'LOW'), lowShelfDb, -12, 12],
                    ['lowMidDb', T('MÉDIUMS', 'MID'), lowMidDb, -12, 12],
                    ['presenceDb', T('AIGUS', 'HIGH'), presenceDb, -12, 12],
                    ['airDb', 'AIR+', airDb, 0, 12],
                  ] as const).map(([key, lbl, val, lo, hi]) => (
                    <div key={key} className="xvp-eq-fader-col">
                      <span className="xvp-eq-fader-val">{val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}</span>
                      <VoxVerticalFader
                        value={val}
                        min={lo}
                        max={hi}
                        step={0.2}
                        defaultValue={0}
                        glowColor="#ff9900"
                        label={`Tone ${lbl}`}
                        onChange={(v) => updateModuleParam('eq', key, v, true)}
                      />
                      <span className="xvp-eq-fader-lbl">{lbl}</span>
                    </div>
                  ))}
                </div>

                <div className="xvp-filter-row">
                  <div className="xvp-horiz-filter">
                    <div className="xvp-horiz-filter-top">
                      <span>┌ HPF</span>
                      <span>{lowCutHz < 30 ? 'OFF' : `${Math.round(lowCutHz)} Hz`}</span>
                    </div>
                    <input
                      type="range"
                      className="studio-slider"
                      style={{ '--zonyx-fader-glow': '#ff9900' } as React.CSSProperties}
                      min={0}
                      max={900}
                      step={10}
                      value={lowCutHz}
                      aria-label="Tone HPF"
                      onChange={(e) => updateModuleParam('eq', 'lowCutHz', Number(e.target.value), true)}
                    />
                  </div>
                  <div className="xvp-horiz-filter">
                    <div className="xvp-horiz-filter-top">
                      <span>LPF ┐</span>
                      <span>{highCutHz < 1000 ? 'OFF' : `${(highCutHz / 1000).toFixed(1)} kHz`}</span>
                    </div>
                    <input
                      type="range"
                      className="studio-slider"
                      style={{ '--zonyx-fader-glow': '#ff9900' } as React.CSSProperties}
                      min={0}
                      max={18000}
                      step={200}
                      value={highCutHz}
                      aria-label="Tone LPF"
                      onChange={(e) => updateModuleParam('eq', 'highCutHz', Number(e.target.value), true)}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* ---------- COL 3 : SPACE (Vert) ---------- */}
            <section className={`xvp-col is-space ${spaceEnabled ? 'is-on' : 'is-off'}`}>
              <div className="xvp-hero">
                <div className="xvp-hero-top">
                  <button type="button" className={`xvp-round-btn is-power ${spaceEnabled ? 'is-on' : ''}`} aria-pressed={spaceEnabled} aria-label={T('Activer Space', 'Toggle Space')} onClick={() => toggleColPower('space')}>⏻</button>
                  <div className="xvp-hero-title-badge"><span className="xvp-hero-title">SPACE</span></div>
                  <button type="button" className={`xvp-round-btn is-solo ${soloCol === 'space' ? 'is-on' : ''}`} aria-pressed={soloCol === 'space'} aria-label="Solo Space" onClick={() => toggleSolo('space')}>S</button>
                </div>
                <div className="xvp-hero-mid">
                  <button type="button" className="xvp-chevron-btn" onClick={() => stepBlockMode('space', -1)} aria-label={T('Mode Space précédent', 'Previous Space mode')}>‹</button>
                  <div className="xvp-hero-glyph"><VoxModeGlyph col="space" modeId={blockModes.space} /></div>
                  <button type="button" className="xvp-chevron-btn" onClick={() => stepBlockMode('space', 1)} aria-label={T('Mode Space suivant', 'Next Space mode')}>›</button>
                </div>
                <div className="xvp-hero-bot">
                  <div className="xvp-mode-select-wrap">
                    <span className="xvp-mode-label">≡ {tx(activeSpaceMode.fr, activeSpaceMode.en, lang)}</span>
                    <select className="xvp-mode-select" aria-label={T('Modes Space', 'Space modes')} value={blockModes.space} onChange={(e) => applySpaceMode(e.target.value)}>
                      {SPACE_MODES.map((m) => <option key={m.id} value={m.id}>{tx(m.fr, m.en, lang)}</option>)}
                    </select>
                  </div>
                  <div className="xvp-mini-knob" title={T('Volume Space global (molette ou glisser)', 'Space global volume (wheel or drag)')}>
                    <Knob
                      small
                      label="Volume Space"
                      value={Math.round(spaceMix)}
                      min={0}
                      max={100}
                      step={2}
                      ticks={11}
                      defaultValue={0}
                      display={`${Math.round(spaceMix)}%`}
                      onChange={setSpaceMix}
                    />
                  </div>
                </div>
              </div>

              <div className="xvp-deck">
                <div className="xvp-space-screen">
                  <div className="xvp-space-pane">
                    <span className="xvp-space-pane-head">REVERB</span>
                    <div className="xvp-space-bars">
                      <div className="xvp-sbar-wrap"><div className="xvp-sbar-track"><div className="xvp-sbar-fill" ref={vrbInRef} /></div><span>IN</span></div>
                      <div className="xvp-sbar-wrap"><div className="xvp-sbar-track"><div className="xvp-sbar-fill is-duck" ref={vrbDuckRef} /></div><span>DUCK</span></div>
                      <div className="xvp-sbar-wrap"><div className="xvp-sbar-track"><div className="xvp-sbar-fill" ref={vrbOutRef} /></div><span>OUT</span></div>
                    </div>
                    <label
                      className={`xvp-duck-pill xvp-wheel-num is-space-num${reverbDuckProg > 0 ? ' is-lit' : ''}${duckFlash.rev ? ' is-changed' : ''}`}
                      data-xvp-wheel-num="space-vrb-duck"
                      style={progStyle(reverbDuckProg)}
                      title={T('Reverb Ducking 0–100 % (molette ou saisie)', 'Reverb Ducking 0–100% (mouse wheel or input)')}
                    >
                      <span>VRB DUCK</span>
                      <span className="xvp-num-unit-wrap">
                        <input
                          className="xvp-inline-input xvp-duck-input"
                          type="number"
                          min={0}
                          max={100}
                          step={5}
                          value={reverbDuckVal}
                          onChange={(e) => {
                            updateModuleParam('reverb', 'ducking', Math.max(0, Math.min(100, Number(e.target.value) || 0)));
                            flashDuck('rev');
                          }}
                        />
                        <span className="xvp-num-unit">%</span>
                      </span>
                    </label>
                  </div>
                  <div className="xvp-space-pane">
                    <span className="xvp-space-pane-head">DELAY</span>
                    <div className="xvp-space-bars">
                      <div className="xvp-sbar-wrap"><div className="xvp-sbar-track"><div className="xvp-sbar-fill" ref={dlyInRef} /></div><span>IN</span></div>
                      <div className="xvp-sbar-wrap"><div className="xvp-sbar-track"><div className="xvp-sbar-fill is-duck" ref={dlyDuckRef} /></div><span>DUCK</span></div>
                      <div className="xvp-sbar-wrap"><div className="xvp-sbar-track"><div className="xvp-sbar-fill" ref={dlyOutRef} /></div><span>OUT</span></div>
                    </div>
                    <label
                      className={`xvp-duck-pill xvp-wheel-num is-space-num${delayDuckProg > 0 ? ' is-lit' : ''}${duckFlash.dly ? ' is-changed' : ''}`}
                      data-xvp-wheel-num="space-dly-duck"
                      style={progStyle(delayDuckProg)}
                      title={T('Delay Ducking 0–100 % (molette ou saisie)', 'Delay Ducking 0–100% (mouse wheel or input)')}
                    >
                      <span>DLY DUCK</span>
                      <span className="xvp-num-unit-wrap">
                        <input
                          className="xvp-inline-input xvp-duck-input"
                          type="number"
                          min={0}
                          max={100}
                          step={5}
                          value={delayDuckVal}
                          onChange={(e) => {
                            updateModuleParam('delay', 'ducking', Math.max(0, Math.min(100, Number(e.target.value) || 0)));
                            flashDuck('dly');
                          }}
                        />
                        <span className="xvp-num-unit">%</span>
                      </span>
                    </label>
                  </div>
                </div>

                <div className="xvp-space-knobs">
                  <div className="xvp-knob-stack xvp-knob-sm">
                    <Knob
                      small
                      label="REVERB"
                      value={reverbDisplayMix}
                      min={0}
                      max={100}
                      step={2}
                      defaultValue={0}
                      display={`${reverbDisplayMix}%`}
                      onChange={setReverbMix}
                    />
                    <label
                      className={`xvp-pill-box xvp-wheel-num is-space-num${reverbDecayProg > 0 ? ' is-lit' : ''}`}
                      data-xvp-wheel-num="space-vrb-time"
                      style={progStyle(reverbDecayProg)}
                      title={T('Temps de réverbération 0,2–6,0 s (molette ou saisie)', 'Reverb decay time 0.2–6.0 s (mouse wheel or input)')}
                    >
                      <span>TEMPS</span>
                      <input className="xvp-inline-input" type="number" min={0.2} max={6} step={0.1} value={reverbDecayVal} onChange={(e) => updateModuleParam('reverb', 'decay', Math.max(0.2, Math.min(6, Number(e.target.value) || 1.5)))} />
                      <span>s</span>
                    </label>
                  </div>

                  <div className="xvp-knob-stack xvp-knob-sm">
                    {delaySync ? (
                      <Knob
                        small
                        label="DELAY"
                        value={delayDivIdx}
                        min={0}
                        max={VOX_DIVISIONS.length - 1}
                        step={1}
                        ticks={VOX_DIVISIONS.length}
                        defaultValue={4}
                        display={delayDiv.code}
                        onChange={(idx) => {
                          setDelayDivIdx(idx);
                          syncDelayTime(true, idx, syncBpm, true);
                        }}
                      />
                    ) : (
                      <Knob
                        small
                        label="DELAY"
                        value={delayMsFree}
                        min={1}
                        max={2000}
                        step={5}
                        defaultValue={250}
                        display={`${delayMsFree} ms`}
                        onChange={(ms) => {
                          setActivePreset('custom');
                          setSettings((prev) => ({
                            ...prev,
                            mode: 'advanced',
                            modules: prev.modules.map((m) => {
                              if (m.id !== 'delay') return m;
                              const curWet = Number(m.params.wet ?? 0);
                              const rawMode = m.params.mode === 'pingpong' ? 'ping-pong' : (m.params.mode || 'stereo');
                              return {
                                ...m,
                                enabled: true,
                                mix: !m.enabled || m.mix <= 0 ? 35 : m.mix,
                                params: {
                                  ...m.params,
                                  mode: rawMode,
                                  syncBpm: false,
                                  timeMsL: ms,
                                  timeMsR: ms,
                                  wet: curWet > 0.001 ? curWet : 80,
                                },
                              };
                            }),
                          }));
                        }}
                      />
                    )}
                    <div className="xvp-space-btns">
                      <button
                        type="button"
                        className={`xvp-mini-mode-btn${rawDelayMode === 'ping-pong' ? ' is-on' : ''}`}
                        onClick={cycleDelayMode}
                        title={T('Mode Delay : Stéréo (ST) / Ping-Pong (PP) / Mono (MN)', 'Delay Mode: Stereo (ST) / Ping-Pong (PP) / Mono (MN)')}
                      >
                        {delayModeLabel}
                      </button>
                      <button
                        type="button"
                        className={`xvp-mini-mode-btn${delaySync ? ' is-on' : ''}`}
                        onClick={() => {
                          const next = !delaySync;
                          setDelaySync(next);
                          syncDelayTime(next, delayDivIdx, syncBpm);
                        }}
                        title={T('Synchroniser au BPM (SYNC) ou temps libre (MS)', 'Sync to BPM (SYNC) or free time (MS)')}
                      >
                        {delaySync ? 'SYNC' : 'MS'}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="xvp-filter-row">
                  <div className="xvp-horiz-filter">
                    <div className="xvp-horiz-filter-top">
                      <span>MIX DLY</span>
                      <span>{delayDisplayMix}%</span>
                    </div>
                    <input
                      type="range"
                      className="studio-slider"
                      style={{ '--zonyx-fader-glow': getThemePalette().voxBlocks.space } as React.CSSProperties}
                      min={0}
                      max={100}
                      step={1}
                      value={delayDisplayMix}
                      aria-label={T('Volume Delay', 'Delay Mix')}
                      onChange={(e) => setDelayMix(Number(e.target.value))}
                    />
                  </div>
                  <div className="xvp-horiz-filter">
                    <div className="xvp-horiz-filter-top">
                      <span>FEEDBACK</span>
                      <span>{Math.round(Number(delaySlot.params.feedback ?? 25))}%</span>
                    </div>
                    <input
                      type="range"
                      className="studio-slider"
                      style={{ '--zonyx-fader-glow': getThemePalette().voxBlocks.space } as React.CSSProperties}
                      min={0}
                      max={85}
                      step={1}
                      value={Number(delaySlot.params.feedback ?? 25)}
                      aria-label="Delay Feedback"
                      onChange={(e) => updateModuleParam('delay', 'feedback', Number(e.target.value), true)}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* ---------- COL 4 : SFX (Bleu) ---------- */}
            <section className={`xvp-col is-sfx ${sfxSlot.enabled ? 'is-on' : 'is-off'}`}>
              <div className="xvp-hero">
                <div className="xvp-hero-top">
                  <button type="button" className={`xvp-round-btn is-power ${sfxSlot.enabled ? 'is-on' : ''}`} aria-pressed={sfxSlot.enabled} aria-label={T('Activer SFX', 'Toggle SFX')} onClick={() => toggleColPower('sfx')}>⏻</button>
                  <div className="xvp-hero-title-badge"><span className="xvp-hero-title">SFX</span></div>
                  <button type="button" className={`xvp-round-btn is-solo ${soloCol === 'sfx' ? 'is-on' : ''}`} aria-pressed={soloCol === 'sfx'} aria-label="Solo SFX" onClick={() => toggleSolo('sfx')}>S</button>
                </div>
                <div className="xvp-hero-mid">
                  <button type="button" className="xvp-chevron-btn" onClick={() => stepBlockMode('sfx', -1)} aria-label={T('Mode SFX précédent', 'Previous SFX mode')}>‹</button>
                  <div className="xvp-hero-glyph"><VoxModeGlyph col="sfx" modeId={blockModes.sfx} /></div>
                  <button type="button" className="xvp-chevron-btn" onClick={() => stepBlockMode('sfx', 1)} aria-label={T('Mode SFX suivant', 'Next SFX mode')}>›</button>
                </div>
                <div className="xvp-hero-bot">
                  <div className="xvp-mode-select-wrap">
                    <span className="xvp-mode-label">≡ {tx(activeSfxMode.fr, activeSfxMode.en, lang)}</span>
                    <select className="xvp-mode-select" aria-label={T('Modes SFX', 'SFX modes')} value={blockModes.sfx} onChange={(e) => applySfxMode(e.target.value)}>
                      {SFX_MODES.map((m) => <option key={m.id} value={m.id}>{tx(m.fr, m.en, lang)}</option>)}
                    </select>
                  </div>
                  <div className="xvp-mini-knob" title={T('Volume SFX (molette ou glisser)', 'SFX Volume (wheel or drag)')}>
                    <Knob
                      small
                      label="Volume SFX"
                      value={sfxDisplayMix}
                      min={0}
                      max={100}
                      step={2}
                      ticks={11}
                      defaultValue={0}
                      display={`${sfxDisplayMix}%`}
                      onChange={(v) => updateModule('clipper', { mix: v, enabled: v > 0 })}
                    />
                  </div>
                </div>
              </div>

              <div className="xvp-deck">
                <div className="xvp-sfx-top">
                  {sfxIsMod ? (
                    <>
                      <button
                        type="button"
                        className={`xvp-mini-mode-btn${modSync ? ' is-on' : ''}`}
                        aria-pressed={modSync}
                        onClick={() => {
                          const next = !modSync;
                          setModSync(next);
                          syncModRate(next, modDiv, syncBpm);
                        }}
                      >
                        SYNC
                      </button>
                      <select
                        className="xvp-sync-sel-mini"
                        aria-label={T('Subdivision LFO SFX', 'SFX LFO division')}
                        value={modDiv}
                        onChange={(e) => {
                          const nextDiv = e.target.value;
                          setModDiv(nextDiv);
                          if (modSync) syncModRate(true, nextDiv, syncBpm);
                        }}
                      >
                        {VOX_MOD_DIVISIONS.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
                      </select>
                    </>
                  ) : !sfxIsModOrWide ? (
                    <button
                      type="button"
                      className={`xvp-mini-mode-btn${sfxSlot.params.mode === 'hard' ? ' is-on' : ''}`}
                      onClick={() => updateModuleParam('clipper', 'mode', sfxSlot.params.mode === 'hard' ? 'soft' : 'hard', true)}
                    >
                      {sfxSlot.params.mode === 'hard' ? 'HARD' : 'SOFT'}
                    </button>
                  ) : (
                    <span className="xvp-pill-box">MOD / WIDE</span>
                  )}
                </div>

                <div className="xvp-sfx-knobs xvp-knob-lg">
                  <Knob
                    label="SFX"
                    value={sfxPct}
                    min={0}
                    max={100}
                    step={2}
                    defaultValue={0}
                    display={`${sfxPct}%`}
                    onChange={(pct) => {
                      if (sfxIsModOrWide) updateModuleParam('clipper', 'sfxDepth', pct, pct > 0);
                      else updateModuleParam('clipper', 'driveDb', (pct / 100) * 18, pct > 0);
                    }}
                  />
                  <Knob
                    label={T('MIX SFX', 'ENHANCER')}
                    value={sfxDisplayMix}
                    min={0}
                    max={100}
                    step={2}
                    defaultValue={0}
                    display={`${sfxDisplayMix}%`}
                    onChange={(v) => updateModule('clipper', { mix: v, enabled: v > 0 })}
                  />
                </div>
              </div>
            </section>
          </div>

          {/* ========== BOTTOM I/O BAR (INPUT gauche | OUTPUT droite — zéro texte central) ========== */}
          <div className="xvp-io-bar">
            <div className="xvp-io-side">
              <div className="xvp-io-knob">
                <Knob
                  small
                  label={T('Gain Entrée', 'Input Gain')}
                  value={inGainSteps}
                  min={-24}
                  max={24}
                  step={1}
                  ticks={13}
                  defaultValue={0}
                  display={fmtSignedDb(inGainSteps / 2)}
                  onChange={(steps) => setSettings((prev) => ({ ...prev, inputGainDb: steps / 2 }))}
                />
              </div>
              <span className="xvp-io-lbl">{T('ENTRÉE', 'INPUT')}</span>
              <span className="xvp-io-db" ref={inDbRef}>-∞ dB</span>
              <div className="xvp-led-rail" aria-hidden="true">
                {Array.from({ length: LED_COUNT }, (_, i) => (
                  <span
                    key={i}
                    ref={(el) => { inLedsRef.current[i] = el; }}
                    className={`xvp-led-dot ${i >= 16 ? 'is-hot' : i >= 11 ? 'is-mid' : 'is-low'}`}
                  />
                ))}
              </div>
            </div>

            <div className="xvp-io-side is-out">
              <div className="xvp-led-rail" aria-hidden="true">
                {Array.from({ length: LED_COUNT }, (_, i) => (
                  <span
                    key={i}
                    ref={(el) => { outLedsRef.current[i] = el; }}
                    className={`xvp-led-dot ${i >= 16 ? 'is-hot' : i >= 11 ? 'is-mid' : 'is-low'}`}
                  />
                ))}
              </div>
              <span className="xvp-io-db" ref={outDbRef}>-∞ dB</span>
              <span className="xvp-io-lbl">{T('SORTIE', 'OUTPUT')}</span>
              <div className="xvp-io-knob">
                <Knob
                  small
                  label={T('Gain Sortie', 'Output Gain')}
                  value={outGainSteps}
                  min={-24}
                  max={24}
                  step={1}
                  ticks={13}
                  defaultValue={0}
                  display={fmtSignedDb(outGainSteps / 2)}
                  onChange={(steps) => setSettings((prev) => ({ ...prev, outputGainDb: steps / 2 }))}
                />
              </div>
            </div>
          </div>
        </main>

        <footer>
          <button type="button" onClick={() => applyPreset('neutral')} disabled={applying}>{T('Réinitialiser', 'Reset')}</button>
          <button type="button" onClick={p.onClose} disabled={applying}>{T('Annuler', 'Cancel')}</button>
          <button type="button" onClick={apply} disabled={p.rackManaged ? false : (!n || applying || isVoxNeutral(settings))}>
            {p.rackManaged ? T('Fermer', 'Done') : applying ? T('Traitement...', 'Processing...') : T('Appliquer', 'Apply')}
          </button>
        </footer>
      </EffectPanel>
    </div>
  );
}
