export type DeesserBandId = 'low-hi' | 'mid-hi' | 'high' | 'hi-end';
export type DeesserListenMode = 'normal' | 'filter' | 'diff';

export interface DeesserBandSpec {
  id: DeesserBandId;
  lowHz: number;
  highHz: number;
  openTop: boolean;
  labelFr: string;
  labelEn: string;
  rangeText: string;
}

export const DEESSER_BANDS: readonly DeesserBandSpec[] = [
  { id: 'low-hi', lowHz: 1000, highHz: 4000, openTop: false, labelFr: 'Low-Hi', labelEn: 'Low-Hi', rangeText: '1 – 4 kHz' },
  { id: 'mid-hi', lowHz: 2000, highHz: 4000, openTop: false, labelFr: 'Mid-Hi', labelEn: 'Mid-Hi', rangeText: '2 – 4 kHz' },
  { id: 'high', lowHz: 5000, highHz: 10000, openTop: false, labelFr: 'High', labelEn: 'High', rangeText: '5 – 10 kHz' },
  { id: 'hi-end', lowHz: 5000, highHz: 20000, openTop: true, labelFr: 'Hi-End', labelEn: 'Hi-End', rangeText: '5 – 20 kHz' },
] as const;

export interface DeesserSettings {
  band: DeesserBandId;
  processing: number; // 0 .. 100 % (main threshold / sensitivity control)
  intensity: number;  // 0 .. 100 % (ratio & max attenuation depth)
  sharpness: number;  // 0 .. 100 % (knee hardness & attack speed)
  listenMode: DeesserListenMode;
  mix: number;        // 0 .. 100 %
}

export const DEFAULT_DEESSER_SETTINGS: DeesserSettings = {
  band: 'high',
  processing: 0,
  intensity: 50,
  sharpness: 50,
  listenMode: 'normal',
  mix: 100,
};

export interface DeesserTelemetry {
  grHistoryDb: Float32Array;
  peakGrDb: number;
  avgGrDb: number;
  bandLevelDb: number;
}

const EPS = 1e-9;
const LOG20 = 20 / Math.LN10;
const DB_TO_LIN = Math.LN10 / 20;

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function getDeesserBandSpec(id: DeesserBandId): DeesserBandSpec {
  return DEESSER_BANDS.find((b) => b.id === id) ?? DEESSER_BANDS[2];
}

export function sanitizeDeesserSettings(raw: Partial<DeesserSettings>): DeesserSettings {
  const validBand: DeesserBandId =
    raw.band === 'low-hi' || raw.band === 'mid-hi' || raw.band === 'high' || raw.band === 'hi-end'
      ? raw.band
      : DEFAULT_DEESSER_SETTINGS.band;
  const validListen: DeesserListenMode =
    raw.listenMode === 'normal' || raw.listenMode === 'filter' || raw.listenMode === 'diff'
      ? raw.listenMode
      : DEFAULT_DEESSER_SETTINGS.listenMode;
  return {
    band: validBand,
    processing: clamp(raw.processing ?? DEFAULT_DEESSER_SETTINGS.processing, 0, 100),
    intensity: clamp(raw.intensity ?? DEFAULT_DEESSER_SETTINGS.intensity, 0, 100),
    sharpness: clamp(raw.sharpness ?? DEFAULT_DEESSER_SETTINGS.sharpness, 0, 100),
    listenMode: validListen,
    mix: clamp(raw.mix ?? DEFAULT_DEESSER_SETTINGS.mix, 0, 100),
  };
}

export function isDeesserNeutral(raw: DeesserSettings): boolean {
  const s = sanitizeDeesserSettings(raw);
  return s.listenMode === 'normal' && (s.processing <= 0.05 || s.mix <= 0.05);
}

interface BiquadCo {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

interface BiquadState {
  z1: number;
  z2: number;
}

function makeBiquad(kind: 'lp' | 'hp' | 'ap', freq: number, sampleRate: number): BiquadCo {
  const fc = Math.max(20, Math.min(sampleRate * 0.45, freq));
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const alpha = s / Math.SQRT2; // Butterworth Q = 1 / sqrt(2)
  const a0 = 1 + alpha;
  const invA0 = 1 / a0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  if (kind === 'lp') {
    b0 = (1 - c) * 0.5;
    b1 = 1 - c;
    b2 = b0;
  } else if (kind === 'hp') {
    b0 = (1 + c) * 0.5;
    b1 = -(1 + c);
    b2 = b0;
  } else {
    // 2nd-order Butterworth all-pass: exact phase match for LR4 LP + HP sum
    b0 = 1 - alpha;
    b1 = -2 * c;
    b2 = 1 + alpha;
  }
  return {
    b0: b0 * invA0,
    b1: b1 * invA0,
    b2: b2 * invA0,
    a1: (-2 * c) * invA0,
    a2: (1 - alpha) * invA0,
  };
}

function stepBiquad(x: number, co: BiquadCo, st: BiquadState): number {
  const y = co.b0 * x + st.z1;
  st.z1 = co.b1 * x - co.a1 * y + st.z2;
  st.z2 = co.b2 * x - co.a2 * y;
  return y;
}

interface ChannelSplitter {
  lpLow1: BiquadState;
  lpLow2: BiquadState;
  hpLow1: BiquadState;
  hpLow2: BiquadState;
  lpHigh1: BiquadState;
  lpHigh2: BiquadState;
  hpHigh1: BiquadState;
  hpHigh2: BiquadState;
  apHigh: BiquadState;
}

function createSplitter(): ChannelSplitter {
  const s = (): BiquadState => ({ z1: 0, z2: 0 });
  return {
    lpLow1: s(),
    lpLow2: s(),
    hpLow1: s(),
    hpLow2: s(),
    lpHigh1: s(),
    lpHigh2: s(),
    hpHigh1: s(),
    hpHigh2: s(),
    apHigh: s(),
  };
}

function coeff(ms: number, sampleRate: number): number {
  const sec = Math.max(0.00005, ms * 0.001);
  return 1 - Math.exp(-1 / (sec * sampleRate));
}

interface CoreResult {
  channels: Float32Array[];
  peakGrDb: number;
  avgGrDb: number;
  lastGrDb: number;
  bandLevelDb: number;
}

function processCore(
  source: Float32Array[],
  sampleRate: number,
  rawSettings: DeesserSettings,
  outStart: number,
  outEnd: number,
  grTrace?: Float32Array,
  allocateOutput = true,
  preRollSeconds = 0.25
): CoreResult {
  const chCount = source.length;
  const total = source[0]?.length ?? 0;
  const from = Math.max(0, Math.min(total, outStart));
  const to = Math.max(from, Math.min(total, outEnd));
  const len = to - from;
  const s = sanitizeDeesserSettings(rawSettings);

  if (chCount === 0 || len === 0 || !(sampleRate > 0)) {
    return {
      channels: allocateOutput ? source.map((ch) => ch.slice(from, to)) : [],
      peakGrDb: 0,
      avgGrDb: 0,
      lastGrDb: 0,
      bandLevelDb: -90,
    };
  }

  if (isDeesserNeutral(s)) {
    if (grTrace) grTrace.fill(0);
    return {
      channels: allocateOutput ? source.map((ch) => ch.slice(from, to)) : [],
      peakGrDb: 0,
      avgGrDb: 0,
      lastGrDb: 0,
      bandLevelDb: -90,
    };
  }

  const spec = getDeesserBandSpec(s.band);
  const useHighSplit = !spec.openTop && spec.highHz < sampleRate * 0.44;
  const lpLowCo = makeBiquad('lp', spec.lowHz, sampleRate);
  const hpLowCo = makeBiquad('hp', spec.lowHz, sampleRate);
  const lpHighCo = useHighSplit ? makeBiquad('lp', spec.highHz, sampleRate) : null;
  const hpHighCo = useHighSplit ? makeBiquad('hp', spec.highHz, sampleRate) : null;
  const apHighCo = useHighSplit ? makeBiquad('ap', spec.highHz, sampleRate) : null;

  const splitters = Array.from({ length: chCount }, createSplitter);
  const out = allocateOutput ? Array.from({ length: chCount }, () => new Float32Array(len)) : [];
  const bandBuf = new Float64Array(chCount);
  const compBuf = new Float64Array(chCount);

  // Techivation T-De-Esser 2 response curve mapping
  const procNorm = s.processing / 100;
  const intNorm = s.intensity / 100;
  const sharpNorm = s.sharpness / 100;

  const thresholdDb = -48.0 * procNorm; // 0 dB at 0% -> -48 dB at 100%
  const engage = Math.min(1, s.processing / 5.0);
  const ratio = 1.6 + Math.pow(intNorm, 1.35) * 10.4; // 1.6:1 .. 12:1
  const slope = 1 - 1 / ratio;
  const maxGrDb = 6.0 + intNorm * 18.0; // 6 .. 24 dB max attenuation
  const kneeDb = 14.0 - sharpNorm * 13.5; // 14 dB soft knee -> 0.5 dB sharp knee
  const halfKnee = kneeDb * 0.5;

  const atkMs = 3.5 - sharpNorm * 3.25; // 3.5 ms -> 0.25 ms
  const relMs = 55.0 - sharpNorm * 35.0; // 55 ms -> 20 ms
  const cDetAtk = coeff(Math.max(0.2, atkMs * 0.8), sampleRate);
  const cDetRel = coeff(Math.max(8, relMs * 0.55), sampleRate);
  const cFullEnv = coeff(16, sampleRate);
  const cGrAtk = coeff(Math.max(0.25, atkMs), sampleRate);
  const cGrRel = coeff(Math.max(12, relMs), sampleRate);

  const wetMix = s.mix / 100;
  const preRoll = Math.min(from, Math.round(sampleRate * preRollSeconds));
  const simStart = from - preRoll;

  let bandEnv = 0;
  let fullEnv = 0;
  let grSmooth = 0;
  let peakGrDb = 0;
  let sumGrDb = 0;
  let bandSqSum = 0;

  const traceLen = grTrace?.length ?? 0;

  for (let i = simStart; i < to; i++) {
    let bandDet = 0;
    let fullDet = 0;

    for (let c = 0; c < chCount; c++) {
      const x = source[c][i];
      const sp = splitters[c];
      const below = stepBiquad(stepBiquad(x, lpLowCo, sp.lpLow1), lpLowCo, sp.lpLow2);
      const aboveLow = stepBiquad(stepBiquad(x, hpLowCo, sp.hpLow1), hpLowCo, sp.hpLow2);

      let band: number;
      let complement: number;
      if (useHighSplit && lpHighCo && hpHighCo && apHighCo) {
        band = stepBiquad(stepBiquad(aboveLow, lpHighCo, sp.lpHigh1), lpHighCo, sp.lpHigh2);
        const aboveHigh = allocateOutput
          ? stepBiquad(stepBiquad(aboveLow, hpHighCo, sp.hpHigh1), hpHighCo, sp.hpHigh2)
          : 0;
        const belowAligned = allocateOutput ? stepBiquad(below, apHighCo, sp.apHigh) : 0;
        complement = belowAligned + aboveHigh;
      } else {
        band = aboveLow;
        complement = below;
      }

      if (allocateOutput) {
        bandBuf[c] = band;
        compBuf[c] = complement;
      }

      const ab = Math.abs(band);
      const af = Math.abs(x);
      if (ab > bandDet) bandDet = ab;
      if (af > fullDet) fullDet = af;
    }

    // Stereo-linked sibilance energy envelope
    bandEnv += (bandDet - bandEnv) * (bandDet > bandEnv ? cDetAtk : cDetRel);
    fullEnv += (fullDet - fullEnv) * cFullEnv;

    const bandDb = Math.log(bandEnv + EPS) * LOG20;
    const fullDb = Math.log(fullEnv + EPS) * LOG20;

    // Gentle relative sibilance bias: favors true high-frequency sibilance over broadband energy
    const relExcess = Math.max(0, Math.min(4.5, (bandDb - fullDb + 12.0) * 0.25));
    const effectiveDb = bandDb + relExcess;

    const over = effectiveDb - thresholdDb;
    let targetGrDb = 0;
    if (s.processing > 0.05) {
      if (over <= -halfKnee) {
        targetGrDb = 0;
      } else if (over < halfKnee && kneeDb > 0.05) {
        const u = over + halfKnee;
        targetGrDb = slope * ((u * u) / (2 * kneeDb));
      } else {
        targetGrDb = slope * over;
      }
      targetGrDb = Math.max(0, Math.min(maxGrDb, targetGrDb * engage));
    }

    grSmooth += (targetGrDb - grSmooth) * (targetGrDb > grSmooth ? cGrAtk : cGrRel);

    if (i >= from) {
      if (grSmooth > peakGrDb) peakGrDb = grSmooth;
      sumGrDb += grSmooth;

      if (grTrace && traceLen > 0) {
        const idx = i - from;
        const b = Math.min(traceLen - 1, Math.floor((idx / len) * traceLen));
        if (grSmooth > grTrace[b]) grTrace[b] = grSmooth;
      }

      if (allocateOutput) {
        const idx = i - from;
        const bandGainLin = Math.exp(-grSmooth * DB_TO_LIN);
        // Phase-coherent parallel blend (zero comb filtering at any mix%)
        const effGain = 1 - wetMix * (1 - bandGainLin);
        for (let c = 0; c < chCount; c++) {
          const band = bandBuf[c];
          bandSqSum += band * band;
          let v: number;
          if (s.listenMode === 'filter') {
            v = band;
          } else if (s.listenMode === 'diff') {
            v = band * (1 - effGain);
          } else {
            v = compBuf[c] + band * effGain;
          }
          out[c][idx] = Number.isFinite(v) ? v : 0;
        }
      }
    }
  }

  const bandRms = allocateOutput ? Math.sqrt(bandSqSum / Math.max(1, len * chCount)) : 0;
  return {
    channels: out,
    peakGrDb,
    avgGrDb: sumGrDb / Math.max(1, len),
    lastGrDb: grSmooth,
    bandLevelDb: allocateOutput ? Math.max(-90, Math.log(bandRms + EPS) * LOG20) : -90,
  };
}

export function renderDeesserSlice(
  source: Float32Array[],
  sampleRate: number,
  settings: DeesserSettings
): Float32Array[] {
  const total = source[0]?.length ?? 0;
  return processCore(source, sampleRate, settings, 0, total).channels;
}

export function renderDeesserWindow(
  source: Float32Array[],
  sampleRate: number,
  settings: DeesserSettings,
  from: number,
  to: number
): Float32Array[] {
  const total = source[0]?.length ?? 0;
  const f = Math.max(0, Math.min(total, Math.floor(from)));
  const t = Math.max(f, Math.min(total, Math.floor(to)));
  const full = source.map((ch) => new Float32Array(ch));
  if (t <= f) return full;
  const processed = processCore(source, sampleRate, settings, f, t).channels;
  for (let c = 0; c < full.length; c++) {
    full[c].set(processed[c], f);
  }
  return full;
}

export function computeDeesserTelemetry(
  source: Float32Array[],
  sampleRate: number,
  settings: DeesserSettings,
  from: number,
  to: number,
  bins = 160
): DeesserTelemetry {
  const count = Math.max(16, Math.min(512, Math.floor(bins)));
  const grHistoryDb = new Float32Array(count);
  const total = source[0]?.length ?? 0;
  const f = Math.max(0, Math.min(total, Math.floor(from)));
  const t = Math.max(f, Math.min(total, Math.floor(to)));
  if (t <= f || source.length === 0) {
    return { grHistoryDb, peakGrDb: 0, avgGrDb: 0, bandLevelDb: -90 };
  }
  const res = processCore(source, sampleRate, { ...settings, listenMode: 'normal' }, f, t, grHistoryDb);
  return {
    grHistoryDb,
    peakGrDb: res.peakGrDb,
    avgGrDb: res.avgGrDb,
    bandLevelDb: res.bandLevelDb,
  };
}

/**
 * Zero-allocation real-time GR probe locked to the active playhead sample.
 * Designed for 60fps metering without allocating audio output buffers.
 */
export function measureDeesserInstantGr(
  source: Float32Array[],
  sampleRate: number,
  settings: DeesserSettings,
  atSample: number
): { instantGrDb: number; peakGrDb: number } {
  const total = source[0]?.length ?? 0;
  if (total === 0 || source.length === 0 || !(sampleRate > 0)) {
    return { instantGrDb: 0, peakGrDb: 0 };
  }
  const win = Math.max(64, Math.round(sampleRate * 0.032));
  const to = Math.max(1, Math.min(total, Math.floor(atSample)));
  const from = Math.max(0, to - win);
  const res = processCore(source, sampleRate, { ...settings, listenMode: 'normal' }, from, to, undefined, false, 0.12);
  return {
    instantGrDb: res.lastGrDb,
    peakGrDb: res.peakGrDb,
  };
}
