/**
 * Z-VoX — Chaîne vocale modulaire complète (V2.1).
 *
 * Principe architectural : ZÉRO moteur DSP concurrent.
 * Z-VoX orchestre exclusivement les moteurs Audio ToolZ existants :
 * - `eq`         → `equalize` (advancedDsp.ts)
 * - `deesser`    → `renderDeesserSlice` (deesserDsp.ts)
 * - `compressor` → `dynamics` mode 'compressor' (advancedDsp.ts)
 * - `clipper`    → `processSoftClip` (softClipDsp.ts)
 * - `delay`      → `processDelay` (delayDsp.ts)
 * - `reverb`     → `renderReverb` (reverb.mjs)
 *
 * Contrat : ordre DSP === ordre exact de `modules[]`.
 * Zéro double Wet/Dry : chaque module applique son propre mix slot une seule fois.
 */

import { bandsDefault, dynamics, equalize, type Band, type Dynamics } from './advancedDsp';
import { DEFAULT_DEESSER_SETTINGS, renderDeesserSlice, sanitizeDeesserSettings } from './deesserDsp';
import { DEFAULT_DELAY_SETTINGS, processDelay, sanitizeDelaySettings } from './delayDsp';
import { applyModulation } from './modulationDsp';
import { renderReverb, reverbSettings } from './reverb.mjs';
import { NEUTRAL_REVERB } from './reverbNeutral.mjs';
import { DEFAULT_SOFTCLIP_SETTINGS, processSoftClip, sanitizeSoftClipSettings } from './softClipDsp';
import { DEFAULT_STEREO_SETTINGS, renderStereoImagerWindow } from './stereoImagerDsp';

export type VoxMode = 'simple' | 'advanced';
export type VoxModuleId = 'eq' | 'deesser' | 'compressor' | 'clipper' | 'delay' | 'reverb';
export type VoxSfxType = 'sat' | 'mic' | 'radio' | 'telephone' | 'amp' | 'chorus' | 'phaser' | 'widen';

export interface VoxMacros {
  clarity: number;   // 0..100
  presence: number;  // 0..100
  dynamics: number;  // 0..100
  warmth: number;    // 0..100
  space: number;     // 0..100
  intensity: number; // 0..100 (global scale; 0 = neutral bit-exact)
}

export interface VoxModuleSlot {
  id: VoxModuleId;
  enabled: boolean;
  mix: number; // 0..100
  params: Record<string, unknown>;
}

export interface VoxSettings {
  mode: VoxMode;
  macros: VoxMacros;
  modules: VoxModuleSlot[];
  inputGainDb?: number; // -12..+12 dB
  outputGainDb: number; // -12..+12 dB
}

export interface VoxRenderResult {
  channels: Float32Array[];
  appliedModules: VoxModuleId[];
  maxPeakDb: number;
}

export const DEFAULT_VOX_MACROS: Readonly<VoxMacros> = Object.freeze({
  clarity: 0,
  presence: 0,
  dynamics: 0,
  warmth: 0,
  space: 0,
  intensity: 0,
});

export const DEFAULT_VOX_MODULE_ORDER: readonly VoxModuleId[] = [
  'eq',
  'deesser',
  'compressor',
  'clipper',
  'delay',
  'reverb',
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function createNeutralVoxModules(): VoxModuleSlot[] {
  return [
    { id: 'eq', enabled: false, mix: 100, params: { lowCutDb: 0, lowMidDb: 0, presenceDb: 0, airDb: 0 } },
    { id: 'deesser', enabled: false, mix: 100, params: { ...DEFAULT_DEESSER_SETTINGS, mix: 100 } },
    {
      id: 'compressor',
      enabled: false,
      mix: 100,
      params: { mode: 'compressor', input: 0, threshold: 0, ratio: 1, knee: 0, attack: 10, release: 120, makeup: 0, ceiling: 0 },
    },
    { id: 'clipper', enabled: false, mix: 100, params: { ...DEFAULT_SOFTCLIP_SETTINGS, mix: 100 } },
    { id: 'delay', enabled: false, mix: 100, params: { ...DEFAULT_DELAY_SETTINGS, mode: 'stereo', wet: 0, globalMix: 100 } },
    { id: 'reverb', enabled: false, mix: 100, params: { ...NEUTRAL_REVERB, reflections: 0, reverb: 0, globalMix: 100 } },
  ];
}

export const DEFAULT_VOX_SETTINGS: VoxSettings = {
  mode: 'simple',
  macros: { ...DEFAULT_VOX_MACROS },
  modules: createNeutralVoxModules(),
  inputGainDb: 0,
  outputGainDb: 0,
};

export interface VoxPreset {
  id: string;
  labelFr: string;
  labelEn: string;
  macros: VoxMacros;
  outputGainDb: number;
}

export const VOX_PRESETS: readonly VoxPreset[] = [
  {
    id: 'pop-lead',
    labelFr: 'Pop Lead Moderne',
    labelEn: 'Modern Pop Lead',
    macros: { clarity: 62, presence: 58, dynamics: 64, warmth: 38, space: 42, intensity: 85 },
    outputGainDb: 0,
  },
  {
    id: 'rap-punch',
    labelFr: 'Rap Punch & Présence',
    labelEn: 'Punchy Rap Vocal',
    macros: { clarity: 55, presence: 72, dynamics: 78, warmth: 48, space: 22, intensity: 90 },
    outputGainDb: 0.5,
  },
  {
    id: 'podcast',
    labelFr: 'Podcast Broadcast',
    labelEn: 'Broadcast Podcast',
    macros: { clarity: 78, presence: 44, dynamics: 60, warmth: 42, space: 0, intensity: 90 },
    outputGainDb: 0.5,
  },
  {
    id: 'intimate',
    labelFr: 'Voix Intime Chaleureuse',
    labelEn: 'Warm Intimate Vocal',
    macros: { clarity: 35, presence: 28, dynamics: 40, warmth: 66, space: 36, intensity: 75 },
    outputGainDb: 0,
  },
  {
    id: 'rock',
    labelFr: 'Rock Présent',
    labelEn: 'Present Rock Vocal',
    macros: { clarity: 48, presence: 70, dynamics: 72, warmth: 58, space: 30, intensity: 85 },
    outputGainDb: 0,
  },
  {
    id: 'neutral',
    labelFr: 'Neutre (Bypass)',
    labelEn: 'Neutral (Bypass)',
    macros: { ...DEFAULT_VOX_MACROS },
    outputGainDb: 0,
  },
];

/**
 * Construit de manière déterministe une chaîne modulaire de 7 moteurs existants
 * à partir des 6 macros du mode Simple.
 */
export function buildVoxChainFromMacros(rawMacros: Partial<VoxMacros>): VoxModuleSlot[] {
  const m: VoxMacros = {
    clarity: clamp(Number(rawMacros.clarity ?? 0) || 0, 0, 100),
    presence: clamp(Number(rawMacros.presence ?? 0) || 0, 0, 100),
    dynamics: clamp(Number(rawMacros.dynamics ?? 0) || 0, 0, 100),
    warmth: clamp(Number(rawMacros.warmth ?? 0) || 0, 0, 100),
    space: clamp(Number(rawMacros.space ?? 0) || 0, 0, 100),
    intensity: clamp(Number(rawMacros.intensity ?? 0) || 0, 0, 100),
  };
  const scale = m.intensity / 100;
  if (scale <= 0.001) return createNeutralVoxModules();

  const cl = (m.clarity / 100) * scale;
  const pr = (m.presence / 100) * scale;
  const dy = (m.dynamics / 100) * scale;
  const wm = (m.warmth / 100) * scale;
  const sp = (m.space / 100) * scale;

  return [
    {
      id: 'eq',
      enabled: cl > 0.02 || pr > 0.02 || wm > 0.02,
      mix: 100,
      params: {
        lowMidDb: -2.8 * cl + 1.8 * wm,
        presenceDb: 4.5 * pr,
        airDb: 3.5 * pr,
        lowCutDb: 0,
      },
    },
    {
      id: 'deesser',
      enabled: pr > 0.12,
      mix: 100,
      params: sanitizeDeesserSettings({
        band: 'high',
        processing: pr * 48,
        intensity: 55,
        sharpness: 55,
        mix: 100,
      }) as unknown as Record<string, unknown>,
    },
    {
      id: 'compressor',
      enabled: dy > 0.02,
      mix: 100,
      params: {
        mode: 'compressor',
        input: 0,
        threshold: -4 - dy * 18,
        ratio: 1 + dy * 3.8,
        knee: 6,
        attack: 14 - dy * 7,
        release: 150 - dy * 55,
        makeup: dy * 4.5,
        ceiling: -0.5,
      },
    },
    {
      id: 'clipper',
      enabled: wm > 0.04,
      mix: Math.round(clamp(45 + wm * 55, 0, 100)),
      params: sanitizeSoftClipSettings({
        mode: 'soft',
        curve: 'warm',
        driveDb: wm * 7.5,
        thresholdDb: -1.5 * wm,
        outputGainDb: -wm * 1.5,
        oversample: true,
        oversamplingFactor: 2,
        mix: 100,
      }) as unknown as Record<string, unknown>,
    },
    {
      id: 'delay',
      enabled: sp > 0.05,
      mix: Math.round(clamp(sp * 42, 0, 100)),
      params: sanitizeDelaySettings({
        mode: 'stereo',
        syncBpm: false,
        timeMsL: 165,
        timeMsR: 215,
        linkLR: false,
        feedback: 22 + sp * 28,
        lowCutHz: 280,
        highCutHz: 5200,
        tapeDrive: 18,
        ducking: 55,
        width: 120,
        wet: 45,
        globalMix: 100,
      }) as unknown as Record<string, unknown>,
    },
    {
      id: 'reverb',
      enabled: sp > 0.04,
      mix: Math.round(clamp(sp * 55, 0, 100)),
      params: reverbSettings({
        space: 'plate',
        engine: 'schroeder',
        size: 48 + sp * 24,
        decay: 1.2 + sp * 1.6,
        preDelay: 22,
        diffusion: 82,
        damping: 7800,
        lowCut: 240,
        modulation: 22,
        rate: 0.7,
        width: 125,
        direct: 0,
        reflections: 18,
        reverb: 38,
        ducking: 40,
        globalMix: 100,
      }) as unknown as Record<string, unknown>,
    },
  ];
}

export function isVoxNeutral(s: VoxSettings): boolean {
  if (Math.abs(s.inputGainDb ?? 0) >= 0.01) return false;
  if (Math.abs(s.outputGainDb) > 0.001) return false;
  if (s.mode === 'simple') {
    return s.macros.intensity <= 0.001 || (
      s.macros.clarity <= 0.001 &&
      s.macros.presence <= 0.001 &&
      s.macros.dynamics <= 0.001 &&
      s.macros.warmth <= 0.001 &&
      s.macros.space <= 0.001
    );
  }
  return !s.modules.some((mod) => mod.enabled && mod.mix > 0.001);
}

function mixBuffers(dry: Float32Array[], wet: Float32Array[], mixPct: number): Float32Array[] {
  const m = clamp(mixPct, 0, 100) / 100;
  if (m <= 0) return dry.map((c) => new Float32Array(c));
  if (m >= 1) return wet.map((c, i) => (c.length === dry[i].length ? c : c.subarray(0, dry[i].length)));
  return dry.map((d, c) => {
    const w = wet[c] ?? wet[0];
    const out = new Float32Array(d.length);
    for (let i = 0; i < d.length; i++) {
      out[i] = d[i] * (1 - m) + (w[i] ?? 0) * m;
    }
    return out;
  });
}

export function buildVoxEqBands(sr: number, params: Record<string, unknown>): Band[] {
  const lowShelfDb = clamp(Number(params.lowShelfDb ?? 0) || 0, -12, 12);
  const lowMidDb = clamp(Number(params.lowMidDb ?? 0) || 0, -12, 12);
  const presenceDb = clamp(Number(params.presenceDb ?? 0) || 0, -12, 12);
  const airDb = clamp(Number(params.airDb ?? 0) || 0, -12, 12);
  const lowCutHz = clamp(Number(params.lowCutHz ?? 0) || 0, 0, 1200);
  const highCutHz = clamp(Number(params.highCutHz ?? 0) || 0, 0, Math.min(20000, sr * 0.45));
  const bands: Band[] = bandsDefault(sr);
  if (lowCutHz >= 30) {
    bands[0] = { ...bands[0], type: 'highpass', frequency: lowCutHz, gainDb: 0, q: 0.707 };
  }
  if (Math.abs(lowShelfDb) > 0.001) {
    bands[1] = { ...bands[1], type: 'lowshelf', frequency: 140, gainDb: lowShelfDb, q: 0.7 };
  }
  bands[2] = { ...bands[2], frequency: 280, gainDb: lowMidDb, q: 1.1 };
  bands[5] = { ...bands[5], frequency: 3200, gainDb: presenceDb, q: 1.0 };
  if (highCutHz >= 1000 && highCutHz < sr * 0.43) {
    bands[6] = { ...bands[6], type: 'lowpass', frequency: highCutHz, gainDb: 0, q: 0.707 };
  } else {
    // AIR+ : high-shelf doux et soyeux (11,5 kHz, pente Q=0,55, gain modéré à 75 %) pour éviter l'agressivité aiguë
    bands[6] = {
      ...bands[6],
      frequency: Math.min(11500, sr * 0.42),
      gainDb: airDb * 0.75,
      q: 0.55,
      type: 'highshelf',
    };
  }
  return bands;
}

export function buildVoxSfxEqBands(sr: number, sfxType: VoxSfxType): Band[] {
  const bands: Band[] = bandsDefault(sr);
  const lpCap = (f: number) => Math.min(f, sr * 0.43);
  switch (sfxType) {
    case 'mic':
      bands[0] = { ...bands[0], type: 'highpass', frequency: 180, gainDb: 0, q: 0.707 };
      bands[4] = { ...bands[4], frequency: 2500, gainDb: 2, q: 1.0 };
      bands[6] = { ...bands[6], type: 'lowpass', frequency: lpCap(7500), gainDb: 0, q: 0.707 };
      break;
    case 'radio':
      bands[0] = { ...bands[0], type: 'highpass', frequency: 380, gainDb: 0, q: 0.707 };
      bands[4] = { ...bands[4], frequency: 1800, gainDb: 4.5, q: 1.1 };
      bands[6] = { ...bands[6], type: 'lowpass', frequency: lpCap(4200), gainDb: 0, q: 0.707 };
      break;
    case 'telephone':
      bands[0] = { ...bands[0], type: 'highpass', frequency: 480, gainDb: 0, q: 0.707 };
      bands[4] = { ...bands[4], frequency: 2000, gainDb: 5.5, q: 1.2 };
      bands[6] = { ...bands[6], type: 'lowpass', frequency: lpCap(3100), gainDb: 0, q: 0.707 };
      break;
    case 'amp':
      bands[0] = { ...bands[0], type: 'highpass', frequency: 140, gainDb: 0, q: 0.707 };
      bands[4] = { ...bands[4], frequency: 1400, gainDb: 4, q: 0.9 };
      bands[6] = { ...bands[6], type: 'lowpass', frequency: lpCap(4800), gainDb: 0, q: 0.707 };
      break;
    default:
      break;
  }
  return bands;
}

export function sanitizeVoxSettings(raw?: Partial<VoxSettings> | Record<string, unknown>): VoxSettings {
  const r = (raw ?? {}) as Partial<VoxSettings>;
  const mode: VoxMode = r.mode === 'advanced' ? 'advanced' : 'simple';
  const rawMacros = (r.macros ?? {}) as Partial<VoxMacros>;
  const macros: VoxMacros = {
    clarity: clamp(Number(rawMacros.clarity ?? 0) || 0, 0, 100),
    presence: clamp(Number(rawMacros.presence ?? 0) || 0, 0, 100),
    dynamics: clamp(Number(rawMacros.dynamics ?? 0) || 0, 0, 100),
    warmth: clamp(Number(rawMacros.warmth ?? 0) || 0, 0, 100),
    space: clamp(Number(rawMacros.space ?? 0) || 0, 0, 100),
    intensity: clamp(Number(rawMacros.intensity ?? 0) || 0, 0, 100),
  };
  const defaults = createNeutralVoxModules();
  const byId = new Map<VoxModuleId, VoxModuleSlot>(defaults.map((m) => [m.id, m]));
  let modules: VoxModuleSlot[];
  if (Array.isArray(r.modules) && r.modules.length > 0) {
    const seen = new Set<VoxModuleId>();
    modules = [];
    for (const item of r.modules) {
      if (!item || typeof item !== 'object') continue;
      const id = item.id as VoxModuleId;
      if (!byId.has(id) || seen.has(id)) continue;
      seen.add(id);
      const base = byId.get(id)!;
      modules.push({
        id,
        enabled: Boolean(item.enabled),
        mix: clamp(Number.isFinite(Number(item.mix)) ? Number(item.mix) : 100, 0, 100),
        params: { ...base.params, ...(item.params && typeof item.params === 'object' ? item.params : {}) },
      });
    }
    for (const base of defaults) {
      if (!seen.has(base.id)) modules.push(base);
    }
  } else {
    modules = defaults;
  }
  const inputGainDb = clamp(Number.isFinite(Number(r.inputGainDb)) ? Number(r.inputGainDb) : 0, -12, 12);
  const outputGainDb = clamp(Number.isFinite(Number(r.outputGainDb)) ? Number(r.outputGainDb) : 0, -12, 12);
  return { mode, macros, modules, inputGainDb, outputGainDb };
}

function runEqModule(channels: Float32Array[], sr: number, params: Record<string, unknown>): Float32Array[] {
  const lowShelfDb = clamp(Number(params.lowShelfDb ?? 0) || 0, -12, 12);
  const lowMidDb = clamp(Number(params.lowMidDb ?? 0) || 0, -12, 12);
  const presenceDb = clamp(Number(params.presenceDb ?? 0) || 0, -12, 12);
  const airDb = clamp(Number(params.airDb ?? 0) || 0, -12, 12);
  const lowCutHz = clamp(Number(params.lowCutHz ?? 0) || 0, 0, 1200);
  const highCutHz = clamp(Number(params.highCutHz ?? 0) || 0, 0, sr * 0.45);
  if (
    Math.abs(lowShelfDb) < 0.01 &&
    Math.abs(lowMidDb) < 0.01 &&
    Math.abs(presenceDb) < 0.01 &&
    Math.abs(airDb) < 0.01 &&
    lowCutHz < 30 &&
    (highCutHz < 1000 || highCutHz >= sr * 0.43)
  ) {
    return channels;
  }
  return equalize(channels, sr, buildVoxEqBands(sr, params));
}

/**
 * Exécute la chaîne Z-VoX dans l'ordre exact des modules (zéro moteur dupliqué).
 */
export function processVox(
  channels: Float32Array[],
  sampleRate: number,
  settings: VoxSettings
): VoxRenderResult {
  const n = channels[0]?.length ?? 0;
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || channels.some((c) => c.length !== n)) {
    throw new Error('Paramètres audio invalides pour Z-VoX.');
  }
  if (n === 0 || isVoxNeutral(settings)) {
    return {
      channels: channels.map((c) => new Float32Array(c)),
      appliedModules: [],
      maxPeakDb: -120,
    };
  }

  const chain = settings.mode === 'simple' ? buildVoxChainFromMacros(settings.macros) : settings.modules;
  const inGainDb = clamp(Number(settings.inputGainDb ?? 0) || 0, -12, 12);
  const inGain = Math.abs(inGainDb) >= 0.01 ? Math.pow(10, inGainDb / 20) : 1;
  let current: Float32Array[] = channels.map((c) => {
    const copy = new Float32Array(c);
    if (inGain !== 1) {
      for (let i = 0; i < copy.length; i++) copy[i] *= inGain;
    }
    return copy;
  });
  const appliedModules: VoxModuleId[] = [];

  for (const mod of chain) {
    if (!mod.enabled || mod.mix <= 0.001) continue;
    let processed: Float32Array[] | null = null;
    switch (mod.id) {
      case 'eq': {
        processed = runEqModule(current, sampleRate, mod.params);
        break;
      }
      case 'deesser': {
        const s = sanitizeDeesserSettings({ ...mod.params, mix: 100 });
        processed = renderDeesserSlice(current, sampleRate, s);
        break;
      }
      case 'compressor': {
        const p = mod.params as Partial<Dynamics>;
        const d: Dynamics = {
          mode: 'compressor',
          input: clamp(Number(p.input ?? 0) || 0, -24, 24),
          ceiling: clamp(Number(p.ceiling ?? 0) || 0, -18, 12),
          threshold: clamp(Number(p.threshold ?? -12) || 0, -60, 0),
          ratio: clamp(Number(p.ratio ?? 2.5) || 1, 1, 20),
          knee: clamp(Number(p.knee ?? 6) || 0, 0, 24),
          attack: clamp(Number(p.attack ?? 10) || 0, 0, 100),
          release: clamp(Number(p.release ?? 120) || 10, 10, 2000),
          makeup: clamp(Number(p.makeup ?? 0) || 0, -24, 24),
        };
        processed = dynamics(current, sampleRate, d).channels;
        break;
      }
      case 'clipper': {
        const sfxType = (mod.params.sfxType as VoxSfxType) ?? 'sat';
        const sfxDepth = clamp(Number(mod.params.sfxDepth ?? 60) || 0, 0, 100);
        if (sfxType === 'chorus') {
          const customRate = Number(mod.params.rateHz);
          const rateHz = Number.isFinite(customRate) && customRate >= 0.05 ? clamp(customRate, 0.05, 12) : 0.65;
          processed = applyModulation(current, sampleRate, {
            kind: 'chorus',
            rateHz,
            depth: 0.2 + (sfxDepth / 100) * 0.65,
            delayMs: 14,
            feedback: 0,
            voices: 3,
            spread: 0.75,
            mix: 1,
            throughZero: false,
          });
        } else if (sfxType === 'phaser') {
          const customRate = Number(mod.params.rateHz);
          const rateHz = Number.isFinite(customRate) && customRate >= 0.05 ? clamp(customRate, 0.05, 12) : 0.45;
          processed = applyModulation(current, sampleRate, {
            kind: 'flanger',
            rateHz,
            depth: 0.25 + (sfxDepth / 100) * 0.65,
            delayMs: 1.8,
            feedback: 0.62,
            voices: 1,
            spread: 0.5,
            mix: 1,
            throughZero: false,
          });
        } else if (sfxType === 'widen') {
          processed = renderStereoImagerWindow(
            current,
            sampleRate,
            {
              ...DEFAULT_STEREO_SETTINGS,
              stereoize: true,
              stereoizeAmount: 35 + sfxDepth * 0.65,
              stereoizeMode: 'mode2',
              stereoizeDelayMs: 6,
              widths: [0, sfxDepth * 0.5, sfxDepth * 0.85, sfxDepth * 0.7],
            },
            0,
            current[0].length
          );
        } else if (sfxType === 'mic' || sfxType === 'radio' || sfxType === 'telephone' || sfxType === 'amp') {
          const shaped = equalize(current, sampleRate, buildVoxSfxEqBands(sampleRate, sfxType));
          const s = sanitizeSoftClipSettings({ ...mod.params, mix: 100 });
          processed = processSoftClip(shaped, sampleRate, s).channels;
        } else {
          const s = sanitizeSoftClipSettings({ ...mod.params, mix: 100 });
          processed = processSoftClip(current, sampleRate, s).channels;
        }
        break;
      }
      case 'delay': {
        const rawMode = mod.params.mode === 'pingpong' ? 'ping-pong' : mod.params.mode;
        const rawWet = Number(mod.params.wet ?? 0);
        const effWet = Number.isFinite(rawWet) && rawWet > 0.001 ? rawWet : 75;
        const s = sanitizeDelaySettings({ ...mod.params, mode: rawMode, wet: effWet, globalMix: 100 });
        processed = processDelay(current, sampleRate, s, { includeTail: false }).channels;
        break;
      }
      case 'reverb': {
        const rawRev = Number(mod.params.reverb ?? 0);
        const rawRefl = Number(mod.params.reflections ?? 0);
        const hasWet = (Number.isFinite(rawRev) && rawRev > 0.001) || (Number.isFinite(rawRefl) && rawRefl > 0.001);
        const s = reverbSettings({
          ...NEUTRAL_REVERB,
          ...mod.params,
          direct: Number.isFinite(Number(mod.params.direct)) ? Number(mod.params.direct) : 100,
          reverb: hasWet ? rawRev : 65,
          reflections: hasWet ? rawRefl : 24,
          globalMix: 100,
        });
        processed = renderReverb(current, sampleRate, s, { maxTailSamples: 0 }).channels;
        break;
      }
    }
    if (processed) {
      // Préserver le nombre de canaux en cas d'entrée mono et sortie stereo de Delay
      if (processed.length > current.length) {
        current = Array.from({ length: processed.length }, (_, i) => current[i] ?? new Float32Array(current[0]));
      }
      current = mixBuffers(current, processed, mod.mix);
      appliedModules.push(mod.id);
    }
  }

  const outGain = Math.pow(10, clamp(settings.outputGainDb, -12, 12) / 20);
  let maxPeak = 0;
  for (const ch of current) {
    for (let i = 0; i < ch.length; i++) {
      const y = Number.isFinite(ch[i]) ? ch[i] * outGain : 0;
      ch[i] = y;
      const a = y < 0 ? -y : y;
      if (a > maxPeak) maxPeak = a;
    }
  }

  return {
    channels: current,
    appliedModules,
    maxPeakDb: maxPeak > 1e-6 ? 20 * Math.log10(maxPeak) : -120,
  };
}
