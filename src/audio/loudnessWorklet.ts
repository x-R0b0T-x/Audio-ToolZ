/**
 * AudioWorkletNode de mesure temps réel ITU-R BS.1770-4 / EBU R128 :
 * - LUFS Momentané (400 ms), Court Terme (3 s) et Intégré (double porte -70 / -10 LU) ;
 * - True Peak 4x (dBTP) par canal + Max Hold ;
 * - Sample Peak (dBFS) et RMS par canal ;
 * - Émission cadencée (~20 Hz) hors du thread UI pour zéro impact sur les FPS.
 */

export const LOUDNESS_WORKLET_NAME = 'zonyx-loudness-meter';

export interface LiveLoudnessTelemetry {
  momentaryLufs: number;
  shortTermLufs: number;
  integratedLufs: number;
  truePeakLeftDb: number;
  truePeakRightDb: number;
  truePeakMaxDb: number;
  samplePeakLeftDb: number;
  samplePeakRightDb: number;
  rmsLeftDb: number;
  rmsRightDb: number;
}

export const LOUDNESS_WORKLET_CODE = `
class ZonyxLoudnessMeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate || 48000;
    this.stepLen = Math.max(1, Math.round(this.sr * 0.1));
    this.initFilters();
    this.initTruePeak();
    this.resetState();
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'reset') this.resetState();
    };
  }

  initFilters() {
    const fs = this.sr;
    const f0 = 1681.974450955533, gain = 3.999843853973347, q = 0.7071752369554196;
    let k = Math.tan((Math.PI * f0) / fs);
    const vh = Math.pow(10, gain / 20), vb = Math.pow(vh, 0.4996667741545416);
    let a0 = 1 + k / q + k * k;
    this.sh = {
      b0: (vh + (vb * k) / q + k * k) / a0,
      b1: (2 * (k * k - vh)) / a0,
      b2: (vh - (vb * k) / q + k * k) / a0,
      a1: (2 * (k * k - 1)) / a0,
      a2: (1 - k / q + k * k) / a0,
    };
    const f1 = 38.13547087602444, q1 = 0.5003270373238773;
    k = Math.tan((Math.PI * f1) / fs);
    a0 = 1 + k / q1 + k * k;
    this.hp = {
      b0: 1, b1: -2, b2: 1,
      a1: (2 * (k * k - 1)) / a0,
      a2: (1 - k / q1 + k * k) / a0,
    };
  }

  initTruePeak() {
    this.tpTaps = 12;
    this.tpPhases = [];
    for (let p = 1; p <= 3; p++) {
      const frac = p / 4;
      const h = new Float64Array(12);
      let sum = 0;
      for (let k = 0; k < 12; k++) {
        const t = k - 5 - frac;
        const sinc = Math.abs(t) < 1e-12 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
        const u = (k + 0.5) / 12;
        const w = 0.35875 - 0.48829 * Math.cos(2 * Math.PI * u) + 0.14128 * Math.cos(4 * Math.PI * u) - 0.01168 * Math.cos(6 * Math.PI * u);
        h[k] = sinc * w;
        sum += h[k];
      }
      for (let k = 0; k < 12; k++) h[k] /= sum;
      this.tpPhases.push(h);
    }
  }

  resetState() {
    this.s1aL = 0; this.s2aL = 0; this.s1bL = 0; this.s2bL = 0;
    this.s1aR = 0; this.s2aR = 0; this.s1bR = 0; this.s2bR = 0;
    this.tpRingL = new Float64Array(12);
    this.tpRingR = new Float64Array(12);
    this.tpIdx = 0;
    this.accKL = 0; this.accKR = 0; this.stepSamples = 0;
    this.ringSteps = new Float64Array(30); // 3 s = 30 x 100 ms
    this.ringPos = 0; this.ringFilled = 0;
    this.intHist = new Uint32Array(1200); // 0.1 dB bins from -70 to +50 LUFS
    this.intAbsSum = 0; this.intAbsCount = 0;
    this.truePeakMaxLin = 0;
    this.emitCounter = 0;
    this.winSpL = 0; this.winSpR = 0;
    this.winTpL = 0; this.winTpR = 0;
    this.winRmsL = 0; this.winRmsR = 0; this.winCount = 0;
    this.emitInterval = Math.max(128, Math.round(this.sr * 0.05));
    this.lastMomentary = -Infinity;
    this.lastShortTerm = -Infinity;
    this.lastIntegrated = -Infinity;
  }

  db(v) { return v > 1e-9 ? 20 * Math.log10(v) : -Infinity; }

  updateIntegrated(blockEnergy) {
    const absGate = Math.pow(10, (-70 + 0.691) / 10);
    if (blockEnergy <= absGate) return;
    this.intAbsSum += blockEnergy;
    this.intAbsCount++;
    const lufs = -0.691 + 10 * Math.log10(blockEnergy);
    const bin = Math.max(0, Math.min(1199, Math.floor((lufs + 70) * 10)));
    this.intHist[bin]++;
    const relGate = (this.intAbsSum / this.intAbsCount) * 0.1;
    const relLufs = -0.691 + 10 * Math.log10(relGate);
    const minBin = Math.max(0, Math.min(1199, Math.ceil((relLufs + 70) * 10)));
    let gatedSum = 0, gatedCount = 0;
    for (let b = minBin; b < 1200; b++) {
      const c = this.intHist[b];
      if (c > 0) {
        const bLufs = -70 + (b + 0.5) * 0.1;
        gatedSum += c * Math.pow(10, (bLufs + 0.691) / 10);
        gatedCount += c;
      }
    }
    if (gatedCount > 0) this.lastIntegrated = -0.691 + 10 * Math.log10(gatedSum / gatedCount);
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0) return true;
    const isMono = input.length === 1;
    const chL = input[0];
    const chR = isMono ? null : input[1];
    const outL = output && output[0];
    const outR = output && output[1];
    const n = chL.length;
    const sh = this.sh, hp = this.hp;
    const p1 = this.tpPhases[0], p2 = this.tpPhases[1], p3 = this.tpPhases[2];

    for (let i = 0; i < n; i++) {
      const vL = chL[i];
      if (outL) outL[i] = vL;
      const aL = vL < 0 ? -vL : vL;
      if (aL > this.winSpL) this.winSpL = aL;
      if (aL > this.winTpL) this.winTpL = aL;
      this.winRmsL += vL * vL;
      this.winCount++;

      this.tpRingL[this.tpIdx] = vL;
      let l1 = 0, l2 = 0, l3 = 0;
      let r = this.tpIdx;
      for (let k = 0; k < 12; k++) {
        const sL = this.tpRingL[r];
        l1 += sL * p1[k]; l2 += sL * p2[k]; l3 += sL * p3[k];
        r = r === 0 ? 11 : r - 1;
      }
      const mL = Math.max(Math.abs(l1), Math.abs(l2), Math.abs(l3));
      if (mL > this.winTpL) this.winTpL = mL;

      const y1L = sh.b0 * vL + this.s1aL;
      this.s1aL = sh.b1 * vL - sh.a1 * y1L + this.s2aL;
      this.s2aL = sh.b2 * vL - sh.a2 * y1L;
      const y2L = hp.b0 * y1L + this.s1bL;
      this.s1bL = hp.b1 * y1L - hp.a1 * y2L + this.s2bL;
      this.s2bL = hp.b2 * y1L - hp.a2 * y2L;
      this.accKL += y2L * y2L;

      if (!isMono && chR) {
        const vR = chR[i];
        if (outR) outR[i] = vR;
        const aR = vR < 0 ? -vR : vR;
        if (aR > this.winSpR) this.winSpR = aR;
        if (aR > this.winTpR) this.winTpR = aR;
        this.winRmsR += vR * vR;

        this.tpRingR[this.tpIdx] = vR;
        let r1 = 0, r2 = 0, r3 = 0;
        let rr = this.tpIdx;
        for (let k = 0; k < 12; k++) {
          const sR = this.tpRingR[rr];
          r1 += sR * p1[k]; r2 += sR * p2[k]; r3 += sR * p3[k];
          rr = rr === 0 ? 11 : rr - 1;
        }
        const mR = Math.max(Math.abs(r1), Math.abs(r2), Math.abs(r3));
        if (mR > this.winTpR) this.winTpR = mR;

        const y1R = sh.b0 * vR + this.s1aR;
        this.s1aR = sh.b1 * vR - sh.a1 * y1R + this.s2aR;
        this.s2aR = sh.b2 * vR - sh.a2 * y1R;
        const y2R = hp.b0 * y1R + this.s1bR;
        this.s1bR = hp.b1 * y1R - hp.a1 * y2R + this.s2bR;
        this.s2bR = hp.b2 * y1R - hp.a2 * y2R;
        this.accKR += y2R * y2R;
      } else if (outR) {
        outR[i] = vL;
      }

      this.tpIdx = this.tpIdx === 11 ? 0 : this.tpIdx + 1;

      this.stepSamples++;
      if (this.stepSamples >= this.stepLen) {
        const stepE = isMono
          ? this.accKL / this.stepSamples
          : (this.accKL + this.accKR) / this.stepSamples;
        this.ringSteps[this.ringPos] = stepE;
        this.ringPos = (this.ringPos + 1) % 30;
        if (this.ringFilled < 30) this.ringFilled++;
        this.accKL = 0; this.accKR = 0; this.stepSamples = 0;

        if (this.ringFilled >= 4) {
          let mSum = 0;
          for (let j = 1; j <= 4; j++) mSum += this.ringSteps[(this.ringPos - j + 30) % 30];
          const mE = mSum / 4;
          this.lastMomentary = mE > 1e-12 ? -0.691 + 10 * Math.log10(mE) : -Infinity;
          this.updateIntegrated(mE);
        }
        if (this.ringFilled >= 30) {
          let sSum = 0;
          for (let j = 0; j < 30; j++) sSum += this.ringSteps[j];
          const sE = sSum / 30;
          this.lastShortTerm = sE > 1e-12 ? -0.691 + 10 * Math.log10(sE) : -Infinity;
        }
      }
    }

    this.emitCounter += n;
    if (this.emitCounter >= this.emitInterval && this.winCount > 0) {
      const tpRight = isMono ? this.winTpL : this.winTpR;
      const spRight = isMono ? this.winSpL : this.winSpR;
      const rmsRight = isMono ? this.winRmsL : this.winRmsR;
      const tpMax = Math.max(this.winTpL, tpRight);
      if (tpMax > this.truePeakMaxLin) this.truePeakMaxLin = tpMax;
      this.port.postMessage({
        momentaryLufs: this.lastMomentary,
        shortTermLufs: this.lastShortTerm,
        integratedLufs: this.lastIntegrated,
        truePeakLeftDb: this.db(this.winTpL),
        truePeakRightDb: this.db(tpRight),
        truePeakMaxDb: this.db(this.truePeakMaxLin),
        samplePeakLeftDb: this.db(this.winSpL),
        samplePeakRightDb: this.db(spRight),
        rmsLeftDb: this.db(Math.sqrt(this.winRmsL / this.winCount)),
        rmsRightDb: this.db(Math.sqrt(rmsRight / this.winCount)),
      });
      this.emitCounter = 0;
      this.winSpL = 0; this.winSpR = 0;
      this.winTpL = 0; this.winTpR = 0;
      this.winRmsL = 0; this.winRmsR = 0; this.winCount = 0;
    }
    return true;
  }
}
registerProcessor('${LOUDNESS_WORKLET_NAME}', ZonyxLoudnessMeterProcessor);
`;
