import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getLocale, tx } from '../i18n/uiStrings';
import { createPortal } from 'react-dom';
import { useThemedZonyxSrc } from '../utils/themedZonyx';
import { getThemePalette, useThemePalette } from '../utils/themePalette';
import helpImage from '../medias/help.webp?url';
import heroSplashImage from '../medias/zmastering-hero.webp?url';
import './closeGuard.css';
import { EffectPanel } from './EffectPanel';
import { EffectHelp } from './EffectHelp';
import { EffectModal } from './EffectModal';
import { EffectName } from './EffectName';
import { isNativeOzoneModule, ZMasteringNativeModule } from './ZMasteringModules';
import { KnobTicks } from './KnobTicks';
import { useControlActivity } from '../utils/useControlActivity';
import { audioEngine } from '../audio/engine';
import { findTrackAtSample } from '../audio/cueSheet';
import { analyzeAudio, stepIndexAt, type AudioAnalysis } from '../audio/loudness';
import type { LiveLoudnessTelemetry } from '../audio/loudnessWorklet';
import {
  MasteringRackController,
  isRealtimeMasteringEffect,
  type RealtimeMasteringEffectId,
} from '../audio/masteringRackController';
import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
  type SerializedMasteringExportConfig,
  type SerializedMasteringExportSlot,
} from '../audio/masteringExportPipeline';
import type {
  MasteringExportWorkerRequest,
  MasteringExportWorkerResponse,
} from '../audio/masteringExport.worker';
import type { RackManagedBinding } from '../audio/rackManagedBinding';
import {
  dbToGain,
  isNeutralPre,
  MASTERING_FADER_MAX,
  MASTERING_FADER_MIN,
  NEUTRAL_MASTERING_PRE,
  type MasteringTrackPre,
} from '../audio/masteringRender';
import { MASTERING_CHAIN_FAMILIES, MASTERING_PRESETS } from '../audio/masteringPresets';
import {
  getNeutralMasteringSlotParams,
  INITIAL_MODULE_PRESET_STATE,
  type ModulePresetSelectionState,
} from '../audio/effectNeutralStates';
import {
  findModulePreset,
  getModulePresets,
  resolveRackSlotMixForPreset,
  type ModulePresetEntry,
} from '../audio/modulePresetLibrary';
import { normalizeLegacyMasteringSlot } from '../audio/limiterDsp';
import { isEffectPowerOn, useEffectPower } from '../utils/effectPower';
import { isLoopActive, setLoopActive } from '../utils/loopState.mjs';
import { MasteringHostContext } from '../utils/masteringHost';
import { getAppPrefs } from '../utils/appPrefs';
import {
  createVisualLoop,
  readVisualQualityMode,
  resolveVisualQualityBudget,
  VisualPerformanceMonitor,
  writeVisualQualityMode,
  type VisualQualityMode,
} from '../utils/visualQuality';
import { useI18n, type Lang } from '../i18n';
import type {
  AudioDocument,
  AudioExportFormat,
  MasteringCodecPreview,
  MasteringSlot,
  MasteringSlotEffect,
} from '../audio/types';
import './knobStates.css';
import './ZMastering.css';

const CLOSE_WAVE_PATH = Array.from({ length: 4 }, (_, i) => {
  const o = i * 200;
  return `M${o} 50 H${o + 55} L${o + 65} 46 L${o + 75} 50 L${o + 85} 50 L${o + 93} 14 L${o + 105} 88 L${o + 115} 36 L${o + 123} 50 H${o + 200}`;
}).join(' ');

function splitTitleParts(raw: string): { main: string; sub: string } {
  const cleaned = raw.trim() || 'AUDIO TOOLZ';
  const m = cleaned.match(/^(.*?)\s*([([].*[)\]])$/);
  const main = (m && m[1].trim() ? m[1].trim() : cleaned).toUpperCase();
  const sub = m && m[1].trim() ? m[2].trim().toUpperCase() : '';
  return { main, sub };
}

function formatCueTitle(track: { trackNumber: number; title: string; performer?: string }): string {
  const num = String(track.trackNumber).padStart(2, '0');
  const body = track.performer ? `${track.performer} - ${track.title}` : track.title;
  return `${num} · ${body}`;
}

type MeterDisplay = 'FS' | 'TP' | 'LUFS' | 'LUFS-S' | 'RMS' | 'LRA';
type Editing = { uid: string; index: number; effect: MasteringSlotEffect; doc: AudioDocument };
type VisualizerMode = 'spectrum' | 'oscilloscope' | 'off';

interface ZMasteringPrefs {
  visualizer: VisualizerMode;
  showTitle: boolean;
  pulseTitle: boolean;
  ambientFx: boolean;
  peakHold: boolean;
  autoLoop: boolean;
}

const ZM_PREFS_KEY = 'zonyx.zmastering.prefs.v1';
const ZM_ADMIN_CHAINS_KEY = 'zonyx.zmastering.adminChains.v1';

interface AdminSavedChain {
  id: string;
  name: string;
  savedAt: number;
  pre: MasteringTrackPre;
  slots: Array<{
    effect: RealtimeMasteringEffectId;
    enabled: boolean;
    mix: number;
    params: Record<string, unknown>;
  }>;
}

function loadAdminChains(): AdminSavedChain[] {
  try {
    const raw = window.localStorage.getItem(ZM_ADMIN_CHAINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAdminChains(list: AdminSavedChain[]): void {
  try {
    window.localStorage.setItem(ZM_ADMIN_CHAINS_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}
const DEFAULT_ZM_PREFS: ZMasteringPrefs = {
  visualizer: 'spectrum',
  showTitle: true,
  pulseTitle: true,
  ambientFx: true,
  peakHold: true,
  autoLoop: true,
};

const loadZmPrefs = (): ZMasteringPrefs => {
  try {
    const raw = window.localStorage.getItem(ZM_PREFS_KEY);
    if (!raw) return DEFAULT_ZM_PREFS;
    const parsed = JSON.parse(raw) as Partial<ZMasteringPrefs>;
    const vis =
      parsed.visualizer === 'spectrum' || parsed.visualizer === 'oscilloscope' || parsed.visualizer === 'off'
        ? parsed.visualizer
        : DEFAULT_ZM_PREFS.visualizer;
    return {
      visualizer: vis,
      showTitle: typeof parsed.showTitle === 'boolean' ? parsed.showTitle : DEFAULT_ZM_PREFS.showTitle,
      pulseTitle: typeof parsed.pulseTitle === 'boolean' ? parsed.pulseTitle : DEFAULT_ZM_PREFS.pulseTitle,
      ambientFx: typeof parsed.ambientFx === 'boolean' ? parsed.ambientFx : DEFAULT_ZM_PREFS.ambientFx,
      peakHold: typeof parsed.peakHold === 'boolean' ? parsed.peakHold : DEFAULT_ZM_PREFS.peakHold,
      autoLoop: typeof parsed.autoLoop === 'boolean' ? parsed.autoLoop : DEFAULT_ZM_PREFS.autoLoop,
    };
  } catch {
    return DEFAULT_ZM_PREFS;
  }
};

const saveZmPrefs = (prefs: ZMasteringPrefs) => {
  try {
    window.localStorage.setItem(ZM_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode errors
  }
};

type Props = {
  open: boolean;
  document: AudioDocument | null;
  monitorDb: number;
  onOpenFile?: () => void;
  onApply: (channels: Float32Array[], label: string) => void;
  onClose: () => void;
};

const SLOT_COUNT = 8;
const PEAK_HOLD_MS = 650;
const SCOPE_BARS = 36;
const METER_MAX_DB = 0;
const METER_MIN_DB = -30;
const METER_SPAN_DB = METER_MAX_DB - METER_MIN_DB;

const REALTIME_OZONE_EFFECTS: RealtimeMasteringEffectId[] = [
  'maximizer',
  'bass-control',
  'unlimiter',
];

const REALTIME_STUDIO_EFFECTS: RealtimeMasteringEffectId[] = [
  'eq',
  'compressor',
  'limiter',
  'multiband',
  'softclip',
  'stereo',
  'transient',
  'deesser',
  'reviver',
  'vox',
  'chorus',
  'flanger',
  'echo',
  'reverb',
];

const EFFECT_DESC_I18N: Record<RealtimeMasteringEffectId, { fr: string; en: string }> = {
  maximizer: {
    fr: 'Maximisation de loudness, limitation IRC et emphase des transitoires.',
    en: 'Loudness maximizer, IRC limiting and transient emphasis.',
  },
  'bass-control': {
    fr: 'Sculpte, stabilise et contrôle l’impact des basses fréquences.',
    en: 'Shapes, stabilizes and controls low-end weight and punch.',
  },
  unlimiter: {
    fr: 'Restaure la dynamique et les transitoires des mixages sur-compressés.',
    en: 'Restores punch and dynamics to over-compressed mixes.',
  },
  eq: {
    fr: 'Égaliseur paramétrique 7 bandes haute précision avec visualisation.',
    en: 'High-precision 7-band parametric equalizer with curve display.',
  },
  compressor: {
    fr: 'Compression dynamique polyvalente avec courbe de transfert interactive.',
    en: 'Versatile dynamic compressor with interactive transfer curve.',
  },
  limiter: {
    fr: 'Limiteur de mastering avec Lookahead et protection True Peak 4x.',
    en: 'Mastering brickwall limiter with Lookahead and 4x True Peak guard.',
  },
  filter: {
    fr: 'Limiteur de mastering avec Lookahead et protection True Peak 4x.',
    en: 'Mastering brickwall limiter with Lookahead and 4x True Peak guard.',
  },
  softclip: {
    fr: 'Saturation douce contrôlée (Soft, Warm, Hard) et écrêtage musical.',
    en: 'Controlled soft clipping (Soft, Warm, Hard) and musical saturation.',
  },
  multiband: {
    fr: 'Processeur dynamique multibande 3/4/5 bandes avec courbes personnalisables et étage Master.',
    en: '3/4/5-band dynamic processor with custom transfer curves and independent Master stage.',
  },
  stereo: {
    fr: 'Largeur stéréo multibande 4 bandes, corrélation et Stereoize.',
    en: '4-band stereo width imager, phase correlation and Stereoize.',
  },
  transient: {
    fr: 'Sculpte l’attaque et le sustain des percussions et transitoires.',
    en: 'Shapes attack snap and sustain tail of drums and transients.',
  },
  deesser: {
    fr: 'Atténue proprement les sibilances et duretés dans les aigus.',
    en: 'Smoothly tames vocal sibilance and harsh high frequencies.',
  },
  reviver: {
    fr: 'Exciteur harmonique analogique : corps, clarté et air.',
    en: 'Analog harmonic exciter adding body, clarity and air.',
  },
  vox: {
    fr: 'Chaîne vocale modulaire complète réutilisant 6 moteurs Audio ToolZ.',
    en: 'Complete modular vocal chain reusing 6 Audio ToolZ DSP engines.',
  },
  chorus: {
    fr: 'Modulation chorus stéréo multivoix pour épaissir et élargir.',
    en: 'Multi-voice stereo chorus modulation for width and depth.',
  },
  flanger: {
    fr: 'Modulation flanger stéréo avec mode Through-Zero et feedback.',
    en: 'Stereo flanger modulation with Through-Zero mode and feedback.',
  },
  echo: {
    fr: 'Delay stéréo / Ping-Pong synchronisé BPM avec filtrage et ducking.',
    en: 'BPM-synced Stereo / Ping-Pong delay with filters and ducking.',
  },
  reverb: {
    fr: 'Réverbération studio (Room, Hall, Plate, Chamber), Freeze et ducking.',
    en: 'Studio reverb (Room, Hall, Plate, Chamber), Freeze and ducking.',
  },
};

const EFFECT_I18N: Record<MasteringSlotEffect, { fr: string; en: string }> = {
  maximizer: { fr: 'Z-Maximizer', en: 'Z-Maximizer' },
  'bass-control': { fr: 'Z-Bass Control', en: 'Z-Bass Control' },
  unlimiter: { fr: 'Z-Unlimiter', en: 'Z-Unlimiter' },
  eq: { fr: 'Z-Égaliseur', en: 'Z-Equalizer' },
  compressor: { fr: 'Z-Compresseur', en: 'Z-Compressor' },
  softclip: { fr: 'Z-Clipper', en: 'Z-Clipper' },
  multiband: { fr: 'Z-Multiband Monster', en: 'Z-Multiband Monster' },
  stereo: { fr: 'Z-Stéréo', en: 'Z-Stereo' },
  transient: { fr: 'Z-Transient', en: 'Z-Transient' },
  deesser: { fr: 'Z-Deesser', en: 'Z-Deesser' },
  limiter: { fr: 'Z-Limiter', en: 'Z-Limiter' },
  filter: { fr: 'Z-Limiter', en: 'Z-Limiter' },
  reverb: { fr: 'Z-Reverbe', en: 'Z-Reverb' },
  chorus: { fr: 'Z-Chorus', en: 'Z-Chorus' },
  flanger: { fr: 'Z-Flanger', en: 'Z-Flanger' },
  echo: { fr: 'Z-Delay', en: 'Z-Delay' },
  reviver: { fr: 'Z-Reviver', en: 'Z-Reviver' },
  vox: { fr: 'Z-VoX', en: 'Z-VoX' },
  'speed-pitch': { fr: 'Z-Pitcher', en: 'Z-Pitcher' },
  declick: { fr: 'Z-Declick', en: 'Z-Declick' },
  'noise-reduction': { fr: 'Z-Denoiser', en: 'Z-Denoiser' },
};

const FADER_MARKS: Array<{ db: number; label: string }> = [
  { db: 6, label: '+6' },
  { db: 3, label: '+3' },
  { db: 0, label: '0' },
  { db: -3, label: '-3' },
  { db: -6, label: '-6' },
  { db: -9, label: '-9' },
  { db: -12, label: '-12' },
  { db: -15, label: '-15' },
  { db: -18, label: '-18' },
];
const MASTER_MARKS = [0, -3, -6, -10, -15, -20, -30, -40, -50];

/** Crisp vector icons for each module card in the Ozone-style signal chain. */
function ModuleGlyph({ effect }: { effect: MasteringSlotEffect }) {
  switch (effect) {
    case 'maximizer':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 18 A12 12 0 0 1 30 18" />
          <line x1="18" y1="18" x2="26" y2="8" />
          <circle cx="18" cy="18" r="2" fill="currentColor" />
        </svg>
      );
    case 'bass-control':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="3" width="18" height="16" rx="2.5" />
          <circle cx="18" cy="11" r="5" />
          <circle cx="18" cy="11" r="1.8" fill="currentColor" />
        </svg>
      );
    case 'unlimiter':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 18 L17 6 L29 18 Z" />
          <line x1="17" y1="3" x2="17" y2="6" />
          <line x1="22" y1="5" x2="25" y2="3" />
        </svg>
      );
    case 'eq':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 15 C8 15, 10 5, 16 11 C21 16, 25 4, 34 9" />
          <circle cx="13" cy="9.5" r="2" fill="currentColor" />
          <circle cx="26" cy="7.5" r="2" fill="currentColor" />
        </svg>
      );
    case 'compressor':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 18 L18 10 L32 6" />
          <line x1="18" y1="3" x2="18" y2="19" strokeDasharray="2 2" opacity="0.55" />
          <circle cx="18" cy="10" r="2.2" fill="currentColor" />
        </svg>
      );
    case 'softclip':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="4" y1="5" x2="32" y2="5" strokeDasharray="2 2" opacity="0.5" />
          <line x1="4" y1="17" x2="32" y2="17" strokeDasharray="2 2" opacity="0.5" />
          <path d="M4 17 C11 17, 13 11, 18 11 C23 11, 25 5, 32 5" />
        </svg>
      );
    case 'limiter':
    case 'filter':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 18 A11 11 0 0 1 29 18" />
          <line x1="18" y1="18" x2="25" y2="9" />
          <circle cx="18" cy="18" r="1.8" fill="currentColor" />
        </svg>
      );
    case 'multiband':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="6" width="7" height="12" rx="1.5" />
          <rect x="14.5" y="4" width="7" height="14" rx="1.5" />
          <rect x="25" y="8" width="7" height="10" rx="1.5" />
          <line x1="11" y1="3" x2="11" y2="19" strokeDasharray="2 2" opacity="0.55" />
          <line x1="25" y1="3" x2="25" y2="19" strokeDasharray="2 2" opacity="0.55" />
        </svg>
      );
    case 'stereo':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 17 A12 12 0 0 1 30 17 Z" />
          <line x1="18" y1="17" x2="11" y2="8" />
          <line x1="18" y1="17" x2="25" y2="8" />
        </svg>
      );
    case 'transient':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 14 L9 14 L13 3 L17 19 L21 9 L26 14 L34 14" />
        </svg>
      );
    case 'deesser':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M23 5 C17 3, 12 6, 14 10 C16 13, 24 12, 22 17 C20 20, 14 19, 11 17" />
          <line x1="6" y1="18" x2="30" y2="4" opacity="0.45" />
        </svg>
      );
    case 'reviver':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 3 L20.5 9.5 L27 11 L20.5 12.5 L18 19 L15.5 12.5 L9 11 L15.5 9.5 Z" />
        </svg>
      );
    case 'reverb':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <line x1="6" y1="4" x2="6" y2="18" />
          <line x1="11" y1="6" x2="11" y2="16" />
          <line x1="16" y1="8" x2="16" y2="14" />
          <line x1="21" y1="9" x2="21" y2="13" />
          <line x1="26" y1="10" x2="26" y2="12" />
          <line x1="30" y1="10.5" x2="30" y2="11.5" />
        </svg>
      );
    case 'echo':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <circle cx="9" cy="11" r="4" />
          <circle cx="19" cy="11" r="3" opacity="0.75" />
          <circle cx="28" cy="11" r="2" opacity="0.48" />
        </svg>
      );
    case 'chorus':
    case 'flanger':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M3 11 Q10 3, 18 11 T33 11" />
          <path d="M3 14 Q10 6, 18 14 T33 14" opacity="0.55" />
        </svg>
      );
    case 'speed-pitch':
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 16 V6 L26 4 V14" />
          <circle cx="9.5" cy="16.5" r="2.5" />
          <circle cx="23.5" cy="14.5" r="2.5" />
        </svg>
      );
    case 'declick':
    case 'noise-reduction':
    default:
      return (
        <svg viewBox="0 0 36 22" width="32" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 11 C10 4, 26 4, 32 11 C26 18, 10 18, 4 11 Z" />
          <circle cx="18" cy="11" r="3" />
        </svg>
      );
  }
}

type StoredSession = {
  length: number;
  pre: MasteringTrackPre;
  slots: MasteringSlot[];
};
const sessionCache = new Map<string, StoredSession>();

let globalSlotUid = 1000;

function makeEmptySlots(count = SLOT_COUNT): MasteringSlot[] {
  return Array.from({ length: count }, (_, i) => ({
    uid: `slot-init-${i + 1}`,
    effect: null,
    enabled: false,
    mix: 100,
    params: {},
    output: null,
  }));
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function useWorkerAnalysis(
  channels: Float32Array[] | null,
  sampleRate: number
): AudioAnalysis | null {
  const [analysis, setAnalysis] = useState<AudioAnalysis | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!channels || !channels[0]?.length) {
      setAnalysis(null);
      return;
    }
    const id = ++reqIdRef.current;
    let cancelled = false;

    try {
      if (!workerRef.current) {
        workerRef.current = new Worker(
          new URL('../audio/masteringMeter.worker.ts', import.meta.url),
          { type: 'module' }
        );
      }
      const worker = workerRef.current;
      const onMessage = (event: MessageEvent<{ id: number; analysis?: AudioAnalysis }>) => {
        if (cancelled || event.data.id !== id) return;
        if (event.data.analysis) setAnalysis(event.data.analysis);
      };
      const onError = () => {
        if (cancelled) return;
        const token = { cancelled: false };
        void analyzeAudio(channels, sampleRate, token).then((res) => {
          if (!cancelled && res) setAnalysis(res);
        });
      };
      worker.onmessage = onMessage;
      worker.onerror = onError;
      const copies = channels.map((ch) => ch.slice());
      worker.postMessage(
        { id, channels: copies, sampleRate },
        copies.map((c) => c.buffer as ArrayBuffer)
      );
    } catch {
      const token = { cancelled: false };
      void analyzeAudio(channels, sampleRate, token).then((res) => {
        if (!cancelled && res) setAnalysis(res);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [channels, sampleRate]);

  return analysis;
}

const toDb = (x: number) => (x > 1e-6 ? 20 * Math.log10(x) : -120);
const toLevel = (db: number) => Math.max(0, Math.min(1, (db - METER_MIN_DB) / METER_SPAN_DB));
const fmtDb = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`;
const fmtPct = (v: number) => `${Math.round(v)} %`;
const pctToDb = (pct: number) => (pct <= 0.1 ? -Infinity : 20 * Math.log10(pct / 100));
const dbToPct = (db: number) => (!Number.isFinite(db) ? 0 : Math.max(0, Math.min(100, Math.round(10 ** (db / 20) * 100))));
const fmtWidth = (pan: number, lang: Lang) => {
  if (Math.abs(pan) < 0.03) return tx("Panoramique (100 %)", "Panoramic (100%)", lang);
  if (pan > 0) return `${tx("Mono", "Mono", lang)} ${Math.round(pan * 100)} %`;
  return `${tx("Stéréo", "Stereo", lang)} +${Math.round(-pan * 100)} %`;
};
const fmtLevel = (v: number | undefined) =>
  v === undefined ? '…' : Number.isFinite(v) ? v.toFixed(1) : '-∞';
const fmtTime = (samples: number, sr: number) => {
  if (!sr || samples <= 0) return '00:00';
  const sec = Math.max(0, samples / sr);
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/** Authentic Audio ToolZ rotary knob with luminous green <KnobTicks /> graduations. */
type StudioKnobProps = {
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  label: string;
  format: (v: number) => string;
  onChange: (v: number) => void;
  size?: number;
  ticks?: number;
  disabled?: boolean;
};

function StudioKnob({
  value,
  min,
  max,
  defaultValue,
  label,
  format,
  onChange,
  size = 50,
  ticks = 11,
  disabled = false,
}: StudioKnobProps) {
  const drag = useRef<{ y: number; x: number; v: number } | null>(null);
  const activity = useControlActivity();
  const span = max - min;
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const fraction = (value - min) / span;
  const angle = -135 + fraction * 270;

  return (
    <div
      className={`zonyx-knob zm-studio-knob${activity.active ? ' is-adjusting' : ''}${
        disabled ? ' is-disabled' : ''
      }`}
      style={{ width: size, height: size }}
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        aria-disabled={disabled}
        style={{ width: size, height: size, touchAction: 'none', cursor: disabled ? 'default' : 'ns-resize' }}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, x: e.clientX, v: value };
          activity.begin();
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const delta = (d.y - e.clientY) + (e.clientX - d.x) * 0.45;
          const scale = e.shiftKey ? 1400 : 150;
          onChange(clamp(d.v + (delta * span) / scale));
        }}
        onPointerUp={() => {
          drag.current = null;
          activity.end();
        }}
        onPointerCancel={() => {
          drag.current = null;
          activity.end();
        }}
        onLostPointerCapture={() => {
          drag.current = null;
          activity.end();
        }}
        onDoubleClick={() => {
          if (!disabled) {
            activity.pulse();
            onChange(defaultValue);
          }
        }}
        onWheel={(e) => {
          if (disabled) return;
          e.preventDefault();
          activity.pulse();
          const step = span / (e.shiftKey ? 120 : 40);
          onChange(clamp(value - Math.sign(e.deltaY) * step));
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          const step = span / (e.shiftKey ? 100 : 20);
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            activity.pulse();
            onChange(clamp(value + step));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            activity.pulse();
            onChange(clamp(value - step));
          } else if (e.key === 'Home') {
            e.preventDefault();
            activity.pulse();
            onChange(defaultValue);
          }
        }}
      >
        <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
          <KnobTicks fraction={fraction} count={ticks} center={32} inner={25} outer={30} />
          <circle cx="32" cy="32" r="20" fill={getThemePalette().knobRim} stroke={getThemePalette().knobStroke} strokeWidth="1.8" />
          <circle cx="32" cy="32" r="16.5" fill={getThemePalette().knobBody} stroke={getThemePalette().knobStroke} strokeWidth="1" />
          <line
            x1="32"
            y1="20"
            x2="32"
            y2="13"
            stroke={getThemePalette().isLight ? getThemePalette().primary : '#ffffff'}
            strokeWidth="3"
            strokeLinecap="round"
            transform={`rotate(${angle} 32 32)`}
          />
        </svg>
      </div>
    </div>
  );
}

function Switch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`zm-switch${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="zm-switch-thumb" />
    </button>
  );
}

type BindBar = (key: string) => (el: HTMLDivElement | null) => void;

function Meter({ id, bind }: { id: string; bind: BindBar }) {
  return (
    <div className="zm-meter">
      <div className="zm-bar" ref={bind(`${id}-a`)} />
      <div className="zm-peak-hold" ref={bind(`${id}-hold`)} aria-hidden="true" />
    </div>
  );
}

const EMPTY_DOC: AudioDocument = {
  id: '__zm_empty__',
  name: '',
  channels: [new Float32Array(0), new Float32Array(0)],
  sampleRate: 44100,
  selection: { startSample: 0, endSample: 0 },
  viewStartSample: 0,
  viewEndSample: 0,
  sourceFormat: 'wav',
  undoStack: [],
  redoStack: [],
  dirty: false,
};

interface ZMasteringSessionSnapshot {
  pre: MasteringTrackPre;
  slots: MasteringSlot[];
  display: MeterDisplay;
  viewMode: 'module' | 'analyzer';
  presetId: string;
  activeEditUid: string | null;
  modulePresetStates: Record<string, ModulePresetSelectionState>;
}

/**
 * Conserve l'état complet de la session Z-Mastering par document en mémoire
 * afin que la fermeture ramène à l'éditeur Audio ToolZ sans perte de réglages.
 */
const sessionSnapshots = new Map<string, ZMasteringSessionSnapshot>();

export function ZMasteringModal(props: Props) {
  if (!props.open) return null;
  const doc = props.document ?? EMPTY_DOC;
  return <ZMasteringSession key={doc.id} {...props} document={doc} />;
}

type SessionProps = Omit<Props, 'document' | 'open'> & { document: AudioDocument };

function ZMasteringSession({ document: doc, monitorDb, onOpenFile, onApply, onClose }: SessionProps) {
  const { lang, t } = useI18n();
  const themedHeroSplash = useThemedZonyxSrc('zmastering-hero', heroSplashImage);
  const zmPalette = useThemePalette();
  const en = lang === 'en';
  const effectLabel = (e: MasteringSlotEffect) => tx(EFFECT_I18N[e].fr, EFFECT_I18N[e].en, lang);
  const effectDesc = (e: RealtimeMasteringEffectId) => tx(EFFECT_DESC_I18N[e].fr, EFFECT_DESC_I18N[e].en, lang);

  const source = doc.channels;
  const sampleRate = doc.sampleRate;
  const cueTracks = doc.cueTracks ?? [];
  const cueTracksRef = useRef(cueTracks);
  cueTracksRef.current = cueTracks;
  const fallbackRawTitle = (doc.name || 'AUDIO TOOLZ').replace(/\.[^.]+$/, '').trim();
  const initialCue = cueTracks.length > 0 ? findTrackAtSample(cueTracks, 0) : null;
  const initialTitleParts = splitTitleParts(
    initialCue ? formatCueTitle(initialCue) : fallbackRawTitle
  );
  const trackMainTitle = initialTitleParts.main;
  const trackSubTitle = initialTitleParts.sub;
  const trackTitleRef = useRef({ main: trackMainTitle, sub: trackSubTitle });
  const scopeTitleMainRef = useRef<HTMLSpanElement | null>(null);
  const scopeTitleSubRef = useRef<HTMLSpanElement | null>(null);

  const syncCueTitleAt = (samplePos: number) => {
    const list = cueTracksRef.current;
    if (!list.length) return;
    const hit = findTrackAtSample(list, samplePos);
    if (!hit) return;
    const next = splitTitleParts(formatCueTitle(hit));
    if (
      trackTitleRef.current.main === next.main &&
      trackTitleRef.current.sub === next.sub
    ) {
      return;
    }
    trackTitleRef.current = next;
    if (scopeTitleMainRef.current) scopeTitleMainRef.current.textContent = next.main;
    if (scopeTitleSubRef.current) {
      scopeTitleSubRef.current.textContent = next.sub;
      scopeTitleSubRef.current.style.display = next.sub ? '' : 'none';
    }
  };
  const syncCueTitleRef = useRef(syncCueTitleAt);
  syncCueTitleRef.current = syncCueTitleAt;
  const total = source[0]?.length ?? 0;
  const isStereo = source.length >= 2;
  const chLeftLabel = tx("G", "L", lang);
  const chRightLabel = tx("D", "R", lang);

  const savedSession = sessionSnapshots.get(doc.id);

  const [pre, setPre] = useState<MasteringTrackPre>(() =>
    savedSession
      ? {
          ...savedSession.pre,
          trimDb: [savedSession.pre.trimDb[0], savedSession.pre.trimDb[1]],
          outputTrimDb: savedSession.pre.outputTrimDb
            ? [savedSession.pre.outputTrimDb[0], savedSession.pre.outputTrimDb[1]]
            : [0, 0],
        }
      : {
          ...NEUTRAL_MASTERING_PRE,
          trimDb: [0, 0],
        }
  );
  const [slots, setSlots] = useState<MasteringSlot[]>(() =>
    savedSession
      ? savedSession.slots.map((s) => ({
          ...s,
          params: s.params ? { ...s.params } : {},
        }))
      : makeEmptySlots(SLOT_COUNT)
  );
  const [display, setDisplay] = useState<MeterDisplay>(() => savedSession?.display ?? 'FS');
  const [isPlayingUi, setIsPlayingUi] = useState(() => audioEngine.isPlaying);
  const [mountedEditors, setMountedEditors] = useState<Record<string, Editing>>({});
  const [activeEditUid, setActiveEditUid] = useState<string | null>(() => savedSession?.activeEditUid ?? null);
  const [modulePresetStates, setModulePresetStates] = useState<Record<string, ModulePresetSelectionState>>(
    () => (savedSession?.modulePresetStates ? { ...savedSession.modulePresetStates } : {})
  );
  const [burgerMenuSlot, setBurgerMenuSlot] = useState<{
    uid: string;
    index: number;
    effect: MasteringSlotEffect;
    rect: { left: number; bottom: number; right: number };
  } | null>(null);
  const [burgerSearch, setBurgerSearch] = useState('');
  const [expandedBurgerCats, setExpandedBurgerCats] = useState<Record<string, boolean>>({});
  const [editorResetNonce, setEditorResetNonce] = useState<Record<string, number>>({});
  const [liveDrag, setLiveDrag] = useState<{
    uid: string;
    slotIndex: number;
    startX: number;
    offsetX: number;
    moved: boolean;
  } | null>(null);
  const liveDragRef = useRef<{
    uid: string;
    slotIndex: number;
    startX: number;
    offsetX: number;
    moved: boolean;
  } | null>(null);
  const suppressTileClickRef = useRef(false);
  const editing = activeEditUid ? mountedEditors[activeEditUid] ?? null : null;
  const [menuTargetSlot, setMenuTargetSlot] = useState<number | null>(null);
  const mainPanelRef = useRef<HTMLElement | null>(null);
  const openInsertBrowser = (insertPosition: number) => {
    setBurgerMenuSlot(null);
    setMenuTargetSlot((cur) => (cur === insertPosition ? null : insertPosition));
  };
  const [dragOffsetX, setDragOffsetX] = useState<number>(0);
  const pointerDragRef = useRef<{
    slotIndex: number;
    startX: number;
    lastSwapX: number;
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [viewMode, setViewMode] = useState<'module' | 'analyzer'>(() => savedSession?.viewMode ?? 'module');
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const [presetId, setPresetId] = useState<string>(() => savedSession?.presetId ?? 'empty');
  const [chainMenuOpen, setChainMenuOpen] = useState(false);
  const [chainSearch, setChainSearch] = useState('');
  const [expandedChainGroups, setExpandedChainGroups] = useState<Record<string, boolean>>({});
  const [adminChains, setAdminChains] = useState<AdminSavedChain[]>(() => loadAdminChains());
  const [saveChainModalOpen, setSaveChainModalOpen] = useState(false);
  const [saveChainName, setSaveChainName] = useState('');
  const [bypassActive, setBypassActive] = useState(false);
  const [gainMatchActive, setGainMatchActive] = useState(false);
  const [soloSlotUid, setSoloSlotUid] = useState<string | null>(null);
  const [deltaActive, setDeltaActive] = useState(false);
  const [codecMode, setCodecMode] = useState<MasteringCodecPreview>('off');
  const [ditherEnabled, setDitherEnabled] = useState(false);
  const [referenceTrack, setReferenceTrack] = useState<{
    name: string;
    channels: Float32Array[];
    sampleRate: number;
  } | null>(null);
  const [referenceActive, setReferenceActive] = useState(false);
  const referenceInputRef = useRef<HTMLInputElement | null>(null);
  const [dimActive, setDimActive] = useState(false);

  // Chain Undo / Redo history (Ozone top-right history controls)
  type ChainSnapshot = { pre: MasteringTrackPre; slots: MasteringSlot[] };
  const [historyPast, setHistoryPast] = useState<ChainSnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<ChainSnapshot[]>([]);
  const pushHistorySnapshot = (snapPre: MasteringTrackPre, snapSlots: MasteringSlot[]) => {
    setHistoryPast((prev) => [
      ...prev.slice(-24),
      {
        pre: {
          ...snapPre,
          trimDb: [snapPre.trimDb[0], snapPre.trimDb[1]],
          outputTrimDb: snapPre.outputTrimDb
            ? [snapPre.outputTrimDb[0], snapPre.outputTrimDb[1]]
            : [0, 0],
        },
        slots: snapSlots.map((s) => ({ ...s })),
      },
    ]);
    setHistoryFuture([]);
  };

  const [exportOpen, setExportOpen] = useState(false);
  const [exportFilename, setExportFilename] = useState('');
  const [exportFormat, setExportFormat] = useState<AudioExportFormat>('wav');
  const [exportBitDepth, setExportBitDepth] = useState<16 | 24 | 32>(24);
  const [exportFlacCompression, setExportFlacCompression] = useState<0 | 2 | 5>(2);
  const [exportMp3Bitrate, setExportMp3Bitrate] = useState<128 | 192 | 256 | 320>(320);
  const [exportOggQuality, setExportOggQuality] = useState<number>(6);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatus, setExportStatus] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const exportWorkerRef = useRef<Worker | null>(null);
  const exportJobIdRef = useRef(0);
  const chainFileInputRef = useRef<HTMLInputElement | null>(null);
  const [visualQualityMode, setVisualQualityMode] = useState<VisualQualityMode>(() =>
    readVisualQualityMode()
  );
  const visualQualityModeRef = useRef(visualQualityMode);
  visualQualityModeRef.current = visualQualityMode;
  const [zmToast, setZmToast] = useState('');
  const zmToastTimerRef = useRef<number | null>(null);
  const [prefs, setPrefs] = useState<ZMasteringPrefs>(() => loadZmPrefs());
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const prefsAnchorRef = useRef<HTMLDivElement | null>(null);

  // Propriétaire unique du graphe audio temps réel Z-Mastering (Étape 2.4)
  const controllerRef = useRef<MasteringRackController | null>(null);
  const [rackMounted, setRackMounted] = useState(false);
  const liveLoudnessRef = useRef<LiveLoudnessTelemetry | null>(null);
  const slotBindingsRef = useRef<Map<string, RackManagedBinding>>(new Map());
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const activeEditUidRef = useRef(activeEditUid);
  activeEditUidRef.current = activeEditUid;
  const soloSlotUidRef = useRef(soloSlotUid);
  soloSlotUidRef.current = soloSlotUid;
  const deltaActiveRef = useRef(deltaActive);
  deltaActiveRef.current = deltaActive;

  const showZmToast = (msg: string) => {
    setZmToast(msg);
    if (zmToastTimerRef.current) window.clearTimeout(zmToastTimerRef.current);
    zmToastTimerRef.current = window.setTimeout(() => setZmToast(''), 4200);
  };

  const patchPrefs = (patch: Partial<ZMasteringPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveZmPrefs(next);
      return next;
    });
  };

  const rackColumnRef = useRef<HTMLElement | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeTitleRef = useRef<HTMLDivElement | null>(null);
  const seekInputRef = useRef<HTMLInputElement | null>(null);
  const seekFillRef = useRef<HTMLDivElement | null>(null);
  const seekCurTimeRef = useRef<HTMLSpanElement | null>(null);
  const seekDraggingRef = useRef(false);
  const bars = useRef<Record<string, HTMLDivElement | null>>({});
  const bindBar: BindBar = (key) => (el) => {
    bars.current[key] = el;
  };
  const ioReadoutsRef = useRef<Record<string, HTMLSpanElement | null>>({});
  const bindReadout = (key: string) => (el: HTMLSpanElement | null) => {
    ioReadoutsRef.current[key] = el;
  };
  const activeSlotUidsRef = useRef<string[]>([]);
  const power = useEffectPower();

  // Montage et nettoyage du MasteringRackController (un seul propriétaire du graphe audio)
  useEffect(() => {
    const controller = new MasteringRackController(audioEngine);
    controllerRef.current = controller;
    let alive = true;
    const unsubLoudness = controller.onLoudnessTelemetry((telemetry) => {
      liveLoudnessRef.current = telemetry;
    });

    void controller.mount().then((ok) => {
      if (!alive) return;
      if (ok) {
        setRackMounted(true);
      }
    });

    return () => {
      alive = false;
      unsubLoudness();
      if (exportWorkerRef.current) {
        try {
          exportWorkerRef.current.terminate();
        } catch {
          /* ignore */
        }
        exportWorkerRef.current = null;
      }
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      liveLoudnessRef.current = null;
      slotBindingsRef.current.clear();
      setRackMounted(false);
    };
  }, []);

  useEffect(() => {
    const prevLoop = isLoopActive();
    setLoopActive(prefsRef.current.autoLoop);
    return () => setLoopActive(prevLoop);
  }, []);

  useEffect(() => {
    setLoopActive(prefs.autoLoop);
  }, [prefs.autoLoop]);

  useEffect(() => {
    if (!prefsOpen && !confirmCloseOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPrefsOpen(false);
        setConfirmCloseOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [prefsOpen, confirmCloseOpen]);

  useEffect(() => {
    sessionCache.set(doc.id, { length: total, pre, slots });
  }, [doc.id, total, pre, slots]);

  // Synchronisation temps réel Pre / Post / Bypass / Solo / Delta vers MasteringRackController
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || !rackMounted) return;
    controller.setPreParams({
      inputGainDb: pre.inputGainDb,
      trimDb: [pre.trimDb[0] ?? 0, pre.trimDb[1] ?? 0],
      pan: pre.pan,
      mono: pre.mono,
      swapLR: pre.swapLR ?? false,
    });
    controller.setPostParams({
      outputGainDb: pre.outputGainDb ?? 0,
      outputTrimDb: [pre.outputTrimDb?.[0] ?? 0, pre.outputTrimDb?.[1] ?? 0],
      codecPreview: codecMode,
      ceilingEnabled: true,
    });
  }, [rackMounted, pre, codecMode]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || !rackMounted) return;
    const effectiveBypass = bypassActive || !power.on || referenceActive;
    controller.setGlobalBypass(effectiveBypass, 8);
  }, [rackMounted, bypassActive, power.on, referenceActive]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || !rackMounted) return;
    controller.setSoloSlot(soloSlotUid, 8);
  }, [rackMounted, soloSlotUid]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || !rackMounted) return;
    controller.setDeltaSlot(deltaActive ? activeEditUid : null, 8);
  }, [rackMounted, deltaActive, activeEditUid]);

  // Réconciliation déclarative des slots actifs avec MasteringRackController
  // (création des nouveaux Worklets, suppression des retirés, réordonnancement sans clic)
  const slotSyncSeqRef = useRef(0);
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || !rackMounted) return;
    const seq = ++slotSyncSeqRef.current;

    const desiredSlots = slots.filter(
      (s): s is MasteringSlot & { effect: RealtimeMasteringEffectId } =>
        isRealtimeMasteringEffect(s.effect)
    );
    const desiredUids = new Set(desiredSlots.map((s) => s.uid));

    // 1. Retirer du rack les slots supprimés
    for (const existingUid of controller.getSlotOrder()) {
      if (!desiredUids.has(existingUid)) {
        controller.removeSlot(existingUid);
        slotBindingsRef.current.delete(existingUid);
      }
    }

    // 2. Ajouter les nouveaux slots et mettre à jour enabled/mix + ordre sans recréation
    void (async () => {
      for (const slot of desiredSlots) {
        if (seq !== slotSyncSeqRef.current || !controller.isMounted()) return;
        if (!controller.getSlotNode(slot.uid)) {
          await controller.addSlot({
            uid: slot.uid,
            effect: slot.effect,
            enabled: slot.enabled,
            mix: slot.mix,
            params: slot.params ?? {},
          });
        } else {
          controller.setSlotEnabled(slot.uid, slot.enabled, 8);
          controller.setSlotMix(slot.uid, slot.mix, 8);
        }
      }
      if (seq !== slotSyncSeqRef.current || !controller.isMounted()) return;
      const orderedUids = desiredSlots
        .map((s) => s.uid)
        .filter((uid) => controller.getSlotNode(uid) !== null);
      const currentOrder = controller.getSlotOrder();
      const orderChanged =
        orderedUids.length !== currentOrder.length ||
        orderedUids.some((uid, i) => currentOrder[i] !== uid);
      if (orderChanged) {
        controller.reorderSlots(orderedUids, 6);
      }
      // Ré-appliquer Solo et Delta après création asynchrone des slots
      controller.setSoloSlot(soloSlotUidRef.current, 8);
      controller.setDeltaSlot(deltaActiveRef.current ? activeEditUidRef.current : null, 8);
    })();
  }, [rackMounted, slots]);

  // Analyse hors ligne légère de la source uniquement (pour LRA de référence et Gain Match)
  const sourceAnalysis = useWorkerAnalysis(source, sampleRate);

  // Compensation automatique de volume pour Gain Match A/B (écoute uniquement, jamais exporté)
  const computeLiveGainMatchDb = (): number => {
    if (!gainMatchActive) return 0;
    const srcLufs = sourceAnalysis?.integratedLufs;
    const liveLufs = liveLoudnessRef.current?.integratedLufs;
    if (
      typeof srcLufs === 'number' &&
      Number.isFinite(srcLufs) &&
      typeof liveLufs === 'number' &&
      Number.isFinite(liveLufs)
    ) {
      return Math.max(-12, Math.min(12, liveLufs - srcLufs));
    }
    return 0;
  };

  const effectiveMonitorDb =
    (dimActive ? monitorDb - 12 : monitorDb) +
    (bypassActive && gainMatchActive && !referenceActive ? computeLiveGainMatchDb() : 0);

  useEffect(() => {
    if (audioEngine.isPlaying) {
      audioEngine.setVolumeDb(effectiveMonitorDb);
    }
  }, [effectiveMonitorDb]);

  const referenceTrackRef = useRef(referenceTrack);
  referenceTrackRef.current = referenceTrack;
  const referenceActiveRef = useRef(referenceActive);
  referenceActiveRef.current = referenceActive;
  const sourceAnalysisRef = useRef(sourceAnalysis);
  sourceAnalysisRef.current = sourceAnalysis;
  const displayRef = useRef(display);
  displayRef.current = display;
  const preRef = useRef(pre);
  preRef.current = pre;
  const effectiveMonitorDbRef = useRef(effectiveMonitorDb);
  effectiveMonitorDbRef.current = effectiveMonitorDb;

  const resolvePlaybackSource = (): { channels: Float32Array[]; rate: number } => {
    if (referenceActiveRef.current && referenceTrackRef.current) {
      return {
        channels: referenceTrackRef.current.channels,
        rate: referenceTrackRef.current.sampleRate,
      };
    }
    return { channels: source, rate: sampleRate };
  };

  // Bascule sans coupure entre source et piste de référence A/B pendant la lecture
  const prevReferenceActiveRef = useRef(referenceActive);
  useEffect(() => {
    if (prevReferenceActiveRef.current === referenceActive) return;
    prevReferenceActiveRef.current = referenceActive;
    if (!audioEngine.isPlaying) return;
    const { channels, rate } = resolvePlaybackSource();
    const len = channels[0]?.length ?? 0;
    if (!len) return;
    const pos = Math.max(0, Math.min(len - 1, Math.floor(audioEngine.getCurrentSample())));
    audioEngine.replacePreviewAudio(channels, rate, {
      position: pos,
      loop: prefsRef.current.autoLoop,
      volumeDb: effectiveMonitorDbRef.current,
    });
  }, [referenceActive, referenceTrack]);

  // Cadence visuelle adaptative (visualQuality.ts) + télémétrie LUFS / True Peak 4x temps réel
  useEffect(() => {
    const perfMonitor = new VisualPerformanceMonitor('high', 60);
    const current: Record<string, number> = {};
    const holdLevel: Record<string, number> = {};
    const holdTime: Record<string, number> = {};
    const scopeSmooth = new Float32Array(SCOPE_BARS);
    // --- PRO STUDIO 3D LAYERED SPECTRUM ANALYZER + COLORED 3D STARFIELD ---
    const SPEC_PTS = 64;
    const SPEC_TRAIL_LAYERS = 5;
    const specCurve = new Float32Array(SPEC_PTS);
    const specTrail: Float32Array[] = Array.from(
      { length: SPEC_TRAIL_LAYERS },
      () => new Float32Array(SPEC_PTS)
    );
    let trailAcc = 0;
    const specPeak = new Float32Array(SPEC_PTS);
    const specPeakAt = new Float64Array(SPEC_PTS);
    const bgStars = Array.from({ length: 95 }, () => {
      const z = 0.25 + Math.random() * 3.75;
      return {
        x: (Math.random() - 0.5) * 3.2,
        y: (Math.random() - 0.5) * 2.4,
        z,
        hue: [275, 195, 118, 46][Math.floor(Math.random() * 4)],
      };
    });
    type CrestSpark = { x: number; y: number; vy: number; hue: number; life: number; maxLife: number };
    const sparks: CrestSpark[] = [];
    const prevBars = new Float32Array(SCOPE_BARS);
    let longEnergyAvg = 0.18;
    let bassAvg = 0.18;
    let prevBass = 0;
    let prevPunch = 0;
    let calmMemory = 0;
    let dropFlash = 0;
    let lastDropAt = 0;
    let titlePulse = 0;
    let kickAvg = 0.15;
    let prevRawKick = 0;
    let lastBudgetMode: VisualQualityMode = visualQualityModeRef.current;
    let activeBudget = resolveVisualQualityBudget(lastBudgetMode, {
      gpuCapable: true,
      autoTier: perfMonitor.getAutoTier(),
    });

    const push = (key: string, target: number, dt: number, fall: number) => {
      const old = current[key] ?? 0;
      const value = target >= old ? target : Math.max(target, old - dt * fall);
      current[key] = value;
      bars.current[key]?.style.setProperty('--zm-level', String(value));
      return value;
    };

    const pushPeakHold = (key: string, level: number, now: number, dt: number) => {
      const prevHold = holdLevel[key] ?? 0;
      const prevTime = holdTime[key] ?? 0;
      let nextHold = prevHold;
      if (level >= prevHold) {
        nextHold = level;
        holdTime[key] = now;
      } else if (now - prevTime > PEAK_HOLD_MS) {
        nextHold = Math.max(level, prevHold - dt * 0.65);
      }
      holdLevel[key] = nextHold;
      const el = bars.current[key];
      if (el) {
        el.style.setProperty('--zm-hold', String(nextHold));
        el.dataset.hot = nextHold > 0.88 ? '1' : '0';
        el.style.opacity = prefsRef.current.peakHold && nextHold > 0.02 ? '1' : '0';
      }
    };

    const drawScope = (now: number, dt: number, running: boolean) => {
      if (viewModeRef.current !== 'analyzer') return;
      const canvas = scopeCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const dpr = Math.min(activeBudget.dprCap, window.devicePixelRatio || 1);
      const cw = Math.max(1, Math.round(rect.width * dpr));
      const ch = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = rect.width;
      const h = rect.height;

      // Pitch-black Arctic night sky
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      const curPrefs = prefsRef.current;
      const visMode = curPrefs.visualizer;
      const bins = running ? audioEngine.readSpectrumSnapshot() : null;
      const nyquist = audioEngine.getContextSampleRate() * 0.5;

      let energySum = 0;
      let bassSum = 0;
      let highSum = 0;

      for (let i = 0; i < SCOPE_BARS; i++) {
        let target = 0;
        if (bins && bins.length > 0) {
          const f0 = Math.floor(Math.pow(i / SCOPE_BARS, 1.75) * (bins.length * 0.72));
          const f1 = Math.max(
            f0 + 1,
            Math.floor(Math.pow((i + 1) / SCOPE_BARS, 1.75) * (bins.length * 0.72))
          );
          let peak = 0;
          for (let b = f0; b < f1 && b < bins.length; b++) {
            if (bins[b] > peak) peak = bins[b];
          }
          target = peak / 255;
        }
        const prevVal = scopeSmooth[i];
        const val = target >= prevVal
          ? prevVal + (target - prevVal) * Math.min(1, dt * 14)
          : Math.max(0, prevVal - dt * 1.45);
        prevBars[i] = val;
        scopeSmooth[i] = val;
        energySum += val;
        if (i < 7) bassSum += val;
        if (i >= 22) highSum += val;
      }

      const energy = energySum / SCOPE_BARS;
      const bass = bassSum / 7;
      const highs = highSum / Math.max(1, SCOPE_BARS - 22);
      const punch = energy * 0.45 + bass * 0.55;
      const bassDelta = bass - prevBass;
      const punchDelta = punch - prevPunch;
      prevBass = bass;
      prevPunch = punch;

      // Calm-to-drop detector: gentle northern lights during quiet passages, radiant aurora flare on real drops
      if (punch < Math.max(0.28, longEnergyAvg * 0.85)) {
        calmMemory = Math.min(2.5, calmMemory + dt);
      } else if (punch > longEnergyAvg * 1.1) {
        calmMemory = Math.max(0, calmMemory - dt * 1.6);
      }
      longEnergyAvg += (punch - longEnergyAvg) * Math.min(1, dt * 0.35);
      bassAvg += (bass - bassAvg) * Math.min(1, dt * 0.55);

      if (running) {
        const isRealDropAfterCalm =
          calmMemory >= 0.9 &&
          punch > 0.3 &&
          (punch > longEnergyAvg * 1.28 ||
            (bass > 0.42 && bass > bassAvg * 1.35) ||
            (punchDelta > 0.06 && bassDelta > 0.05)) &&
          now - lastDropAt > 2500;
        if (isRealDropAfterCalm) {
          lastDropAt = now;
          calmMemory = 0;
          dropFlash = 1;
        }
      }
      if (dropFlash > 0.005) {
        dropFlash = Math.max(0, dropFlash - dt * 1.15);
      }

      // 1) Pure pitch-black background that ignites from its center according to bass (deep violet-red) & highs (bright light hues)
      const starSpeed = running ? 0.28 + punch * 1.1 + dropFlash * 2.2 : 0.08;
      const cx = w * 0.5;
      const cy = h * 0.48;

      if (visMode !== 'off' && running) {
        const bassIntensity = Math.min(1, Math.pow(Math.max(0, bass - 0.06), 1.15) * 1.45);
        const highIntensity = Math.min(1, Math.pow(Math.max(0, highs - 0.05), 1.1) * 1.65);

        // Wide elliptical violet-red glow on bass: fills center & lower frame while keeping top-left & top-right corners pitch black
        if (bassIntensity > 0.01) {
          ctx.save();
          ctx.translate(cx, h * 0.64);
          ctx.scale(1.65, 0.82);
          const bassR = h * (0.62 + bassIntensity * 0.42 + dropFlash * 0.18);
          const bassGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, bassR);
          bassGlow.addColorStop(0, `rgba(215, 28, 92, ${Math.min(0.68, bassIntensity * 0.56 + dropFlash * 0.22)})`);
          bassGlow.addColorStop(0.42, `rgba(142, 24, 212, ${Math.min(0.46, bassIntensity * 0.38)})`);
          bassGlow.addColorStop(0.76, `rgba(72, 10, 118, ${bassIntensity * 0.16})`);
          bassGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = bassGlow;
          ctx.fillRect(-w, -h, w * 2, h * 2);
          ctx.restore();
        }

        // Wide elliptical bright light-colored shimmer on highs (leaving top corners deep black)
        if (highIntensity > 0.01) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.translate(cx, h * 0.6);
          ctx.scale(1.75, 0.78);
          const highR = h * (0.56 + highIntensity * 0.4 + dropFlash * 0.18);
          const highGlow = ctx.createRadialGradient(0, 0, 2, 0, 0, highR);
          highGlow.addColorStop(0, `rgba(235, 255, 248, ${Math.min(0.52, highIntensity * 0.44 + dropFlash * 0.2)})`);
          highGlow.addColorStop(0.38, `rgba(130, 255, 235, ${Math.min(0.36, highIntensity * 0.32)})`);
          highGlow.addColorStop(0.72, `rgba(170, 255, 150, ${highIntensity * 0.14})`);
          highGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = highGlow;
          ctx.fillRect(-w, -h, w * 2, h * 2);
          ctx.restore();
        }
      }

      if (visMode !== 'off' && curPrefs.ambientFx) {
        ctx.save();
        const starLimit = Math.max(12, Math.round(bgStars.length * activeBudget.particleScale));
        for (let i = 0; i < starLimit; i++) {
          const st = bgStars[i];
          st.z -= dt * starSpeed;
          if (st.z <= 0.12) {
            st.x = (Math.random() - 0.5) * 3.2;
            st.y = (Math.random() - 0.5) * 2.4;
            st.z = 4.0;
          }
          const sx = cx + (st.x / st.z) * (w * 0.48);
          const sy = cy + (st.y / st.z) * (h * 0.58);
          if (sx < 0 || sx > w || sy < 0 || sy > h) continue;
          const depth = 1 - st.z / 4.0;
          const r = Math.max(0.55, depth * 1.85);
          const a = Math.min(0.82, depth * (0.55 + punch * 0.4 + dropFlash * 0.35));
          ctx.fillStyle = `hsla(${st.hue}, 95%, 72%, ${a})`;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      const padL = 8;
      const padR = 8;
      const padT = curPrefs.showTitle ? (trackTitleRef.current.sub ? 58 : 44) : 14;
      const padB = visMode === 'spectrum' ? 20 : 12;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      if (visMode === 'oscilloscope') {
        // Real-time stereo studio oscilloscope (60 FPS) with rising zero-crossing trigger
        const midY = padT + plotH * 0.5;
        const ampY = plotH * 0.44;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 0.8;
        for (const frac of [0.25, 0.5, 0.75]) {
          const gy = Math.round(padT + plotH * frac) + 0.5;
          ctx.beginPath();
          ctx.moveTo(padL, gy);
          ctx.lineTo(padL + plotW, gy);
          ctx.stroke();
        }
        for (let c = 1; c < 8; c++) {
          const gx = Math.round(padL + (plotW * c) / 8) + 0.5;
          ctx.beginPath();
          ctx.moveTo(gx, padT);
          ctx.lineTo(gx, padT + plotH);
          ctx.stroke();
        }

        const { left: wfL, right: wfR } = running
          ? audioEngine.readStereoWaveformSnapshots()
          : { left: null, right: null };
        const n = wfL ? wfL.length : 0;
        if (wfL && wfR && n > 64) {
          let trigger = 0;
          const searchEnd = Math.min(n - 64, Math.floor(n * 0.5));
          for (let i = 1; i < searchEnd; i++) {
            const p0 = (wfL[i - 1] + wfR[i - 1]) * 0.5;
            const p1 = (wfL[i] + wfR[i]) * 0.5;
            if (p0 <= 0 && p1 > 0) {
              trigger = i;
              break;
            }
          }
          const span = Math.min(n - trigger, Math.floor(n * 0.65));
          const drawTrace = (getSample: (idx: number) => number, color: string, lineWidth: number, glow?: string) => {
            ctx.beginPath();
            for (let i = 0; i < span; i++) {
              const x = padL + (i / (span - 1)) * plotW;
              const v = Math.max(-1, Math.min(1, getSample(trigger + i)));
              const y = midY - v * ampY;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = lineWidth;
            if (glow) {
              ctx.shadowColor = glow;
              ctx.shadowBlur = 10;
            } else {
              ctx.shadowBlur = 0;
            }
            ctx.stroke();
          };
          const pal = getThemePalette();
          drawTrace((idx) => wfL[idx], `rgba(${pal.secondaryRgb}, 0.72)`, 1.4);
          drawTrace((idx) => wfR[idx], `rgba(${pal.tertiaryRgb}, 0.72)`, 1.4);
          drawTrace((idx) => (wfL[idx] + wfR[idx]) * 0.5, pal.primary, 2.2, pal.isLight ? undefined : pal.primary);
          drawTrace((idx) => (wfL[idx] + wfR[idx]) * 0.5, pal.isLight ? `rgba(${pal.primaryRgb}, 0.55)` : 'rgba(255, 255, 255, 0.78)', 0.9);
        } else {
          const pal = getThemePalette();
          ctx.beginPath();
          ctx.moveTo(padL, midY);
          ctx.lineTo(padL + plotW, midY);
          ctx.strokeStyle = `rgba(${pal.primaryRgb}, 0.45)`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.restore();
      } else if (visMode === 'spectrum') {
      const pal = getThemePalette();
      // 2) Subtle studio frequency grid & Hz labels (25 Hz .. 20 kHz log scale)
      const minLog = Math.log10(25);
      const maxLog = Math.log10(20000);
      const freqToX = (hz: number) =>
        padL + ((Math.log10(hz) - minLog) / (maxLog - minLog)) * plotW;

      const hzTicks: Array<[number, string, string]> = pal.id === 'default'
        ? [
            [60, '60 Hz', '#b34dff'],
            [120, '120 Hz', '#8c66ff'],
            [250, '250 Hz', '#5b7cff'],
            [500, '500 Hz', '#22b8ff'],
            [1000, '1 kHz', '#00e5ff'],
            [2000, '2 kHz', '#1cf58c'],
            [4000, '4 kHz', '#39ff14'],
            [8000, '8 kHz', '#a8f028'],
            [16000, '16 kHz', '#ffd43b'],
          ]
        : [
            [60, '60 Hz', pal.eqBands[0]],
            [120, '120 Hz', pal.eqBands[1]],
            [250, '250 Hz', pal.eqBands[2]],
            [500, '500 Hz', pal.eqBands[3]],
            [1000, '1 kHz', pal.eqBands[4]],
            [2000, '2 kHz', pal.eqBands[5]],
            [4000, '4 kHz', pal.eqBands[6]],
            [8000, '8 kHz', pal.primary],
            [16000, '16 kHz', pal.tertiary],
          ];

      ctx.save();
      ctx.lineWidth = 0.7;
      ctx.font = '700 9.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (const [hz, lbl, col] of hzTicks) {
        const tx = Math.round(freqToX(hz)) + 0.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.beginPath();
        ctx.moveTo(tx, padT);
        ctx.lineTo(tx, padT + plotH);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillText(lbl, tx, h - 4);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      for (let r = 1; r <= 3; r++) {
        const ty = Math.round(padT + (plotH * r) / 4) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padL, ty);
        ctx.lineTo(padL + plotW, ty);
        ctx.stroke();
      }
      ctx.restore();

      // 3) Build 64-point logarithmic spectrum (true RMS band energy + -66 dB noise floor) + 3D layered depth trail + peak-hold envelope
      for (let i = 0; i < SPEC_PTS; i++) {
        let target = 0;
        if (bins && bins.length > 0) {
          const u0 = i / SPEC_PTS;
          const u1 = (i + 1) / SPEC_PTS;
          const hz0 = 10 ** (minLog + u0 * (maxLog - minLog));
          const hz1 = 10 ** (minLog + u1 * (maxLog - minLog));
          const b0 = Math.max(0, Math.min(bins.length - 1, Math.floor((hz0 / nyquist) * bins.length)));
          const b1 = Math.max(b0 + 1, Math.min(bins.length, Math.ceil((hz1 / nyquist) * bins.length)));
          let sumSq = 0;
          const count = b1 - b0;
          for (let b = b0; b < b1; b++) {
            const v = bins[b] / 255;
            sumSq += v * v;
          }
          const rmsNorm = Math.sqrt(sumSq / count);
          const gated = Math.max(0, (rmsNorm - 0.23) / 0.77);
          target = Math.pow(gated, 1.25);
        }
        const cur = specCurve[i];
        const next = target >= cur ? cur + (target - cur) * Math.min(1, dt * 22) : Math.max(0, cur - dt * 2.1);
        specCurve[i] = next;

        if (next >= specPeak[i]) {
          specPeak[i] = next;
          specPeakAt[i] = now;
        } else if (now - specPeakAt[i] > 900) {
          specPeak[i] = Math.max(next, specPeak[i] - dt * 0.35);
        }
      }

      // Shift 3D depth history layers every ~38 ms for lush volumetric depth
      trailAcc += dt;
      if (trailAcc >= 0.038) {
        trailAcc = 0;
        for (let l = SPEC_TRAIL_LAYERS - 1; l >= 1; l--) {
          specTrail[l].set(specTrail[l - 1]);
        }
        specTrail[0].set(specCurve);
      }

      const ptX = (i: number) => padL + (i / (SPEC_PTS - 1)) * plotW;
      const ptY = (v: number, yShift = 0) =>
        padT + plotH - Math.max(0, Math.min(1, v)) * plotH - yShift;

      const traceSpline = (arr: Float32Array, yShift = 0, scaleY = 1) => {
        ctx.moveTo(ptX(0), ptY(arr[0] * scaleY, yShift));
        for (let i = 1; i < SPEC_PTS; i++) {
          const x0 = ptX(i - 1);
          const y0 = ptY(arr[i - 1] * scaleY, yShift);
          const x1 = ptX(i);
          const y1 = ptY(arr[i] * scaleY, yShift);
          ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
        }
        ctx.lineTo(ptX(SPEC_PTS - 1), ptY(arr[SPEC_PTS - 1] * scaleY, yShift));
      };

      // Rich horizontal spectral color gradient (theme-aligned)
      const specColorGrad = ctx.createLinearGradient(padL, 0, padL + plotW, 0);
      if (pal.id === 'default') {
        specColorGrad.addColorStop(0, '#b34dff');
        specColorGrad.addColorStop(0.26, '#5b7cff');
        specColorGrad.addColorStop(0.52, '#00e5ff');
        specColorGrad.addColorStop(0.76, '#39ff14');
        specColorGrad.addColorStop(1, '#ffd43b');
      } else {
        specColorGrad.addColorStop(0, pal.eqBands[0]);
        specColorGrad.addColorStop(0.26, pal.eqBands[2]);
        specColorGrad.addColorStop(0.52, pal.secondary);
        specColorGrad.addColorStop(0.76, pal.primary);
        specColorGrad.addColorStop(1, pal.tertiary);
      }

      ctx.save();
      // 3D volumetric echo ridges receding into depth behind the main curve
      for (let l = SPEC_TRAIL_LAYERS - 1; l >= 0; l--) {
        const depthFade = 1 - (l + 1) / (SPEC_TRAIL_LAYERS + 1);
        const yOffset = (l + 1) * 4.5;
        ctx.beginPath();
        traceSpline(specTrail[l], yOffset, 0.94 - l * 0.03);
        ctx.strokeStyle = specColorGrad;
        ctx.globalAlpha = depthFade * (0.28 + dropFlash * 0.2);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Ghost peak-hold memory contour
      ctx.beginPath();
      traceSpline(specPeak, 0, 1);
      ctx.strokeStyle = 'rgba(210, 180, 255, 0.48)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Volumetric multi-color gradient body fill
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ptX(0), padT + plotH);
      ctx.lineTo(ptX(0), ptY(specCurve[0]));
      for (let i = 1; i < SPEC_PTS; i++) {
        const x0 = ptX(i - 1);
        const y0 = ptY(specCurve[i - 1]);
        const x1 = ptX(i);
        const y1 = ptY(specCurve[i]);
        ctx.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
      }
      ctx.lineTo(ptX(SPEC_PTS - 1), ptY(specCurve[SPEC_PTS - 1]));
      ctx.lineTo(ptX(SPEC_PTS - 1), padT + plotH);
      ctx.closePath();

      // Layer 1: horizontal rainbow spectral tint
      ctx.globalAlpha = 0.34 + punch * 0.24 + dropFlash * 0.22;
      ctx.fillStyle = specColorGrad;
      ctx.fill();

      // Layer 2: vertical depth fade mask for smooth 3D volume shading
      const vShade = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      vShade.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
      vShade.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
      vShade.addColorStop(1, 'rgba(0, 0, 0, 0.88)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = vShade;
      ctx.fill();
      ctx.restore();

      // Crisp double-bloom neon main crest (colored aura + incandescent white core)
      ctx.beginPath();
      traceSpline(specCurve, 0, 1);
      ctx.strokeStyle = specColorGrad;
      ctx.lineWidth = 2.6 + highs * 0.8;
      if (activeBudget.allowShadowBlur && !pal.isLight) {
        ctx.shadowColor = dropFlash > 0.1 ? pal.tertiary : pal.primary;
        ctx.shadowBlur = 14 + dropFlash * 12;
      } else {
        ctx.shadowBlur = 0;
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 0.9;
      ctx.shadowBlur = activeBudget.allowShadowBlur ? 4 : 0;
      ctx.stroke();

      // Balanced luminous sparks rising across BOTH left (bass/mids) and right (highs/treble) sides
      const maxSparks = Math.max(8, Math.round(40 * activeBudget.particleScale));
      if (curPrefs.ambientFx && running && sparks.length < maxSparks && Math.random() < 0.36 + punch * 0.6 + dropFlash * 0.85) {
        const pickSideRight = Math.random() < 0.5;
        const lo = pickSideRight ? Math.floor(SPEC_PTS * 0.48) : 0;
        const hi = pickSideRight ? SPEC_PTS : Math.floor(SPEC_PTS * 0.52);
        let bestIdx = lo + Math.floor(Math.random() * (hi - lo));
        for (let t = 0; t < 4; t++) {
          const cand = lo + Math.floor(Math.random() * (hi - lo));
          const candScore = specCurve[cand] * (1 + (cand / SPEC_PTS) * 1.35);
          const bestScore = specCurve[bestIdx] * (1 + (bestIdx / SPEC_PTS) * 1.35);
          if (candScore > bestScore) bestIdx = cand;
        }
        const minThresh = pickSideRight ? 0.07 : 0.18;
        if (specCurve[bestIdx] > minThresh) {
          const u = bestIdx / (SPEC_PTS - 1);
          const sparkHue = u < 0.33 ? 275 : u < 0.66 ? 185 : u < 0.85 ? 118 : 48;
          sparks.push({
            x: ptX(bestIdx),
            y: ptY(specCurve[bestIdx]),
            vy: -(24 + specCurve[bestIdx] * 58 + dropFlash * 45),
            hue: sparkHue,
            life: 0,
            maxLife: 0.65 + Math.random() * 0.55,
          });
        }
      }

      ctx.shadowBlur = 0;
      for (let s = sparks.length - 1; s >= 0; s--) {
        const sp = sparks[s];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sparks.splice(s, 1);
          continue;
        }
        sp.y += sp.vy * dt;
        const a = Math.sin((sp.life / sp.maxLife) * Math.PI) * 0.9;
        // Fast GPU-friendly soft halo + bright core (zero CPU shadowBlur overhead for locked 60 FPS)
        ctx.fillStyle = `hsla(${sp.hue}, 100%, 62%, ${a * 0.32})`;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `hsla(${sp.hue}, 100%, 78%, ${a})`;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      }

      // 4) Hardware-accelerated GPU overlay title pulsing smoothly at 60 FPS on every kick / beat
      let rawKick = 0;
      if (running && bins && bins.length > 0) {
        const kLo = Math.max(1, Math.floor((40 / nyquist) * bins.length));
        const kHi = Math.max(kLo + 1, Math.min(bins.length, Math.ceil((180 / nyquist) * bins.length)));
        let kSum = 0;
        let kMax = 0;
        for (let b = kLo; b < kHi; b++) {
          const v = bins[b] / 255;
          kSum += v;
          if (v > kMax) kMax = v;
        }
        rawKick = kMax * 0.55 + (kSum / (kHi - kLo)) * 0.45;
      }
      const rawKickDelta = Math.max(0, rawKick - prevRawKick);
      const kickExcess = Math.max(0, rawKick - kickAvg);
      prevRawKick = rawKick;
      kickAvg += (rawKick - kickAvg) * Math.min(1, dt * 3.8);

      if (running) {
        const beatHit = Math.min(
          1,
          kickExcess * 5.8 +
            rawKickDelta * 4.6 +
            Math.max(0, bassDelta) * 6.0 +
            Math.max(0, punchDelta) * 3.5 +
            dropFlash * 0.75
        );
        if (beatHit > titlePulse) {
          titlePulse += (beatHit - titlePulse) * Math.min(1, dt * 34);
        } else {
          titlePulse *= Math.exp(-dt * 7.2);
          if (titlePulse < 0.002) titlePulse = 0;
        }
      } else {
        titlePulse *= Math.exp(-dt * 9.0);
        if (titlePulse < 0.002) titlePulse = 0;
      }

      const titleEl = scopeTitleRef.current;
      if (titleEl) {
        if (!curPrefs.showTitle) {
          titleEl.style.opacity = '0';
        } else {
          titleEl.style.opacity = '1';
          if (curPrefs.pulseTitle) {
            const pulseEased = Math.pow(Math.min(1, titlePulse), 0.8);
            const titleScale = 1 + pulseEased * 0.16;
            titleEl.style.transform = `translate3d(-50%, 0, 0) scale3d(${titleScale.toFixed(4)}, ${titleScale.toFixed(4)}, 1)`;
            titleEl.style.setProperty('--zm-pulse', pulseEased.toFixed(3));
          } else {
            titleEl.style.transform = 'translate3d(-50%, 0, 0) scale3d(1, 1, 1)';
            titleEl.style.setProperty('--zm-pulse', '0.25');
          }
        }
      }
    };

    let lastReadoutAt = 0;
    const fmtMeterNum = (db: number) => (db <= -72 ? '-∞' : db.toFixed(1));

    const loop = createVisualLoop({
      targetFps: activeBudget.targetFps,
      onDraw: (now, dtMs) => {
        const drawStart = performance.now();
        const dt = Math.min(0.1, Math.max(0.001, dtMs / 1000));

        const running = audioEngine.isPlaying;
        setIsPlayingUi((p) => (p === running ? p : running));
        const pos = running ? audioEngine.getAudibleSample() : -1;
        const live = audioEngine.readLiveMeters();
        const liveLoud = liveLoudnessRef.current;
        const src = sourceAnalysisRef.current;
        const mode = displayRef.current;

        const inPeakDb: [number, number] = [-90, -90];
        const inRmsDb: [number, number] = [-90, -90];
        const outPeakDb: [number, number] = [-90, -90];
        const outRmsDb: [number, number] = [-90, -90];
        const outLevels: [number, number] = [0, 0];

        for (let c = 0; c < 2; c++) {
          const side = c === 0 ? 'L' : 'R';

          let srcLevel = 0;
          if (src && pos >= 0) {
            const k = stepIndexAt(src, pos);
            const ci = Math.min(c, src.rawPeak.length - 1);
            const trackGain =
              dbToGain(preRef.current.inputGainDb) * dbToGain(preRef.current.trimDb[ci] ?? 0);
            const rawP = (src.rawPeak[ci][k] ?? 0) * trackGain;
            const pDb = toDb(rawP);
            inPeakDb[c] = pDb;
            inRmsDb[c] = Math.max(-90, pDb - 5.2);
            srcLevel = toLevel(pDb);
          }
          const curSrc = push(`src-${side}-a`, srcLevel, dt, 0.9);
          pushPeakHold(`src-${side}-hold`, curSrc, now, dt);

          const liveP = c ? live.rightPeak : live.leftPeak;
          const liveR = c ? live.rightRms : live.leftRms;
          outPeakDb[c] = running ? toDb(liveP) : -90;
          outRmsDb[c] = running ? toDb(liveR) : -90;

          let a = 0;
          if (mode === 'FS') {
            a = toLevel(outPeakDb[c]);
          } else if (mode === 'TP' && liveLoud) {
            const tpCh = c === 0 ? liveLoud.truePeakLeftDb : liveLoud.truePeakRightDb;
            a = toLevel(Number.isFinite(tpCh) ? tpCh : -90);
          } else if (mode === 'RMS') {
            a = toLevel(outRmsDb[c]);
          } else if (liveLoud) {
            const lufsVal =
              mode === 'LUFS-S' || mode === 'LRA'
                ? liveLoud.shortTermLufs
                : liveLoud.momentaryLufs;
            a = toLevel(Number.isFinite(lufsVal) ? lufsVal : -90);
          }
          const curOut = push(`out-${side}-a`, a, dt, 0.9);
          outLevels[c] = curOut;
          pushPeakHold(`out-${side}-hold`, curOut, now, dt);
        }

        // Drive mini vertical stereo meters on every active chain card
        const uids = activeSlotUidsRef.current;
        for (let i = 0; i < uids.length; i++) {
          const uid = uids[i];
          bars.current[`tile-L-${uid}`]?.style.setProperty('--zm-level', String(outLevels[0]));
          bars.current[`tile-R-${uid}`]?.style.setProperty('--zm-level', String(outLevels[1]));
        }

        // Update Peak / True Peak 4x / LUFS-I / LRA numeric readouts (~12 Hz, zero React re-renders)
        if (now - lastReadoutAt > 80) {
          lastReadoutAt = now;
          const setTxt = (k: string, val: string, hot = false) => {
            const el = ioReadoutsRef.current[k];
            if (!el) return;
            el.textContent = val;
            el.dataset.hot = hot ? '1' : '0';
          };
          setTxt('in-peak-L', fmtMeterNum(inPeakDb[0]), inPeakDb[0] > -0.3);
          setTxt('in-peak-R', fmtMeterNum(inPeakDb[1]), inPeakDb[1] > -0.3);
          setTxt('in-rms-L', fmtMeterNum(inRmsDb[0]));
          setTxt('in-rms-R', fmtMeterNum(inRmsDb[1]));
          setTxt('out-peak-L', fmtMeterNum(outPeakDb[0]), outPeakDb[0] > -0.3);
          setTxt('out-peak-R', fmtMeterNum(outPeakDb[1]), outPeakDb[1] > -0.3);
          setTxt('out-rms-L', fmtMeterNum(outRmsDb[0]));
          setTxt('out-rms-R', fmtMeterNum(outRmsDb[1]));

          const tpDb = liveLoud && Number.isFinite(liveLoud.truePeakMaxDb)
            ? liveLoud.truePeakMaxDb
            : src?.truePeakDb;
          const lufsI = liveLoud && Number.isFinite(liveLoud.integratedLufs)
            ? liveLoud.integratedLufs
            : src?.integratedLufs;
          const lraVal = src?.lra;
          setTxt('lcd-tp', fmtLevel(tpDb), typeof tpDb === 'number' && tpDb > -0.3);
          setTxt('lcd-lufs', fmtLevel(lufsI));
          setTxt('lcd-lra', fmtLevel(lraVal));
        }

        // Update scrub bar & active CUE track title in-place (zero React re-renders)
        if (!seekDraggingRef.current && total > 0 && pos >= 0) {
          const clampedPos = Math.max(0, Math.min(total, Math.floor(pos)));
          if (seekInputRef.current) seekInputRef.current.value = String(clampedPos);
          if (seekFillRef.current) seekFillRef.current.style.width = `${(clampedPos / total) * 100}%`;
          if (seekCurTimeRef.current) seekCurTimeRef.current.textContent = fmtTime(clampedPos, sampleRate);
          syncCueTitleRef.current(clampedPos);
        }

        drawScope(now, dt, running);

        // Suivi de performance visuel + adaptation du budget FPS en mode Auto
        const drawCostMs = performance.now() - drawStart;
        const nextAutoTier = perfMonitor.recordFrame(drawCostMs, 1000 / Math.max(15, activeBudget.targetFps));
        const desiredMode = visualQualityModeRef.current;
        if (desiredMode !== lastBudgetMode || (desiredMode === 'auto' && nextAutoTier !== activeBudget.tier)) {
          lastBudgetMode = desiredMode;
          activeBudget = resolveVisualQualityBudget(desiredMode, {
            gpuCapable: true,
            autoTier: nextAutoTier,
          });
          loop.setTargetFps(activeBudget.targetFps);
        }
      },
    });

    loop.start();
    return () => loop.stop();
  }, [total, sampleRate]);

  // Escape closes the rack effect dropdown cleanly (Spacebar transport is handled natively by Audio ToolZ)
  useEffect(() => {
    if (menuTargetSlot === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuTargetSlot(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [menuTargetSlot]);

  // Close effect dropdown when clicking outside the rack
  useEffect(() => {
    if (menuTargetSlot === null) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest('.zm-browser-dialog') ||
          target.closest('.zm-insert-slot') ||
          target.closest('.zm-chain-add') ||
          target.closest('.zm-dropdown') ||
          target.closest('.zm-slot-empty-btn') ||
          target.closest('.zm-add-rect'))
      ) {
        return;
      }
      setMenuTargetSlot(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuTargetSlot(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuTargetSlot]);

  const patchPre = (patch: Partial<MasteringTrackPre>) => {
    setPre((prev) => ({ ...prev, ...patch }));
  };

  /** Construit la configuration d'export sérialisée v2, strictement isolée des fonctions d'écoute. */
  const buildExportConfig = (
    bitDepth: 16 | 24 | 32,
    dither: boolean
  ): SerializedMasteringExportConfig => {
    const serializedSlots: SerializedMasteringExportSlot[] = slotsRef.current
      .filter(
        (s): s is MasteringSlot & { effect: RealtimeMasteringEffectId } =>
          isRealtimeMasteringEffect(s.effect)
      )
      .map((s) => ({
        uid: s.uid,
        effect: s.effect,
        enabled: s.enabled,
        mix: s.mix,
        params: { ...(s.params ?? {}) },
      }));

    return {
      version: MASTERING_EXPORT_SCHEMA_VERSION,
      pre: {
        inputGainDb: pre.inputGainDb,
        trimDb: [pre.trimDb[0] ?? 0, pre.trimDb[1] ?? 0],
        pan: pre.pan,
        mono: pre.mono,
        swapLR: pre.swapLR ?? false,
      },
      slots: serializedSlots,
      post: {
        outputGainDb: pre.outputGainDb ?? 0,
        outputTrimDb: [pre.outputTrimDb?.[0] ?? 0, pre.outputTrimDb?.[1] ?? 0],
        ceilingEnabled: true,
      },
      bitDepth,
      dither: (exportFormat === 'wav' && bitDepth === 16) ? dither : false,
      format: exportFormat,
      flacCompression: exportFlacCompression,
      mp3Bitrate: exportMp3Bitrate,
      oggQuality: exportOggQuality,
    };
  };

  /** Retourne un binding `rackManaged` stable par slotUid pour piloter le Worklet du rack. */
  const getRackManagedBinding = useCallback((slotUid: string): RackManagedBinding | undefined => {
    const controller = controllerRef.current;
    if (!controller) return undefined;
    const existing = slotBindingsRef.current.get(slotUid);
    if (existing && existing.controller === controller) {
      return existing;
    }
    const slot = slotsRef.current.find((s) => s.uid === slotUid);
    const binding: RackManagedBinding = {
      controller,
      slotUid,
      initialParams: slot?.params ? { ...slot.params } : undefined,
      onParamsChange: (nextParams) => {
        setSlots((prev) =>
          prev.map((s) =>
            s.uid === slotUid ? { ...s, params: { ...(s.params ?? {}), ...nextParams } } : s
          )
        );
        setModulePresetStates((prev) => {
          const cur = prev[slotUid] ?? INITIAL_MODULE_PRESET_STATE;
          if (cur.isCustomized) return prev;
          return { ...prev, [slotUid]: { ...cur, isCustomized: true } };
        });
      },
      onBypassChange: (bypassed) => {
        setSlots((prev) =>
          prev.map((s) => (s.uid === slotUid ? { ...s, enabled: !bypassed } : s))
        );
      },
      onMixChange: (mix) => {
        setSlots((prev) =>
          prev.map((s) => (s.uid === slotUid ? { ...s, mix } : s))
        );
      },
    };
    slotBindingsRef.current.set(slotUid, binding);
    return binding;
  }, []);

  const openEditor = (index: number, list: MasteringSlot[]) => {
    const slot = list[index];
    if (!slot || !slot.effect) return;
    setViewMode('module');
    if (mountedEditors[slot.uid]) {
      setActiveEditUid(slot.uid);
      return;
    }
    // En mode rackManaged, aucun rendu synchrone n'est nécessaire : l'éditeur pilote directement le Worklet du rack
    const nextDoc: AudioDocument = {
      ...doc,
      id: `${doc.id}:zm:${slot.uid}`,
      channels: source,
      selection: { startSample: 0, endSample: 0 },
      undoStack: [],
      redoStack: [],
      dirty: false,
    };
    setMountedEditors((prev) => ({
      ...prev,
      [slot.uid]: {
        uid: slot.uid,
        index,
        effect: slot.effect!,
        doc: nextDoc,
      },
    }));
    setActiveEditUid(slot.uid);
  };

  const assignEffectToSlot = (effect: MasteringSlotEffect, insertActivePosition?: number) => {
    setMenuTargetSlot(null);
    if (!isRealtimeMasteringEffect(effect)) {
      showZmToast(
        tx("{name} n'est pas disponible en temps réel dans Z-Mastering.", '{name} is not available in real-time Z-Mastering.', lang, { name: effectLabel(effect) })
      );
      return;
    }
    const baseSlots = slots;
    pushHistorySnapshot(pre, baseSlots);
    const created: MasteringSlot = {
      uid: `slot-${globalSlotUid++}`,
      effect,
      enabled: true,
      mix: 100,
      params: getNeutralMasteringSlotParams(effect),
      output: null,
    };
    const filled = baseSlots.filter((s) => s.effect !== null);
    const insertPos =
      insertActivePosition !== undefined && insertActivePosition >= 0
        ? Math.min(filled.length, insertActivePosition)
        : filled.length;
    filled.splice(insertPos, 0, created);
    const padCount = Math.max(0, SLOT_COUNT - filled.length);
    const next: MasteringSlot[] = [
      ...filled,
      ...Array.from({ length: padCount }, () => ({
        uid: `slot-${globalSlotUid++}`,
        effect: null,
        enabled: true,
        mix: 100,
        params: {},
        output: null,
      })),
    ];
    setSlots(next);
    setModulePresetStates((prev) => ({
      ...prev,
      [created.uid]: { ...INITIAL_MODULE_PRESET_STATE },
    }));
    openEditor(insertPos, next);
  };

  const clearAllSlots = () => {
    pushHistorySnapshot(pre, slots);
    setMenuTargetSlot(null);
    setMountedEditors({});
    setActiveEditUid(null);
    setSoloSlotUid(null);
    setDeltaActive(false);
    setPresetId('empty');
    setPreviewPlaying(false);
    slotBindingsRef.current.clear();
    const empty = makeEmptySlots(SLOT_COUNT);
    setSlots(empty);
    setPre({ ...NEUTRAL_MASTERING_PRE, trimDb: [0, 0], outputTrimDb: [0, 0] });
    controllerRef.current?.resetLoudnessMeter();
  };

  const applyStudioPreset = (nextPresetId: string) => {
    setPresetId(nextPresetId);
    if (nextPresetId === 'empty') {
      clearAllSlots();
      return;
    }
    const preset = MASTERING_PRESETS.find((p) => p.id === nextPresetId);
    if (!preset) return;
    pushHistorySnapshot(pre, slots);
    setMenuTargetSlot(null);
    setMountedEditors({});
    setActiveEditUid(null);
    setSoloSlotUid(null);
    setDeltaActive(false);
    slotBindingsRef.current.clear();

    const realtimeItems = preset.effects.filter((item) => isRealtimeMasteringEffect(item.effect));
    const skippedCount = preset.effects.length - realtimeItems.length;
    const nextSlots = makeEmptySlots(Math.max(SLOT_COUNT, realtimeItems.length));
    const nextPresetStates: Record<string, ModulePresetSelectionState> = {};
    realtimeItems.forEach((item, idx) => {
      const uid = `slot-${globalSlotUid++}`;
      const eff = item.effect as RealtimeMasteringEffectId;
      const presetEntry = item.presetId ? findModulePreset(eff, item.presetId) : undefined;
      const baseParams = presetEntry
        ? { ...presetEntry.params }
        : getNeutralMasteringSlotParams(eff);
      const mergedParams: Record<string, unknown> = {
        ...baseParams,
        ...(item.params ?? {}),
      };
      if (Array.isArray(mergedParams.bands)) {
        mergedParams.bands = (mergedParams.bands as Record<string, unknown>[]).map((b) => ({ ...b }));
      }
      if (Array.isArray(mergedParams.sections)) {
        mergedParams.sections = (mergedParams.sections as number[][]).map((s) => [...s]);
      }
      if (Array.isArray(mergedParams.crossovers)) {
        mergedParams.crossovers = [...(mergedParams.crossovers as number[])];
      }
      if (Array.isArray(mergedParams.widths)) {
        mergedParams.widths = [...(mergedParams.widths as number[])];
      }
      nextSlots[idx] = {
        uid,
        effect: eff,
        enabled: true,
        mix: item.mix,
        params: mergedParams,
        output: null,
      };
      nextPresetStates[uid] = presetEntry
        ? {
            activePresetId: presetEntry.id,
            lastSelectedPresetId: presetEntry.id,
            isCustomized: Boolean(item.params && Object.keys(item.params).length > 0),
          }
        : { ...INITIAL_MODULE_PRESET_STATE };
    });
    setModulePresetStates(nextPresetStates);
    setPre((prev) => ({
      ...prev,
      inputGainDb: preset.inputGainDb,
      pan: preset.pan,
      mono: false,
    }));
    setSlots(nextSlots);
    controllerRef.current?.resetLoudnessMeter();
    if (skippedCount > 0) {
      showZmToast(
        tx('Preset chargé ({n} module LOT 3 omis en attente de portage Worklet).', 'Preset loaded ({n} LOT 3 module omitted until Worklet port).', lang, { n: skippedCount })
      );
    }
    if (nextSlots[0]?.effect) {
      openEditor(0, nextSlots);
    }
  };

  const openExportDialog = () => {
    if (!total) {
      onOpenFile?.();
      return;
    }
    const baseName = (doc.name || 'Audio-ToolZ').replace(/\.[^.]+$/, '').trim() || 'Audio-ToolZ';
    setExportFilename(`${baseName} - Z-Master`);
    setExportProgress(0);
    setExportStatus('');
    setExportBusy(false);
    setExportOpen(true);
  };

  const cancelMasterWavExport = () => {
    const worker = exportWorkerRef.current;
    const jobId = exportJobIdRef.current;
    if (worker) {
      try {
        const cancelMsg: MasteringExportWorkerRequest = { type: 'cancel', jobId };
        worker.postMessage(cancelMsg);
      } catch {
        /* ignore */
      }
      worker.terminate();
      exportWorkerRef.current = null;
    }
    setExportBusy(false);
    setExportProgress(0);
    setExportStatus(tx("Export annulé.", "Export cancelled.", lang));
  };

  const runMasterWavExport = async () => {
    if (!total || exportBusy) return;
    setExportBusy(true);
    const ext = exportFormat;
    let rawName = (exportFilename || 'Z-Master').trim().replace(/[\\/:*?"<>|]/g, '_');
    rawName = rawName.replace(/\.(wav|flac|mp3|ogg)$/i, '');
    rawName += `.${ext}`;

    const mimeByFormat: Record<AudioExportFormat, { mime: string; desc: string }> = {
      wav: { mime: 'audio/wav', desc: 'Audio WAV Studio' },
      flac: { mime: 'audio/flac', desc: 'Audio FLAC Sans perte' },
      mp3: { mime: 'audio/mpeg', desc: 'Audio MP3' },
      ogg: { mime: 'audio/ogg', desc: 'Audio OGG Vorbis' },
    };
    const fmtMeta = mimeByFormat[exportFormat];

    let fileHandle: { name: string; createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> } | null = null;
    const winPicker = (window as unknown as {
      showSaveFilePicker?: (opts: unknown) => Promise<typeof fileHandle>;
    }).showSaveFilePicker;
    if (typeof winPicker === 'function') {
      try {
        fileHandle = await winPicker({
          suggestedName: rawName,
          types: [{ description: fmtMeta.desc, accept: { [fmtMeta.mime]: [`.${ext}`] } }],
        });
      } catch (err: unknown) {
        if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'AbortError') {
          setExportBusy(false);
          return;
        }
        fileHandle = null;
      }
    }

    const config = buildExportConfig(exportBitDepth, ditherEnabled);
    const jobId = ++exportJobIdRef.current;
    setExportProgress(2);
    setExportStatus(
      tx('Export {fmt} en cours...', 'Exporting {fmt}...', lang, { fmt: exportFormat.toUpperCase() })
    );

    try {
      const donePayload = await new Promise<{ wavBuffer: ArrayBuffer; mimeType: string; extension: string } | null>((resolve, reject) => {
        const worker = new Worker(
          new URL('../audio/masteringExport.worker.ts', import.meta.url),
          { type: 'module' }
        );
        exportWorkerRef.current = worker;

        worker.onmessage = (ev: MessageEvent<MasteringExportWorkerResponse>) => {
          const msg = ev.data;
          if (!msg || msg.jobId !== jobId) return;
          if (msg.type === 'progress') {
            setExportProgress(Math.max(1, Math.min(99, Math.round(msg.pct))));
            setExportStatus(`${msg.stage} (${Math.round(msg.pct)} %)`);
          } else if (msg.type === 'done') {
            worker.terminate();
            if (exportWorkerRef.current === worker) exportWorkerRef.current = null;
            resolve({ wavBuffer: msg.wavBuffer, mimeType: msg.mimeType, extension: msg.extension });
          } else if (msg.type === 'cancelled') {
            worker.terminate();
            if (exportWorkerRef.current === worker) exportWorkerRef.current = null;
            resolve(null);
          } else if (msg.type === 'error') {
            worker.terminate();
            if (exportWorkerRef.current === worker) exportWorkerRef.current = null;
            reject(new Error(msg.message));
          }
        };

        worker.onerror = (err) => {
          worker.terminate();
          if (exportWorkerRef.current === worker) exportWorkerRef.current = null;
          reject(new Error(err.message || 'Worker export error'));
        };

        const copies = source.map((ch) => ch.slice());
        const startMsg: MasteringExportWorkerRequest = {
          type: 'start',
          jobId,
          channels: copies,
          sampleRate,
          config,
        };
        worker.postMessage(
          startMsg,
          copies.map((c) => c.buffer as ArrayBuffer)
        );
      });

      if (!donePayload) {
        setExportBusy(false);
        return;
      }

      const blob = new Blob([donePayload.wavBuffer], { type: donePayload.mimeType });
      setExportProgress(95);
      setExportStatus(tx("Écriture du fichier sur ton PC...", "Writing file to disk...", lang));
      if (fileHandle) {
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = rawName;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      }

      const mb = (blob.size / (1024 * 1024)).toFixed(1);
      setExportProgress(100);
      setExportStatus(`${tx("Terminé", "Done", lang)} · ${mb} Mo (${donePayload.extension.toUpperCase()})`);
      await new Promise((r) => window.setTimeout(r, 550));

      setExportOpen(false);
      setExportBusy(false);
      showZmToast(
        fileHandle
          ? `${tx("Master sauvegardé", "Saved", lang)} : ${fileHandle.name} (${mb} Mo)`
          : `${tx("Master téléchargé", "Downloaded", lang)} : ${rawName} (${mb} Mo)`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setExportStatus(`${tx("Erreur d'export", "Export error", lang)} : ${msg}`);
      setExportBusy(false);
    }
  };

  /** Sauvegarde de la chaîne Z-Mastering au format JSON versionné v2 (sans `slot.output`). */
  const handleSaveChainJson = () => {
    const payload = buildExportConfig(exportBitDepth, ditherEnabled);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(doc.name || 'Z-Mastering').replace(/\.[^.]+$/, '')}.zmastering.json`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    showZmToast(tx("Chaîne de mastering sauvegardée (JSON v2).", "Mastering chain saved (JSON v2).", lang));
  };

  const handleLoadChainJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as Partial<SerializedMasteringExportConfig>;
      if (!parsed || !Array.isArray(parsed.slots)) {
        throw new Error('Invalid chain schema');
      }
      pushHistorySnapshot(pre, slots);
      setMountedEditors({});
      setActiveEditUid(null);
      setSoloSlotUid(null);
      setDeltaActive(false);
      slotBindingsRef.current.clear();

      const migratedSlots = parsed.slots
        .map((s) => {
          const norm = normalizeLegacyMasteringSlot(s.effect, s.params);
          return { ...s, effect: norm.effect, params: norm.params };
        })
        .filter((s) => isRealtimeMasteringEffect(s.effect));
      const nextSlots = makeEmptySlots(Math.max(SLOT_COUNT, migratedSlots.length));
      migratedSlots.forEach((s, idx) => {
        nextSlots[idx] = {
          uid: `slot-${globalSlotUid++}`,
          effect: s.effect,
          enabled: Boolean(s.enabled),
          mix: typeof s.mix === 'number' ? Math.max(0, Math.min(100, s.mix)) : 100,
          params: s.params && typeof s.params === 'object' ? { ...s.params } : {},
          output: null,
        };
      });
      setPre({
        inputGainDb: typeof parsed.pre?.inputGainDb === 'number' ? parsed.pre.inputGainDb : 0,
        trimDb: [
          typeof parsed.pre?.trimDb?.[0] === 'number' ? parsed.pre.trimDb[0] : 0,
          typeof parsed.pre?.trimDb?.[1] === 'number' ? parsed.pre.trimDb[1] : 0,
        ],
        pan: typeof parsed.pre?.pan === 'number' ? parsed.pre.pan : 0,
        mono: Boolean(parsed.pre?.mono),
        swapLR: Boolean(parsed.pre?.swapLR),
        outputGainDb: typeof parsed.post?.outputGainDb === 'number' ? parsed.post.outputGainDb : 0,
        outputTrimDb: [
          typeof parsed.post?.outputTrimDb?.[0] === 'number' ? parsed.post.outputTrimDb[0] : 0,
          typeof parsed.post?.outputTrimDb?.[1] === 'number' ? parsed.post.outputTrimDb[1] : 0,
        ],
      });
      setSlots(nextSlots);
      setPresetId('empty');
      if (nextSlots[0]?.effect) openEditor(0, nextSlots);
      showZmToast(
        tx('Chaîne chargée : {n} module(s).', 'Chain loaded: {n} module(s).', lang, { n: migratedSlots.length })
      );
    } catch {
      showZmToast(tx("Fichier de chaîne Z-Mastering invalide.", "Invalid Z-Mastering chain file.", lang));
    }
  };

  const toggleSlot = (index: number, enabled: boolean) => {
    setSlots((prev) =>
      prev.map((s, i) => (i === index && s.effect ? { ...s, enabled } : s))
    );
  };

  const removeSlot = (index: number) => {
    setMenuTargetSlot(null);
    const removedUid = slots[index]?.uid;
    pushHistorySnapshot(pre, slots);
    if (removedUid) {
      slotBindingsRef.current.delete(removedUid);
      setMountedEditors((prev) => {
        if (!(removedUid in prev)) return prev;
        const copy = { ...prev };
        delete copy[removedUid];
        return copy;
      });
      if (activeEditUid === removedUid) setActiveEditUid(null);
      if (soloSlotUid === removedUid) setSoloSlotUid(null);
    }
    setSlots((prev) =>
      prev.map((s, i) =>
        i === index
          ? {
              uid: `slot-empty-${globalSlotUid++}`,
              effect: null,
              enabled: false,
              mix: 100,
              params: {},
              output: null,
            }
          : s
      )
    );
  };

  const changeMix = (index: number, mix: number) => {
    setSlots((prev) =>
      prev.map((s, i) => (i === index && s.effect ? { ...s, mix } : s))
    );
  };

  const reorderSlot = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= slots.length || to >= slots.length) return;
    pushHistorySnapshot(pre, slots);
    setSlots((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return copy;
    });
  };

  const handleSlotApply = () => {
    setActiveEditUid(null);
    setPreviewPlaying(false);
  };

  const handleSlotClose = () => {
    setActiveEditUid(null);
    setPreviewPlaying(false);
  };

  const canApply =
    slots.some((s) => isRealtimeMasteringEffect(s.effect) && s.enabled) || !isNeutralPre(pre);
  const inGainVal = pre.inputGainDb;
  const outGainVal = pre.outputGainDb ?? 0;
  const gainText = `${inGainVal > 0 ? '+' : ''}${inGainVal.toFixed(1)}`;
  const outGainText = `${outGainVal > 0 ? '+' : ''}${outGainVal.toFixed(1)}`;
  const faderFillPct = Math.max(
    0,
    Math.min(100, ((inGainVal - MASTERING_FADER_MIN) / (MASTERING_FADER_MAX - MASTERING_FADER_MIN)) * 100)
  );
  const outFaderFillPct = Math.max(
    0,
    Math.min(100, ((outGainVal - MASTERING_FADER_MIN) / (MASTERING_FADER_MAX - MASTERING_FADER_MIN)) * 100)
  );
  // Pan knob fraction: 0 = full Stereo (left), 0.5 = neutral Panoramique (center), 1 = full Mono (right)
  const panFraction = (pre.pan + 1) / 2;

  const activeSlots = slots
    .map((slot, index) => ({ slot, index }))
    .filter((item) => item.slot.effect !== null);
  activeSlotUidsRef.current = activeSlots.map((a) => a.slot.uid);

  const activeEditingSlot = editing
    ? slots.find((s) => s.uid === editing.uid) ?? null
    : null;

  const stepPreset = (dir: -1 | 1) => {
    const ids = ['empty', ...MASTERING_PRESETS.map((p) => p.id)];
    const cur = ids.indexOf(presetId);
    const nextIdx = (cur + dir + ids.length) % ids.length;
    applyStudioPreset(ids[nextIdx]);
  };

  const handleUndo = () => {
    if (!historyPast.length) return;
    const previous = historyPast[historyPast.length - 1];
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [{ pre, slots }, ...f.slice(0, 24)]);
    setPre(previous.pre);
    setSlots(previous.slots);
    setSoloSlotUid(null);
    setDeltaActive(false);
  };

  const handleRedo = () => {
    if (!historyFuture.length) return;
    const next = historyFuture[0];
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-24), { pre, slots }]);
    setPre(next.pre);
    setSlots(next.slots);
    setSoloSlotUid(null);
    setDeltaActive(false);
  };

  const cycleCodecMode = () => {
    const order: MasteringCodecPreview[] = ['off', 'mp3-128', 'aac-128', 'mp3-320'];
    const next = order[(order.indexOf(codecMode) + 1) % order.length];
    setCodecMode(next);
    const labels: Record<MasteringCodecPreview, string> = {
      off: tx("Aperçu Codec : Désactivé (PCM)", "Codec Preview: Off (Lossless PCM)", lang),
      'mp3-128': 'Codec Preview: MP3 128 kbps',
      'aac-128': 'Codec Preview: AAC 128 kbps',
      'mp3-320': 'Codec Preview: MP3 320 kbps',
    };
    showZmToast(labels[next]);
  };

  const handleReferenceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const arrayBuf = await file.arrayBuffer();
      const ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      const chs: Float32Array[] = [];
      for (let c = 0; c < Math.min(2, decoded.numberOfChannels); c++) {
        chs.push(new Float32Array(decoded.getChannelData(c)));
      }
      await ctx.close();
      const shortName = file.name.replace(/\.[^.]+$/, '');
      setReferenceTrack({ name: shortName, channels: chs, sampleRate: decoded.sampleRate });
      setReferenceActive(true);
      showZmToast(
        tx('Référence chargée : {name} (écoute A/B active)', 'Reference loaded: {name} (A/B active)', lang, { name: shortName })
      );
    } catch {
      showZmToast(tx("Impossible de décoder le fichier de référence.", "Could not decode reference audio file.", lang));
    }
  };

  const handleApply = async () => {
    if (!total || applyBusy) return;
    setApplyBusy(true);
    audioEngine.stop(true);
    try {
      const config = buildExportConfig(32, false);
      const result = await exportMasteringPipeline(source, sampleRate, config);
      if (!result.cancelled && result.channels[0]?.length) {
        onApply(result.channels, 'Z-Mastering');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showZmToast(`${tx("Erreur d'application", "Apply error", lang)} : ${msg}`);
    } finally {
      setApplyBusy(false);
    }
  };

  const handleClose = () => {
    sessionSnapshots.set(doc.id, {
      pre: {
        ...pre,
        trimDb: [pre.trimDb[0], pre.trimDb[1]],
        outputTrimDb: pre.outputTrimDb ? [pre.outputTrimDb[0], pre.outputTrimDb[1]] : [0, 0],
      },
      slots: slots.map((s) => ({
        ...s,
        params: s.params ? { ...s.params } : {},
      })),
      display,
      viewMode,
      presetId,
      activeEditUid,
      modulePresetStates: { ...modulePresetStates },
    });
    cancelMasterWavExport();
    audioEngine.stop(true);
    onClose();
  };

  // Sauvegarde continue de la session Z-Mastering (aucune perte en cas de fermeture)
  useEffect(() => {
    sessionSnapshots.set(doc.id, {
      pre: {
        ...pre,
        trimDb: [pre.trimDb[0], pre.trimDb[1]],
        outputTrimDb: pre.outputTrimDb ? [pre.outputTrimDb[0], pre.outputTrimDb[1]] : [0, 0],
      },
      slots: slots.map((s) => ({
        ...s,
        params: s.params ? { ...s.params } : {},
      })),
      display,
      viewMode,
      presetId,
      activeEditUid,
      modulePresetStates: { ...modulePresetStates },
    });
  }, [doc.id, pre, slots, display, viewMode, presetId, activeEditUid, modulePresetStates]);

  // Réouverture automatique du module précédemment sélectionné lors du retour dans Z-Mastering
  useEffect(() => {
    if (!activeEditUid) return;
    if (mountedEditors[activeEditUid]) return;
    const idx = slots.findIndex((s) => s.uid === activeEditUid && s.effect);
    if (idx >= 0) {
      openEditor(idx, slots);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fermeture explicite du menu burger uniquement sur Échap (ou croix X / bouton burger) :
  // permet d'écouter via le lecteur en bas et de comparer plusieurs presets successifs sans fermeture forcée.
  useEffect(() => {
    if (!burgerMenuSlot) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBurgerMenuSlot(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [burgerMenuSlot]);

  /** Applique un preset réel calibré (ou neutre) exclusivement au module ciblé (isolation stricte par slotUid).
   *  Conserve le menu burger ouvert pour permettre la préécoute et la comparaison continue. */
  const applyModulePreset = (
    slotUid: string,
    effect: MasteringSlotEffect,
    preset: ModulePresetEntry
  ) => {
    const clonedParams: Record<string, unknown> = { ...preset.params };
    if (Array.isArray(clonedParams.bands)) {
      clonedParams.bands = (clonedParams.bands as Record<string, unknown>[]).map((b) => ({ ...b }));
    }
    if (Array.isArray(clonedParams.sections)) {
      clonedParams.sections = (clonedParams.sections as number[][]).map((s) => [...s]);
    }
    if (Array.isArray(clonedParams.crossovers)) {
      clonedParams.crossovers = [...(clonedParams.crossovers as number[])];
    }
    if (Array.isArray(clonedParams.widths)) {
      clonedParams.widths = [...(clonedParams.widths as number[])];
    }
    const targetSlot = slotsRef.current.find((s) => s.uid === slotUid);
    const nextMix =
      targetSlot && isRealtimeMasteringEffect(effect)
        ? resolveRackSlotMixForPreset(effect, preset, targetSlot.mix)
        : targetSlot?.mix;
    const nextSlots = slotsRef.current.map((s) =>
      s.uid === slotUid
        ? { ...s, params: clonedParams, ...(nextMix !== undefined ? { mix: nextMix } : {}) }
        : s
    );
    pushHistorySnapshot(pre, slotsRef.current);
    setSlots(nextSlots);
    setModulePresetStates((prev) => ({
      ...prev,
      [slotUid]: {
        activePresetId: preset.id,
        lastSelectedPresetId: preset.id,
        isCustomized: false,
      },
    }));
    slotBindingsRef.current.delete(slotUid);
    controllerRef.current?.updateSlotParams(slotUid, clonedParams);
    if (targetSlot && nextMix !== undefined && nextMix !== targetSlot.mix) {
      controllerRef.current?.setSlotMix(slotUid, nextMix);
    }
    setEditorResetNonce((prev) => ({ ...prev, [slotUid]: (prev[slotUid] ?? 0) + 1 }));
    showZmToast(
      `${effectLabel(effect)} : ${tx(preset.labelFr, preset.labelEn, lang)}`
    );
  };

  /** Réinitialise exclusivement le module ciblé à son état neutre (isolation stricte par slotUid).
   *  Conserve le menu burger ouvert pour poursuivre la comparaison. */
  const resetSingleModuleToNeutral = (slotUid: string, effect: MasteringSlotEffect) => {
    const neutral = isRealtimeMasteringEffect(effect)
      ? getNeutralMasteringSlotParams(effect)
      : {};
    const nextSlots = slotsRef.current.map((s) =>
      s.uid === slotUid ? { ...s, params: { ...neutral } } : s
    );
    pushHistorySnapshot(pre, slotsRef.current);
    setSlots(nextSlots);
    setModulePresetStates((prev) => ({
      ...prev,
      [slotUid]: { ...INITIAL_MODULE_PRESET_STATE },
    }));
    slotBindingsRef.current.delete(slotUid);
    controllerRef.current?.updateSlotParams(slotUid, neutral);
    setEditorResetNonce((prev) => ({ ...prev, [slotUid]: (prev[slotUid] ?? 0) + 1 }));
    showZmToast(
      tx("{name} rétabli à l'état neutre", '{name} reset to neutral', lang, { name: effectLabel(effect) })
    );
  };

  /** Déplacement horizontal direct façon Ozone 12 (Pointer Events + réordonnancement fluide en direct). */
  const startTilePointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    slotUid: string,
    slotIndex: number
  ) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, a')) return;
    const tileEl = e.currentTarget;
    const tileWidth = Math.max(180, tileEl.getBoundingClientRect().width + 18);
    e.currentTarget.setPointerCapture(e.pointerId);
    const initial = { uid: slotUid, slotIndex, startX: e.clientX, offsetX: 0, moved: false };
    liveDragRef.current = initial;
    setLiveDrag(initial);

    const onMove = (ev: PointerEvent) => {
      const cur = liveDragRef.current;
      if (!cur) return;
      let dx = ev.clientX - cur.startX;
      const moved = cur.moved || Math.abs(dx) > 5;
      if (!moved) return;

      // Échange fluide dès que le centre de la tuile franchit la moitié du voisin
      const curFilled = slotsRef.current
        .map((s, idx) => ({ s, idx }))
        .filter((x) => x.s.effect !== null);
      const posInFilled = curFilled.findIndex((x) => x.s.uid === cur.uid);

      if (posInFilled >= 0) {
        if (dx > tileWidth * 0.52 && posInFilled < curFilled.length - 1) {
          const fromIdx = curFilled[posInFilled].idx;
          const toIdx = curFilled[posInFilled + 1].idx;
          reorderSlot(fromIdx, toIdx);
          cur.slotIndex = toIdx;
          cur.startX += tileWidth;
          dx = ev.clientX - cur.startX;
        } else if (dx < -tileWidth * 0.52 && posInFilled > 0) {
          const fromIdx = curFilled[posInFilled].idx;
          const toIdx = curFilled[posInFilled - 1].idx;
          reorderSlot(fromIdx, toIdx);
          cur.slotIndex = toIdx;
          cur.startX -= tileWidth;
          dx = ev.clientX - cur.startX;
        }
      }

      cur.offsetX = dx;
      cur.moved = true;
      setLiveDrag({ ...cur });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (liveDragRef.current?.moved) {
        suppressTileClickRef.current = true;
        window.setTimeout(() => {
          suppressTileClickRef.current = false;
        }, 60);
      }
      liveDragRef.current = null;
      setLiveDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const togglePlayStop = () => {
    if (!total) {
      onOpenFile?.();
      return;
    }
    if (audioEngine.isPlaying) {
      audioEngine.stop(true);
      setIsPlayingUi(false);
      if (seekInputRef.current) seekInputRef.current.value = '0';
      if (seekFillRef.current) seekFillRef.current.style.width = '0%';
      if (seekCurTimeRef.current) seekCurTimeRef.current.textContent = '00:00';
      syncCueTitleAt(0);
      return;
    }
    const { channels: playAudio, rate: playRate } = resolvePlaybackSource();
    const len = playAudio[0]?.length ?? 0;
    if (!len) return;
    const startPos = Math.max(
      0,
      Math.min(len - 1, Number(seekInputRef.current?.value ?? 0))
    );
    controllerRef.current?.resetLoudnessMeter();
    audioEngine.play(playAudio, playRate, 0, len, {
      loop: prefsRef.current.autoLoop,
      offsetSamples: startPos,
      volumeDb: effectiveMonitorDb,
    });
    setIsPlayingUi(true);
  };

  const togglePause = () => {
    if (!total) return;
    if (audioEngine.isPlaying) {
      const curPos = Math.max(
        0,
        Math.min(total - 1, Math.floor(audioEngine.getAudibleSample()))
      );
      audioEngine.stop(true);
      setIsPlayingUi(false);
      if (seekInputRef.current) seekInputRef.current.value = String(curPos);
      if (seekFillRef.current && total > 0) {
        seekFillRef.current.style.width = `${(curPos / total) * 100}%`;
      }
      if (seekCurTimeRef.current) {
        seekCurTimeRef.current.textContent = fmtTime(curPos, sampleRate);
      }
      return;
    }
    const { channels: playAudio, rate: playRate } = resolvePlaybackSource();
    const len = playAudio[0]?.length ?? 0;
    if (!len) return;
    const startPos = Math.max(
      0,
      Math.min(len - 1, Number(seekInputRef.current?.value ?? 0))
    );
    audioEngine.play(playAudio, playRate, 0, len, {
      loop: prefsRef.current.autoLoop,
      offsetSamples: startPos,
      volumeDb: effectiveMonitorDb,
    });
    setIsPlayingUi(true);
  };

  const seekToSample = (targetSample: number) => {
    if (!total) return;
    const posSample = Math.max(0, Math.min(total - 1, Math.round(targetSample)));
    if (seekInputRef.current) seekInputRef.current.value = String(posSample);
    if (seekFillRef.current && total > 0) {
      seekFillRef.current.style.width = `${(posSample / total) * 100}%`;
    }
    if (seekCurTimeRef.current) {
      seekCurTimeRef.current.textContent = fmtTime(posSample, sampleRate);
    }
    syncCueTitleAt(posSample);
    const { channels: playAudio, rate: playRate } = resolvePlaybackSource();
    if (!playAudio[0]?.length) return;
    if (audioEngine.isPlaying) {
      audioEngine.replacePreviewAudio(playAudio, playRate, {
        position: posSample,
        loop: prefsRef.current.autoLoop,
        volumeDb: effectiveMonitorDb,
      });
    }
  };

  const skipBySeconds = (deltaSeconds: number) => {
    if (!total) return;
    const current = audioEngine.isPlaying
      ? Math.floor(audioEngine.getAudibleSample())
      : Number(seekInputRef.current?.value ?? 0);
    seekToSample(current + Math.round(deltaSeconds * sampleRate));
  };

  // Fermeture explicite du menu des chaînes uniquement sur Échap, croix X ou bouton déclencheur :
  // permet de sélectionner plusieurs chaînes à la suite et de lancer Play/Pause sans fermeture automatique.
  useEffect(() => {
    if (!chainMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChainMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [chainMenuOpen]);

  const openSaveChainDialog = () => {
    const filled = slots.filter((s) => s.effect !== null && isRealtimeMasteringEffect(s.effect));
    if (filled.length === 0) {
      showZmToast(
        tx("Ajoutez au moins un module avant de sauvegarder la chaîne.", "Add at least one module before saving a chain.", lang)
      );
      return;
    }
    setSaveChainName(tx('Ma chaîne {n}', 'My Chain {n}', lang, { n: adminChains.length + 1 }));
    setSaveChainModalOpen(true);
  };

  const confirmSaveAdminChain = () => {
    const cleanName = saveChainName.trim();
    if (!cleanName) return;
    const filled = slots
      .filter((s) => s.effect !== null && isRealtimeMasteringEffect(s.effect))
      .map((s) => ({
        effect: s.effect as RealtimeMasteringEffectId,
        enabled: s.enabled,
        mix: s.mix,
        params: s.params ? { ...s.params } : {},
      }));
    if (filled.length === 0) return;
    const entry: AdminSavedChain = {
      id: `admin-${Date.now()}`,
      name: cleanName,
      savedAt: Date.now(),
      pre: {
        ...pre,
        trimDb: [pre.trimDb[0], pre.trimDb[1]],
        outputTrimDb: pre.outputTrimDb ? [pre.outputTrimDb[0], pre.outputTrimDb[1]] : [0, 0],
      },
      slots: filled,
    };
    const nextList = [entry, ...adminChains.filter((c) => c.name.toLowerCase() !== cleanName.toLowerCase())];
    setAdminChains(nextList);
    saveAdminChains(nextList);
    setPresetId(entry.id);
    setSaveChainModalOpen(false);
    showZmToast(
      tx('Chaîne « {name} » enregistrée dans Module Administrateur', 'Chain "{name}" saved in Administrator Module', lang, { name: cleanName })
    );
  };

  const applyAdminChain = (chain: AdminSavedChain) => {
    setPresetId(chain.id);
    pushHistorySnapshot(pre, slots);
    setMenuTargetSlot(null);
    setMountedEditors({});
    setActiveEditUid(null);
    setSoloSlotUid(null);
    setDeltaActive(false);
    slotBindingsRef.current.clear();

    const nextSlots = makeEmptySlots(Math.max(SLOT_COUNT, chain.slots.length));
    chain.slots.forEach((item, idx) => {
      nextSlots[idx] = {
        uid: `slot-${globalSlotUid++}`,
        effect: item.effect,
        enabled: item.enabled,
        mix: item.mix,
        params: { ...item.params },
        output: null,
      };
    });
    setPre({
      ...chain.pre,
      trimDb: [chain.pre.trimDb[0], chain.pre.trimDb[1]],
      outputTrimDb: chain.pre.outputTrimDb ? [chain.pre.outputTrimDb[0], chain.pre.outputTrimDb[1]] : [0, 0],
    });
    setSlots(nextSlots);
    controllerRef.current?.resetLoudnessMeter();
    if (nextSlots[0]?.effect) {
      openEditor(0, nextSlots);
    }
    showZmToast(
      tx('Chaîne chargée : {name}', 'Administrator chain loaded: {name}', lang, { name: chain.name })
    );
  };

  const deleteAdminChain = (id: string) => {
    const nextList = adminChains.filter((c) => c.id !== id);
    setAdminChains(nextList);
    saveAdminChains(nextList);
    if (presetId === id) setPresetId('empty');
  };

  const currentChainLabel = useMemo(() => {
    if (presetId === 'empty') return tx("Chaîne vide (Propre)", "Clean Empty Chain", lang);
    const adminHit = adminChains.find((c) => c.id === presetId);
    if (adminHit) return adminHit.name;
    const stdHit = MASTERING_PRESETS.find((p) => p.id === presetId);
    if (stdHit) return tx(stdHit.labelFr, stdHit.labelEn, lang);
    return tx("Chaîne vide (Propre)", "Clean Empty Chain", lang);
  }, [presetId, adminChains, lang]);

  const toggleAutoLoop = () => {
    setPrefs((prev) => {
      const next = { ...prev, autoLoop: !prev.autoLoop };
      saveZmPrefs(next);
      return next;
    });
  };

  const sortedNativeEffects = useMemo(
    () =>
      [...REALTIME_OZONE_EFFECTS].sort((a, b) =>
        effectLabel(a).localeCompare(effectLabel(b), getLocale(lang), {
          sensitivity: 'base',
        })
      ),
    [lang]
  );

  const sortedStudioEffects = useMemo(
    () =>
      [...REALTIME_STUDIO_EFFECTS].sort((a, b) =>
        effectLabel(a).localeCompare(effectLabel(b), getLocale(lang), {
          sensitivity: 'base',
        })
      ),
    [lang]
  );

  return (
    <>
      <EffectPanel
        className="zonyx-advanced zonyx-mastering-panel zm-studio-shell zm-compact-chrome"
        minWidth={1180}
        minHeight={680}
        role="dialog"
        aria-modal="true"
        aria-labelledby="z-mastering-title"
      >
        <main ref={mainPanelRef} className="zm-studio-main">
          {/* BARRE SUPÉRIEURE COMPACTE : Z-Mastering, Ouvrir, Vues, Chaîne, Aide ZØNYX, Fermer X */}
          <div className="zm-command-bar">
            <div className="zm-cmd-left">
              <h2 id="z-mastering-title" className="zm-brand-pill" title="Audio ToolZ — Z-Mastering">
                <span className="zm-brand-z">Z</span>
                <span className="zm-brand-rest">-Mastering</span>
              </h2>
              {onOpenFile && (
                <button
                  type="button"
                  className="zm-cmd-btn is-open-file"
                  onClick={onOpenFile}
                  title={tx("Ouvrir un fichier audio (MP3, WAV, FLAC...)", "Open an audio file (MP3, WAV, FLAC...)", lang)}
                >
                  <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2.5 6.5a2 2 0 0 1 2-2h3.5l2 2h5.5a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-8z" />
                  </svg>
                  <span>{tx("Ouvrir", "Open", lang)}</span>
                </button>
              )}
              <div className="zm-cmd-views">
                <button
                  type="button"
                  className={`zm-view-tab${viewMode === 'module' ? ' is-active' : ''}`}
                  onClick={() => setViewMode('module')}
                >
                  {tx("Vue Module", "Module View", lang)}
                </button>
                <button
                  type="button"
                  className={`zm-view-tab${viewMode === 'analyzer' ? ' is-active' : ''}`}
                  onClick={() => setViewMode('analyzer')}
                >
                  {tx("Analyseur", "Analyzer", lang)}
                </button>
              </div>
            </div>

            <div className="zm-cmd-presets">
              <button
                type="button"
                className="zm-cmd-icon"
                disabled={historyPast.length === 0}
                onClick={handleUndo}
                aria-label={tx("Annuler", "Undo chain change", lang)}
                title={tx("Annuler", "Undo", lang)}
              >
                ↶
              </button>
              <button
                type="button"
                className="zm-cmd-icon"
                disabled={historyFuture.length === 0}
                onClick={handleRedo}
                aria-label={tx("Rétablir", "Redo chain change", lang)}
                title={tx("Rétablir", "Redo", lang)}
              >
                ↷
              </button>
              <div className="zm-chain-select-wrap">
                <button
                  type="button"
                  className={`zm-chain-select-trigger${chainMenuOpen ? ' is-open' : ''}`}
                  aria-haspopup="listbox"
                  aria-expanded={chainMenuOpen}
                  aria-label={tx("Chaînes de mastering", "Mastering chains", lang)}
                  onClick={() => {
                    setChainMenuOpen((o) => {
                      const next = !o;
                      if (next) {
                        setChainSearch('');
                        if (adminChains.length > 0) {
                          setExpandedChainGroups((prev) => ({ ...prev, admin: true }));
                        }
                      }
                      return next;
                    });
                  }}
                >
                  <span className="zm-chain-select-label">{currentChainLabel}</span>
                  <span className="zm-chain-select-caret" aria-hidden="true">▾</span>
                </button>
                {chainMenuOpen && (
                  <div className="zm-chain-select-menu" role="dialog" aria-label={tx("Presets de chaînes de mastering", "Mastering chain presets", lang)}>
                    <div className="zm-chain-menu-head">
                      <span className="zm-chain-menu-title">
                        {tx("Chaînes de mastering", "Mastering Chains", lang)}
                      </span>
                      <button
                        type="button"
                        className="zm-chain-menu-close"
                        aria-label={tx("Fermer la fenêtre des chaînes", "Close chain browser", lang)}
                        title={tx("Fermer", "Close", lang)}
                        onClick={() => setChainMenuOpen(false)}
                      >
                        ×
                      </button>
                    </div>
                    <div className="zm-chain-search-wrap">
                      <input
                        type="search"
                        className="zm-chain-search"
                        value={chainSearch}
                        onChange={(e) => setChainSearch(e.target.value)}
                        placeholder={tx("Rechercher un style (Jazz, Drill, Metal, House...)", "Search genre (Jazz, Drill, Metal, House...)", lang)}
                        aria-label={tx("Rechercher dans les chaînes de mastering", "Search mastering chains", lang)}
                      />
                    </div>

                    <div className="zm-chain-menu-scroll" role="listbox">
                      <button
                        type="button"
                        role="option"
                        aria-selected={presetId === 'empty'}
                        className={`zm-chain-select-opt is-clean-opt${presetId === 'empty' ? ' is-selected' : ''}`}
                        onClick={() => applyStudioPreset('empty')}
                      >
                        {tx("Chaîne vide (Propre)", "Clean Empty Chain", lang)}
                      </button>

                      {/* Accordéon Module Administrateur */}
                      {(() => {
                        const q = chainSearch.trim().toLowerCase();
                        const matchedAdmin = adminChains.filter((c) => !q || c.name.toLowerCase().includes(q));
                        const isOpen = q ? matchedAdmin.length > 0 : Boolean(expandedChainGroups.admin);
                        return (
                          <div className="zm-acc-group">
                            <button
                              type="button"
                              className={`zm-acc-header${isOpen ? ' is-open' : ''}`}
                              aria-expanded={isOpen}
                              onClick={() =>
                                setExpandedChainGroups((prev) => ({ ...prev, admin: !prev.admin }))
                              }
                            >
                              <span className="zm-acc-arrow" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                              <span className="zm-acc-title">
                                {tx("Module Administrateur", "Administrator Module", lang)}
                              </span>
                              <span className="zm-acc-count">{matchedAdmin.length}</span>
                            </button>
                            {isOpen && (
                              <div className="zm-acc-body">
                                {matchedAdmin.length === 0 ? (
                                  <div className="zm-chain-select-empty">
                                    {tx("Aucune chaîne sauvegardée", "No saved chain yet", lang)}
                                  </div>
                                ) : (
                                  matchedAdmin.map((c) => (
                                    <div
                                      key={c.id}
                                      className={`zm-chain-select-opt-row${presetId === c.id ? ' is-selected' : ''}`}
                                    >
                                      <button
                                        type="button"
                                        role="option"
                                        aria-selected={presetId === c.id}
                                        className={`zm-chain-select-opt${presetId === c.id ? ' is-selected' : ''}`}
                                        onClick={() => applyAdminChain(c)}
                                      >
                                        {c.name}
                                      </button>
                                      <button
                                        type="button"
                                        className="zm-chain-select-del"
                                        aria-label={tx('Supprimer {name}', 'Delete {name}', lang, { name: c.name })}
                                        title={tx("Supprimer cette chaîne", "Delete saved chain", lang)}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          deleteAdminChain(c.id);
                                        }}
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Accordéons des familles musicales universelles */}
                      {MASTERING_CHAIN_FAMILIES.map((family) => {
                        const q = chainSearch.trim().toLowerCase();
                        const famLabel = tx(family.labelFr, family.labelEn, lang);
                        const items = MASTERING_PRESETS.filter((p) => {
                          if (p.group !== family.id) return false;
                          if (!q) return true;
                          const lbl = tx(p.labelFr, p.labelEn, lang).toLowerCase();
                          const desc = tx(p.descriptionFr, p.descriptionEn, lang).toLowerCase();
                          return lbl.includes(q) || desc.includes(q) || famLabel.toLowerCase().includes(q);
                        });
                        if (q && items.length === 0) return null;
                        const isOpen = q ? true : Boolean(expandedChainGroups[family.id]);
                        return (
                          <div key={family.id} className="zm-acc-group">
                            <button
                              type="button"
                              className={`zm-acc-header${isOpen ? ' is-open' : ''}`}
                              aria-expanded={isOpen}
                              onClick={() =>
                                setExpandedChainGroups((prev) => ({
                                  ...prev,
                                  [family.id]: !prev[family.id],
                                }))
                              }
                            >
                              <span className="zm-acc-arrow" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                              <span className="zm-acc-title">{famLabel}</span>
                              <span className="zm-acc-count">{items.length}</span>
                            </button>
                            {isOpen && (
                              <div className="zm-acc-body">
                                {items.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    role="option"
                                    aria-selected={presetId === p.id}
                                    className={`zm-chain-select-opt is-rich${presetId === p.id ? ' is-selected' : ''}`}
                                    onClick={() => applyStudioPreset(p.id)}
                                  >
                                    <span className="zm-chain-opt-head">
                                      <span className="zm-chain-opt-name">{tx(p.labelFr, p.labelEn, lang)}</span>
                                      <span className="zm-chain-opt-lufs">{p.targetLufs}</span>
                                    </span>
                                    <span className="zm-chain-opt-desc">
                                      {tx(p.descriptionFr, p.descriptionEn, lang)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
              <input
                ref={referenceInputRef}
                type="file"
                accept="audio/*"
                style={{ display: 'none' }}
                onChange={(e) => void handleReferenceFileChange(e)}
              />
              <button
                type="button"
                className="zm-cmd-btn is-save"
                onClick={openSaveChainDialog}
                title={tx("Sauvegarder la chaîne de modules dans Module Administrateur", "Save current module chain in Administrator Module", lang)}
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                  <polyline points="17 21 17 13 7 13 7 21" />
                  <polyline points="7 3 7 8 15 8" />
                </svg>
                <span>{tx("Sauvegarder", "Save", lang)}</span>
              </button>
              <button
                type="button"
                className={`zm-cmd-icon${prefsOpen ? ' is-playing' : ''}`}
                aria-label={tx("Réglages Z-Mastering", "Z-Mastering settings", lang)}
                title={tx("Réglages Z-Mastering", "Z-Mastering settings", lang)}
                onClick={() => setPrefsOpen((o) => !o)}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                  <path d="M19.43 12.98c.04-.32.07-.64.07-.98s-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46c-.12-.22-.39-.3-.61-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65C14.46 2.18 14.25 2 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1c-.23-.09-.49 0-.61.22l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98s.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.23.09.49 0 .61-.22l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zM12 15.6c-1.99 0-3.6-1.61-3.6-3.6s1.61-3.6 3.6-3.6 3.6 1.61 3.6 3.6-1.61 3.6-3.6 3.6z" />
                </svg>
              </button>
              <span className="zm-cmd-help-wrap" title={tx("Aide ZØNYX", "ZØNYX Help", lang)}>
                <EffectHelp panelRef={mainPanelRef} />
              </span>
              <button
                type="button"
                className="zm-cmd-close"
                aria-label={tx("Fermer Z-Mastering", "Close Z-Mastering", lang)}
                title={tx("Retourner à l'éditeur Audio ToolZ (session conservée)", "Return to Audio ToolZ editor (session preserved)", lang)}
                onClick={() => {
                  if (getAppPrefs().confirmBeforeClose) setConfirmCloseOpen(true);
                  else handleClose();
                }}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          </div>

          {/* 2-COLUMN STUDIO BODY */}
          <div className="zm-studio-body">
            {/* LEFT WORKSPACE: HORIZONTAL CHAIN + EMBEDDED MODULE / ZONYX SPLASH / ANALYZER */}
            <div className="zm-studio-left">
              {/* CHAÎNE HORIZONTALE ÉPURÉE FAÇON OZONE 12 : ENTRÉE -> MODULES DÉPLAÇABLES -> [+] -> SORTIE */}
              <section
                ref={rackColumnRef}
                className={`zm-chain-strip${liveDrag?.moved ? ' is-reordering' : ''}`}
                aria-label={tx("Chaîne de traitement mastering", "Mastering signal chain", lang)}
              >
                <div className="zm-flow-node is-in">
                  <span>{tx("ENTRÉE", "AUDIO IN", lang)}</span>
                </div>
                <span className="zm-flow-arrow" aria-hidden="true">›</span>

                {activeSlots.map(({ slot, index }) => {
                  const isSelected = viewMode === 'module' && activeEditUid === slot.uid;
                  const isSoloed = soloSlotUid === slot.uid;
                  const isSoloMuted = soloSlotUid !== null && !isSoloed;
                  const isBeingDragged = Boolean(liveDrag?.moved && liveDrag.uid === slot.uid);
                  const isDragSibling = Boolean(liveDrag?.moved && liveDrag.uid !== slot.uid);
                  const pState = modulePresetStates[slot.uid];
                  const activePresetEntry =
                    slot.effect && isRealtimeMasteringEffect(slot.effect) && pState?.activePresetId
                      ? findModulePreset(slot.effect, pState.activePresetId)
                      : undefined;
                  return (
                    <React.Fragment key={slot.uid}>
                      <div
                        className={`zm-chain-tile${isSelected ? ' is-selected' : ''}${!slot.enabled || isSoloMuted ? ' is-bypassed' : ''}${isSoloed ? ' is-soloed' : ''}${isBeingDragged ? ' is-live-dragging' : ''}${isDragSibling ? ' is-drag-sibling' : ''}`}
                        data-slot-uid={slot.uid}
                        style={
                          isBeingDragged && liveDrag
                            ? { transform: `translate3d(${liveDrag.offsetX}px, 0, 0) scale(1.03)` }
                            : undefined
                        }
                        onPointerDown={(e) => startTilePointerDrag(e, slot.uid, index)}
                        onClick={() => {
                          if (suppressTileClickRef.current) return;
                          setMenuTargetSlot(null);
                          openEditor(index, slots);
                        }}
                      >
                        <div className="zm-tile-head">
                          <button
                            type="button"
                            className={`zm-tile-pwr${slot.enabled ? ' is-on' : ''}`}
                            aria-label={tx("Activer / Bypass", "Toggle module", lang)}
                            title={tx("Activer / Bypass", "Toggle module", lang)}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSlot(index, !slot.enabled);
                            }}
                          >
                            ⏻
                          </button>
                          <button
                            type="button"
                            className={`zm-tile-solo${soloSlotUid === slot.uid ? ' is-on' : ''}`}
                            aria-pressed={soloSlotUid === slot.uid}
                            aria-label={tx("Solo ce module", "Solo module", lang)}
                            title={tx("Écouter ce module en solo (écoute uniquement)", "Solo this module (monitoring only)", lang)}
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextSolo = soloSlotUid === slot.uid ? null : slot.uid;
                              if (nextSolo) {
                                setDeltaActive(false);
                                setBypassActive(false);
                                if (!slot.enabled) {
                                  toggleSlot(index, true);
                                }
                              }
                              setSoloSlotUid(nextSolo);
                              controllerRef.current?.setDeltaSlot(null, 8);
                              controllerRef.current?.setSoloSlot(nextSolo, 8);
                            }}
                          >
                            S
                          </button>
                          <span className="zm-tile-name" title={activePresetEntry && !activePresetEntry.isNeutral ? `${effectLabel(slot.effect!)} · ${tx(activePresetEntry.labelFr, activePresetEntry.labelEn, lang)}` : effectLabel(slot.effect!)}>
                            <EffectName name={effectLabel(slot.effect!)} />
                          </span>
                          <button
                            type="button"
                            className={`zm-tile-burger${burgerMenuSlot?.uid === slot.uid ? ' is-open' : ''}${(pState?.isCustomized ?? false) ? ' is-custom' : ''}`}
                            data-slot-uid={slot.uid}
                            aria-haspopup="menu"
                            aria-expanded={burgerMenuSlot?.uid === slot.uid}
                            aria-label={tx('Presets de {name}', 'Presets for {name}', lang, { name: effectLabel(slot.effect!) })}
                            title={
                              (pState?.isCustomized ?? false)
                                ? (tx("Presets du module (Personnalisé)", "Module presets (Customized)", lang))
                                : activePresetEntry && !activePresetEntry.isNeutral
                                  ? `${tx("Preset", "Preset", lang)} : ${tx(activePresetEntry.labelFr, activePresetEntry.labelEn, lang)}`
                                  : (tx("Presets du module (Neutre)", "Module presets (Neutral)", lang))
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              if (burgerMenuSlot?.uid === slot.uid) {
                                setBurgerMenuSlot(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              setMenuTargetSlot(null);
                              setBurgerSearch('');
                              setExpandedBurgerCats({});
                              setBurgerMenuSlot({
                                uid: slot.uid,
                                index,
                                effect: slot.effect!,
                                rect: { left: rect.left, bottom: rect.bottom, right: rect.right },
                              });
                            }}
                          >
                            <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                              <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            className="zm-tile-del"
                            aria-label={tx("Supprimer ce module", "Remove module", lang)}
                            title={tx("Supprimer ce module", "Remove module", lang)}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (burgerMenuSlot?.uid === slot.uid) setBurgerMenuSlot(null);
                              removeSlot(index);
                            }}
                          >
                            ×
                          </button>
                        </div>
                        <div className="zm-tile-foot">
                          <span className="zm-tile-mix-label">MIX</span>
                          <input
                            type="range"
                            className="zm-tile-mix"
                            min={0}
                            max={100}
                            value={slot.mix}
                            disabled={!slot.enabled}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => changeMix(index, Number(e.target.value))}
                          />
                          <span className="zm-tile-pct">{slot.mix}%</span>
                        </div>
                      </div>
                      <span className="zm-flow-arrow" aria-hidden="true">›</span>
                    </React.Fragment>
                  );
                })}

                <button
                  type="button"
                  className={`zm-chain-add${activeSlots.length === 0 ? ' is-primary-empty' : ' is-compact'}${menuTargetSlot !== null ? ' is-open' : ''}`}
                  data-insert-index={activeSlots.length}
                  aria-expanded={menuTargetSlot !== null}
                  aria-haspopup="dialog"
                  title={tx("Ajouter un module de mastering", "Add a mastering module", lang)}
                  onClick={() => openInsertBrowser(activeSlots.length)}
                >
                  <span className="zm-chain-add-plus">+</span>
                  {activeSlots.length === 0 && (
                    <span className="zm-chain-add-lbl">{tx("Ajouter un module", "Add Module", lang)}</span>
                  )}
                </button>

                <span className="zm-flow-arrow" aria-hidden="true">›</span>
                <div className="zm-flow-node is-out">
                  <span>{tx("SORTIE", "MASTER", lang)}</span>
                </div>
              </section>

              {/* MAIN VIEWPORT: ZONYX SPLASH (EMPTY) OR REAL EMBEDDED EFFECTS OR ANALYZER */}
              <div className="zm-studio-viewport">
                {/* Keep scope canvas mounted so its RAF loop stays warm */}
                <div
                  className="zm-analyzer-pane"
                  style={viewMode === 'analyzer' ? undefined : { display: 'none' }}
                >
                  <div
                    className="zm-scope-box zm-scope-full"
                    role="img"
                    aria-label={tx("Visualiseur audio 3D", "3D audio particle ocean visualizer", lang)}
                  >
                    <canvas ref={scopeCanvasRef} className="zm-scope-canvas" />
                    <div ref={scopeTitleRef} className="zm-scope-title" aria-hidden="true">
                      <span ref={scopeTitleMainRef} className="zm-scope-title-main">{trackMainTitle}</span>
                      <span
                        ref={scopeTitleSubRef}
                        className="zm-scope-title-sub"
                        style={trackSubTitle ? undefined : { display: 'none' }}
                      >
                        {trackSubTitle}
                      </span>
                    </div>
                  </div>
                </div>

                {/* ILLUSTRATION ZØNYX STUDIO (IMAGE NETTE 1:1 + CONTINUITÉ FLOUTÉE SUR LES CONTOURS) */}
                {viewMode === 'module' && (!editing || activeSlots.length === 0) && (
                  <div className="zm-hero-splash">
                    <img
                      src={themedHeroSplash}
                      alt=""
                      aria-hidden="true"
                      className="zm-hero-backdrop"
                      draggable={false}
                    />
                    <img
                      src={themedHeroSplash}
                      alt="ZØNYX Studio"
                      className="zm-hero-img"
                      draggable={false}
                    />
                  </div>
                )}

                {/* REAL NATIVE AUDIO TOOLZ EFFECTS EMBEDDED INLINE (ZERO DUPLICATION!) */}
                <div
                  className="zm-embedded-stage"
                  style={viewMode === 'module' && editing && activeSlots.length > 0 ? undefined : { display: 'none' }}
                >
                  {Object.values(mountedEditors).map((ed) => {
                    const isActive = ed.uid === activeEditUid && viewMode === 'module';
                    const resetKey = `${ed.uid}:${editorResetNonce[ed.uid] ?? 0}`;
                    return (
                      <div
                        key={resetKey}
                        className="zm-embedded-slot"
                        style={isActive ? undefined : { display: 'none' }}
                      >
                        <MasteringHostContext.Provider
                          value={{
                            minimizeLabel: tx("Valider dans la chaîne", "Apply to slot", lang),
                            onMinimizeFallback: handleSlotClose,
                            embedded: true,
                          }}
                        >
                          {isNativeOzoneModule(ed.effect) ? (
                            <ZMasteringNativeModule
                              effect={ed.effect}
                              document={ed.doc}
                              en={en}
                              rackManaged={getRackManagedBinding(ed.uid)}
                              onPreview={() => {}}
                            />
                          ) : (
                            <EffectModal
                              effect={ed.effect}
                              document={ed.doc}
                              noiseProfile={null}
                              rackManaged={getRackManagedBinding(ed.uid)}
                              isPreviewPlaying={isActive && previewPlaying}
                              onStartPreview={() => {}}
                              onStopPreview={() => {}}
                              onApply={() => {
                                if (isActive) handleSlotApply();
                              }}
                              onClose={() => {
                                if (isActive) handleSlotClose();
                              }}
                            />
                          )}
                        </MasteringHostContext.Provider>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: FIXED MASTER I/O STRIP (OZONE 12 + AUDIO TOOLZ PURPLE KNOBS) */}
            <aside className="z-mastering-column zm-studio-master">
              <div className="zm-master-title-row">
                <h3>{t('mastering.master')} I/O</h3>
                <span className="zm-master-badge">{display}</span>
              </div>

              {/* TRUE PEAK 4x / LUFS-I / LRA LCD (télémétrie loudnessWorklet temps réel) */}
              <div className="zm-track-lcd zm-studio-lcd" aria-live="off">
                <div className="zm-lcd-cell">
                  <span>Gain</span>
                  <b className="is-gain">{gainText}<small> dB</small></b>
                </div>
                <div className="zm-lcd-cell" title={tx("True Peak 4x (dBTP, distinct du Sample Peak dBFS)", "True Peak 4x (ITU-R BS.1770-4)", lang)}>
                  <span>True Peak</span>
                  <b>
                    <span ref={bindReadout('lcd-tp')}>{fmtLevel(sourceAnalysis?.truePeakDb ?? sourceAnalysis?.peakDb)}</span>
                    <small> dBTP</small>
                  </b>
                </div>
                <div className="zm-lcd-cell" title={tx("Loudness intégré (LUFS-I)", "Integrated Loudness (LUFS-I)", lang)}>
                  <span>LUFS-I</span>
                  <b>
                    <span ref={bindReadout('lcd-lufs')}>{fmtLevel(sourceAnalysis?.integratedLufs)}</span>
                  </b>
                </div>
                <div className="zm-lcd-cell" title={tx("Plage dynamique (LRA)", "Loudness Range (LRA)", lang)}>
                  <span>LRA</span>
                  <b>
                    <span ref={bindReadout('lcd-lra')}>{fmtLevel(sourceAnalysis?.lra)}</span>
                  </b>
                </div>
              </div>

              {/* DUAL INPUT & OUTPUT METERS + SHARED CENTRAL dB RULER + METALLIC GAIN FADER */}
              <div className="zm-io-rack">
                <div className="zm-io-fader-col">
                  <div
                    className="zm-fader zm-metal-fader"
                    style={{ '--zm-fader-fill': `${faderFillPct}%` } as React.CSSProperties}
                  >
                    <div className="zm-fader-track-wrap">
                      <div className="zm-fader-slot" aria-hidden="true">
                        <div className="zm-fader-glow" />
                      </div>
                      <input
                        className="zm-fader-input"
                        type="range"
                        min={MASTERING_FADER_MIN}
                        max={MASTERING_FADER_MAX}
                        step={0.1}
                        value={pre.inputGainDb}
                        aria-label={t('mastering.track')}
                        aria-valuetext={fmtDb(pre.inputGainDb)}
                        aria-orientation="vertical"
                        onChange={(e) => {
                          const raw = Number(e.target.value);
                          const snapped = Math.abs(raw) <= 0.15 ? 0 : raw;
                          patchPre({ inputGainDb: snapped });
                        }}
                        onDoubleClick={() => patchPre({ inputGainDb: 0 })}
                      />
                    </div>
                  </div>
                  <span className="zm-io-sub-lbl">IN</span>
                </div>

                <div className="zm-io-meters-group">
                  <div className="zm-io-zero-line" aria-hidden="true" />
                  <div className="zm-io-pair">
                    <span className="zm-io-col-tag">IN</span>
                    <div className="zm-io-bars">
                      <Meter id="src-L" bind={bindBar} />
                      {isStereo && <Meter id="src-R" bind={bindBar} />}
                    </div>
                  </div>

                  <div className="zm-io-ruler" aria-hidden="true">
                    {MASTER_MARKS.map((db) => (
                      <span
                        key={db}
                        className={db === 0 ? 'is-zero' : db === -12 ? 'is-target' : undefined}
                      >
                        {db}
                      </span>
                    ))}
                  </div>

                  <div className="zm-io-pair">
                    <span className="zm-io-col-tag is-out">OUT</span>
                    <div className="zm-io-bars">
                      <Meter id="out-L" bind={bindBar} />
                      {isStereo && <Meter id="out-R" bind={bindBar} />}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3 AUTHENTIC AUDIO TOOLZ PURPLE KNOBS WITH WHITE NOTCH & LUMINOUS WHITE TICKS */}
              <div className="zm-studio-knobs">
                <div className="zm-sk-item">
                  <StudioKnob
                    value={dbToPct(pre.trimDb[0])}
                    min={0}
                    max={100}
                    defaultValue={100}
                    label={`Volume ${chLeftLabel}`}
                    format={fmtPct}
                    onChange={(v) => patchPre({ trimDb: [pctToDb(v), pre.trimDb[1]] })}
                    size={54}
                    ticks={11}
                  />
                  <span className="zm-sk-lbl">{tx("Vol G", "Left", lang)}</span>
                  <span className="zm-readout">{fmtPct(dbToPct(pre.trimDb[0]))}</span>
                </div>

                <div className="zm-sk-item is-center">
                  <StudioKnob
                    value={pre.pan}
                    min={-1}
                    max={1}
                    defaultValue={0}
                    label={t('mastering.pan')}
                    format={(v) => fmtWidth(v, lang)}
                    disabled={!isStereo}
                    onChange={(v) => patchPre({ pan: v, mono: false })}
                    size={62}
                    ticks={15}
                  />
                  <span className="zm-sk-lbl">{t('mastering.stereo')}</span>
                  <span className="zm-readout">{fmtWidth(pre.pan, lang)}</span>
                </div>

                {isStereo && (
                  <div className="zm-sk-item">
                    <StudioKnob
                      value={dbToPct(pre.trimDb[1])}
                      min={0}
                      max={100}
                      defaultValue={100}
                      label={`Volume ${chRightLabel}`}
                      format={fmtPct}
                      onChange={(v) => patchPre({ trimDb: [pre.trimDb[0], pctToDb(v)] })}
                      size={54}
                      ticks={11}
                    />
                    <span className="zm-sk-lbl">{tx("Vol D", "Right", lang)}</span>
                    <span className="zm-readout">{fmtPct(dbToPct(pre.trimDb[1]))}</span>
                  </div>
                )}
              </div>

              {/* MASTER UTILITY DECK (monitoring & comparaison A/B, strictement isolés de l'export) */}
              <div className="zm-master-deck">
                <div className="zm-master-util-grid">
                  <button
                    type="button"
                    className={`zm-util-btn${bypassActive ? ' is-amber' : ''}`}
                    onClick={() => setBypassActive((v) => !v)}
                    title={tx("Comparer avec l'original sans effets A/B (non exporté)", "Compare processed sound vs original (not exported)", lang)}
                  >
                    A/B
                  </button>
                  <button
                    type="button"
                    className={`zm-util-btn${gainMatchActive ? ' is-green' : ''}`}
                    onClick={() => setGainMatchActive((v) => !v)}
                    title={tx("Égalise le volume lors du Bypass A/B (non exporté)", "Auto-match loudness during A/B Bypass (not exported)", lang)}
                  >
                    Gain Match
                  </button>
                  <button
                    type="button"
                    className={`zm-util-btn${deltaActive ? ' is-amber' : ''}`}
                    disabled={!activeEditUid}
                    onClick={() => {
                      setDeltaActive((v) => {
                        const next = !v;
                        if (next) {
                          setSoloSlotUid(null);
                          setBypassActive(false);
                        }
                        return next;
                      });
                    }}
                    title={tx("Écoute uniquement la différence du module actif (non exporté)", "Listen only to the difference of the active module (not exported)", lang)}
                  >
                    Delta
                  </button>
                  <button
                    type="button"
                    className={`zm-util-btn${pre.mono ? ' is-green' : ''}`}
                    disabled={!isStereo}
                    onClick={() => patchPre({ mono: !pre.mono })}
                    title={tx("Écouter en Mono pour vérifier la phase", "Check mono compatibility", lang)}
                  >
                    Mono
                  </button>
                  <button
                    type="button"
                    className={`zm-util-btn${dimActive ? ' is-amber' : ''}`}
                    onClick={() => setDimActive((v) => !v)}
                    title={tx("Baisse l'écoute de -12 dB (non exporté)", "Lower monitoring by -12 dB (not exported)", lang)}
                  >
                    Dim -12 dB
                  </button>
                  <button
                    type="button"
                    className={`zm-util-btn${codecMode !== 'off' ? ' is-amber' : ''}`}
                    onClick={cycleCodecMode}
                    title={tx("Simulation codec temps réel (écoute uniquement, jamais exporté)", "Real-time codec simulation (listening only, never exported)", lang)}
                  >
                    {codecMode === 'off' ? 'Codec: Off' : codecMode.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    className={`zm-util-btn${referenceActive ? ' is-green' : ''}`}
                    onClick={() => {
                      if (!referenceTrack) {
                        referenceInputRef.current?.click();
                      } else {
                        setReferenceActive((v) => !v);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      referenceInputRef.current?.click();
                    }}
                    title={
                      referenceTrack
                        ? `${tx("Basculer Référence A/B", "Toggle reference A/B", lang)} (${referenceTrack.name}) · ${tx("Clic droit pour changer", "Right-click to change", lang)}`
                        : tx("Charger un morceau de référence pour comparaison A/B", "Load a reference audio track for A/B comparison", lang)
                    }
                  >
                    {referenceTrack ? (referenceActive ? 'Ref: ON' : 'Ref: A/B') : 'Ref +'}
                  </button>
                  <div className="zm-util-select-wrap">
                    <select
                      className="zm-util-select"
                      aria-label={t('mastering.display')}
                      value={display}
                      onChange={(e) => setDisplay(e.target.value as MeterDisplay)}
                    >
                      <option value="FS">dB FS</option>
                      <option value="TP">dB TP (4x)</option>
                      <option value="LUFS">LUFS-M</option>
                      <option value="LUFS-S">LUFS-S</option>
                      <option value="RMS">dB RMS</option>
                      <option value="LRA">LRA</option>
                    </select>
                    <span className="zm-util-select-label" aria-hidden="true">
                      {display === 'FS' ? 'dB FS' : display === 'TP' ? 'dB TP (4x)' : display === 'LUFS' ? 'LUFS-M' : display === 'LUFS-S' ? 'LUFS-S' : display === 'RMS' ? 'dB RMS' : 'LRA'}
                    </span>
                    <span className="zm-util-select-arrow" aria-hidden="true">▾</span>
                  </div>
                </div>

                <div className="zm-master-cta-row">
                  <button
                    type="button"
                    className="zm-cta-secondary"
                    onClick={handleClose}
                  >
                    {t('mastering.cancel')}
                  </button>
                  <button
                    type="button"
                    className="zm-cta-primary"
                    disabled={!total || !canApply || applyBusy}
                    onClick={() => void handleApply()}
                  >
                    {applyBusy ? (tx("Application...", "Applying...", lang)) : t('mastering.apply')}
                  </button>
                </div>
              </div>
            </aside>
          </div>

          {/* LECTEUR AUDIO PERMANENT EN BAS : Play, Stop à gauche · Timeline au centre · Boucle & Enregistrer à droite */}
          <footer className="zm-bottom-player" aria-label={tx("Lecteur audio de mastering", "Mastering audio player", lang)}>
            <div className="zm-player-controls">
              <button
                type="button"
                className={`zm-player-btn is-play${isPlayingUi ? ' is-active' : ''}`}
                disabled={!total}
                onClick={togglePause}
                aria-label={isPlayingUi ? 'Pause' : (tx("Lecture", "Play", lang))}
                title={isPlayingUi ? (tx("Pause (Espace)", "Pause (Space)", lang)) : (tx("Lecture (Espace)", "Play (Space)", lang))}
              >
                {isPlayingUi ? (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                    <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
                    <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                    <path d="M7 5v14l12-7z" />
                  </svg>
                )}
              </button>
              <button
                type="button"
                className="zm-player-btn"
                disabled={!total}
                onClick={() => {
                  if (audioEngine.isPlaying) {
                    togglePlayStop();
                  } else {
                    seekToSample(0);
                  }
                }}
                aria-label={tx("Arrêter", "Stop", lang)}
                title={tx("Arrêter et revenir au début", "Stop & return to start", lang)}
              >
                <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
                  <rect x="5" y="5" width="14" height="14" rx="2" />
                </svg>
              </button>
            </div>

            <div className="zm-player-track-info">
              <span className="zm-player-track-name" title={total ? (doc.name || 'Audio ToolZ') : ''}>
                {total ? (doc.name || 'AUDIO TOOLZ') : (tx("Aucune piste chargée", "No track loaded", lang))}
              </span>
            </div>

            <div className="zm-player-timeline">
              <span ref={seekCurTimeRef} className="zm-player-time">00:00</span>
              <div className="zm-seek-track-wrap zm-player-seek">
                <div className="zm-seek-rail" aria-hidden="true">
                  <div ref={seekFillRef} className="zm-seek-fill" />
                  {total > 0 &&
                    cueTracks.map((ct) => {
                      if (ct.startSample <= 0 || ct.startSample >= total) return null;
                      const leftPct = (ct.startSample / total) * 100;
                      return (
                        <span
                          key={`cue-${ct.trackNumber}-${ct.startSample}`}
                          className="zm-seek-cue-tick"
                          style={{ left: `${leftPct}%` }}
                          title={formatCueTitle(ct)}
                        />
                      );
                    })}
                </div>
                <input
                  ref={seekInputRef}
                  type="range"
                  className="zm-seek-input"
                  min={0}
                  max={Math.max(1, total)}
                  step={Math.max(1, Math.floor(sampleRate / 20))}
                  defaultValue={0}
                  disabled={!total}
                  aria-label={tx("Position de lecture", "Playback position", lang)}
                  onPointerDown={() => {
                    seekDraggingRef.current = true;
                  }}
                  onPointerUp={() => {
                    seekDraggingRef.current = false;
                  }}
                  onPointerCancel={() => {
                    seekDraggingRef.current = false;
                  }}
                  onChange={(e) => {
                    if (!total) return;
                    const posSample = Math.max(0, Math.min(total - 1, Number(e.target.value)));
                    if (seekFillRef.current && total > 0) {
                      seekFillRef.current.style.width = `${(posSample / total) * 100}%`;
                    }
                    if (seekCurTimeRef.current) {
                      seekCurTimeRef.current.textContent = fmtTime(posSample, sampleRate);
                    }
                    syncCueTitleAt(posSample);
                    const { channels: playAudio, rate: playRate } = resolvePlaybackSource();
                    if (!playAudio[0]?.length) return;
                    if (audioEngine.isPlaying) {
                      audioEngine.replacePreviewAudio(playAudio, playRate, {
                        position: posSample,
                        loop: prefsRef.current.autoLoop,
                        volumeDb: effectiveMonitorDb,
                      });
                    } else {
                      audioEngine.play(playAudio, playRate, 0, playAudio[0].length, {
                        loop: prefsRef.current.autoLoop,
                        offsetSamples: posSample,
                        volumeDb: effectiveMonitorDb,
                      });
                      setIsPlayingUi(true);
                    }
                  }}
                />
              </div>
              <span className="zm-player-time is-total">{fmtTime(total, sampleRate)}</span>
            </div>

            <div className="zm-player-right-actions">
              <button
                type="button"
                className={`zm-player-action-btn is-loop${prefs.autoLoop ? ' is-active' : ''}`}
                aria-pressed={prefs.autoLoop}
                onClick={toggleAutoLoop}
                title={prefs.autoLoop ? (tx("Lecture en boucle : Activée", "Loop: ON", lang)) : (tx("Lecture en boucle : Désactivée", "Loop: OFF", lang))}
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M17 2l4 4-4 4" />
                  <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
                  <path d="M7 22l-4-4 4-4" />
                  <path d="M21 13v1a4 4 0 0 1-4 4H3" />
                </svg>
                <span>{tx("Lire en boucle", "Loop", lang)}</span>
              </button>
              <button
                type="button"
                className="zm-player-action-btn is-record-save"
                onClick={openExportDialog}
                title={tx("Enregistrer la piste audio retravaillée par Z-Mastering", "Save the audio track processed by Z-Mastering", lang)}
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                  <polyline points="17 21 17 13 7 13 7 21" />
                  <polyline points="7 3 7 8 15 8" />
                </svg>
                <span>{tx("Enregistrer", "Save Audio", lang)}</span>
              </button>
            </div>
          </footer>

          {zmToast && <div className="zm-studio-toast" role="status">{zmToast}</div>}
        </main>
      </EffectPanel>

      {/* NAVIGATEUR VISUEL DES EFFETS (GRILLE COMPACTE, UNIQUEMENT LES EFFETS RÉELS COMPATIBLES) */}
      {menuTargetSlot !== null &&
        createPortal(
          <div
            className="zm-browser-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMenuTargetSlot(null);
            }}
          >
            <div
              className="zm-browser-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={tx("Ajouter un module de mastering", "Add mastering module", lang)}
            >
              <div className="zm-browser-head">
                <div className="zm-browser-head-copy">
                  <h3>{tx("Navigateur des effets", "Effect Browser", lang)}</h3>
                  <span className="zm-browser-pos-badge">
                    {tx('Insertion en position #{n} (État neutre)', 'Insert at position #{n} (Neutral state)', lang, { n: menuTargetSlot + 1 })}
                  </span>
                </div>
                <button
                  type="button"
                  className="zm-browser-close"
                  aria-label={tx("Fermer le navigateur", "Close browser", lang)}
                  onClick={() => setMenuTargetSlot(null)}
                >
                  ×
                </button>
              </div>

              <div className="zm-browser-body">
                <div className="zm-browser-section-title">
                  {tx("Modules Natifs Z-Mastering", "Z-Mastering Native Modules", lang)}
                </div>
                <div className="zm-browser-grid is-native">
                  {sortedNativeEffects.map((eff) => (
                    <button
                      key={eff}
                      type="button"
                      className="zm-browser-card"
                      onClick={() => assignEffectToSlot(eff, menuTargetSlot)}
                    >
                      <span className="zm-browser-card-icon">
                        <ModuleGlyph effect={eff} />
                      </span>
                      <span className="zm-browser-card-text">
                        <span className="zm-browser-card-name">
                          <EffectName name={effectLabel(eff)} />
                        </span>
                        <span className="zm-browser-card-desc">
                          {effectDesc(eff)}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>

                <div className="zm-browser-section-title">
                  {tx("Effets Audio ToolZ", "Audio ToolZ Studio Effects", lang)}
                </div>
                <div className="zm-browser-grid">
                  {sortedStudioEffects.map((eff) => (
                    <button
                      key={eff}
                      type="button"
                      className="zm-browser-card"
                      onClick={() => assignEffectToSlot(eff, menuTargetSlot)}
                    >
                      <span className="zm-browser-card-icon">
                        <ModuleGlyph effect={eff} />
                      </span>
                      <span className="zm-browser-card-text">
                        <span className="zm-browser-card-name">
                          <EffectName name={effectLabel(eff)} />
                        </span>
                        <span className="zm-browser-card-desc">
                          {effectDesc(eff)}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* SETTINGS / VISUAL QUALITY DIALOG */}
      {prefsOpen &&
        createPortal(
          <div
            className="zm-prefs-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPrefsOpen(false);
            }}
          >
            <div
              ref={prefsAnchorRef}
              className="zm-prefs-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={tx("Réglages Z-Mastering", "Z-Mastering Settings", lang)}
            >
              <div className="zm-prefs-head">
                <h4>{tx("Réglages Z-Mastering", "Z-Mastering Settings", lang)}</h4>
                <button
                  type="button"
                  className="zm-prefs-close"
                  onClick={() => setPrefsOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="zm-prefs-body">
                <div className="zm-prefs-group">
                  <span className="zm-prefs-label">{tx("Qualité visuelle (FPS & GPU)", "Visual Quality (FPS & GPU)", lang)}</span>
                  <div className="zm-prefs-seg">
                    {(['auto', 'high', 'medium', 'low'] as VisualQualityMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`zm-prefs-seg-btn${visualQualityMode === m ? ' is-active' : ''}`}
                        onClick={() => {
                          setVisualQualityMode(m);
                          writeVisualQualityMode(m);
                        }}
                      >
                        {m === 'auto'
                          ? 'Auto'
                          : m === 'high'
                            ? (tx("Haute", "High", lang))
                            : m === 'medium'
                              ? (tx("Moyenne", "Medium", lang))
                              : (tx("Basse", "Low", lang))}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="zm-prefs-group">
                  <span className="zm-prefs-label">{tx("Mode de l'analyseur", "Analyzer Mode", lang)}</span>
                  <div className="zm-prefs-seg">
                    {(['spectrum', 'oscilloscope', 'off'] as VisualizerMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`zm-prefs-seg-btn${prefs.visualizer === m ? ' is-active' : ''}`}
                        onClick={() => patchPrefs({ visualizer: m })}
                      >
                        {m === 'spectrum' ? (tx("Spectre", "Spectrum", lang)) : m === 'oscilloscope' ? 'Oscilloscope' : 'Off'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="zm-prefs-checks">
                  <label className="zm-prefs-check">
                    <input
                      type="checkbox"
                      checked={prefs.peakHold}
                      onChange={(e) => patchPrefs({ peakHold: e.target.checked })}
                    />
                    <span>{tx("Maintien des crêtes (Peak Hold)", "Peak Hold indicators", lang)}</span>
                  </label>
                  <label className="zm-prefs-check">
                    <input
                      type="checkbox"
                      checked={prefs.autoLoop}
                      onChange={(e) => patchPrefs({ autoLoop: e.target.checked })}
                    />
                    <span>{tx("Lecture en boucle automatique", "Loop playback automatically", lang)}</span>
                  </label>
                  <label className="zm-prefs-check">
                    <input
                      type="checkbox"
                      checked={prefs.ambientFx}
                      onChange={(e) => patchPrefs({ ambientFx: e.target.checked })}
                    />
                    <span>{tx("Effets ambiants (étoiles & étincelles)", "Ambient starfield & sparks", lang)}</span>
                  </label>
                </div>
              </div>
              <div className="zm-prefs-foot">
                <button
                  type="button"
                  className="zm-prefs-done"
                  onClick={() => setPrefsOpen(false)}
                >
                  {tx("Fermer", "Done", lang)}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* CONFIRM CLOSE GUARD */}
      {confirmCloseOpen &&
        createPortal(
          <div
            className="zm-prefs-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setConfirmCloseOpen(false);
            }}
          >
            <div className="zm-prefs-dialog" role="dialog" aria-modal="true">
              <div className="zm-prefs-head">
                <h4>{tx("Fermer Z-Mastering ?", "Close Z-Mastering?", lang)}</h4>
                <button
                  type="button"
                  className="zm-prefs-close"
                  onClick={() => setConfirmCloseOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="zm-prefs-body">
                <p>
                  {tx("Les réglages de mastering non appliqués seront fermés. Continuer ?", "Unsaved mastering adjustments will be closed. Continue?", lang)}
                </p>
              </div>
              <div className="zm-prefs-foot">
                <button
                  type="button"
                  className="zm-footer-btn"
                  onClick={() => setConfirmCloseOpen(false)}
                >
                  {tx("Rester", "Stay", lang)}
                </button>
                <button
                  type="button"
                  className="zm-prefs-done"
                  onClick={() => {
                    setConfirmCloseOpen(false);
                    handleClose();
                  }}
                >
                  {tx("Fermer", "Close", lang)}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* EXPORT WAV MODAL (OFF-MAIN-THREAD WORKER + CANCELLATION + 16/24/32-BIT + TPDF DITHER) */}
      {exportOpen &&
        createPortal(
          <div
            className="zm-prefs-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !exportBusy) setExportOpen(false);
            }}
          >
            <div
              className="zm-prefs-dialog zm-export-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={tx("Sauvegarder le Master WAV", "Save Master WAV", lang)}
            >
              <div className="zm-prefs-head">
                <h4><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: '6px' }}><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></svg>{tx("Sauvegarder le Master", "Save Master Audio", lang)}</h4>
                <button
                  type="button"
                  className="zm-prefs-close"
                  disabled={exportBusy}
                  onClick={() => setExportOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="zm-export-body">
                <label className="zm-export-field">
                  <span>{tx("Nom du fichier de sortie", "Output file name", lang)}</span>
                  <input
                    type="text"
                    value={exportFilename}
                    disabled={exportBusy}
                    onChange={(e) => setExportFilename(e.target.value)}
                  />
                </label>
                <label className="zm-export-field">
                  <span>{tx("Format audio", "Audio format", lang)}</span>
                  <select
                    value={exportFormat}
                    disabled={exportBusy}
                    onChange={(e) => setExportFormat(e.target.value as AudioExportFormat)}
                  >
                    <option value="wav">WAV ({tx("Non compressé Studio", "Uncompressed Studio", lang)})</option>
                    <option value="flac">FLAC ({tx("Sans perte 16-bit PCM", "Lossless 16-bit PCM", lang)})</option>
                    <option value="mp3">MP3 ({tx("Compressé Universel", "Universal Compressed", lang)})</option>
                    <option value="ogg">OGG Vorbis</option>
                  </select>
                </label>
                {exportFormat === 'wav' && (
                  <label className="zm-export-field">
                    <span>{tx("Résolution WAV", "WAV Bit Depth", lang)}</span>
                    <select
                      value={exportBitDepth}
                      disabled={exportBusy}
                      onChange={(e) => setExportBitDepth(Number(e.target.value) as 16 | 24 | 32)}
                    >
                      <option value={24}>WAV 24-bit PCM ({tx("Qualité Studio Master", "Studio Master", lang)})</option>
                      <option value={16}>WAV 16-bit PCM (Standard CD)</option>
                      <option value={32}>WAV 32-bit IEEE Float (Archive)</option>
                    </select>
                  </label>
                )}
                {exportFormat === 'flac' && (
                  <label className="zm-export-field">
                    <span>{tx("Compression FLAC", "FLAC Compression", lang)}</span>
                    <select
                      value={exportFlacCompression}
                      disabled={exportBusy}
                      onChange={(e) => setExportFlacCompression(Number(e.target.value) as 0 | 2 | 5)}
                    >
                      <option value={0}>{tx("Niveau 0 (Rapide)", "Level 0 (Fast)", lang)}</option>
                      <option value={2}>{tx("Niveau 2 (Équilibré)", "Level 2 (Balanced)", lang)}</option>
                      <option value={5}>{tx("Niveau 5 (Compression max)", "Level 5 (Max lossless)", lang)}</option>
                    </select>
                  </label>
                )}
                {exportFormat === 'mp3' && (
                  <label className="zm-export-field">
                    <span>{tx("Débit MP3", "MP3 Bitrate", lang)}</span>
                    <select
                      value={exportMp3Bitrate}
                      disabled={exportBusy}
                      onChange={(e) => setExportMp3Bitrate(Number(e.target.value) as 128 | 192 | 256 | 320)}
                    >
                      <option value={320}>320 kbps ({tx("Qualité maximale", "Best quality", lang)})</option>
                      <option value={256}>256 kbps</option>
                      <option value={192}>192 kbps</option>
                      <option value={128}>128 kbps</option>
                    </select>
                  </label>
                )}
                {exportFormat === 'ogg' && (
                  <label className="zm-export-field">
                    <span>{tx("Qualité OGG", "OGG Quality", lang)}</span>
                    <select
                      value={exportOggQuality}
                      disabled={exportBusy}
                      onChange={(e) => setExportOggQuality(Number(e.target.value))}
                    >
                      <option value={10}>Q10 (~500 kbps)</option>
                      <option value={8}>Q8 (~256 kbps)</option>
                      <option value={6}>Q6 (~192 kbps)</option>
                      <option value={4}>Q4 (~128 kbps)</option>
                    </select>
                  </label>
                )}
                {exportFormat === 'wav' && exportBitDepth === 16 && (
                  <label className="zm-prefs-check">
                    <input
                      type="checkbox"
                      checked={ditherEnabled}
                      disabled={exportBusy}
                      onChange={(e) => setDitherEnabled(e.target.checked)}
                    />
                    <span>{tx("Dither TPDF 16 bits (recommandé pour CD)", "TPDF 16-bit Dither (recommended for CD)", lang)}</span>
                  </label>
                )}
                {(exportBusy || exportProgress > 0) && (
                  <div className="zm-export-progress-track">
                    <div className="zm-export-progress-bar" style={{ width: `${exportProgress}%` }} />
                  </div>
                )}
                {exportStatus && <div className="zm-export-status">{exportStatus}</div>}
              </div>
              <div className="zm-prefs-foot">
                <button
                  type="button"
                  className="zm-footer-btn"
                  onClick={() => {
                    if (exportBusy) {
                      cancelMasterWavExport();
                    } else {
                      setExportOpen(false);
                    }
                  }}
                >
                  {exportBusy ? (tx("Annuler l'export", "Abort Export", lang)) : (tx("Annuler", "Cancel", lang))}
                </button>
                <button
                  type="button"
                  className="zm-prefs-done"
                  disabled={exportBusy}
                  onClick={() => void runMasterWavExport()}
                >
                  {exportBusy
                    ? (tx("Exportation...", "Exporting...", lang))
                    : (tx("Exporter", "Export", lang))}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* SAUVEGARDE DE LA CHAÎNE DANS MODULE ADMINISTRATEUR */}
      {saveChainModalOpen &&
        createPortal(
          <div
            className="zm-prefs-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSaveChainModalOpen(false);
            }}
          >
            <div
              className="zm-prefs-dialog zm-save-chain-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={tx("Sauvegarder la chaîne dans Module Administrateur", "Save chain to Administrator Module", lang)}
            >
              <div className="zm-prefs-head">
                <h4>
                  {tx("Sauvegarder la chaîne (Module Administrateur)", "Save Chain — Administrator Module", lang)}
                </h4>
                <button
                  type="button"
                  className="zm-prefs-close"
                  onClick={() => setSaveChainModalOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="zm-export-body">
                <label className="zm-export-field">
                  <span>{tx("Nom de la chaîne", "Chain name", lang)}</span>
                  <input
                    type="text"
                    value={saveChainName}
                    autoFocus
                    onChange={(e) => setSaveChainName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') confirmSaveAdminChain();
                      if (e.key === 'Escape') setSaveChainModalOpen(false);
                    }}
                  />
                </label>
              </div>
              <div className="zm-prefs-foot">
                <button
                  type="button"
                  className="zm-footer-btn"
                  onClick={() => setSaveChainModalOpen(false)}
                >
                  {tx("Annuler", "Cancel", lang)}
                </button>
                <button
                  type="button"
                  className="zm-prefs-done"
                  disabled={!saveChainName.trim()}
                  onClick={confirmSaveAdminChain}
                >
                  {tx("Sauvegarder", "Save Chain", lang)}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MENU BURGER INDIVIDUEL PAR MODULE — CATÉGORIES DÉROULANTES & PRÉÉCOUTE CONTINUE */}
      {burgerMenuSlot &&
        createPortal(
          (() => {
            const pState = modulePresetStates[burgerMenuSlot.uid] ?? INITIAL_MODULE_PRESET_STATE;
            const eff = burgerMenuSlot.effect;
            const allPresets = isRealtimeMasteringEffect(eff) ? getModulePresets(eff) : [];
            const nonNeutral = allPresets.filter((item) => !item.isNeutral);
            const categories = Array.from(
              new Set(nonNeutral.map((item) => tx(item.categoryFr ?? 'Base', item.categoryEn ?? 'Base', lang)))
            );
            const q = burgerSearch.trim().toLowerCase();
            const activePresetObj = isRealtimeMasteringEffect(eff)
              ? findModulePreset(eff, pState.activePresetId)
              : undefined;
            const lastSelectedObj = isRealtimeMasteringEffect(eff)
              ? findModulePreset(eff, pState.lastSelectedPresetId)
              : undefined;
            const canRestoreSelected = Boolean(
              pState.isCustomized && lastSelectedObj && !lastSelectedObj.isNeutral
            );
            const activeCatLabel = activePresetObj && !activePresetObj.isNeutral
              ? tx(activePresetObj.categoryFr ?? '', activePresetObj.categoryEn ?? '', lang)
              : '';
            const grouped = categories
              .map((cat) => {
                const items = nonNeutral.filter((item) => {
                  const itemCat = tx(item.categoryFr ?? 'Base', item.categoryEn ?? 'Base', lang);
                  if (itemCat !== cat) return false;
                  if (!q) return true;
                  const name = tx(item.labelFr, item.labelEn, lang).toLowerCase();
                  const desc = tx(item.descriptionFr ?? '', item.descriptionEn ?? '', lang).toLowerCase();
                  return name.includes(q) || desc.includes(q) || itemCat.toLowerCase().includes(q);
                });
                return { cat, items };
              })
              .filter((g) => g.items.length > 0);
            const popW = 356;
            const popH = 460;
            const left = Math.max(12, Math.min(window.innerWidth - popW - 12, burgerMenuSlot.rect.right - popW));
            const top = Math.max(12, Math.min(window.innerHeight - popH - 12, burgerMenuSlot.rect.bottom + 6));
            return (
              <div
                className="zm-burger-popover"
                role="dialog"
                data-slot-uid={burgerMenuSlot.uid}
                aria-label={tx('Presets de {name}', 'Presets for {name}', lang, { name: effectLabel(eff) })}
                style={{ left, top }}
              >
                <div className="zm-burger-head">
                  <div className="zm-burger-head-title-wrap">
                    <span className="zm-burger-title">
                      <EffectName name={effectLabel(eff)} />
                    </span>
                    <span className="zm-burger-count">
                      {nonNeutral.length} presets
                    </span>
                  </div>
                  <div className="zm-burger-head-right">
                    <span className={`zm-burger-badge${pState.isCustomized ? ' is-custom' : ' is-neutral'}`}>
                      {pState.isCustomized
                        ? (tx("Personnalisé", "Customized", lang))
                        : activePresetObj && !activePresetObj.isNeutral
                          ? tx(activePresetObj.labelFr, activePresetObj.labelEn, lang)
                          : (tx("Neutre", "Neutral", lang))}
                    </span>
                    <button
                      type="button"
                      className="zm-burger-close"
                      aria-label={tx("Fermer le menu des presets", "Close presets menu", lang)}
                      title={tx("Fermer", "Close", lang)}
                      onClick={() => setBurgerMenuSlot(null)}
                    >
                      ×
                    </button>
                  </div>
                </div>

                <div className="zm-burger-search-wrap">
                  <input
                    type="search"
                    className="zm-burger-search"
                    value={burgerSearch}
                    onChange={(e) => setBurgerSearch(e.target.value)}
                    placeholder={tx("Rechercher (Jazz, Drill, Club, Frenchcore...)", "Search preset (Jazz, Drill, Club, Frenchcore...)", lang)}
                    aria-label={tx("Rechercher dans les presets du module", "Search module presets", lang)}
                    autoFocus
                  />
                </div>

                <div className="zm-burger-list" role="menu">
                  {grouped.length === 0 ? (
                    <div className="zm-burger-empty">
                      {tx("Aucun preset ne correspond à la recherche.", "No preset matches your search.", lang)}
                    </div>
                  ) : (
                    grouped.map(({ cat, items }) => {
                      const isExpanded = q
                        ? true
                        : expandedBurgerCats[cat] !== undefined
                          ? expandedBurgerCats[cat]
                          : cat === activeCatLabel;
                      return (
                        <div key={cat} className="zm-acc-group">
                          <button
                            type="button"
                            className={`zm-acc-header${isExpanded ? ' is-open' : ''}`}
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedBurgerCats((prev) => ({
                                ...prev,
                                [cat]: !isExpanded,
                              }))
                            }
                          >
                            <span className="zm-acc-arrow" aria-hidden="true">{isExpanded ? '▾' : '▸'}</span>
                            <span className="zm-acc-title">{cat}</span>
                            <span className="zm-acc-count">{items.length}</span>
                          </button>
                          {isExpanded && (
                            <div className="zm-acc-body">
                              {items.map((preset) => {
                                const isCurrent = !pState.isCustomized && pState.activePresetId === preset.id;
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    role="menuitem"
                                    className={`zm-burger-item${isCurrent ? ' is-active' : ''}`}
                                    onClick={() => applyModulePreset(burgerMenuSlot.uid, eff, preset)}
                                  >
                                    <span className="zm-burger-item-row">
                                      <span className="zm-burger-item-name">
                                        {isCurrent && <span className="zm-burger-check" aria-hidden="true">✓ </span>}
                                        {tx(preset.labelFr, preset.labelEn, lang)}
                                      </span>
                                    </span>
                                    <span className="zm-burger-item-desc">
                                      {tx(preset.descriptionFr ?? '', preset.descriptionEn ?? '', lang)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="zm-burger-actions">
                  <button
                    type="button"
                    className="zm-burger-action-btn"
                    onClick={() => resetSingleModuleToNeutral(burgerMenuSlot.uid, eff)}
                  >
                    {tx("État neutre", "Reset to Neutral", lang)}
                  </button>
                  {canRestoreSelected && lastSelectedObj && (
                    <button
                      type="button"
                      className="zm-burger-action-btn is-restore"
                      onClick={() => applyModulePreset(burgerMenuSlot.uid, eff, lastSelectedObj)}
                    >
                      {tx('Rétablir « {name} »', 'Restore "{name}"', lang, { name: tx(lastSelectedObj.labelFr, lastSelectedObj.labelEn, lang) })}
                    </button>
                  )}
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </>
  );
}
