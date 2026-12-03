export const STEREO_WORKLET_NAME = 'zonyx-stereo-processor';

/**
 * Real-time AudioWorkletProcessor for Z-Stéréo (4-band phase-coherent LR4 M/S imager + Stereoize).
 * Runs directly on the Web Audio rendering thread (~2.6 ms knob-to-ear latency, zero buffer swaps).
 */
export const STEREO_WORKLET_CODE = `
const HILBERT_A = [
  0.6923878 * 0.6923878,
  0.9360654322959 * 0.9360654322959,
  0.9882295226860 * 0.9882295226860,
  0.9987488452737 * 0.9987488452737,
];
const HILBERT_B = [
  0.4021921162426 * 0.4021921162426,
  0.8561710882420 * 0.8561710882420,
  0.9722909545651 * 0.9722909545651,
  0.9952884791278 * 0.9952884791278,
];
const MODE2_WEIGHTS = [0.0, 0.55, 0.8, 0.65];

function makeBq(type, freq, sr) {
  const fc = Math.max(15, Math.min(sr * 0.45, freq));
  const w0 = (2 * Math.PI * fc) / sr;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const alpha = s / (2 * Math.SQRT1_2);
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

function tickBq(x, c, st) {
  const y = c.b0 * x + st.z1;
  st.z1 = c.b1 * x - c.a1 * y + st.z2;
  st.z2 = c.b2 * x - c.a2 * y;
  return y;
}

function createSplitState() {
  const z = () => ({ z1: 0, z2: 0 });
  return {
    lp2a: z(), lp2b: z(), hp2a: z(), hp2b: z(),
    lp1a: z(), lp1b: z(), hp1a: z(), hp1b: z(),
    lp3a: z(), lp3b: z(), hp3a: z(), hp3b: z(),
    apLow0: z(), apLow1: z(), apHigh2: z(), apHigh3: z(),
  };
}

function createHilbert(coeffs, delayOne) {
  return {
    delayOne,
    prev: 0,
    stages: coeffs.map((c) => ({ c, x1: 0, x2: 0, y1: 0, y2: 0 })),
  };
}

function tickHilbert(h, x) {
  let v = x;
  if (h.delayOne) { v = h.prev; h.prev = x; }
  for (let i = 0; i < h.stages.length; i++) {
    const s = h.stages[i];
    const y = s.x2 + s.c * (s.y2 - v);
    s.x2 = s.x1; s.x1 = v;
    s.y2 = s.y1; s.y1 = y;
    v = y;
  }
  return v;
}

class StereoImagerWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.alive = true;
    this.crossovers = [120, 1000, 5000];
    this.tWidths = [0, 0, 0, 0];
    this.sWidths = [0, 0, 0, 0];
    this.tStereoize = false;
    this.tStereoizeAmount = 0;
    this.sStereoizeAmount = 0;
    this.tStereoizeMode = 'mode2';
    this.tStereoizeDelayMs = 6.0;
    this.sStereoizeDelayMs = 6.0;
    this.tBypass = false;
    this.sActive = 1;
    this.cParam = 1 - Math.exp(-1 / (0.01 * sampleRate));

    this.co = null;
    this.spL = createSplitState();
    this.spR = createSplitState();
    this.bL = new Float64Array(4);
    this.bR = new Float64Array(4);
    this.updateCrossovers([120, 1000, 5000]);

    const maxHaas = Math.ceil(sampleRate * 0.03) + 16;
    let sz = 64;
    while (sz < maxHaas) sz <<= 1;
    this.haasSize = sz;
    this.haasMask = sz - 1;
    this.haasBuf = new Float32Array(sz);
    this.haasWrite = 0;
    this.hilbA = createHilbert(HILBERT_A, true);
    this.hilbB = createHilbert(HILBERT_B, false);

    this.port.onmessage = (event) => {
      const m = event.data;
      if (!m) return;
      if (m.dispose) { this.alive = false; return; }
      if (Array.isArray(m.crossovers) && m.crossovers.length === 3) {
        const [f1, f2, f3] = m.crossovers;
        if (f1 !== this.crossovers[0] || f2 !== this.crossovers[1] || f3 !== this.crossovers[2]) {
          this.updateCrossovers([f1, f2, f3]);
        }
      }
      if (Array.isArray(m.widths) && m.widths.length === 4) {
        for (let b = 0; b < 4; b++) this.tWidths[b] = Math.max(-100, Math.min(100, m.widths[b]));
      }
      if (typeof m.stereoize === 'boolean') this.tStereoize = m.stereoize;
      if (typeof m.stereoizeAmount === 'number') this.tStereoizeAmount = Math.max(0, Math.min(100, m.stereoizeAmount));
      if (m.stereoizeMode === 'mode1' || m.stereoizeMode === 'mode2') this.tStereoizeMode = m.stereoizeMode;
      if (typeof m.stereoizeDelayMs === 'number') this.tStereoizeDelayMs = Math.max(0.5, Math.min(20, m.stereoizeDelayMs));
      if (typeof m.bypass === 'boolean') this.tBypass = m.bypass;
    };
  }

  updateCrossovers(xs) {
    this.crossovers = [xs[0], xs[1], xs[2]];
    this.co = {
      lp1: makeBq('lp', xs[0], sampleRate),
      hp1: makeBq('hp', xs[0], sampleRate),
      lp2: makeBq('lp', xs[1], sampleRate),
      hp2: makeBq('hp', xs[1], sampleRate),
      lp3: makeBq('lp', xs[2], sampleRate),
      hp3: makeBq('hp', xs[2], sampleRate),
      ap1: makeBq('ap', xs[0], sampleRate),
      ap3: makeBq('ap', xs[2], sampleRate),
    };
  }

  split(sp, x, out) {
    const co = this.co;
    const lowHalf = tickBq(tickBq(x, co.lp2, sp.lp2a), co.lp2, sp.lp2b);
    const highHalf = tickBq(tickBq(x, co.hp2, sp.hp2a), co.hp2, sp.hp2b);
    out[0] = tickBq(tickBq(tickBq(lowHalf, co.lp1, sp.lp1a), co.lp1, sp.lp1b), co.ap3, sp.apLow0);
    out[1] = tickBq(tickBq(tickBq(lowHalf, co.hp1, sp.hp1a), co.hp1, sp.hp1b), co.ap3, sp.apLow1);
    out[2] = tickBq(tickBq(tickBq(highHalf, co.lp3, sp.lp3a), co.lp3, sp.lp3b), co.ap1, sp.apHigh2);
    out[3] = tickBq(tickBq(tickBq(highHalf, co.hp3, sp.hp3a), co.hp3, sp.hp3b), co.ap1, sp.apHigh3);
  }

  process(inputs, outputs) {
    if (!this.alive) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const frames = output[0].length;
    if (!input || input.length === 0) {
      for (let c = 0; c < output.length; c++) output[c].fill(0);
      return true;
    }

    const inL = input[0];
    const inR = input.length > 1 ? input[1] : input[0];
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : null;

    const cParam = this.cParam;
    const targetActive = this.tBypass ? 0 : 1;
    const targetAmt = this.tStereoize ? this.tStereoizeAmount : 0;
    const mode1 = this.tStereoizeMode === 'mode1';
    const bL = this.bL;
    const bR = this.bR;
    const spMs = sampleRate * 0.001;
    const mask = this.haasMask;
    const maxHaas = this.haasSize - 4;

    let sActive = this.sActive;
    let sAmt = this.sStereoizeAmount;
    let sDelay = this.sStereoizeDelayMs;
    let haasWrite = this.haasWrite;

    for (let i = 0; i < frames; i++) {
      sActive += (targetActive - sActive) * cParam;
      sAmt += (targetAmt - sAmt) * cParam;
      sDelay += (this.tStereoizeDelayMs - sDelay) * cParam;
      for (let b = 0; b < 4; b++) {
        this.sWidths[b] += (this.tWidths[b] - this.sWidths[b]) * cParam;
      }

      const xL = inL[i];
      const xR = inR[i];
      this.split(this.spL, xL, bL);
      this.split(this.spR, xR, bR);

      const amtNorm = sAmt * 0.01;
      const monoSum = 0.5 * (xL + xR);
      const qA = tickHilbert(this.hilbA, monoSum);
      const qB = tickHilbert(this.hilbB, monoSum);
      const quadSide = qB - qA;

      this.haasBuf[haasWrite] = monoSum;
      const delaySamps = Math.max(1, Math.min(maxHaas, sDelay * spMs));
      const hPos = haasWrite - delaySamps;
      const hi0 = Math.floor(hPos);
      const hf = hPos - hi0;
      const ha = hi0 & mask;
      const delayedMono = this.haasBuf[ha] * (1 - hf) + this.haasBuf[(ha + 1) & mask] * hf;
      haasWrite = (haasWrite + 1) & mask;

      let sumL = 0;
      let sumR = 0;
      for (let b = 0; b < 4; b++) {
        const w = this.sWidths[b] * 0.01;
        let midGain, sideGain;
        if (w <= 0) {
          midGain = 1;
          sideGain = 1 + w;
        } else {
          sideGain = 1 + w * 1.45;
          midGain = 1 / Math.sqrt(1 + 0.16 * w);
        }
        const mid = 0.5 * (bL[b] + bR[b]) * midGain;
        let side = 0.5 * (bL[b] - bR[b]) * sideGain;

        if (amtNorm > 0.001 && !mode1) {
          side += quadSide * (amtNorm * 0.34 * MODE2_WEIGHTS[b]);
        }
        sumL += mid + side;
        sumR += mid - side;
      }

      if (amtNorm > 0.001 && mode1) {
        const haasSide = (delayedMono - monoSum) * (amtNorm * 0.48);
        sumL += haasSide;
        sumR -= haasSide;
      }

      // Soft limit at 0.985 -> 1.0
      const lim = (v) => {
        const ax = v < 0 ? -v : v;
        if (ax <= 0.985) return v;
        const l = 0.985 + 0.015 * Math.tanh((ax - 0.985) / 0.015);
        return v < 0 ? -l : l;
      };
      const yL = lim(sumL);
      const yR = lim(sumR);

      const finL = xL + (yL - xL) * sActive;
      const finR = xR + (yR - xR) * sActive;
      outL[i] = Number.isFinite(finL) ? finL : 0;
      if (outR) outR[i] = Number.isFinite(finR) ? finR : 0;
    }

    this.sActive = sActive;
    this.sStereoizeAmount = sAmt;
    this.sStereoizeDelayMs = sDelay;
    this.haasWrite = haasWrite;
    return true;
  }
}

registerProcessor('${STEREO_WORKLET_NAME}', StereoImagerWorklet);
`;
