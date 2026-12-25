/**
 * Moteur d'export hors ligne unifié pour Z-Mastering (Étape 2.2).
 *
 * - Entièrement testable hors navigateur (Node / TSX) et exécuté dans `masteringExport.worker.ts`.
 * - Reconstruit la chaîne uniquement depuis la configuration sérialisée versionnée (jamais depuis `slot.output`).
 * - Réutilise directement tous les DSP purs existants sans duplication.
 * - Sépare strictement le traitement exporté des fonctions d'écoute :
 *   Codec Preview, Gain Match A/B, Delta, Solo de slot, Bypass global d'écoute, Dim,
 *   comparaison Référence A/B et `soloBass` (classifié comme mode d'écoute de bande)
 *   ne modifient JAMAIS le fichier exporté.
 * - Annulation coopérative vérifiable : cession régulière de la main (`yieldControl`) et
 *   points de contrôle `shouldCancel()` avant, entre et pendant les étapes longues + libération
 *   immédiate des buffers intermédiaires.
 */

import {
  applyMasterCeiling,
  applyMasteringPre,
  blendMasteringWetDry,
  type MasteringTrackPre,
} from './masteringRender';
import {
  bandsDefault,
  dynamics,
  dynamicsDefault,
  equalize,
  type Band,
  type Dynamics,
} from './advancedDsp';
import { processSoftClip, sanitizeSoftClipSettings } from './softClipDsp';
import { processMultibandMonster } from './multibandMonsterDsp';
import { sanitizeMultibandMonsterSettings } from './multibandMonsterCore';
import { NEUTRAL_LIMITER_SETTINGS, processLimiter, sanitizeLimiterSettings } from './limiterDsp';
import { processDelay, sanitizeDelaySettings } from './delayDsp';
import { renderReverb, reverbSettings } from './reverb.mjs';
import { NEUTRAL_REVERB } from './reverbNeutral.mjs';
import { processVox, sanitizeVoxSettings } from './voxDsp';
import {
  DEFAULT_STEREO_SETTINGS,
  renderStereoImagerWindow,
  type StereoImagerSettings,
} from './stereoImagerDsp';
import {
  DEFAULT_DEESSER_SETTINGS,
  renderDeesserWindow,
  type DeesserSettings,
} from './deesserDsp';
import {
  DEFAULT_TRANSIENT_SETTINGS,
  renderTransientWindow,
  type TransientShaperSettings,
} from './transientShaperDsp';
import {
  DEFAULT_REVIVER_SETTINGS,
  renderReviverWindow,
  type ReviverSettings,
} from './reviverDsp';
import { applyModulation, type ModulationSettings } from './modulationDsp';
import {
  DEFAULT_BASS_CONTROL_PARAMS,
  DEFAULT_MAXIMIZER_PARAMS,
  DEFAULT_UNLIMITER_PARAMS,
  processBassControl,
  processMaximizer,
  processUnlimiter,
  type BassControlParams,
  type MaximizerParams,
  type UnlimiterParams,
} from './ozoneModulesDsp';
import { encodeAudioDocument } from './encoders';
import type { AudioExportFormat } from './types';
import { isRealtimeMasteringEffect, type RealtimeMasteringEffectId } from './masteringRackController';

export const MASTERING_EXPORT_SCHEMA_VERSION = 2 as const;

export interface SerializedMasteringExportSlot {
  uid: string;
  effect: RealtimeMasteringEffectId;
  enabled: boolean;
  mix: number; // 0 .. 100
  params: Record<string, unknown>;
}

export interface SerializedMasteringExportPost {
  outputGainDb: number;
  outputTrimDb: [number, number];
  ceilingEnabled: boolean;
}

export interface SerializedMasteringExportConfig {
  version: typeof MASTERING_EXPORT_SCHEMA_VERSION;
  pre: {
    inputGainDb: number;
    trimDb: [number, number];
    pan: number;
    mono: boolean;
    swapLR: boolean;
  };
  slots: SerializedMasteringExportSlot[];
  post: SerializedMasteringExportPost;
  bitDepth: 16 | 24 | 32;
  dither: boolean;
  /** Format de sortie (défaut 'wav'). Réutilise encodeAudioDocument d'Audio ToolZ. */
  format?: AudioExportFormat;
  flacCompression?: 0 | 2 | 5;
  mp3Bitrate?: 128 | 192 | 256 | 320;
  oggQuality?: number;
  /** Graine PRNG optionnelle pour un dithering TPDF déterministe en test. */
  ditherSeed?: number;
}

export interface ExportProgressEvent {
  pct: number; // 0 .. 100
  stage: string;
  slotIndex?: number;
  totalSlots?: number;
}

export interface ExportPipelineHooks {
  shouldCancel?: () => boolean;
  /** Cession asynchrone permettant au Worker de traiter un message `cancel` entrant. */
  yieldControl?: () => Promise<void>;
  onProgress?: (event: ExportProgressEvent) => void;
  /** Taille de bloc pour le chunking coopératif (par défaut 131072 samples). */
  chunkSize?: number;
}

export interface ExportPipelineResult {
  cancelled: boolean;
  channels: Float32Array[];
  wavBytes: Uint8Array | null;
  mimeType?: string;
  extension?: string;
}

/** PRNG SplitMix32 rapide et déterministe (0..1) pour le dithering TPDF injectable. */
export function createSplitMix32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    z = (z ^ (z >>> 16)) >>> 0;
    return z / 4294967296;
  };
}

/**
 * Dithering TPDF (Triangular Probability Density Function) pour quantification 16 bits.
 * Amplitude crête +/- 1 LSB (1 / 32768). Ne jamais appliquer en 24 ou 32 bits flottants.
 */
export function applyTpdfDither16(
  channels: Float32Array[],
  rng: () => number = Math.random
): Float32Array[] {
  const lsb = 1 / 32768;
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      const noise = (rng() - rng()) * lsb;
      const v = ch[i] + noise;
      out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
    return out;
  });
}

function defaultYield(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function runSlotOfflineDsp(
  channels: Float32Array[],
  sampleRate: number,
  slot: SerializedMasteringExportSlot
): Float32Array[] {
  const len = channels[0]?.length ?? 0;
  const p = slot.params ?? {};

  switch (slot.effect) {
    case 'eq': {
      const bands = Array.isArray(p.bands) ? (p.bands as Band[]) : bandsDefault(sampleRate);
      return equalize(channels, sampleRate, bands);
    }
    case 'limiter': {
      const settings = sanitizeLimiterSettings({ ...NEUTRAL_LIMITER_SETTINGS, ...p });
      return processLimiter(channels, sampleRate, settings).channels;
    }
    case 'filter': {
      // Alias de compatibilité hérité : préserve les anciens projets (mode COMP ou ceiling > 0 dBFS)
      if (p.mode === 'compressor' || Number(p.ceiling ?? 0) > 0) {
        const dyn: Dynamics = {
          mode: p.mode === 'compressor' ? 'compressor' : 'limiter',
          input: Number(p.input ?? 0),
          ceiling: Number(p.ceiling ?? 0),
          threshold: Number(p.threshold ?? 0),
          ratio: Number(p.ratio ?? 1),
          knee: Number(p.knee ?? 0),
          attack: Number(p.attack ?? 10),
          release: Number(p.release ?? 120),
          makeup: Number(p.makeup ?? 0),
        };
        return dynamics(channels, sampleRate, dyn).channels;
      }
      const settings = sanitizeLimiterSettings({ ...NEUTRAL_LIMITER_SETTINGS, ...p });
      return processLimiter(channels, sampleRate, settings).channels;
    }
    case 'compressor': {
      const dyn: Dynamics = {
        mode: 'compressor',
        input: Number(p.input ?? 0),
        ceiling: Number(p.ceiling ?? 0),
        threshold: Number(p.threshold ?? 0),
        ratio: Number(p.ratio ?? 1),
        knee: Number(p.knee ?? 0),
        attack: Number(p.attack ?? 10),
        release: Number(p.release ?? 120),
        makeup: Number(p.makeup ?? 0),
      };
      return dynamics(channels, sampleRate, dyn).channels;
    }
    case 'softclip': {
      const settings = sanitizeSoftClipSettings(p);
      return processSoftClip(channels, sampleRate, {
        ...settings,
        mix: 100, // Wet/Dry géré au niveau du slot par exportMasteringPipeline
      }).channels;
    }
    case 'multiband': {
      // Source unique de vérité : globalMix = slot.mix (zéro double Wet/Dry, zéro peigne)
      // et neutralisation stricte du Solo (mode d'écoute) sur toutes les bandes à l'export
      const base = sanitizeMultibandMonsterSettings({ ...p, globalMix: slot.mix });
      const exportSettings = {
        ...base,
        bands: base.bands.map((b) => ({ ...b, solo: false })),
        master: { ...base.master, solo: false },
      };
      return processMultibandMonster(channels, sampleRate, exportSettings).channels;
    }
    case 'stereo': {
      const settings: StereoImagerSettings = {
        ...DEFAULT_STEREO_SETTINGS,
        ...(p as Partial<StereoImagerSettings>),
      };
      return renderStereoImagerWindow(channels, sampleRate, settings, 0, len);
    }
    case 'deesser': {
      const settings: DeesserSettings = {
        ...DEFAULT_DEESSER_SETTINGS,
        ...(p as Partial<DeesserSettings>),
        // Force l'écoute normale à l'export (listenMode 'filter'/'diff' réservé à l'écoute)
        listenMode: 'normal',
        mix: 100,
      };
      return renderDeesserWindow(channels, sampleRate, settings, 0, len);
    }
    case 'transient': {
      const settings: TransientShaperSettings = {
        ...DEFAULT_TRANSIENT_SETTINGS,
        ...(p as Partial<TransientShaperSettings>),
        mix: 100,
      };
      return renderTransientWindow(channels, sampleRate, settings, 0, len);
    }
    case 'reviver': {
      const settings: ReviverSettings = {
        ...DEFAULT_REVIVER_SETTINGS,
        ...(p as Partial<ReviverSettings>),
        mix: 100,
      };
      return renderReviverWindow(channels, sampleRate, settings, 0, len);
    }
    case 'chorus':
    case 'flanger': {
      const throughZero = slot.effect === 'flanger' ? Boolean(p.throughZero ?? false) : false;
      const depth = Math.max(0, Math.min(1, Number(p.depth ?? 0)));
      const feedback = Math.max(-0.95, Math.min(0.95, Number(p.feedback ?? 0)));
      const isNeutral = depth <= 0.001 && Math.abs(feedback) <= 0.001;
      // Régime 2 (Flanger Through-Zero) : mix interne = slot.mix / 100 pour préserver les annulations
      // de phase ; le décalage interne `center` est intentionnellement conservé pour parité Worklet.
      // Régime 1 (Chorus & Flanger standard) : 100 % Wet interne lorsque actif (0 à l'état neutre).
      const effectiveMix = throughZero
        ? Math.max(0, Math.min(1, slot.mix / 100))
        : isNeutral
          ? 0
          : 1;
      const settings: ModulationSettings = {
        kind: slot.effect,
        rateHz: Number(p.rateHz ?? 0.05),
        depth,
        delayMs: Number(p.delayMs ?? (slot.effect === 'chorus' ? 5 : 0.1)),
        feedback,
        voices: Number(p.voices ?? 1),
        spread: Number(p.spread ?? 0),
        throughZero,
        mix: effectiveMix,
      };
      return applyModulation(channels, sampleRate, settings);
    }
    case 'echo': {
      // Source unique de vérité : globalMix = slot.mix (zéro double Wet/Dry)
      const settings = sanitizeDelaySettings({ ...p, globalMix: slot.mix });
      return processDelay(channels, sampleRate, settings, { includeTail: false }).channels;
    }
    case 'reverb': {
      // Source unique de vérité : globalMix = slot.mix (zéro double Wet/Dry)
      const settings = reverbSettings({ ...NEUTRAL_REVERB, ...p, globalMix: slot.mix });
      return renderReverb(channels, sampleRate, settings, { maxTailSamples: 0 }).channels;
    }
    case 'vox': {
      // Wet/Dry géré au niveau du slot (blendMasteringWetDry) -> zéro double Wet/Dry
      const settings = sanitizeVoxSettings(p);
      return processVox(channels, sampleRate, settings).channels;
    }
    case 'maximizer': {
      const mp: MaximizerParams = {
        ...DEFAULT_MAXIMIZER_PARAMS,
        ...(p as Partial<MaximizerParams>),
      };
      return processMaximizer(channels, sampleRate, mp).channels;
    }
    case 'bass-control': {
      const bp: BassControlParams = {
        ...DEFAULT_BASS_CONTROL_PARAMS,
        ...(p as Partial<BassControlParams>),
        // soloBass est un mode d'écoute de bande : toujours forcé à false à l'export
        soloBass: false,
      };
      return processBassControl(channels, sampleRate, bp).channels;
    }
    case 'unlimiter': {
      const up: UnlimiterParams = {
        ...DEFAULT_UNLIMITER_PARAMS,
        ...(p as Partial<UnlimiterParams>),
      };
      return processUnlimiter(channels, sampleRate, up).channels;
    }
    default:
      // Compatibilité ascendante : ignore proprement tout ancien module retiré (ex. legacy 'voice')
      return channels;
  }
}

/**
 * Exécute le pipeline complet d'export de manière asynchrone et annulable.
 */
export async function exportMasteringPipeline(
  sourceChannels: Float32Array[],
  sampleRate: number,
  config: SerializedMasteringExportConfig,
  hooks: ExportPipelineHooks = {}
): Promise<ExportPipelineResult> {
  const shouldCancel = hooks.shouldCancel ?? (() => false);
  const yieldControl = hooks.yieldControl ?? defaultYield;
  const onProgress = hooks.onProgress;
  const chunkSize = Math.max(4096, hooks.chunkSize ?? 131072);

  if (config.version !== MASTERING_EXPORT_SCHEMA_VERSION) {
    throw new Error(`Unsupported mastering export schema version: ${String(config.version)}`);
  }

  const checkCancelled = async (): Promise<boolean> => {
    if (shouldCancel()) return true;
    await yieldControl();
    return shouldCancel();
  };

  if (shouldCancel()) {
    return { cancelled: true, channels: [], wavBytes: null };
  }

  const activeSlots = config.slots.filter(
    (s) => s.enabled && s.mix > 0.001 && isRealtimeMasteringEffect(s.effect)
  );
  const totalSteps = activeSlots.length + 4; // Pre + N slots + Post/Ceiling + Dither + WAV
  let completedSteps = 0;

  const emitProgress = (stage: string, slotIndex?: number) => {
    const pct = Math.min(100, Math.round((completedSteps / totalSteps) * 100));
    onProgress?.({ pct, stage, slotIndex, totalSlots: activeSlots.length });
  };

  emitProgress('init');

  // 1. Master Pre (Input Gain, Trim, Pan M/S, Mono, Swap L/R)
  const preSpec: MasteringTrackPre = {
    inputGainDb: config.pre.inputGainDb,
    outputGainDb: 0,
    trimDb: config.pre.trimDb,
    outputTrimDb: [0, 0],
    pan: config.pre.pan,
    mono: config.pre.mono,
    swapLR: config.pre.swapLR,
  };
  let current: Float32Array[] = applyMasteringPre(sourceChannels, preSpec);
  completedSteps++;
  emitProgress('master-pre');
  if (await checkCancelled()) {
    current = [];
    return { cancelled: true, channels: [], wavBytes: null };
  }

  // 2. Active slots in exact order with Wet/Dry blending
  for (let i = 0; i < activeSlots.length; i++) {
    const slot = activeSlots[i];
    emitProgress(`slot:${slot.effect}`, i);
    if (await checkCancelled()) {
      current = [];
      return { cancelled: true, channels: [], wavBytes: null };
    }

    const dry = current;
    const wet = runSlotOfflineDsp(dry, sampleRate, slot);

    if (await checkCancelled()) {
      current = [];
      return { cancelled: true, channels: [], wavBytes: null };
    }

    const usesInternalMix =
      slot.effect === 'multiband' ||
      slot.effect === 'echo' ||
      slot.effect === 'reverb' ||
      (slot.effect === 'flanger' && Boolean(slot.params?.throughZero));
    current = usesInternalMix ? wet : blendMasteringWetDry(dry, wet, slot.mix);
    completedSteps++;
    emitProgress(`slot:${slot.effect}:done`, i);
  }

  // 3. Master Post (Output Gain, Output Trim, optional 0.0 dBFS Sample Peak ceiling)
  // NOTE: Codec Preview, Gain Match, Delta, Solo, Bypass, Dim, Reference ne sont JAMAIS appliqués ici.
  const postSpec: MasteringTrackPre = {
    inputGainDb: 0,
    outputGainDb: config.post.outputGainDb,
    trimDb: [0, 0],
    outputTrimDb: config.post.outputTrimDb,
    pan: 0,
    mono: false,
    swapLR: false,
  };
  current = applyMasteringPre(current, postSpec);
  if (config.post.ceilingEnabled) {
    current = applyMasterCeiling(current);
  }
  completedSteps++;
  emitProgress('master-post');
  if (await checkCancelled()) {
    current = [];
    return { cancelled: true, channels: [], wavBytes: null };
  }

  // 4. Optional 16-bit TPDF dithering (jamais en 24 ou 32 bits flottants)
  if (config.bitDepth === 16 && config.dither) {
    const rng = config.ditherSeed !== undefined ? createSplitMix32(config.ditherSeed) : Math.random;
    const len = current[0]?.length ?? 0;
    const dithered = current.map((ch) => new Float32Array(ch.length));
    const lsb = 1 / 32768;
    for (let off = 0; off < len; off += chunkSize) {
      const end = Math.min(len, off + chunkSize);
      for (let c = 0; c < current.length; c++) {
        const src = current[c];
        const dst = dithered[c];
        for (let i = off; i < end; i++) {
          const v = src[i] + (rng() - rng()) * lsb;
          dst[i] = v > 1 ? 1 : v < -1 ? -1 : v;
        }
      }
      if (await checkCancelled()) {
        current = [];
        return { cancelled: true, channels: [], wavBytes: null };
      }
    }
    current = dithered;
  }
  completedSteps++;
  emitProgress('dither');

  if (await checkCancelled()) {
    current = [];
    return { cancelled: true, channels: [], wavBytes: null };
  }

  // 5. Encodage final (WAV 16/24/32 bits, FLAC, MP3, OGG) via encodeAudioDocument existant
  const format: AudioExportFormat = config.format ?? 'wav';
  const encoded = await encodeAudioDocument(current, sampleRate, {
    format,
    fileName: 'z-master',
    exportSelectionOnly: false,
    wavBitDepth: config.bitDepth,
    flacCompression: config.flacCompression ?? 2,
    mp3Bitrate: config.mp3Bitrate ?? 320,
    oggQuality: config.oggQuality ?? 6,
  });
  const wavBytes = encoded.bytes;
  if (shouldCancel()) {
    current = [];
    return { cancelled: true, channels: [], wavBytes: null };
  }

  completedSteps = totalSteps;
  emitProgress('done');
  return {
    cancelled: false,
    channels: current,
    wavBytes,
    mimeType: encoded.mimeType,
    extension: encoded.extension,
  };
}
