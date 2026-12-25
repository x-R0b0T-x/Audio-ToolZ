/**
 * Registre unique des états neutres universels d'Audio ToolZ V2.0 (LOT 6.3).
 *
 * Règle fondamentale :
 * - « Neutre » signifie que le signal audio traverse l'effet/module SANS altération
 *   (gain unitaire 0 dB, aucune compression/limitation/saturation/modulation/réverbération/écho,
 *   aucun décalage de phase parasite ni clic à l'activation).
 * - Ce registre prépare également la future bibliothèque de presets (LOT 6.5) via
 *   `EffectPresetEntry<T>` : chaque effet pourra proposer un état neutre (`id: 'neutral'`)
 *   suivi de presets modifiables après chargement sans créer de système parallèle.
 */

import type { Dynamics } from './advancedDsp';
import { DEFAULT_DEESSER_SETTINGS, type DeesserSettings } from './deesserDsp';
import { DEFAULT_DELAY_SETTINGS, type DelaySettings } from './delayDsp';
import { NEUTRAL_LIMITER_SETTINGS, type LimiterSettings } from './limiterDsp';
import type { ModulationSettings } from './modulationDsp';
import type { BassControlParams, MaximizerParams, UnlimiterParams } from './ozoneModulesDsp';
import { NEUTRAL_REVERB } from './reverbNeutral.mjs';
import { DEFAULT_REVIVER_SETTINGS, type ReviverSettings } from './reviverDsp';
import { DEFAULT_VOX_SETTINGS, type VoxSettings } from './voxDsp';
import { DEFAULT_SOFTCLIP_SETTINGS, type SoftClipSettings } from './softClipDsp';
import {
  createNeutralMultibandSettings,
  NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
  type MultibandMonsterSettings,
} from './multibandMonsterCore';
import { DEFAULT_STEREO_SETTINGS, type StereoImagerSettings } from './stereoImagerDsp';
import { DEFAULT_TRANSIENT_SETTINGS, type TransientShaperSettings } from './transientShaperDsp';
import type { RealtimeMasteringEffectId } from './masteringRackController';

/**
 * Contrat préparatoire LOT 6.5 : un preset générique (dont l'état neutre),
 * compatible avec tous les effets existants et futurs ainsi qu'avec le futur
 * menu burger individuel de chaque module dans Z-Mastering.
 *
 * Règle obligatoire pour tout effet existant ou futur d'Audio ToolZ :
 * 1. Posséder un état neutre réel dans le DSP (aucune altération audible).
 * 2. S'initialiser à l'état neutre par défaut (sans écraser les projets existants).
 * 3. Exposer des presets compatibles `EffectPresetEntry<T>` (catégorie, description, neutre).
 * 4. S'intégrer dans Z-Mastering lorsqu'un traitement temps réel/export est pertinent.
 */
export interface EffectPresetEntry<T> {
  readonly id: string;
  readonly labelFr: string;
  readonly labelEn: string;
  readonly categoryFr?: string;
  readonly categoryEn?: string;
  readonly descriptionFr?: string;
  readonly descriptionEn?: string;
  readonly isNeutral?: boolean;
  readonly params: Readonly<T>;
}

/**
 * État léger de suivi de preset par instance de module (slotUid) pour le futur
 * menu burger individuel dans Z-Mastering (LOT 6.5) :
 * - Strictement isolé par module (ne modifie jamais un autre slot).
 * - Permet d'identifier le preset actif, de signaler une modification manuelle
 *   (`isCustomized`), de revenir à l'état neutre ou de recharger le preset d'origine.
 */
export interface ModulePresetSelectionState {
  readonly activePresetId: string | null;
  readonly lastSelectedPresetId: string | null;
  readonly isCustomized: boolean;
}

export const INITIAL_MODULE_PRESET_STATE: Readonly<ModulePresetSelectionState> = Object.freeze({
  activePresetId: 'neutral',
  lastSelectedPresetId: 'neutral',
  isCustomized: false,
});

export function createNeutralPresetEntry<T>(params: Readonly<T>): EffectPresetEntry<T> {
  return {
    id: 'neutral',
    labelFr: 'Neutre (aucun traitement)',
    labelEn: 'Neutral (no processing)',
    categoryFr: 'Base',
    categoryEn: 'Base',
    descriptionFr: 'État initial transparent sans altération du signal audio.',
    descriptionEn: 'Transparent initial state with no audio signal alteration.',
    isNeutral: true,
    params,
  };
}

// --- Modules natifs Z-Mastering ---

export const NEUTRAL_MAXIMIZER_PARAMS: Readonly<MaximizerParams> = Object.freeze({
  mode: 'IRC-Transparent',
  gainDb: 0,
  ceilingDb: 0,
  truePeak: false,
  character: 5.0,
  upwardCompressDb: 0,
  softClipPct: 0,
  softClipMode: 'M',
  transientEmphasisPct: 0,
  stereoLinkTransient: 50,
  stereoLinkSustain: 50,
});

export const NEUTRAL_BASS_CONTROL_PARAMS: Readonly<BassControlParams> = Object.freeze({
  cutoffHz: 120,
  soloBass: false,
  zoomPct: 200,
  balanceDb: 0,
  punchDb: 0,
  sustainEnabled: false,
  sustainThresholdDb: -18.0,
  sustainPct: 0,
  sustainTone: 65,
  peakEnabled: false,
  peakThresholdDb: 0,
  peakTone: 35,
});

export const NEUTRAL_UNLIMITER_PARAMS: Readonly<UnlimiterParams> = Object.freeze({
  amountPct: 0,
  thresholdDb: 0,
  inputGainDb: 0,
  outputGainDb: 0,
});

// --- Effets Audio ToolZ (autonomes + Live Audio Rack + Z-Mastering) ---

export const NEUTRAL_COMPRESSOR_PARAMS: Readonly<Dynamics> = Object.freeze({
  mode: 'compressor',
  input: 0,
  ceiling: 0,
  threshold: 0,
  ratio: 1,
  knee: 0,
  attack: 10,
  release: 120,
  makeup: 0,
});

export const NEUTRAL_LIMITER_PARAMS: Readonly<LimiterSettings> = Object.freeze({
  ...NEUTRAL_LIMITER_SETTINGS,
  inputGainDb: 0,
  ceilingDb: 0,
  truePeak: false,
  autoRelease: false,
});

export const NEUTRAL_SOFTCLIP_PARAMS: Readonly<SoftClipSettings> = Object.freeze({
  ...DEFAULT_SOFTCLIP_SETTINGS,
  driveDb: 0,
  thresholdDb: 0,
  outputGainDb: 0,
  mix: 100,
});

export const NEUTRAL_STEREO_PARAMS: Readonly<StereoImagerSettings> = Object.freeze({
  ...DEFAULT_STEREO_SETTINGS,
  crossovers: [...DEFAULT_STEREO_SETTINGS.crossovers] as [number, number, number],
  widths: [0, 0, 0, 0] as [number, number, number, number],
  stereoize: false,
  stereoizeAmount: 0,
});

export const NEUTRAL_DEESSER_PARAMS: Readonly<DeesserSettings> = Object.freeze({
  ...DEFAULT_DEESSER_SETTINGS,
  processing: 0,
  listenMode: 'normal',
});

export const NEUTRAL_TRANSIENT_PARAMS: Readonly<TransientShaperSettings> = Object.freeze({
  ...DEFAULT_TRANSIENT_SETTINGS,
  attack: 0,
  pump: 0,
  sustain: 0,
  clip: false,
  outputGain: 0,
});

export const NEUTRAL_REVIVER_PARAMS: Readonly<ReviverSettings> = Object.freeze({
  ...DEFAULT_REVIVER_SETTINGS,
  input: 0,
  shape: 0,
  life: 0,
  mix: 0,
  output: 0,
  oversample: false,
});

export const NEUTRAL_VOX_PARAMS: Readonly<VoxSettings> = Object.freeze({
  mode: DEFAULT_VOX_SETTINGS.mode,
  macros: Object.freeze({ ...DEFAULT_VOX_SETTINGS.macros }),
  modules: DEFAULT_VOX_SETTINGS.modules.map((m) => ({ ...m, params: { ...m.params } })),
  outputGainDb: 0,
});

export const NEUTRAL_CHORUS_PARAMS: Readonly<ModulationSettings> = Object.freeze({
  kind: 'chorus',
  rateHz: 0.05,
  depth: 0,
  delayMs: 5.0,
  feedback: 0,
  voices: 1,
  spread: 0,
  throughZero: false,
  mix: 0,
});

export const NEUTRAL_FLANGER_PARAMS: Readonly<ModulationSettings> = Object.freeze({
  kind: 'flanger',
  rateHz: 0.05,
  depth: 0,
  delayMs: 0.1,
  feedback: 0,
  voices: 1,
  spread: 0,
  throughZero: false,
  mix: 0,
});

export const NEUTRAL_DELAY_PARAMS: Readonly<DelaySettings> = Object.freeze({
  ...DEFAULT_DELAY_SETTINGS,
  mode: 'stereo',
  wet: 0,
  ducking: 0,
  pan: 0,
  width: 100,
});

export const NEUTRAL_REVERB_PARAMS: Readonly<Record<string, unknown>> = Object.freeze({
  ...NEUTRAL_REVERB,
});

export const NEUTRAL_MULTIBAND_PARAMS: Readonly<MultibandMonsterSettings> = Object.freeze(
  NEUTRAL_MULTIBAND_MONSTER_SETTINGS
);

// --- Effets hors ligne / utilitaires autonomes ---

export const NEUTRAL_CLICK_PARAMS = Object.freeze({
  tolerance: 1800,
  maxMs: 4,
  popStrength: 0,
  decrackle: 0,
  stereoVinyl: true,
  diffMode: false,
});

export const NEUTRAL_DENOISER_PARAMS = Object.freeze({
  reduction: 0,
  sens: 20,
});

export const NEUTRAL_PITCHER_PARAMS = Object.freeze({
  speed: 1,
  pitch: 0,
});

/**
 * Retourne un clone neuf des paramètres strictement neutres pour n'importe quel
 * module temps réel du Live Audio Rack / Z-Mastering.
 */
export function getNeutralMasteringSlotParams(
  effect: RealtimeMasteringEffectId
): Record<string, unknown> {
  switch (effect) {
    case 'eq':
      return { sections: [] };
    case 'limiter':
    case 'filter':
      return { ...NEUTRAL_LIMITER_PARAMS };
    case 'compressor':
      return { ...NEUTRAL_COMPRESSOR_PARAMS };
    case 'softclip':
      return { ...NEUTRAL_SOFTCLIP_PARAMS };
    case 'multiband':
      return createNeutralMultibandSettings(3) as unknown as Record<string, unknown>;
    case 'stereo':
      return {
        ...NEUTRAL_STEREO_PARAMS,
        crossovers: [...NEUTRAL_STEREO_PARAMS.crossovers],
        widths: [...NEUTRAL_STEREO_PARAMS.widths],
      };
    case 'deesser':
      return { ...NEUTRAL_DEESSER_PARAMS };
    case 'transient':
      return { ...NEUTRAL_TRANSIENT_PARAMS };
    case 'reviver':
      return { ...NEUTRAL_REVIVER_PARAMS };
    case 'vox':
      return {
        mode: NEUTRAL_VOX_PARAMS.mode,
        macros: { ...NEUTRAL_VOX_PARAMS.macros },
        modules: NEUTRAL_VOX_PARAMS.modules.map((m) => ({ ...m, params: { ...m.params } })),
        outputGainDb: 0,
      };
    case 'chorus':
      return { ...NEUTRAL_CHORUS_PARAMS };
    case 'flanger':
      return { ...NEUTRAL_FLANGER_PARAMS };
    case 'echo':
      return { ...NEUTRAL_DELAY_PARAMS };
    case 'reverb':
      return { ...NEUTRAL_REVERB_PARAMS };
    case 'maximizer':
      return { ...NEUTRAL_MAXIMIZER_PARAMS };
    case 'bass-control':
      return { ...NEUTRAL_BASS_CONTROL_PARAMS };
    case 'unlimiter':
      return { ...NEUTRAL_UNLIMITER_PARAMS };
  }
}
