const FFT_SIZE = 4096;
const HALF_FFT = FFT_SIZE >> 1;

const HANN = new Float32Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  HANN[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
}

const BIT_REV = new Uint16Array(FFT_SIZE);
{
  const bits = Math.round(Math.log2(FFT_SIZE));
  for (let i = 0; i < FFT_SIZE; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    BIT_REV[i] = r;
  }
}

const COS_LUT = new Float32Array(HALF_FFT);
const SIN_LUT = new Float32Array(HALF_FFT);
for (let i = 0; i < HALF_FFT; i++) {
  const a = (-2 * Math.PI * i) / FFT_SIZE;
  COS_LUT[i] = Math.cos(a);
  SIN_LUT[i] = Math.sin(a);
}

const reBuf = new Float32Array(FFT_SIZE);
const imBuf = new Float32Array(FFT_SIZE);

function fftMagnitude(input: Float32Array, outMag: Float32Array): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    const rev = BIT_REV[i];
    reBuf[rev] = (input[i] || 0) * HANN[i];
    imBuf[rev] = 0;
  }

  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const step = FFT_SIZE / size;
    for (let i = 0; i < FFT_SIZE; i += size) {
      let idx = 0;
      for (let j = 0; j < half; j++) {
        const wr = COS_LUT[idx];
        const wi = SIN_LUT[idx];
        idx += step;
        const k = i + j + half;
        const tr = wr * reBuf[k] - wi * imBuf[k];
        const ti = wr * imBuf[k] + wi * reBuf[k];
        const u = i + j;
        reBuf[k] = reBuf[u] - tr;
        imBuf[k] = imBuf[u] - ti;
        reBuf[u] += tr;
        imBuf[u] += ti;
      }
    }
  }

  const invScale = 2 / (FFT_SIZE * 0.5);
  for (let i = 0; i < HALF_FFT; i++) {
    const mag = Math.hypot(reBuf[i], imBuf[i]) * invScale;
    const db = 20 * Math.log10(Math.max(1e-5, mag));
    outMag[i] = Math.max(0, Math.min(1, (db + 66) / 66));
  }
}

export const SPEC_MIN_HZ = 20;
export const SPEC_MAX_HZ = 20000;

export function freqToNormX(freq: number): number {
  const clamped = Math.max(SPEC_MIN_HZ, Math.min(SPEC_MAX_HZ, freq));
  return Math.log(clamped / SPEC_MIN_HZ) / Math.log(SPEC_MAX_HZ / SPEC_MIN_HZ);
}

export function normXToFreq(normX: number): number {
  const u = Math.max(0, Math.min(1, normX));
  return SPEC_MIN_HZ * Math.pow(SPEC_MAX_HZ / SPEC_MIN_HZ, u);
}

export interface StereoAnalysisFrame {
  midBins: Float32Array;
  sideBins: Float32Array;
  polarBins: Float32Array;
  polarOutPhase: Float32Array;
  correlation: number;
  instantCorrelation: number;
  rms: number;
}

const midTime = new Float32Array(FFT_SIZE);
const sideTime = new Float32Array(FFT_SIZE);
const midFft = new Float32Array(HALF_FFT);
const sideFft = new Float32Array(HALF_FFT);

export function createAnalysisFrame(specCols = 512, polarCount = 64): StereoAnalysisFrame {
  return {
    midBins: new Float32Array(specCols),
    sideBins: new Float32Array(specCols),
    polarBins: new Float32Array(polarCount),
    polarOutPhase: new Float32Array(polarCount),
    correlation: 1,
    instantCorrelation: 1,
    rms: 0,
  };
}

/**
 * Analyzes a stereo frame (left, right) into high-resolution Mid/Side waveform-detail
 * spectrum columns (4096-pt FFT + real waveform transient peak texture), polar vectorscope
 * rays, and responsive stereo phase correlation.
 */
export function analyzeStereoFrame(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  target: StereoAnalysisFrame,
  attack = 0.22,
  release = 0.56
): void {
  const n = Math.min(left.length, right.length);
  const take = Math.min(FFT_SIZE, n);
  const start = Math.max(0, n - take);

  let sumLR = 0;
  let sumLL = 0;
  let sumRR = 0;
  let peakMid = 0;
  let peakSide = 0;

  for (let i = 0; i < FFT_SIZE; i++) {
    const srcIdx = take > 0 ? start + (i < take ? i : i % take) : 0;
    const l = n > 0 ? left[srcIdx] || 0 : 0;
    const r = n > 0 ? right[srcIdx] || 0 : 0;
    const m = 0.5 * (l + r);
    const s = 0.5 * (l - r);
    midTime[i] = m;
    sideTime[i] = s;
    const am = Math.abs(m);
    const as = Math.abs(s);
    if (am > peakMid) peakMid = am;
    if (as > peakSide) peakSide = as;
    if (i < take) {
      sumLR += l * r;
      sumLL += l * l;
      sumRR += r * r;
    }
  }

  const denom = Math.sqrt(sumLL * sumRR);
  const rawCorr = denom > 1e-8 ? Math.max(-1, Math.min(1, sumLR / denom)) : 1;
  target.instantCorrelation = rawCorr;
  target.correlation = target.correlation * 0.42 + rawCorr * 0.58;
  target.rms = Math.sqrt((sumLL + sumRR) / Math.max(1, take * 2));

  fftMagnitude(midTime, midFft);
  fftMagnitude(sideTime, sideFft);

  const cols = target.midBins.length;
  const hzPerBin = sampleRate / FFT_SIZE;
  const invPeakM = peakMid > 1e-4 ? 1 / peakMid : 0;
  const invPeakS = peakSide > 1e-4 ? 1 / peakSide : 0;

  for (let c = 0; c < cols; c++) {
    const u0 = c / cols;
    const u1 = (c + 1) / cols;
    const fLo = normXToFreq(u0);
    const fHi = normXToFreq(u1);
    const bLo = Math.max(1, Math.min(HALF_FFT - 1, Math.floor(fLo / hzPerBin)));
    const bHi = Math.max(bLo, Math.min(HALF_FFT - 1, Math.ceil(fHi / hzPerBin)));

    let mPeak = 0;
    let sPeak = 0;
    let mAvg = 0;
    let sAvg = 0;
    const span = bHi - bLo + 1;
    for (let b = bLo; b <= bHi; b++) {
      const mv = midFft[b];
      const sv = sideFft[b];
      if (mv > mPeak) mPeak = mv;
      if (sv > sPeak) sPeak = sv;
      mAvg += mv;
      sAvg += sv;
    }
    mAvg /= span;
    sAvg /= span;

    // Extract fine time-domain micro-peak detail from the actual audio buffer slice
    // so low/mid columns show razor-sharp waveform needles instead of smooth flat steps
    const segStart = Math.floor(u0 * take);
    const segEnd = Math.max(segStart + 1, Math.min(take, Math.floor(u1 * take)));
    let wM = 0;
    let wS = 0;
    for (let k = segStart; k < segEnd; k++) {
      const am = Math.abs(midTime[k]);
      const as = Math.abs(sideTime[k]);
      if (am > wM) wM = am;
      if (as > wS) wS = as;
    }
    const wfDetailM = Math.min(1, Math.pow(wM * invPeakM, 0.72));
    const wfDetailS = Math.min(1, Math.pow(wS * invPeakS, 0.72));

    // Blend sharp FFT spectral envelope with fine audio waveform peak detail
    const tilt = 0.86 + 0.28 * u0;
    const specM = (mPeak * 0.75 + mAvg * 0.25) * tilt;
    const specS = (sPeak * 0.75 + sAvg * 0.25) * tilt;
    const detailWeight = span <= 2 ? 0.48 : span <= 6 ? 0.34 : 0.22;
    const mVal = Math.min(1, specM * (1 - detailWeight + detailWeight * (0.45 + 0.92 * wfDetailM)));
    const sVal = Math.min(1, specS * (1 - detailWeight + detailWeight * (0.45 + 0.92 * wfDetailS)));

    const prevM = target.midBins[c];
    const prevS = target.sideBins[c];
    const smoothM = mVal > prevM ? attack : release;
    const smoothS = sVal > prevS ? attack : release;
    target.midBins[c] = prevM * smoothM + mVal * (1 - smoothM);
    target.sideBins[c] = prevS * smoothS + sVal * (1 - smoothS);
  }

  // Polar level histogram over [-PI/2, +PI/2] (0 = M, -PI/4 = G, +PI/4 = D)
  const pLen = target.polarBins.length;
  const inTmp = new Float32Array(pLen);
  const outTmp = new Float32Array(pLen);
  const step = Math.max(1, Math.floor(take / 512));
  for (let i = 0; i < take; i += step) {
    const l = left[start + i] || 0;
    const r = right[start + i] || 0;
    const mag = Math.hypot(l, r) * 0.70710678;
    if (mag < 1e-4) continue;
    let mFold = 0.5 * (l + r);
    let sFold = 0.5 * (r - l);
    if (mFold < 0) {
      mFold = -mFold;
      sFold = -sFold;
    }
    const angle = Math.atan2(sFold, mFold);
    const normA = (angle + Math.PI / 2) / Math.PI;
    const idx = Math.max(0, Math.min(pLen - 1, Math.floor(normA * pLen)));
    const scaled = Math.min(1, Math.pow(mag * 1.45, 0.55));
    if (l * r >= -1e-6) {
      if (scaled > inTmp[idx]) inTmp[idx] = scaled;
    } else {
      if (scaled > outTmp[idx]) outTmp[idx] = scaled;
    }
  }

  for (let i = 0; i < pLen; i++) {
    target.polarBins[i] = Math.max(inTmp[i], target.polarBins[i] * 0.74);
    target.polarOutPhase[i] = Math.max(outTmp[i], target.polarOutPhase[i] * 0.74);
  }
}
