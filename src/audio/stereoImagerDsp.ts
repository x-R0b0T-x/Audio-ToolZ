export type StereoizeMode = 'mode1' | 'mode2';

export interface StereoImagerSettings {
  crossovers: [number, number, number];
  widths: [number, number, number, number];
  stereoize: boolean;
  stereoizeAmount: number;
  stereoizeMode: StereoizeMode;
  stereoizeDelayMs: number;
}

export const BAND_COLORS: readonly [string, string, string, string] = [
  '#ff2e93',
  '#ff9900',
  '#39ff14',
  '#00d4ff',
];

export const DEFAULT_CROSSOVERS: readonly [number, number, number] = [120, 1000, 5000];

export const DEFAULT_STEREO_SETTINGS: StereoImagerSettings = {
  crossovers: [120, 1000, 5000],
  widths: [0, 0, 0, 0],
  stereoize: false,
  stereoizeAmount: 0,
  stereoizeMode: 'mode2',
  stereoizeDelayMs: 6.0,
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function clampCrossovers(
  raw: readonly [number, number, number],
  sampleRate = 48000
): [number, number, number] {
  const maxFreq = Math.min(18000, Math.max(8000, sampleRate * 0.42));
  let f1 = clamp(Number.isFinite(raw[0]) ? raw[0] : 120, 30, 800);
  let f2 = clamp(Number.isFinite(raw[1]) ? raw[1] : 1000, 150, 6000);
  let f3 = clamp(Number.isFinite(raw[2]) ? raw[2] : 5000, 800, maxFreq);
  if (f2 < f1 * 1.25) f2 = Math.min(6000, f1 * 1.25);
  if (f3 < f2 * 1.25) f3 = Math.min(maxFreq, f2 * 1.25);
  if (f2 > f3 / 1.25) f2 = Math.max(f1 * 1.25, f3 / 1.25);
  if (f1 > f2 / 1.25) f1 = Math.max(30, f2 / 1.25);
  return [Math.round(f1), Math.round(f2), Math.round(f3)];
}

export function isNeutralStereoSettings(s: StereoImagerSettings): boolean {
  return (
    !s.stereoize &&
    Math.abs(s.widths[0]) < 1e-4 &&
    Math.abs(s.widths[1]) < 1e-4 &&
    Math.abs(s.widths[2]) < 1e-4 &&
    Math.abs(s.widths[3]) < 1e-4
  );
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

class Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  z1 = 0;
  z2 = 0;

  constructor(c: BiquadCoeffs) {
    this.b0 = c.b0;
    this.b1 = c.b1;
    this.b2 = c.b2;
    this.a1 = c.a1;
    this.a2 = c.a2;
  }

  tick(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

function designButterworth2(
  type: 'lp' | 'hp' | 'ap',
  freq: number,
  sampleRate: number,
  q = Math.SQRT1_2
): BiquadCoeffs {
  const fc = clamp(freq, 15, sampleRate * 0.45);
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const alpha = s / (2 * q);
  const a0 = 1 + alpha;
  const a1 = (-2 * c) / a0;
  const a2 = (1 - alpha) / a0;
  if (type === 'lp') {
    const b0 = ((1 - c) * 0.5) / a0;
    return { b0, b1: (1 - c) / a0, b2: b0, a1, a2 };
  }
  if (type === 'hp') {
    const b0 = ((1 + c) * 0.5) / a0;
    return { b0, b1: -(1 + c) / a0, b2: b0, a1, a2 };
  }
  return { b0: (1 - alpha) / a0, b1: (-2 * c) / a0, b2: 1, a1, a2 };
}

interface ChannelSplitter {
  lp2a: Biquad;
  lp2b: Biquad;
  hp2a: Biquad;
  hp2b: Biquad;
  lp1a: Biquad;
  lp1b: Biquad;
  hp1a: Biquad;
  hp1b: Biquad;
  lp3a: Biquad;
  lp3b: Biquad;
  hp3a: Biquad;
  hp3b: Biquad;
  apLow0: Biquad;
  apLow1: Biquad;
  apHigh2: Biquad;
  apHigh3: Biquad;
}

function createChannelSplitter(
  f1: number,
  f2: number,
  f3: number,
  sampleRate: number
): ChannelSplitter {
  const lp1 = designButterworth2('lp', f1, sampleRate);
  const hp1 = designButterworth2('hp', f1, sampleRate);
  const lp2 = designButterworth2('lp', f2, sampleRate);
  const hp2 = designButterworth2('hp', f2, sampleRate);
  const lp3 = designButterworth2('lp', f3, sampleRate);
  const hp3 = designButterworth2('hp', f3, sampleRate);
  const ap1 = designButterworth2('ap', f1, sampleRate);
  const ap3 = designButterworth2('ap', f3, sampleRate);

  return {
    lp2a: new Biquad(lp2),
    lp2b: new Biquad(lp2),
    hp2a: new Biquad(hp2),
    hp2b: new Biquad(hp2),
    lp1a: new Biquad(lp1),
    lp1b: new Biquad(lp1),
    hp1a: new Biquad(hp1),
    hp1b: new Biquad(hp1),
    lp3a: new Biquad(lp3),
    lp3b: new Biquad(lp3),
    hp3a: new Biquad(hp3),
    hp3b: new Biquad(hp3),
    apLow0: new Biquad(ap3),
    apLow1: new Biquad(ap3),
    apHigh2: new Biquad(ap1),
    apHigh3: new Biquad(ap1),
  };
}

function splitSample(sp: ChannelSplitter, x: number, out: Float64Array): void {
  const lowHalf = sp.lp2b.tick(sp.lp2a.tick(x));
  const highHalf = sp.hp2b.tick(sp.hp2a.tick(x));
  out[0] = sp.apLow0.tick(sp.lp1b.tick(sp.lp1a.tick(lowHalf)));
  out[1] = sp.apLow1.tick(sp.hp1b.tick(sp.hp1a.tick(lowHalf)));
  out[2] = sp.apHigh2.tick(sp.lp3b.tick(sp.lp3a.tick(highHalf)));
  out[3] = sp.apHigh3.tick(sp.hp3b.tick(sp.hp3a.tick(highHalf)));
}

function softLimitSample(x: number): number {
  const ax = Math.abs(x);
  if (ax <= 0.985) return x;
  const excess = ax - 0.985;
  const limited = 0.985 + 0.015 * Math.tanh(excess / 0.015);
  return x < 0 ? -limited : limited;
}

// Olli Niemitalo 8-pole all-pass Hilbert quadrature coefficients (c = a^2).
// Branch A (with 1-sample delay z^-1) and Branch B maintain an exact 90 deg +/- 0.7 deg
// phase difference from 20 Hz to 20 kHz with strictly flat 1.0000 magnitude on both branches,
// eliminating all comb-filter notches and phaser artifacts in Stereoize Mode II.
const HILBERT_COEFFS_A = [
  0.6923878 * 0.6923878,
  0.9360654322959 * 0.9360654322959,
  0.9882295226860 * 0.9882295226860,
  0.9987488452737 * 0.9987488452737,
] as const;

const HILBERT_COEFFS_B = [
  0.4021921162426 * 0.4021921162426,
  0.8561710882420 * 0.8561710882420,
  0.9722909545651 * 0.9722909545651,
  0.9952884791278 * 0.9952884791278,
] as const;

// Subtle per-band Mode II stereoize weights: sub/bass (band 0) remains 100% phase-solid centered.
const MODE2_BAND_WEIGHTS = [0.0, 0.55, 0.8, 0.65] as const;

class AllPass2 {
  readonly c: number;
  x1 = 0;
  x2 = 0;
  y1 = 0;
  y2 = 0;

  constructor(c: number) {
    this.c = c;
  }

  tick(x: number): number {
    const y = this.x2 + this.c * (this.y2 - x);
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

class HilbertBranch {
  readonly stages: AllPass2[];
  readonly delayOne: boolean;
  prev = 0;

  constructor(coeffs: readonly number[], delayOne: boolean) {
    this.stages = coeffs.map((c) => new AllPass2(c));
    this.delayOne = delayOne;
  }

  tick(x: number): number {
    let v = x;
    if (this.delayOne) {
      v = this.prev;
      this.prev = x;
    }
    for (let i = 0; i < this.stages.length; i++) {
      v = this.stages[i].tick(v);
    }
    return v;
  }
}

export function widthGains(widthPercent: number): { midGain: number; sideGain: number } {
  const w = clamp(widthPercent, -100, 100) / 100;
  if (w <= 0) {
    return { midGain: 1, sideGain: 1 + w };
  }
  const sideGain = 1 + w * 1.45;
  const midGain = 1 / Math.sqrt(1 + 0.16 * w);
  return { midGain, sideGain };
}

/**
 * Renders a small processed stereo slice [from, to) with warm-up preroll.
 * Useful for lightweight visual snapshots without allocating the entire track.
 */
export function renderStereoImagerSlice(
  source: Float32Array[],
  sampleRate: number,
  settings: StereoImagerSettings,
  from: number,
  to: number
): Float32Array[] {
  const srcL = source[0] ?? new Float32Array(0);
  const srcR = source[1] ?? srcL;
  const total = srcL.length;
  const a = clamp(Math.floor(from), 0, total);
  const b = clamp(Math.floor(to), a, total);
  const outLen = b - a;
  const outL = new Float32Array(outLen);
  const outR = new Float32Array(outLen);
  if (outLen === 0) return [outL, outR];

  if (isNeutralStereoSettings(settings)) {
    outL.set(srcL.subarray(a, b));
    outR.set(srcR.subarray(a, b));
    return [outL, outR];
  }

  const [f1, f2, f3] = clampCrossovers(settings.crossovers, sampleRate);
  const splitL = createChannelSplitter(f1, f2, f3, sampleRate);
  const splitR = createChannelSplitter(f1, f2, f3, sampleRate);

  const gains = [
    widthGains(settings.widths[0]),
    widthGains(settings.widths[1]),
    widthGains(settings.widths[2]),
    widthGains(settings.widths[3]),
  ];

  // Stereoize setup (100% mono-compatible: injects orthogonal/opposite side to L and R)
  const useStereoize = settings.stereoize && settings.stereoizeAmount > 0.01;
  const stAmt = clamp(settings.stereoizeAmount, 0, 100) / 100;
  const useMode1 = useStereoize && settings.stereoizeMode === 'mode1';
  const useMode2 = useStereoize && settings.stereoizeMode === 'mode2';

  // Mode I (Ozone Classic): clean Haas-style L/R delay separation with Delay (0.5 - 20 ms)
  const delayMs = clamp(settings.stereoizeDelayMs, 0.5, 20.0);
  const delaySamples = (delayMs * sampleRate) / 1000;
  const bufSize = Math.max(64, 1 << Math.ceil(Math.log2(Math.ceil(delaySamples) + 8)));
  const bufMask = bufSize - 1;
  const delayBuf = useMode1 ? new Float32Array(bufSize) : null;
  let writePtr = 0;
  const mode1Gain = stAmt * 0.46;
  const mode1MidNorm = 1 / Math.sqrt(1 + 0.5 * mode1Gain * mode1Gain);

  // 4th-order high-pass (~140 Hz, -24 dB/oct) and smooth low-pass (~14.5 kHz) for Mode I delayed side
  const sideHpCoeffs = designButterworth2('hp', 140, sampleRate);
  const sideHpA = new Biquad(sideHpCoeffs);
  const sideHpB = new Biquad(sideHpCoeffs);
  const sideLp = new Biquad(
    designButterworth2('lp', Math.min(14500, sampleRate * 0.4), sampleRate)
  );

  // Mode II (Ozone 12 subtle): matched 90 deg Hilbert quadrature pair + phase-aligned 4-band split.
  // L and R pass through Branch A (preserving all existing stereo phase relationships),
  // while Mid passes through Branch B (exact 90 deg quadrature -> zero comb notches, flat magnitude).
  const hilbertAL = useMode2 ? new HilbertBranch(HILBERT_COEFFS_A, true) : null;
  const hilbertAR = useMode2 ? new HilbertBranch(HILBERT_COEFFS_A, true) : null;
  const hilbertBM = useMode2 ? new HilbertBranch(HILBERT_COEFFS_B, false) : null;
  const splitB = useMode2 ? createChannelSplitter(f1, f2, f3, sampleRate) : null;
  const mode2Gains = [
    stAmt * 0.48 * MODE2_BAND_WEIGHTS[0],
    stAmt * 0.48 * MODE2_BAND_WEIGHTS[1],
    stAmt * 0.48 * MODE2_BAND_WEIGHTS[2],
    stAmt * 0.48 * MODE2_BAND_WEIGHTS[3],
  ];
  const mode2Norms = mode2Gains.map((g) => 1 / Math.sqrt(1 + g * g));

  const preroll = Math.min(a, Math.round(sampleRate * 0.16));
  const startIdx = a - preroll;
  const bandsL = new Float64Array(4);
  const bandsR = new Float64Array(4);
  const bandsB = new Float64Array(4);

  const readFrac = (buf: Float32Array, d: number): number => {
    const pos = writePtr - d;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const v0 = buf[i0 & bufMask];
    const v1 = buf[(i0 + 1) & bufMask];
    return v0 + (v1 - v0) * frac;
  };

  for (let i = startIdx; i < b; i++) {
    let l = srcL[i] || 0;
    let r = srcR[i] || 0;

    if (delayBuf) {
      const mid = 0.5 * (l + r);
      const side = 0.5 * (l - r);
      delayBuf[writePtr & bufMask] = mid;
      const delayed = readFrac(delayBuf, delaySamples);
      writePtr++;
      const decorr = sideLp.tick(sideHpB.tick(sideHpA.tick(delayed)));
      const mOut = mid * mode1MidNorm;
      const sOut = side + decorr * mode1Gain;
      l = mOut + sOut;
      r = mOut - sOut;
    } else if (hilbertAL && hilbertAR && hilbertBM && splitB) {
      const mid = 0.5 * (l + r);
      l = hilbertAL.tick(l);
      r = hilbertAR.tick(r);
      const mB = hilbertBM.tick(mid);
      splitSample(splitB, mB, bandsB);
    }

    splitSample(splitL, l, bandsL);
    splitSample(splitR, r, bandsR);

    let sumL = 0;
    let sumR = 0;
    for (let band = 0; band < 4; band++) {
      const bl = bandsL[band];
      const br = bandsR[band];
      let mid = 0.5 * (bl + br);
      let side = 0.5 * (bl - br);
      if (useMode2) {
        const g2 = mode2Gains[band];
        if (g2 > 0) {
          const norm = mode2Norms[band];
          side += bandsB[band] * (g2 * norm);
          mid *= norm;
        }
      }
      const g = gains[band];
      const mOut = mid * g.midGain;
      const sOut = side * g.sideGain;
      sumL += mOut + sOut;
      sumR += mOut - sOut;
    }

    if (i >= a) {
      const idx = i - a;
      outL[idx] = softLimitSample(sumL);
      outR[idx] = softLimitSample(sumR);
    }
  }

  return [outL, outR];
}

/**
 * Renders a full-length stereo preview buffer where window [from, to) is processed
 * and crossfaded cleanly into the full source segment (matching splicePreview expectations).
 */
export function renderStereoImagerWindow(
  source: Float32Array[],
  sampleRate: number,
  settings: StereoImagerSettings,
  from: number,
  to: number
): Float32Array[] {
  const srcL = source[0] ?? new Float32Array(0);
  const srcR = source[1] ?? srcL;
  const total = srcL.length;
  const a = clamp(Math.floor(from), 0, total);
  const b = clamp(Math.ceil(to), a, total);
  const outL = new Float32Array(srcL);
  const outR = new Float32Array(srcR);
  if (b <= a || isNeutralStereoSettings(settings)) return [outL, outR];

  const [wetL, wetR] = renderStereoImagerSlice(source, sampleRate, settings, a, b);
  const fade = Math.max(1, Math.min(Math.round(sampleRate * 0.02), (b - a) >> 1));
  for (let i = a; i < b; i++) {
    let w = 1;
    if (a > 0 && i < a + fade) w = Math.min(w, (i - a) / fade);
    if (b < total && i > b - fade) w = Math.min(w, (b - i) / fade);
    const idx = i - a;
    outL[i] = srcL[i] * (1 - w) + wetL[idx] * w;
    outR[i] = srcR[i] * (1 - w) + wetR[idx] * w;
  }
  return [outL, outR];
}
