export interface ReviverSettings {
  input: number;      // 0..100 (gain-compensated analog drive)
  shape: number;      // 0..100 (dynamic low/mid-scoop/high contour)
  life: number;       // 0..100 (micro-transient punch & HF harmonic exciter)
  mix: number;        // 0..100 (%)
  output: number;     // -12..+12 (dB)
  oversample: boolean; // 4x oversampling
}

export const DEFAULT_REVIVER_SETTINGS: ReviverSettings = {
  input: 0,
  shape: 0,
  life: 0,
  mix: 0,
  output: 0,
  oversample: false,
};

export interface ReviverScopeCache {
  bins: number;
  inPeaks: Float32Array;
  outPeaks: Float32Array;
  inMin: Float32Array;
  inMax: Float32Array;
  outMin: Float32Array;
  outMax: Float32Array;
  clarity: Float32Array;
  bodyDb: number;
  clarityDb: number;
  airDb: number;
}

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const softLimit = (x: number): number => {
  const ax = Math.abs(x);
  if (ax <= 0.94) return x;
  return Math.sign(x) * (0.94 + 0.055 * Math.tanh((ax - 0.94) / 0.055));
};

export function sanitizeReviverSettings(raw: Partial<ReviverSettings>): ReviverSettings {
  return {
    input: clamp(raw.input ?? DEFAULT_REVIVER_SETTINGS.input, 0, 100),
    shape: clamp(raw.shape ?? DEFAULT_REVIVER_SETTINGS.shape, 0, 100),
    life: clamp(raw.life ?? DEFAULT_REVIVER_SETTINGS.life, 0, 100),
    mix: clamp(raw.mix ?? DEFAULT_REVIVER_SETTINGS.mix, 0, 100),
    output: clamp(raw.output ?? DEFAULT_REVIVER_SETTINGS.output, -12, 12),
    oversample: Boolean(raw.oversample),
  };
}

export function isReviverNeutral(raw: ReviverSettings): boolean {
  const s = sanitizeReviverSettings(raw);
  return (
    s.mix <= 0.001 ||
    (s.input <= 0.001 && s.shape <= 0.001 && s.life <= 0.001 && Math.abs(s.output) < 0.001)
  );
}

function makeBiquad(): Biquad {
  return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0, x1: 0, x2: 0, y1: 0, y2: 0 };
}

function setLowShelf(bq: Biquad, sr: number, freq: number, q: number, dbGain: number): void {
  const A = Math.pow(10, dbGain / 40);
  const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const cs = Math.cos(w0);
  const sn = Math.sin(w0);
  const alpha = (sn / 2) * Math.sqrt((A + 1 / A) * (1 / q - 1) + 2);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 + (A - 1) * cs + twoSqrtAAlpha;
  bq.b0 = (A * (A + 1 - (A - 1) * cs + twoSqrtAAlpha)) / a0;
  bq.b1 = (2 * A * (A - 1 - (A + 1) * cs)) / a0;
  bq.b2 = (A * (A + 1 - (A - 1) * cs - twoSqrtAAlpha)) / a0;
  bq.a1 = (-2 * (A - 1 + (A + 1) * cs)) / a0;
  bq.a2 = (A + 1 + (A - 1) * cs - twoSqrtAAlpha) / a0;
}

function setHighShelf(bq: Biquad, sr: number, freq: number, q: number, dbGain: number): void {
  const A = Math.pow(10, dbGain / 40);
  const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const cs = Math.cos(w0);
  const sn = Math.sin(w0);
  const alpha = (sn / 2) * Math.sqrt((A + 1 / A) * (1 / q - 1) + 2);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cs + twoSqrtAAlpha;
  bq.b0 = (A * (A + 1 + (A - 1) * cs + twoSqrtAAlpha)) / a0;
  bq.b1 = (-2 * A * (A - 1 + (A + 1) * cs)) / a0;
  bq.b2 = (A * (A + 1 + (A - 1) * cs - twoSqrtAAlpha)) / a0;
  bq.a1 = (2 * (A - 1 - (A + 1) * cs)) / a0;
  bq.a2 = (A + 1 - (A - 1) * cs - twoSqrtAAlpha) / a0;
}

function setPeaking(bq: Biquad, sr: number, freq: number, q: number, dbGain: number): void {
  const A = Math.pow(10, dbGain / 40);
  const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const cs = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.max(0.1, q));
  const a0 = 1 + alpha / A;
  bq.b0 = (1 + alpha * A) / a0;
  bq.b1 = (-2 * cs) / a0;
  bq.b2 = (1 - alpha * A) / a0;
  bq.a1 = (-2 * cs) / a0;
  bq.a2 = (1 - alpha / A) / a0;
}

function setHpf(bq: Biquad, sr: number, freq: number, q = 0.7071): void {
  const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const cs = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  bq.b0 = (1 + cs) / 2 / a0;
  bq.b1 = -(1 + cs) / a0;
  bq.b2 = (1 + cs) / 2 / a0;
  bq.a1 = (-2 * cs) / a0;
  bq.a2 = (1 - alpha) / a0;
}

function setLpf(bq: Biquad, sr: number, freq: number, q = 0.7071): void {
  const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const cs = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  bq.b0 = (1 - cs) / 2 / a0;
  bq.b1 = (1 - cs) / a0;
  bq.b2 = (1 - cs) / 2 / a0;
  bq.a1 = (-2 * cs) / a0;
  bq.a2 = (1 - alpha) / a0;
}

function runBiquad(bq: Biquad, x: number): number {
  const y = bq.b0 * x + bq.b1 * bq.x1 + bq.b2 * bq.x2 - bq.a1 * bq.y1 - bq.a2 * bq.y2;
  bq.x2 = bq.x1;
  bq.x1 = x;
  bq.y2 = bq.y1;
  bq.y1 = y;
  return y;
}

function warmSaturate(x: number, drive: number, bias: number): number {
  const comp = 1 / Math.pow(Math.max(1, drive), 0.82);
  const pos = Math.tanh(x * drive + bias * x * x) - Math.tanh(bias * x * x * 0.2);
  return Math.max(-1.6, Math.min(1.6, pos * comp));
}

function processReviverInternal(
  source: Float32Array[],
  sampleRate: number,
  rawSettings: ReviverSettings,
  binCount = 0
): { channels: Float32Array[]; scope: ReviverScopeCache | null } {
  const s = sanitizeReviverSettings(rawSettings);
  const chCount = source.length;
  const len = source[0]?.length ?? 0;

  if (!chCount || !len) {
    return {
      channels: source.map(() => new Float32Array(0)),
      scope: binCount > 0 ? {
        bins: binCount,
        inPeaks: new Float32Array(binCount),
        outPeaks: new Float32Array(binCount),
        inMin: new Float32Array(binCount),
        inMax: new Float32Array(binCount),
        outMin: new Float32Array(binCount),
        outMax: new Float32Array(binCount),
        clarity: new Float32Array(binCount),
        bodyDb: 0,
        clarityDb: 0,
        airDb: 0,
      } : null,
    };
  }

  const sr = Math.max(8000, sampleRate || 44100);
  if (isReviverNeutral(s)) {
    const out = source.map((ch) => new Float32Array(ch));
    let scope: ReviverScopeCache | null = null;
    if (binCount > 0) {
      const inPeaks = new Float32Array(binCount);
      const outPeaks = new Float32Array(binCount);
      const inMin = new Float32Array(binCount);
      const inMax = new Float32Array(binCount);
      const outMin = new Float32Array(binCount);
      const outMax = new Float32Array(binCount);
      const clarity = new Float32Array(binCount);
      for (let b = 0; b < binCount; b++) {
        const a = Math.floor((b * len) / binCount);
        const z = Math.max(a + 1, Math.min(len, Math.floor(((b + 1) * len) / binCount)));
        let pk = 0;
        let mn = Infinity;
        let mx = -Infinity;
        for (let i = a; i < z; i++) {
          let sum = 0;
          for (let c = 0; c < chCount; c++) {
            const raw = source[c]?.[i] ?? 0;
            sum += raw;
            const av = Math.abs(raw);
            if (av > pk) pk = av;
          }
          const mid = sum / chCount;
          if (mid < mn) mn = mid;
          if (mid > mx) mx = mid;
        }
        inPeaks[b] = pk;
        outPeaks[b] = pk;
        inMin[b] = Number.isFinite(mn) ? mn : 0;
        inMax[b] = Number.isFinite(mx) ? mx : 0;
        outMin[b] = inMin[b];
        outMax[b] = inMax[b];
      }
      scope = { bins: binCount, inPeaks, outPeaks, inMin, inMax, outMin, outMax, clarity, bodyDb: 0, clarityDb: 0, airDb: 0 };
    }
    return { channels: out, scope };
  }

  const inNorm = s.input / 100;
  const shapeNorm = s.shape / 100;
  const lifeNorm = s.life / 100;
  const mixNorm = s.mix / 100;
  const outGain = Math.pow(10, s.output / 20);
  const drive = 1 + inNorm * 3.4;
  const os = s.oversample;

  const out = source.map(() => new Float32Array(len));

  // Per-channel filter banks & states
  const chState = source.map(() => {
    const bqLow = makeBiquad();
    const bqScoop = makeBiquad();
    const bqAir = makeBiquad();
    const bqExPre = makeBiquad();
    const bqExPost = makeBiquad();
    const bqAaIn = makeBiquad();
    const bqAaEx = makeBiquad();
    setLowShelf(bqLow, sr, 85, 0.707, 4.5 * shapeNorm);
    setPeaking(bqScoop, sr, 330, 0.9, -4.0 * shapeNorm);
    setHighShelf(bqAir, sr, 4200, 0.65, 5.5 * shapeNorm);
    setHpf(bqExPre, sr, 2600, 0.707);
    setHpf(bqExPost, sr, 3200, 0.707);
    setLpf(bqAaIn, sr * 4, sr * 0.41, 0.707);
    setLpf(bqAaEx, sr * 4, sr * 0.41, 0.707);
    return {
      bqLow,
      bqScoop,
      bqAir,
      bqExPre,
      bqExPost,
      bqAaIn,
      bqAaEx,
      dcX1: 0,
      dcY1: 0,
      prevIn: 0,
      prevEx: 0,
      scPrev: 0,
      scHp: 0,
    };
  });

  const dcAlpha = Math.exp((-2 * Math.PI * 18) / sr);
  const scAlpha = Math.exp((-2 * Math.PI * 90) / sr);
  const cFastAtk = Math.exp(-1 / Math.max(1, sr * 0.0025));
  const cFastRel = Math.exp(-1 / Math.max(1, sr * 0.024));
  const cSlowAtk = Math.exp(-1 / Math.max(1, sr * 0.055));
  const cSlowRel = Math.exp(-1 / Math.max(1, sr * 0.11));
  const cDynSmooth = Math.exp(-1 / Math.max(1, sr * 0.002));
  const cDynAirSmooth = Math.exp(-1 / Math.max(1, sr * 0.02));

  let fastEnv = 0;
  let slowEnv = 0;
  let dynGain = 1;
  let airEnv = 0;

  let inPeaks: Float32Array | null = null;
  let outPeaks: Float32Array | null = null;
  let inMin: Float32Array | null = null;
  let inMax: Float32Array | null = null;
  let outMin: Float32Array | null = null;
  let outMax: Float32Array | null = null;
  let clarityArr: Float32Array | null = null;
  if (binCount > 0) {
    inPeaks = new Float32Array(binCount);
    outPeaks = new Float32Array(binCount);
    inMin = new Float32Array(binCount).fill(Infinity);
    inMax = new Float32Array(binCount).fill(-Infinity);
    outMin = new Float32Array(binCount).fill(Infinity);
    outMax = new Float32Array(binCount).fill(-Infinity);
    clarityArr = new Float32Array(binCount);
  }

  let bodyPeak = 0;
  let clarityPeak = 0;
  let airPeak = 0;

  for (let i = 0; i < len; i++) {
    // Stereo-linked transient & air detector from raw input
    let linkDet = 0;
    let rawBinPeak = 0;
    let rawSignedSum = 0;
    for (let c = 0; c < chCount; c++) {
      const st = chState[c];
      const raw = source[c]?.[i] ?? 0;
      rawSignedSum += raw;
      const ar = Math.abs(raw);
      if (ar > rawBinPeak) rawBinPeak = ar;
      st.scHp = scAlpha * (st.scHp + raw - st.scPrev);
      st.scPrev = raw;
      const ad = Math.abs(st.scHp);
      if (ad > linkDet) linkDet = ad;
    }

    fastEnv = linkDet > fastEnv ? cFastAtk * fastEnv + (1 - cFastAtk) * linkDet : cFastRel * fastEnv + (1 - cFastRel) * linkDet;
    slowEnv = linkDet > slowEnv ? cSlowAtk * slowEnv + (1 - cSlowAtk) * linkDet : cSlowRel * slowEnv + (1 - cSlowRel) * linkDet;
    const trDiff = Math.max(0, fastEnv - slowEnv);
    const targetDyn = 1 + Math.min(0.65, lifeNorm * 2.2 * trDiff);
    dynGain = cDynSmooth * dynGain + (1 - cDynSmooth) * targetDyn;
    airEnv = cDynAirSmooth * airEnv + (1 - cDynAirSmooth) * linkDet;

    let outBinPeak = 0;
    let outSignedSum = 0;
    let frameClarity = 0;

    for (let c = 0; c < chCount; c++) {
      const st = chState[c];
      const dry = source[c]?.[i] ?? 0;

      // Stage 1: Gain-compensated analog Input stage
      let x = dry;
      if (inNorm > 0.001) {
        if (os) {
          let dec = 0;
          const prev = st.prevIn;
          for (let sub = 1; sub <= 4; sub++) {
            const interp = prev + ((dry - prev) * sub) * 0.25;
            const sat = warmSaturate(interp, drive, 0.14 * inNorm);
            dec = runBiquad(st.bqAaIn, sat);
          }
          x = dec;
        } else {
          x = warmSaturate(dry, drive, 0.14 * inNorm);
        }
        st.dcY1 = dcAlpha * (st.dcY1 + x - st.dcX1);
        st.dcX1 = x;
        x = st.dcY1;
      }
      st.prevIn = dry;

      // Stage 2: Shape pre-voiced dynamic contour (body + clear mud veil + air)
      if (shapeNorm > 0.001) {
        x = runBiquad(st.bqLow, x);
        x = runBiquad(st.bqScoop, x);
        x = runBiquad(st.bqAir, x);
        // Subtle dynamic top opening proportional to signal energy
        x += (dry * 0.045 * shapeNorm) * Math.min(1, airEnv * 2.5);
      }

      // Stage 3: Life transient punch + HF harmonic exciter
      if (lifeNorm > 0.001) {
        x *= dynGain;
        const hi = runBiquad(st.bqExPre, dry);
        let exc = 0;
        const exDrive = 1.6 + 2.5 * lifeNorm;
        if (os) {
          let dec = 0;
          const prevEx = st.prevEx;
          for (let sub = 1; sub <= 4; sub++) {
            const interp = prevEx + ((hi - prevEx) * sub) * 0.25;
            const gen = Math.tanh(interp * exDrive) - 0.72 * interp;
            dec = runBiquad(st.bqAaEx, gen);
          }
          exc = dec;
        } else {
          exc = Math.tanh(hi * exDrive) - 0.72 * hi;
        }
        st.prevEx = hi;
        const cleanExc = runBiquad(st.bqExPost, exc);
        x += cleanExc * (0.42 * lifeNorm);
        const absExc = Math.abs(cleanExc * 0.42 * lifeNorm);
        if (absExc > frameClarity) frameClarity = absExc;
      }

      const mixed = dry * (1 - mixNorm) + x * mixNorm;
      const sampleOut = softLimit(mixed * outGain);
      out[c][i] = sampleOut;
      outSignedSum += sampleOut;

      const absOut = Math.abs(sampleOut);
      if (absOut > outBinPeak) outBinPeak = absOut;
    }

    const totalClarity = Math.min(1, frameClarity * 3.5 + (dynGain - 1) * 1.4 + shapeNorm * 0.25 * mixNorm);
    if (binCount > 0 && inPeaks && outPeaks && inMin && inMax && outMin && outMax && clarityArr) {
      const b = Math.min(binCount - 1, Math.floor((i * binCount) / len));
      const rawMid = rawSignedSum / chCount;
      const outMid = outSignedSum / chCount;
      if (rawBinPeak > inPeaks[b]) inPeaks[b] = rawBinPeak;
      if (outBinPeak > outPeaks[b]) outPeaks[b] = outBinPeak;
      if (rawMid < inMin[b]) inMin[b] = rawMid;
      if (rawMid > inMax[b]) inMax[b] = rawMid;
      if (outMid < outMin[b]) outMin[b] = outMid;
      if (outMid > outMax[b]) outMax[b] = outMid;
      if (totalClarity > clarityArr[b]) clarityArr[b] = totalClarity;
    }

    const bMetric = inNorm * 3.2 + shapeNorm * 4.5 * mixNorm;
    const cMetric = (dynGain - 1) * 12 + shapeNorm * 3.8 * mixNorm;
    const aMetric = (shapeNorm * 5.2 + lifeNorm * 4.6) * mixNorm;
    if (bMetric > bodyPeak) bodyPeak = bMetric;
    if (cMetric > clarityPeak) clarityPeak = cMetric;
    if (aMetric > airPeak) airPeak = aMetric;
  }

  if (inMin && inMax && outMin && outMax) {
    for (let b = 0; b < binCount; b++) {
      if (!Number.isFinite(inMin[b])) inMin[b] = 0;
      if (!Number.isFinite(inMax[b])) inMax[b] = 0;
      if (!Number.isFinite(outMin[b])) outMin[b] = 0;
      if (!Number.isFinite(outMax[b])) outMax[b] = 0;
    }
  }

  const scope: ReviverScopeCache | null =
    binCount > 0 && inPeaks && outPeaks && inMin && inMax && outMin && outMax && clarityArr
      ? {
          bins: binCount,
          inPeaks,
          outPeaks,
          inMin,
          inMax,
          outMin,
          outMax,
          clarity: clarityArr,
          bodyDb: Number((bodyPeak * (inNorm > 0 || shapeNorm > 0 ? 1 : 0)).toFixed(1)),
          clarityDb: Number(Math.min(12, clarityPeak).toFixed(1)),
          airDb: Number(Math.min(12, airPeak).toFixed(1)),
        }
      : null;

  return { channels: out, scope };
}

export function renderReviverSlice(
  source: Float32Array[],
  sampleRate: number,
  settings: ReviverSettings
): Float32Array[] {
  return processReviverInternal(source, sampleRate, settings, 0).channels;
}

export function renderReviverWindow(
  source: Float32Array[],
  sampleRate: number,
  settings: ReviverSettings,
  from: number,
  to: number
): Float32Array[] {
  const start = Math.max(0, Math.floor(from));
  const end = Math.max(start, Math.min(source[0]?.length ?? 0, Math.floor(to)));
  const slice = source.map((ch) => ch.subarray(start, end));
  return renderReviverSlice(slice, sampleRate, settings);
}

export function renderReviverWindowWithScope(
  source: Float32Array[],
  sampleRate: number,
  settings: ReviverSettings,
  from: number,
  to: number,
  binCount = 136
): { channels: Float32Array[]; scope: ReviverScopeCache } {
  const start = Math.max(0, Math.floor(from));
  const end = Math.max(start, Math.min(source[0]?.length ?? 0, Math.floor(to)));
  const slice = source.map((ch) => ch.subarray(start, end));
  const res = processReviverInternal(slice, sampleRate, settings, Math.max(16, binCount));
  return {
    channels: res.channels,
    scope: res.scope!,
  };
}
