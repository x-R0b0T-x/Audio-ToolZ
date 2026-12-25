export type ReverbSpace = 'room' | 'hall' | 'plate' | 'chamber' | 'spring';
export type ReverbEngine = 'schroeder' | 'fdn';

export interface ReverbSettings {
  size: number;
  decay: number;
  preDelay: number;
  diffusion: number;
  damping: number;
  lowCut: number;
  modulation: number;
  rate: number;
  width: number;
  direct: number;
  reflections: number;
  reverb: number;
  space?: ReverbSpace;
  engine?: ReverbEngine;
  freeze?: boolean;
  ducking?: number;
  globalMix?: number;
}

export const REVERB_SPACES: readonly ReverbSpace[];
export const REVERB_ENGINES: readonly ReverbEngine[];
export const REVERB_SPACE_PROFILES: Readonly<Record<ReverbSpace, { combs: readonly number[]; taps: readonly number[]; aps: readonly number[]; erGain: number }>>;
export const DEFAULT_REVERB: Readonly<Required<ReverbSettings>>;
export function reverbSettings(values?: Partial<ReverbSettings>): Required<ReverbSettings>;
export function renderReverb(
  channels: Float32Array[],
  sampleRate: number,
  values?: Partial<ReverbSettings>,
  options?: { maxTailSamples?: number }
): { channels: Float32Array[]; wet: Float32Array[]; tailSamples: number };
export function applyReverbRange(
  channels: Float32Array[],
  sampleRate: number,
  start: number,
  end: number,
  values?: Partial<ReverbSettings>
): { channels: Float32Array[]; tailSamples: number };
