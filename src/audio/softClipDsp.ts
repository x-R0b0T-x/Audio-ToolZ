/**
 * Z-Clipper — cœur DSP partagé : Soft Clip et Hard Clip.
 *
 * Suréchantillonnage FIR polyphasé 2x/4x avec filtrage anti-repliement.
 * Latence fixe du chemin suréchantillonné : 12 échantillons nominaux.
 * Les anciens presets `oversample: true/false` restent compatibles (2x / 1x).
 */

export type SoftClipMode = 'soft' | 'hard';
export type SoftClipCurve = 'soft' | 'warm' | 'tight' | 'hard';
export type SoftClipOversamplingFactor = 1 | 2 | 4;

export interface SoftClipSettings {
  driveDb: number;
  thresholdDb: number;
  outputGainDb: number;
  mode?: SoftClipMode;
  curve: SoftClipCurve;
  /** Compatibilité historique : true = 2x, false = 1x. */
  oversample: boolean;
  /** Nouveau réglage explicite ; prioritaire sur `oversample` lorsqu'il est valide. */
  oversamplingFactor?: SoftClipOversamplingFactor;
  mix: number;
}

export const DEFAULT_SOFTCLIP_SETTINGS: SoftClipSettings = {
  driveDb: 0,
  thresholdDb: 0,
  outputGainDb: 0,
  mode: 'soft',
  curve: 'soft',
  oversample: true,
  oversamplingFactor: 2,
  mix: 100,
};

export interface SoftClipRenderResult {
  channels: Float32Array[];
  maxGrDb: number;
}

const OVERSAMPLING_LATENCY_SAMPLES = 12;
const INTERPOLATOR_TAPS_2X = 17;
const INTERPOLATOR_TAPS_4X = 33;
const DECIMATOR_TAPS_2X = 33;
const DECIMATOR_TAPS_4X = 65;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** FIR passe-bas fenêtré Blackman, normalisé à gain DC unitaire. */
function createLowpass(taps: number, cutoffCyclesPerSample: number): Float64Array {
  const coeffs = new Float64Array(taps);
  const center = (taps - 1) / 2;
  let sum = 0;

  for (let i = 0; i < taps; i++) {
    const x = i - center;
    const sinc = Math.abs(x) < 1e-12
      ? 2 * cutoffCyclesPerSample
      : Math.sin(2 * Math.PI * cutoffCyclesPerSample * x) / (Math.PI * x);
    const window = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1))
      + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    coeffs[i] = sinc * window;
    sum += coeffs[i];
  }

  if (Math.abs(sum) > 1e-12) {
    for (let i = 0; i < taps; i++) coeffs[i] /= sum;
  }
  return coeffs;
}

function createInterpolationPhases(factor: 2 | 4, taps: number): Float64Array[] {
  const highRateCoeffs = new Float64Array(taps);
  const center = (taps - 1) / 2;

  for (let i = 0; i < taps; i++) {
    const x = (i - center) / factor;
    const sinc = Math.abs(x) < 1e-12 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const window = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1))
      + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    highRateCoeffs[i] = sinc * window;
  }

  const phases: Float64Array[] = [];
  for (let phase = 0; phase < factor; phase++) {
    const count = Math.ceil((taps - phase) / factor);
    const coeffs = new Float64Array(count);
    let sum = 0;
    for (let k = 0; k < count; k++) {
      const value = highRateCoeffs[phase + k * factor];
      coeffs[k] = value;
      sum += value;
    }
    if (Math.abs(sum) > 1e-12) {
      for (let k = 0; k < count; k++) coeffs[k] /= sum;
    }
    phases.push(coeffs);
  }
  return phases;
}

const INTERPOLATOR_2X = createInterpolationPhases(2, INTERPOLATOR_TAPS_2X);
const INTERPOLATOR_4X = createInterpolationPhases(4, INTERPOLATOR_TAPS_4X);
const DECIMATOR_2X = createLowpass(DECIMATOR_TAPS_2X, 0.225);
const DECIMATOR_4X = createLowpass(DECIMATOR_TAPS_4X, 0.1125);

export function sanitizeSoftClipSettings(
  raw?: Partial<SoftClipSettings> | Record<string, unknown>
): SoftClipSettings {
  const r = (raw ?? {}) as Partial<SoftClipSettings>;
  const mode: SoftClipMode = r.mode === 'hard' ? 'hard' : 'soft';
  const curve: SoftClipCurve =
    r.curve === 'hard' || r.curve === 'tight'
      ? 'tight'
      : r.curve === 'warm' || r.curve === 'soft'
        ? r.curve
        : DEFAULT_SOFTCLIP_SETTINGS.curve;

  const requestedFactor = r.oversamplingFactor;
  const hasValidFactor = requestedFactor === 1 || requestedFactor === 2 || requestedFactor === 4;
  const factor: SoftClipOversamplingFactor =
    hasValidFactor && (typeof r.oversample !== 'boolean' || r.oversample === (requestedFactor > 1))
      ? requestedFactor
      : typeof r.oversample === 'boolean'
        ? (r.oversample ? 2 : 1)
        : DEFAULT_SOFTCLIP_SETTINGS.oversamplingFactor!;

  return {
    mode,
    driveDb: Number.isFinite(Number(r.driveDb)) ? clamp(Number(r.driveDb), 0, 24) : DEFAULT_SOFTCLIP_SETTINGS.driveDb,
    thresholdDb: Number.isFinite(Number(r.thresholdDb))
      ? clamp(Number(r.thresholdDb), -18, 0)
      : DEFAULT_SOFTCLIP_SETTINGS.thresholdDb,
    outputGainDb: Number.isFinite(Number(r.outputGainDb))
      ? clamp(Number(r.outputGainDb), -12, 12)
      : DEFAULT_SOFTCLIP_SETTINGS.outputGainDb,
    curve,
    oversample: factor > 1,
    oversamplingFactor: factor,
    mix: Number.isFinite(Number(r.mix)) ? clamp(Number(r.mix), 0, 100) : DEFAULT_SOFTCLIP_SETTINGS.mix,
  };
}

export function isSoftClipNeutral(settings: SoftClipSettings): boolean {
  return (
    settings.mix <= 0.001 ||
    (settings.mode !== 'hard' &&
      settings.driveDb <= 0.001 &&
      settings.thresholdDb >= -0.001 &&
      Math.abs(settings.outputGainDb) <= 0.001)
  );
}

export function getSoftClipLatencySamples(
  settings: Pick<SoftClipSettings, 'oversample' | 'oversamplingFactor'>
): number {
  const factor = settings.oversamplingFactor ?? (settings.oversample ? 2 : 1);
  return factor > 1 ? OVERSAMPLING_LATENCY_SAMPLES : 0;
}

export function softClipSample(x: number, curve: SoftClipCurve, threshLin: number): number {
  const t = threshLin > 1e-6 ? threshLin : 1e-6;
  const u = x / t;

  if (curve === 'warm') {
    if (u >= 1.5) return t;
    if (u <= -1.5) return -t;
    return t * (u - (4 / 27) * u * u * u);
  }

  if (curve === 'tight' || curve === 'hard') {
    const absU = Math.abs(u);
    const knee = 0.7;
    if (absU <= knee) return x;
    const shaped = knee + (1 - knee) * Math.tanh((absU - knee) / (1 - knee));
    return (u < 0 ? -shaped : shaped) * t;
  }

  return t * Math.tanh(u);
}

function shapeClipSample(
  x: number,
  mode: SoftClipMode | undefined,
  curve: SoftClipCurve,
  threshold: number
): number {
  const t = threshold > 1e-6 ? threshold : 1e-6;
  if (mode === 'hard') return clamp(x, -t, t);
  return softClipSample(x, curve, t);
}

export function softClipTransferLinear(x: number, settings: SoftClipSettings): number {
  const s = sanitizeSoftClipSettings(settings);
  const driveLin = Math.pow(10, s.driveDb / 20);
  const threshLin = Math.pow(10, s.thresholdDb / 20);
  const outLin = Math.pow(10, s.outputGainDb / 20);
  const wet = s.mix / 100;
  const shaped = shapeClipSample(x * driveLin, s.mode, s.curve, threshLin) * outLin;
  return x * (1 - wet) + shaped * wet;
}

export function softClipTransferDb(inDb: number, settings: SoftClipSettings): number {
  const x = Math.pow(10, clamp(inDb, -96, 6) / 20);
  const y = Math.abs(softClipTransferLinear(x, settings));
  return y > 1e-6 ? 20 * Math.log10(y) : -120;
}

/**
 * Rendu hors ligne : interpolateur FIR polyphasé avant la non-linéarité,
 * puis FIR passe-bas après celle-ci pour réduire l'aliasing.
 * En 2x/4x, le rendu hors ligne purge et recadre exactement la latence FIR
 * de 12 échantillons (sortie alignée à l'échantillon 0, longueur exacte `n`).
 * `getSoftClipLatencySamples` conserve 12 pour le chemin temps réel causal du Worklet.
 */
export function processSoftClip(
  channels: Float32Array[],
  sampleRate: number,
  rawSettings: Partial<SoftClipSettings>
): SoftClipRenderResult {
  const n = channels[0]?.length ?? 0;
  if (!Number.isFinite(sampleRate) || sampleRate < 1 || channels.some((ch) => ch.length !== n)) {
    throw new Error('Paramètres audio invalides pour Z-Clipper');
  }

  const s = sanitizeSoftClipSettings(rawSettings);
  if (n === 0) {
    return { channels: channels.map(() => new Float32Array(0)), maxGrDb: 0 };
  }

  // Chemin neutre strict (mix=0 ou état neutre) : copie bit-exacte sans décalage ni changement de longueur.
  if (isSoftClipNeutral(s)) {
    return {
      channels: channels.map((channel) => new Float32Array(channel)),
      maxGrDb: 0,
    };
  }
  const driveLin = Math.pow(10, s.driveDb / 20);
  const threshLin = Math.pow(10, s.thresholdDb / 20);
  const outLin = Math.pow(10, s.outputGainDb / 20);
  const wet = s.mix / 100;
  const dry = 1 - wet;
  const factor = s.oversamplingFactor ?? (s.oversample ? 2 : 1);
  const coeffs = factor === 4 ? DECIMATOR_4X : factor === 2 ? DECIMATOR_2X : null;
  const taps = coeffs?.length ?? 0;
  let maxGrDb = 0;

  const out = channels.map((ch) => {
    const dst = new Float32Array(n);
    if (factor === 1 || !coeffs) {
      for (let i = 0; i < n; i++) {
        const driven = ch[i] * driveLin;
        const shaped = shapeClipSample(driven, s.mode, s.curve, threshLin);
        const y = ch[i] * dry + shaped * outLin * wet;
        dst[i] = Number.isFinite(y) ? y : 0;
        const a = Math.abs(driven);
        const b = Math.abs(shaped);
        if (a > 1e-5 && b < a) maxGrDb = Math.max(maxGrDb, 20 * Math.log10(a / Math.max(1e-6, b)));
      }
      return dst;
    }

    const interpolationPhases = factor === 4 ? INTERPOLATOR_4X : INTERPOLATOR_2X;
    const interpolationTaps = factor === 4 ? INTERPOLATOR_TAPS_4X : INTERPOLATOR_TAPS_2X;
    const inputHistory = new Float32Array(interpolationTaps);
    const outputHistory = new Float32Array(taps);
    let inputWrite = 0;
    let outputWrite = 0;
    const totalSteps = n + OVERSAMPLING_LATENCY_SAMPLES;

    for (let i = 0; i < totalSteps; i++) {
      const x = i < n ? ch[i] : 0;
      const driven = x * driveLin;
      inputHistory[inputWrite] = driven;
      let shaped = 0;

      for (let phase = 0; phase < factor; phase++) {
        const phaseCoeffs = interpolationPhases[phase];
        let interpolated = 0;
        for (let k = 0; k < phaseCoeffs.length; k++) {
          let read = inputWrite - k;
          if (read < 0) read += interpolationTaps;
          interpolated += phaseCoeffs[k] * inputHistory[read];
        }

        const highRateSample = shapeClipSample(interpolated, s.mode, s.curve, threshLin);
        outputHistory[outputWrite] = highRateSample;
        outputWrite++;
        if (outputWrite >= taps) outputWrite = 0;

        // On ne conserve que la phase 0, après le FIR de décimation.
        if (phase === 0) {
          let filtered = 0;
          let read = outputWrite === 0 ? taps - 1 : outputWrite - 1;
          for (let k = 0; k < taps; k++) {
            filtered += coeffs[k] * outputHistory[read];
            read--;
            if (read < 0) read = taps - 1;
          }
          shaped = filtered;
        }
      }

      inputWrite++;
      if (inputWrite >= interpolationTaps) inputWrite = 0;

      if (i >= OVERSAMPLING_LATENCY_SAMPLES) {
        const outIdx = i - OVERSAMPLING_LATENCY_SAMPLES;
        const drySample = ch[outIdx];
        const a = Math.abs(drySample * driveLin);
        const b = Math.abs(shaped);
        if (a > 1e-5 && b < a) maxGrDb = Math.max(maxGrDb, 20 * Math.log10(a / Math.max(1e-6, b)));

        const y = drySample * dry + shaped * outLin * wet;
        dst[outIdx] = Number.isFinite(y) ? y : 0;
      }
    }
    return dst;
  });

  return { channels: out, maxGrDb };
}
