export const ADVANCED_WORKLET_NAME = 'zonyx-advanced-processor';

export interface DynamicsWorkletPacket {
  input: number;
  output: number;
  reduction: number;
  seconds: number;
}

/**
 * Real-time AudioWorkletProcessor for Z-Égaliseur (7-band cascaded biquads) and
 * Z-Limit/Comp (lookahead limiter + soft-knee compressor + live peak telemetry).
 * Runs directly on the Web Audio rendering thread (~2.6 ms latency, zero buffer swaps).
 */
export const ADVANCED_WORKLET_CODE = `
const MAX_EQ_SECTIONS = 28;

class AdvancedAudioWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.alive = true;
    this.mode = 'eq'; // 'eq' | 'limiter' | 'compressor'
    this.tBypass = false;
    this.sActive = 1;
    this.cParam = 1 - Math.exp(-1 / (0.008 * sampleRate));

    // EQ: 28 fixed biquad slots with smooth coefficient interpolation (zero clicks while dragging!)
    this.eqCount = 0;
    this.tb0 = new Float64Array(MAX_EQ_SECTIONS).fill(1);
    this.tb1 = new Float64Array(MAX_EQ_SECTIONS);
    this.tb2 = new Float64Array(MAX_EQ_SECTIONS);
    this.ta1 = new Float64Array(MAX_EQ_SECTIONS);
    this.ta2 = new Float64Array(MAX_EQ_SECTIONS);
    this.sb0 = new Float64Array(MAX_EQ_SECTIONS).fill(1);
    this.sb1 = new Float64Array(MAX_EQ_SECTIONS);
    this.sb2 = new Float64Array(MAX_EQ_SECTIONS);
    this.sa1 = new Float64Array(MAX_EQ_SECTIONS);
    this.sa2 = new Float64Array(MAX_EQ_SECTIONS);
    this.z1L = new Float64Array(MAX_EQ_SECTIONS);
    this.z2L = new Float64Array(MAX_EQ_SECTIONS);
    this.z1R = new Float64Array(MAX_EQ_SECTIONS);
    this.z2R = new Float64Array(MAX_EQ_SECTIONS);

    // Dynamics (limiter / compressor)
    this.tInput = 0;
    this.tCeiling = 0;
    this.tThreshold = 0;
    this.tRatio = 1;
    this.tKnee = 0;
    this.tAttack = 0;
    this.tRelease = 10;
    this.tMakeup = 0;
    this.sInput = 0;
    this.sCeiling = 0;
    this.sThreshold = 0;
    this.sRatio = 1;
    this.sKnee = 0;
    this.sMakeup = 0;
    this.dbGain = 0;

    // 5 ms lookahead buffer for clean limiter transients
    this.laSamples = Math.max(1, Math.ceil(sampleRate * 0.005));
    let laSize = 16;
    while (laSize < this.laSamples + 8) laSize <<= 1;
    this.laSize = laSize;
    this.laMask = laSize - 1;
    this.laL = new Float32Array(laSize);
    this.laR = new Float32Array(laSize);
    this.laPeak = new Float32Array(laSize);
    this.laWrite = 0;

    // Live dynamics telemetry packets (~125 Hz)
    this.telInterval = Math.max(128, Math.round(sampleRate / 125));
    this.telCount = 0;
    this.telIn = 0;
    this.telOut = 0;
    this.telRed = 0;

    this.port.onmessage = (event) => {
      const m = event.data;
      if (!m) return;
      if (m.dispose) { this.alive = false; return; }
      if (typeof m.bypass === 'boolean') this.tBypass = m.bypass;
      if (m.kind === 'eq' && Array.isArray(m.sections)) {
        this.mode = 'eq';
        const secs = m.sections;
        const count = Math.min(MAX_EQ_SECTIONS, secs.length);
        this.eqCount = count;
        for (let k = 0; k < MAX_EQ_SECTIONS; k++) {
          if (k < count) {
            const s = secs[k];
            this.tb0[k] = s[0]; this.tb1[k] = s[1]; this.tb2[k] = s[2];
            this.ta1[k] = s[3]; this.ta2[k] = s[4];
          } else {
            this.tb0[k] = 1; this.tb1[k] = 0; this.tb2[k] = 0;
            this.ta1[k] = 0; this.ta2[k] = 0;
          }
        }
      } else if (m.kind === 'dynamics' && m.params) {
        const p = m.params;
        this.mode = p.mode === 'compressor' ? 'compressor' : 'limiter';
        this.tInput = Math.max(-24, Math.min(24, p.input || 0));
        this.tCeiling = Math.max(-18, Math.min(12, p.ceiling || 0));
        this.tThreshold = Math.max(-60, Math.min(0, p.threshold || 0));
        this.tRatio = Math.max(1, Math.min(20, p.ratio || 1));
        this.tKnee = Math.max(0, Math.min(24, p.knee || 0));
        this.tAttack = Math.max(0, Math.min(100, p.attack || 0));
        this.tRelease = Math.max(10, Math.min(2000, p.release || 10));
        this.tMakeup = Math.max(-24, Math.min(24, p.makeup || 0));
      }
    };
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
    let sActive = this.sActive;

    if (this.mode === 'eq') {
      const count = this.eqCount;
      for (let i = 0; i < frames; i++) {
        sActive += (targetActive - sActive) * cParam;
        const xL = inL[i];
        const xR = inR[i];
        let yL = xL;
        let yR = xR;
        for (let k = 0; k < count; k++) {
          const b0 = (this.sb0[k] += (this.tb0[k] - this.sb0[k]) * cParam);
          const b1 = (this.sb1[k] += (this.tb1[k] - this.sb1[k]) * cParam);
          const b2 = (this.sb2[k] += (this.tb2[k] - this.sb2[k]) * cParam);
          const a1 = (this.sa1[k] += (this.ta1[k] - this.sa1[k]) * cParam);
          const a2 = (this.sa2[k] += (this.ta2[k] - this.sa2[k]) * cParam);

          const oL = b0 * yL + this.z1L[k];
          this.z1L[k] = b1 * yL - a1 * oL + this.z2L[k];
          this.z2L[k] = b2 * yL - a2 * oL;
          yL = oL;

          const oR = b0 * yR + this.z1R[k];
          this.z1R[k] = b1 * yR - a1 * oR + this.z2R[k];
          this.z2R[k] = b2 * yR - a2 * oR;
          yR = oR;
        }
        const fL = xL + (yL - xL) * sActive;
        const fR = xR + (yR - xR) * sActive;
        outL[i] = Number.isFinite(fL) ? fL : 0;
        if (outR) outR[i] = Number.isFinite(fR) ? fR : 0;
      }
      this.sActive = sActive;
      return true;
    }

    // Dynamics mode (limiter / compressor)
    const isLim = this.mode === 'limiter';
    const atkCoeff = this.tAttack <= 0 ? 0 : Math.exp(-1 / Math.max(1, (this.tAttack * sampleRate) / 1000));
    const relCoeff = Math.exp(-1 / Math.max(1, (this.tRelease * sampleRate) / 1000));
    const DB_TO_LIN = Math.LN10 / 20;
    const LOG20 = 20 / Math.LN10;
    const mask = this.laMask;
    const laSpan = isLim ? this.laSamples : 0;

    let sInput = this.sInput;
    let sCeiling = this.sCeiling;
    let sThreshold = this.sThreshold;
    let sRatio = this.sRatio;
    let sKnee = this.sKnee;
    let sMakeup = this.sMakeup;
    let dbGain = this.dbGain;
    let laWrite = this.laWrite;
    let telCount = this.telCount;
    let telIn = this.telIn;
    let telOut = this.telOut;
    let telRed = this.telRed;

    for (let i = 0; i < frames; i++) {
      sActive += (targetActive - sActive) * cParam;
      sInput += (this.tInput - sInput) * cParam;
      sCeiling += (this.tCeiling - sCeiling) * cParam;
      sThreshold += (this.tThreshold - sThreshold) * cParam;
      sRatio += (this.tRatio - sRatio) * cParam;
      sKnee += (this.tKnee - sKnee) * cParam;
      sMakeup += (this.tMakeup - sMakeup) * cParam;

      const xL = inL[i];
      const xR = inR[i];
      const inLin = Math.exp(sInput * DB_TO_LIN);
      const mkLin = isLim ? 1 : Math.exp(sMakeup * DB_TO_LIN);
      const ceilLin = Math.exp(sCeiling * DB_TO_LIN);

      const dL = xL * inLin;
      const dR = xR * inLin;
      const pkNow = Math.max(dL < 0 ? -dL : dL, dR < 0 ? -dR : dR);

      this.laL[laWrite] = dL;
      this.laR[laWrite] = dR;
      this.laPeak[laWrite] = pkNow;

      let readIdx = laWrite;
      let detPeak = pkNow;
      if (laSpan > 0) {
        readIdx = (laWrite - laSpan) & mask;
        let maxP = 0;
        for (let k = 0; k <= laSpan; k++) {
          const p = this.laPeak[(readIdx + k) & mask];
          if (p > maxP) maxP = p;
        }
        detPeak = maxP;
      }
      const curL = this.laL[readIdx];
      const curR = this.laR[readIdx];
      const curPeak = this.laPeak[readIdx];
      laWrite = (laWrite + 1) & mask;

      const levelDb = Math.log(detPeak > 1e-12 ? detPeak : 1e-12) * LOG20;
      const over = levelDb - sThreshold;
      const slope = 1 / sRatio - 1;
      let target = 0;
      if (isLim) {
        const ceilDb = sCeiling;
        target = Math.min(0, ceilDb - levelDb);
      } else if (sKnee > 0 && over > -sKnee * 0.5 && over < sKnee * 0.5) {
        const u = over + sKnee * 0.5;
        target = (slope * u * u) / (2 * sKnee);
      } else if (over >= sKnee * 0.5) {
        target = slope * over;
      }

      const sm = target < dbGain ? atkCoeff : relCoeff;
      dbGain = sm * dbGain + (1 - sm) * target;
      let gain = Math.exp(dbGain * DB_TO_LIN);
      const denom = curPeak * mkLin;
      if (denom > ceilLin && denom > 1e-12) {
        const safety = ceilLin / denom;
        if (safety < gain) gain = safety;
      }

      const yL = curL * gain * mkLin;
      const yR = curR * gain * mkLin;
      const dryL = isLim ? (this.laL[readIdx] / Math.max(1e-6, inLin)) : xL;
      const dryR = isLim ? (this.laR[readIdx] / Math.max(1e-6, inLin)) : xR;
      const fL = dryL + (yL - dryL) * sActive;
      const fR = dryR + (yR - dryR) * sActive;
      outL[i] = Number.isFinite(fL) ? fL : 0;
      if (outR) outR[i] = Number.isFinite(fR) ? fR : 0;

      const rawInPeak = Math.max(xL < 0 ? -xL : xL, xR < 0 ? -xR : xR);
      const finalOutPeak = Math.max(fL < 0 ? -fL : fL, fR < 0 ? -fR : fR);
      const redDb = sActive > 0.01 ? Math.max(0, -Math.log(gain > 1e-12 ? gain : 1e-12) * LOG20 * sActive) : 0;
      if (rawInPeak > telIn) telIn = rawInPeak;
      if (finalOutPeak > telOut) telOut = finalOutPeak;
      if (redDb > telRed) telRed = redDb;

      telCount++;
      if (telCount >= this.telInterval) {
        this.port.postMessage({
          input: telIn,
          output: telOut,
          reduction: telRed,
          seconds: telCount / sampleRate,
        });
        telCount = 0;
        telIn = 0;
        telOut = 0;
        telRed = 0;
      }
    }

    this.sActive = sActive;
    this.sInput = sInput;
    this.sCeiling = sCeiling;
    this.sThreshold = sThreshold;
    this.sRatio = sRatio;
    this.sKnee = sKnee;
    this.sMakeup = sMakeup;
    this.dbGain = dbGain;
    this.laWrite = laWrite;
    this.telCount = telCount;
    this.telIn = telIn;
    this.telOut = telOut;
    this.telRed = telRed;
    return true;
  }
}

registerProcessor('${ADVANCED_WORKLET_NAME}', AdvancedAudioWorklet);
`;
