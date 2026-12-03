export interface TransientShaperSettings {
  attack: number;     // -100 .. +100 %
  pump: number;       // -100 .. +100 % (post-transient pocket dip / swell)
  sustain: number;    // -100 .. +100 %
  speed: number;      // 10 .. 200 % (higher = snappier transient detection)
  clip: boolean;      // 0 dBFS musical soft-clipper
  outputGain: number; // -12 .. +12 dB
  mix: number;        // 0 .. 100 %
}

export const DEFAULT_TRANSIENT_SETTINGS: TransientShaperSettings = {
  attack: 0,
  pump: 0,
  sustain: 0,
  speed: 100,
  clip: false,
  outputGain: 0,
  mix: 100,
};

export interface TransientTelemetry {
  inPeak: Float32Array;
  outPeak: Float32Array;
  gainDb: Float32Array;
  clipped: boolean;
  peakAttackDb: number;
  peakPumpDb: number;
  peakSustainDb: number;
}

export interface TransientScopeCache {
  from: number;
  to: number;
  binsPerSec: number;
  inPeak: Float32Array;
  outPeak: Float32Array;
  inMin: Float32Array;
  inMax: Float32Array;
  outMin: Float32Array;
  outMax: Float32Array;
  gainDb: Float32Array;
  atkDb: Float32Array;
  pumpDb: Float32Array;
  susDb: Float32Array;
  clipped: boolean;
}

const EPS = 1e-7;
const LOG20 = 20 / Math.LN10;
const DB_TO_LIN = Math.LN10 / 20;

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

export function sanitizeTransientSettings(raw: Partial<TransientShaperSettings>): TransientShaperSettings {
  return {
    attack: clamp(raw.attack ?? DEFAULT_TRANSIENT_SETTINGS.attack, -100, 100),
    pump: clamp(raw.pump ?? DEFAULT_TRANSIENT_SETTINGS.pump, -100, 100),
    sustain: clamp(raw.sustain ?? DEFAULT_TRANSIENT_SETTINGS.sustain, -100, 100),
    speed: clamp(raw.speed ?? DEFAULT_TRANSIENT_SETTINGS.speed, 10, 200),
    clip: Boolean(raw.clip ?? DEFAULT_TRANSIENT_SETTINGS.clip),
    outputGain: clamp(raw.outputGain ?? DEFAULT_TRANSIENT_SETTINGS.outputGain, -12, 12),
    mix: clamp(raw.mix ?? DEFAULT_TRANSIENT_SETTINGS.mix, 0, 100),
  };
}

export function isTransientNeutral(raw: TransientShaperSettings): boolean {
  const s = sanitizeTransientSettings(raw);
  return (
    Math.abs(s.attack) < 0.05 &&
    Math.abs(s.pump) < 0.05 &&
    Math.abs(s.sustain) < 0.05 &&
    Math.abs(s.outputGain) < 0.01 &&
    !s.clip
  );
}

function coeff(ms: number, sampleRate: number): number {
  const sec = Math.max(0.00005, ms * 0.001);
  return 1 - Math.exp(-1 / (sec * sampleRate));
}

/**
 * C1-continuous warm soft-clipper with strict 0 dBFS (<= 1.0) ceiling.
 * Smooth hyperbolic knee above -1.4 dBFS (0.85) eliminates harsh digital buzz.
 */
function softClip0dB(x: number): { value: number; clipped: boolean } {
  const ax = Math.abs(x);
  if (ax <= 0.85) return { value: x, clipped: false };
  const over = (ax - 0.85) / 0.15;
  const shaped = 0.85 + 0.15 * Math.tanh(over);
  const clamped = shaped > 1.0 ? 1.0 : shaped;
  return { value: x > 0 ? clamped : -clamped, clipped: ax > 0.96 };
}

interface CoreResult {
  channels: Float32Array[];
  clipped: boolean;
  peakAttackDb: number;
  peakPumpDb: number;
  peakSustainDb: number;
}

interface ScopeBuffers {
  inPeak: Float32Array;
  outPeak: Float32Array;
  inMin: Float32Array;
  inMax: Float32Array;
  outMin: Float32Array;
  outMax: Float32Array;
  gainDb: Float32Array;
  atkDb: Float32Array;
  pumpDb: Float32Array;
  susDb: Float32Array;
}

/**
 * Ripple-free SPL / Kilohearts differential transient shaper core.
 * Uses a 65 Hz detector-only sidechain HPF, bass-ripple-immune dual-speed envelopes,
 * 2-pole anti-zipper gain smoothing, and C1-continuous 0 dBFS soft-clipping.
 * Matches the live real-time AudioWorkletProcessor sample-for-sample.
 */
function processCore(
  source: Float32Array[],
  sampleRate: number,
  rawSettings: TransientShaperSettings,
  outStart: number,
  outEnd: number,
  gainTrace?: Float32Array,
  scope?: ScopeBuffers,
  allocateOutput = true
): CoreResult {
  const chCount = source.length;
  const total = source[0]?.length ?? 0;
  const from = Math.max(0, Math.min(total, outStart));
  const to = Math.max(from, Math.min(total, outEnd));
  const len = to - from;
  const s = sanitizeTransientSettings(rawSettings);

  if (chCount === 0 || len === 0 || !(sampleRate > 0)) {
    return {
      channels: allocateOutput ? source.map((ch) => ch.slice(from, to)) : [],
      clipped: false,
      peakAttackDb: 0,
      peakPumpDb: 0,
      peakSustainDb: 0,
    };
  }

  if (isTransientNeutral(s) || s.mix <= 0.01) {
    if (gainTrace) gainTrace.fill(0);
    if (scope && scope.inPeak.length > 0) {
      const bins = scope.inPeak.length;
      scope.inPeak.fill(0);
      scope.outPeak.fill(0);
      scope.inMin.fill(Infinity);
      scope.inMax.fill(-Infinity);
      scope.outMin.fill(Infinity);
      scope.outMax.fill(-Infinity);
      scope.gainDb.fill(0);
      scope.atkDb.fill(0);
      scope.pumpDb.fill(0);
      scope.susDb.fill(0);
      const scale = bins / len;
      for (let idx = 0; idx < len; idx++) {
        let p = 0;
        let sum = 0;
        for (let c = 0; c < chCount; c++) {
          const val = source[c][from + idx];
          sum += val;
          const a = Math.abs(val);
          if (a > p) p = a;
        }
        const mid = sum / chCount;
        const b = Math.min(bins - 1, Math.floor(idx * scale));
        if (p > scope.inPeak[b]) {
          scope.inPeak[b] = Math.min(1.5, p);
          scope.outPeak[b] = Math.min(1.5, p);
        }
        if (mid < scope.inMin[b]) { scope.inMin[b] = mid; scope.outMin[b] = mid; }
        if (mid > scope.inMax[b]) { scope.inMax[b] = mid; scope.outMax[b] = mid; }
      }
      for (let b = 0; b < bins; b++) {
        if (!Number.isFinite(scope.inMin[b])) { scope.inMin[b] = 0; scope.outMin[b] = 0; }
        if (!Number.isFinite(scope.inMax[b])) { scope.inMax[b] = 0; scope.outMax[b] = 0; }
      }
    }
    return {
      channels: allocateOutput ? source.map((ch) => ch.slice(from, to)) : [],
      clipped: false,
      peakAttackDb: 0,
      peakPumpDb: 0,
      peakSustainDb: 0,
    };
  }

  const out = allocateOutput ? Array.from({ length: chCount }, () => new Float32Array(len)) : [];
  const wetMix = s.mix / 100;
  const dryMix = 1 - wetMix;
  const outGainLin = Math.exp(s.outputGain * DB_TO_LIN);

  // Speed scales envelope detection times: 100% = default, 200% = 2x snappier, 10% = smooth
  const invSpeed = 1 / Math.max(0.2, s.speed / 100);

  // 65 Hz detector-only 1-pole HPF (prevents sub-bass cycle ripple from modulating gain)
  const scAlpha = Math.exp((-2 * Math.PI * 65) / sampleRate);

  // Ripple-immune differential envelopes (fast release >= 18 ms > 60 Hz half-cycle -> zero buzz)
  const cFastAtk = coeff(Math.max(0.4, 1.2 * invSpeed), sampleRate);
  const cFastRel = coeff(Math.max(18, 34 * invSpeed), sampleRate);

  const cMedAtk = coeff(Math.max(8, 22 * invSpeed), sampleRate);
  const cMedRel = coeff(Math.max(35, 85 * invSpeed), sampleRate);

  const cSlowAtk = coeff(Math.max(25, 65 * invSpeed), sampleRate);
  const cSlowRel = coeff(Math.max(120, 280 * invSpeed), sampleRate);

  // Post-transient pump pocket follower
  const cPumpAtk = coeff(Math.max(3, 6 * invSpeed), sampleRate);
  const cPumpRel = coeff(Math.max(38, 95 * invSpeed), sampleRate);

  // Clean 2-pole anti-zipper gain smoothing
  const cAtkAtk = coeff(Math.max(0.4, 1.0 * invSpeed), sampleRate);
  const cAtkRel = coeff(Math.max(10, 18 * invSpeed), sampleRate);
  const cGainAtk = coeff(Math.max(0.6, 1.2 * invSpeed), sampleRate);
  const cGainRel = coeff(Math.max(8, 15 * invSpeed), sampleRate);
  const cGainPost = coeff(1.0, sampleRate);

  // Musical gain ranges (clean & punchy on full mixes and drums alike)
  const atkAmount = (s.attack / 100) * (s.attack >= 0 ? 12.0 : 15.0);
  const pumpAmount = (s.pump / 100) * (s.pump >= 0 ? -12.0 : -8.5);
  const susAmount = (s.sustain / 100) * (s.sustain >= 0 ? 12.0 : 16.0);

  const preRoll = Math.min(from, Math.round(sampleRate * 0.4));
  const simStart = from - preRoll;

  let scPrevL = 0;
  let scHpL = 0;
  let scPrevR = 0;
  let scHpR = 0;

  let fastEnv = 0;
  let medEnv = 0;
  let slowEnv = 0;
  let pumpLatch = 0;
  let atkSmooth = 0;
  let gainDb1 = 0;
  let gainDbSmooth = 0;

  let clipped = false;
  let peakAttackDb = 0;
  let peakPumpDb = 0;
  let peakSustainDb = 0;

  const traceLen = gainTrace?.length ?? 0;
  const scopeBins = scope?.inPeak.length ?? 0;
  const scopeScale = scopeBins > 0 ? scopeBins / len : 0;

  for (let i = simStart; i < to; i++) {
    // Stereo-linked detector energy through 65 Hz sidechain HPF (preserves stereo image 100%)
    let det = 0;
    if (chCount === 1) {
      const x0 = source[0][i];
      scHpL = scAlpha * (scHpL + x0 - scPrevL);
      scPrevL = x0;
      det = Math.abs(scHpL);
    } else {
      const x0 = source[0][i];
      const x1 = source[1][i];
      scHpL = scAlpha * (scHpL + x0 - scPrevL);
      scPrevL = x0;
      scHpR = scAlpha * (scHpR + x1 - scPrevR);
      scPrevR = x1;
      const a0 = Math.abs(scHpL);
      const a1 = Math.abs(scHpR);
      det = 0.55 * (a0 > a1 ? a0 : a1) + 0.45 * Math.sqrt(0.5 * (a0 * a0 + a1 * a1));
    }

    fastEnv += (det - fastEnv) * (det > fastEnv ? cFastAtk : cFastRel);
    medEnv += (det - medEnv) * (det > medEnv ? cMedAtk : cMedRel);
    slowEnv += (det - slowEnv) * (det > slowEnv ? cSlowAtk : cSlowRel);

    const fastDb = Math.log(fastEnv + EPS) * LOG20;
    const medDb = Math.log(medEnv + EPS) * LOG20;
    const slowDb = Math.log(slowEnv + EPS) * LOG20;

    // 1. Attack transient excess (fast over medium)
    const diffFastMed = fastDb > medDb ? fastDb - medDb : 0;
    const gate = smoothstep(-64, -44, fastDb);
    const atkRaw = Math.tanh(diffFastMed / 8.5) * gate;
    atkSmooth += (atkRaw - atkSmooth) * (atkRaw > atkSmooth ? cAtkAtk : cAtkRel);

    // 2. Post-transient Pump pocket (immediately follows detected attack hit)
    pumpLatch += (atkSmooth - pumpLatch) * (atkSmooth > pumpLatch ? cPumpAtk : cPumpRel);
    const pumpZone = Math.max(0, Math.min(1, (pumpLatch - atkSmooth * 0.85) * 1.9)) * gate;

    // 3. Sustain / decay tail (orthogonal to attack transient, cleanly gated)
    const decayBias = Math.tanh(Math.max(0, slowDb - fastDb + 3.5) / 10.5);
    const nonTransient = Math.max(0, 1 - atkSmooth * 1.5);
    const susGate = smoothstep(-62, -40, fastDb > slowDb ? fastDb : slowDb);
    const susZone = nonTransient * (0.38 + 0.62 * decayBias) * susGate;

    const dAtk = atkAmount * atkSmooth;
    const dPump = pumpAmount * pumpZone;
    const dSus = susAmount * susZone;

    const targetDb = Math.max(-28, Math.min(18, dAtk + dPump + dSus));
    gainDb1 += (targetDb - gainDb1) * (targetDb > gainDb1 ? cGainAtk : cGainRel);
    gainDbSmooth += (gainDb1 - gainDbSmooth) * cGainPost;

    if (i >= from) {
      const idx = i - from;
      const shapedGain = Math.exp(gainDbSmooth * DB_TO_LIN);
      const totalGain = (dryMix + wetMix * shapedGain) * outGainLin;

      if (Math.abs(dAtk) > Math.abs(peakAttackDb)) peakAttackDb = dAtk;
      if (Math.abs(dPump) > Math.abs(peakPumpDb)) peakPumpDb = dPump;
      if (Math.abs(dSus) > Math.abs(peakSustainDb)) peakSustainDb = dSus;

      let effDb = 0;
      if (traceLen > 0 || scopeBins > 0) {
        effDb = Math.log(Math.max(EPS, totalGain)) * LOG20;
      }

      if (gainTrace && traceLen > 0) {
        const b = Math.min(traceLen - 1, Math.floor((idx / len) * traceLen));
        if (Math.abs(effDb) > Math.abs(gainTrace[b])) gainTrace[b] = effDb;
      }

      let inMax = 0;
      let outMax = 0;
      let inSum = 0;
      let outSum = 0;
      for (let c = 0; c < chCount; c++) {
        const raw = source[c][i];
        let v = raw * totalGain;
        if (!Number.isFinite(v)) v = 0;
        if (s.clip) {
          const res = softClip0dB(v);
          v = res.value;
          if (res.clipped) clipped = true;
        }
        if (allocateOutput) out[c][idx] = v;
        if (scopeBins > 0) {
          inSum += raw;
          outSum += v;
          const ai = Math.abs(raw);
          const ao = Math.abs(v);
          if (ai > inMax) inMax = ai;
          if (ao > outMax) outMax = ao;
        }
      }

      if (scope && scopeBins > 0) {
        const sb = Math.min(scopeBins - 1, Math.floor(idx * scopeScale));
        const inMid = inSum / chCount;
        const outMid = outSum / chCount;
        if (inMax > scope.inPeak[sb]) scope.inPeak[sb] = Math.min(1.5, inMax);
        if (outMax > scope.outPeak[sb]) scope.outPeak[sb] = Math.min(1.5, outMax);
        if (inMid < scope.inMin[sb]) scope.inMin[sb] = Math.max(-1.5, inMid);
        if (inMid > scope.inMax[sb]) scope.inMax[sb] = Math.min(1.5, inMid);
        if (outMid < scope.outMin[sb]) scope.outMin[sb] = Math.max(-1.5, outMid);
        if (outMid > scope.outMax[sb]) scope.outMax[sb] = Math.min(1.5, outMid);
        if (Math.abs(effDb) > Math.abs(scope.gainDb[sb])) scope.gainDb[sb] = effDb;
        const effAtk = dAtk * wetMix;
        const effPump = dPump * wetMix;
        const effSus = dSus * wetMix;
        if (Math.abs(effAtk) > Math.abs(scope.atkDb[sb])) scope.atkDb[sb] = effAtk;
        if (Math.abs(effPump) > Math.abs(scope.pumpDb[sb])) scope.pumpDb[sb] = effPump;
        if (Math.abs(effSus) > Math.abs(scope.susDb[sb])) scope.susDb[sb] = effSus;
      }
    }
  }

  if (scope && scopeBins > 0) {
    for (let b = 0; b < scopeBins; b++) {
      if (!Number.isFinite(scope.inMin[b])) scope.inMin[b] = 0;
      if (!Number.isFinite(scope.inMax[b])) scope.inMax[b] = 0;
      if (!Number.isFinite(scope.outMin[b])) scope.outMin[b] = 0;
      if (!Number.isFinite(scope.outMax[b])) scope.outMax[b] = 0;
    }
  }

  return { channels: out, clipped, peakAttackDb, peakPumpDb, peakSustainDb };
}

export function renderTransientSlice(
  source: Float32Array[],
  sampleRate: number,
  settings: TransientShaperSettings
): Float32Array[] {
  const total = source[0]?.length ?? 0;
  return processCore(source, sampleRate, settings, 0, total).channels;
}

export function renderTransientWindow(
  source: Float32Array[],
  sampleRate: number,
  settings: TransientShaperSettings,
  from: number,
  to: number
): Float32Array[] {
  return renderTransientWindowWithScope(source, sampleRate, settings, from, to, 0).channels;
}

export function renderTransientWindowWithScope(
  source: Float32Array[],
  sampleRate: number,
  settings: TransientShaperSettings,
  from: number,
  to: number,
  binsPerSec = 120,
  scopeOnly = false
): { channels: Float32Array[]; scope: TransientScopeCache | null } {
  const total = source[0]?.length ?? 0;
  const f = Math.max(0, Math.min(total, Math.floor(from)));
  const t = Math.max(f, Math.min(total, Math.floor(to)));
  const len = t - f;

  const binCount =
    binsPerSec > 0 && len > 0 && sampleRate > 0
      ? Math.max(16, Math.min(16384, Math.ceil((len / sampleRate) * binsPerSec)))
      : 0;
  const scopeBufs: ScopeBuffers | undefined =
    binCount > 0
      ? {
          inPeak: new Float32Array(binCount),
          outPeak: new Float32Array(binCount),
          inMin: new Float32Array(binCount).fill(Infinity),
          inMax: new Float32Array(binCount).fill(-Infinity),
          outMin: new Float32Array(binCount).fill(Infinity),
          outMax: new Float32Array(binCount).fill(-Infinity),
          gainDb: new Float32Array(binCount),
          atkDb: new Float32Array(binCount),
          pumpDb: new Float32Array(binCount),
          susDb: new Float32Array(binCount),
        }
      : undefined;

  if (len <= 0) {
    return {
      channels: scopeOnly ? [] : source.map((ch) => new Float32Array(ch)),
      scope: null,
    };
  }

  const res = processCore(source, sampleRate, settings, f, t, undefined, scopeBufs, !scopeOnly);
  const scope: TransientScopeCache | null = scopeBufs
    ? {
        from: f,
        to: t,
        binsPerSec,
        ...scopeBufs,
        clipped: res.clipped,
      }
    : null;

  if (scopeOnly) {
    return { channels: [], scope };
  }

  const full = source.map((ch) => new Float32Array(ch));
  const fadeSamples = Math.min(Math.floor(len / 4), Math.round(sampleRate * 0.01));
  for (let c = 0; c < full.length; c++) {
    const dst = full[c];
    const wet = res.channels[c];
    dst.set(wet, f);
    if (f > 0 && fadeSamples > 1) {
      for (let k = 0; k < fadeSamples; k++) {
        const mix = 0.5 - 0.5 * Math.cos((Math.PI * k) / fadeSamples);
        dst[f + k] = source[c][f + k] * (1 - mix) + wet[k] * mix;
      }
    }
    if (t < total && fadeSamples > 1) {
      for (let k = 0; k < fadeSamples; k++) {
        const mix = 0.5 - 0.5 * Math.cos((Math.PI * k) / fadeSamples);
        const idx = len - 1 - k;
        dst[f + idx] = source[c][f + idx] * (1 - mix) + wet[idx] * mix;
      }
    }
  }
  return { channels: full, scope };
}

export function computeTransientTelemetry(
  source: Float32Array[],
  sampleRate: number,
  settings: TransientShaperSettings,
  from: number,
  to: number,
  bins = 180
): TransientTelemetry {
  const count = Math.max(16, Math.min(512, Math.floor(bins)));
  const inPeak = new Float32Array(count);
  const outPeak = new Float32Array(count);
  const gainDb = new Float32Array(count);
  const total = source[0]?.length ?? 0;
  const f = Math.max(0, Math.min(total, Math.floor(from)));
  const t = Math.max(f, Math.min(total, Math.floor(to)));
  const len = t - f;

  if (len <= 0 || source.length === 0) {
    return { inPeak, outPeak, gainDb, clipped: false, peakAttackDb: 0, peakPumpDb: 0, peakSustainDb: 0 };
  }

  const res = processCore(source, sampleRate, settings, f, t, gainDb);
  const chCount = source.length;
  for (let b = 0; b < count; b++) {
    const s0 = Math.floor((b / count) * len);
    const s1 = Math.max(s0 + 1, Math.floor(((b + 1) / count) * len));
    let pi = 0;
    let po = 0;
    for (let k = s0; k < s1 && k < len; k++) {
      for (let c = 0; c < chCount; c++) {
        const ai = Math.abs(source[c][f + k]);
        const ao = Math.abs(res.channels[c][k]);
        if (ai > pi) pi = ai;
        if (ao > po) po = ao;
      }
    }
    inPeak[b] = Math.min(1.5, pi);
    outPeak[b] = Math.min(1.5, po);
  }

  return {
    inPeak,
    outPeak,
    gainDb,
    clipped: res.clipped,
    peakAttackDb: res.peakAttackDb,
    peakPumpDb: res.peakPumpDb,
    peakSustainDb: res.peakSustainDb,
  };
}
