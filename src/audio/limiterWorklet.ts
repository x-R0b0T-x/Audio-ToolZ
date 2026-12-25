/**
 * Z-Limiter — AudioWorkletProcessor temps réel True Peak 4x + Lookahead (LOT 3).
 *
 * Miroir exact des équations de `src/audio/limiterDsp.ts` :
 * - Filtre polyphase FIR 4x (3 phases x 12 taps Blackman-Harris, délai causal exact = 5 échantillons).
 * - Fenêtre lookahead O(1) par monotonic deque pré-allouée (zéro allocation dans `process()`).
 * - Relâchement manuel + Auto-Release double constante de temps.
 * - Garde-fou doux hyperbolique post-gain (sans écrêtage dur systématique).
 * - Télémétrie temps réel ~30 Hz : `inPeakDb`, `outPeakDb`, `grDb`, `seconds`.
 */

import { TRUE_PEAK_PHASES } from './loudness';
import { TP_CAUSAL_DELAY, TP_SAFETY_MARGIN_DB, TP_TAPS } from './limiterDsp';

export const LIMITER_WORKLET_NAME = 'zonyx-limiter-processor';

export interface LimiterWorkletPacket {
  inPeakDb: number;
  outPeakDb: number;
  grDb: number;
  inLinear: number;
  outLinear: number;
  seconds: number;
}

const P1_JSON = JSON.stringify(Array.from(TRUE_PEAK_PHASES[0]));
const P2_JSON = JSON.stringify(Array.from(TRUE_PEAK_PHASES[1]));
const P3_JSON = JSON.stringify(Array.from(TRUE_PEAK_PHASES[2]));

export const LIMITER_WORKLET_CODE = `
const TP_TAPS = ${TP_TAPS};
const TP_CAUSAL_DELAY = ${TP_CAUSAL_DELAY};
const TP_SAFETY_MARGIN_DB = ${TP_SAFETY_MARGIN_DB};
const P1 = new Float64Array(${P1_JSON});
const P2 = new Float64Array(${P2_JSON});
const P3 = new Float64Array(${P3_JSON});

class ZonyxLimiterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.disposed = false;
    this.bypass = false;

    this.targetInputGainDb = 0;
    this.targetCeilingDb = -0.3;
    this.curInputGainDb = 0;
    this.curCeilingDb = -0.3;
    this.lookaheadMs = 5;
    this.releaseMs = 120;
    this.autoRelease = true;
    this.truePeak = true;

    this.smoothAlpha = 1 - Math.exp(-1 / Math.max(1, sampleRate * 0.008));

    // Capacité max pour 10 ms à 192 kHz + 5 taps = 1925 -> 4096 (puissance de 2)
    let ringSize = 16;
    const maxDelay = Math.ceil(sampleRate * 0.012) + TP_CAUSAL_DELAY + 16;
    while (ringSize < maxDelay) ringSize <<= 1;
    this.ringSize = ringSize;
    this.ringMask = ringSize - 1;

    this.ringL = new Float32Array(ringSize);
    this.ringR = new Float32Array(ringSize);
    this.dequeIdx = new Int32Array(ringSize);
    this.dequeVal = new Float64Array(ringSize);
    this.dqHead = 0;
    this.dqTail = 0;
    this.writePos = 0;
    this.sampleCounter = 0;

    this.inFirL = new Float64Array(TP_TAPS);
    this.inFirR = new Float64Array(TP_TAPS);
    this.outFirL = new Float64Array(TP_TAPS);
    this.outFirR = new Float64Array(TP_TAPS);
    this.firPos = 0;

    this.gainFast = 1;
    this.gainSlow = 1;
    this.recomputeCoeffs();

    // Télémétrie ~30 Hz
    this.telInterval = Math.max(128, Math.round(sampleRate / 30));
    this.telCount = 0;
    this.telInPeak = 0;
    this.telOutPeak = 0;
    this.telGrDb = 0;

    this.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.dispose) {
        this.disposed = true;
        return;
      }
      if (typeof m.bypass === 'boolean') this.bypass = m.bypass;
      if (typeof m.inputGainDb === 'number' && Number.isFinite(m.inputGainDb)) {
        this.targetInputGainDb = Math.max(-24, Math.min(24, m.inputGainDb));
      }
      if (typeof m.ceilingDb === 'number' && Number.isFinite(m.ceilingDb)) {
        this.targetCeilingDb = Math.max(-18, Math.min(0, m.ceilingDb));
      }
      let needRecompute = false;
      if (typeof m.lookaheadMs === 'number' && Number.isFinite(m.lookaheadMs)) {
        const clamped = Math.max(0.5, Math.min(10, m.lookaheadMs));
        if (clamped !== this.lookaheadMs) {
          this.lookaheadMs = clamped;
          needRecompute = true;
        }
      }
      if (typeof m.releaseMs === 'number' && Number.isFinite(m.releaseMs)) {
        const clamped = Math.max(10, Math.min(2000, m.releaseMs));
        if (clamped !== this.releaseMs) {
          this.releaseMs = clamped;
          needRecompute = true;
        }
      }
      if (typeof m.autoRelease === 'boolean') this.autoRelease = m.autoRelease;
      if (typeof m.truePeak === 'boolean') {
        if (m.truePeak !== this.truePeak) {
          this.truePeak = m.truePeak;
          needRecompute = true;
        }
      }
      if (m.immediate === true) {
        this.curInputGainDb = this.targetInputGainDb;
        this.curCeilingDb = this.targetCeilingDb;
      }
      if (needRecompute) this.recomputeCoeffs();
    };
  }

  recomputeCoeffs() {
    this.laSamples = Math.max(1, Math.round((this.lookaheadMs * sampleRate) / 1000));
    this.totalDelay = this.truePeak ? this.laSamples + TP_CAUSAL_DELAY : this.laSamples;
    this.atkCoeff = Math.exp(-6.0 / Math.max(1, this.laSamples));
    this.relManualCoeff = Math.exp(-1 / Math.max(1, (this.releaseMs * sampleRate) / 1000));
    this.relFastCoeff = Math.exp(-1 / Math.max(1, 0.025 * sampleRate));
    this.relSlowCoeff = Math.exp(-1 / Math.max(1, 0.350 * sampleRate));
  }

  softSafetyClamp(sample, ceilingLin) {
    const absV = sample < 0 ? -sample : sample;
    const kneeStart = ceilingLin * 0.96;
    if (absV <= kneeStart) return sample;
    const span = ceilingLin - kneeStart;
    if (span <= 1e-9) return sample < 0 ? -ceilingLin : ceilingLin;
    const shaped = kneeStart + span * Math.tanh((absV - kneeStart) / span);
    return sample < 0 ? -shaped : shaped;
  }

  evalTruePeak(firBuf, firPos) {
    const centerIdx = (firPos - TP_CAUSAL_DELAY + TP_TAPS) % TP_TAPS;
    const cVal = firBuf[centerIdx];
    let pk = cVal < 0 ? -cVal : cVal;
    let y1 = 0;
    let y2 = 0;
    let y3 = 0;
    let r = firPos;
    for (let k = 0; k < TP_TAPS; k++) {
      const v = firBuf[r];
      y1 += v * P1[k];
      y2 += v * P2[k];
      y3 += v * P3[k];
      r = r === 0 ? TP_TAPS - 1 : r - 1;
    }
    const a1 = y1 < 0 ? -y1 : y1;
    const a2 = y2 < 0 ? -y2 : y2;
    const a3 = y3 < 0 ? -y3 : y3;
    if (a1 > pk) pk = a1;
    if (a2 > pk) pk = a2;
    if (a3 > pk) pk = a3;
    return pk;
  }

  process(inputs, outputs) {
    if (this.disposed) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const frames = output[0].length;
    if (!input || input.length === 0) {
      for (let c = 0; c < output.length; c++) output[c].fill(0);
      return true;
    }

    const inL = input[0];
    const hasStereoIn = input.length > 1;
    const inR = hasStereoIn ? input[1] : input[0];
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : null;

    if (this.bypass) {
      for (let i = 0; i < frames; i++) {
        const l = inL[i];
        const r = inR[i];
        outL[i] = l;
        if (outR) outR[i] = r;
        const aL = l < 0 ? -l : l;
        const aR = r < 0 ? -r : r;
        const pk = aL > aR ? aL : aR;
        if (pk > this.telInPeak) this.telInPeak = pk;
        if (pk > this.telOutPeak) this.telOutPeak = pk;
      }
      this.telCount += frames;
      if (this.telCount >= this.telInterval) {
        const inPeakDb = this.telInPeak > 1e-6 ? 20 * Math.log10(this.telInPeak) : -120;
        const outPeakDb = this.telOutPeak > 1e-6 ? 20 * Math.log10(this.telOutPeak) : -120;
        this.port.postMessage({
          inPeakDb,
          outPeakDb,
          grDb: 0,
          inLinear: this.telInPeak,
          outLinear: this.telOutPeak,
          seconds: this.telCount / sampleRate,
        });
        this.telCount = 0;
        this.telInPeak = 0;
        this.telOutPeak = 0;
        this.telGrDb = 0;
      }
      return true;
    }

    const alpha = this.smoothAlpha;
    const ringMask = this.ringMask;
    const laSamples = this.laSamples;
    const totalDelay = this.totalDelay;
    const atkCoeff = this.atkCoeff;
    const relManualCoeff = this.relManualCoeff;
    const relFastCoeff = this.relFastCoeff;
    const relSlowCoeff = this.relSlowCoeff;
    const autoRel = this.autoRelease;
    const tp = this.truePeak;
    const DB_TO_LIN = Math.LN10 / 20;

    let curInDb = this.curInputGainDb;
    let curCeilDb = this.curCeilingDb;
    let gainFast = this.gainFast;
    let gainSlow = this.gainSlow;
    let writePos = this.writePos;
    let firPos = this.firPos;
    let dqHead = this.dqHead;
    let dqTail = this.dqTail;
    let sampleCounter = this.sampleCounter;

    for (let i = 0; i < frames; i++) {
      curInDb += (this.targetInputGainDb - curInDb) * alpha;
      curCeilDb += (this.targetCeilingDb - curCeilDb) * alpha;
      const inLin = Math.exp(curInDb * DB_TO_LIN);
      const ceilLin = Math.exp(curCeilDb * DB_TO_LIN);
      const effCeilLin = tp ? Math.exp((curCeilDb + TP_SAFETY_MARGIN_DB) * DB_TO_LIN) : ceilLin;

      const dL = inL[i] * inLin;
      const dR = hasStereoIn ? inR[i] * inLin : dL;

      this.ringL[writePos] = dL;
      this.ringR[writePos] = dR;
      this.inFirL[firPos] = dL;
      this.inFirR[firPos] = dR;

      let linkedPeak = 0;
      if (tp) {
        const pkL = this.evalTruePeak(this.inFirL, firPos);
        const pkR = hasStereoIn ? this.evalTruePeak(this.inFirR, firPos) : pkL;
        linkedPeak = pkL > pkR ? pkL : pkR;
      } else {
        const aL = dL < 0 ? -dL : dL;
        const aR = dR < 0 ? -dR : dR;
        linkedPeak = aL > aR ? aL : aR;
      }
      if (linkedPeak > this.telInPeak) this.telInPeak = linkedPeak;

      const reqGain = linkedPeak > effCeilLin ? effCeilLin / linkedPeak : 1;
      while (dqHead !== dqTail && this.dequeIdx[dqHead] < sampleCounter - laSamples) {
        dqHead = (dqHead + 1) & ringMask;
      }
      while (dqHead !== dqTail && this.dequeVal[(dqTail - 1) & ringMask] >= reqGain) {
        dqTail = (dqTail - 1) & ringMask;
      }
      this.dequeIdx[dqTail] = sampleCounter;
      this.dequeVal[dqTail] = reqGain;
      dqTail = (dqTail + 1) & ringMask;

      const targetGain = this.dequeVal[dqHead];

      if (targetGain < gainFast) {
        gainFast = atkCoeff * gainFast + (1 - atkCoeff) * targetGain;
      } else {
        const rc = autoRel ? relFastCoeff : relManualCoeff;
        gainFast = rc * gainFast + (1 - rc) * targetGain;
      }

      let appliedGain = gainFast;
      if (autoRel) {
        if (targetGain < gainSlow) {
          gainSlow = atkCoeff * gainSlow + (1 - atkCoeff) * targetGain;
        } else {
          gainSlow = relSlowCoeff * gainSlow + (1 - relSlowCoeff) * targetGain;
        }
        appliedGain = gainFast < gainSlow ? gainFast : gainSlow;
      }

      const readPos = (writePos - totalDelay) & ringMask;
      const rL = this.ringL[readPos];
      const rR = this.ringR[readPos];
      const arL = rL < 0 ? -rL : rL;
      const arR = rR < 0 ? -rR : rR;
      const delayedPeak = arL > arR ? arL : arR;
      if (delayedPeak * appliedGain > effCeilLin && delayedPeak > 1e-12) {
        const capGain = effCeilLin / delayedPeak;
        if (capGain < appliedGain) appliedGain = capGain;
      }

      const grDb = appliedGain < 1 ? -20 * Math.log10(appliedGain > 1e-6 ? appliedGain : 1e-6) : 0;
      if (grDb > this.telGrDb) this.telGrDb = grDb;

      const yL = this.softSafetyClamp(rL * appliedGain, ceilLin);
      const yR = hasStereoIn ? this.softSafetyClamp(rR * appliedGain, ceilLin) : yL;
      const sL = Number.isFinite(yL) ? yL : 0;
      const sR = Number.isFinite(yR) ? yR : 0;
      outL[i] = sL;
      if (outR) outR[i] = sR;

      this.outFirL[firPos] = sL;
      this.outFirR[firPos] = sR;
      let outPk = 0;
      if (tp) {
        const oL = this.evalTruePeak(this.outFirL, firPos);
        const oR = hasStereoIn ? this.evalTruePeak(this.outFirR, firPos) : oL;
        outPk = oL > oR ? oL : oR;
      } else {
        const oL = sL < 0 ? -sL : sL;
        const oR = sR < 0 ? -sR : sR;
        outPk = oL > oR ? oL : oR;
      }
      if (outPk > this.telOutPeak) this.telOutPeak = outPk;

      writePos = (writePos + 1) & ringMask;
      firPos = firPos + 1 === TP_TAPS ? 0 : firPos + 1;
      sampleCounter++;
    }

    this.curInputGainDb = curInDb;
    this.curCeilingDb = curCeilDb;
    this.gainFast = gainFast;
    this.gainSlow = gainSlow;
    this.writePos = writePos;
    this.firPos = firPos;
    this.dqHead = dqHead;
    this.dqTail = dqTail;
    this.sampleCounter = sampleCounter;

    this.telCount += frames;
    if (this.telCount >= this.telInterval) {
      const inPeakDb = this.telInPeak > 1e-6 ? 20 * Math.log10(this.telInPeak) : -120;
      const outPeakDb = this.telOutPeak > 1e-6 ? 20 * Math.log10(this.telOutPeak) : -120;
      this.port.postMessage({
        inPeakDb,
        outPeakDb,
        grDb: this.telGrDb,
        inLinear: this.telInPeak,
        outLinear: this.telOutPeak,
        seconds: this.telCount / sampleRate,
      });
      this.telCount = 0;
      this.telInPeak = 0;
      this.telOutPeak = 0;
      this.telGrDb = 0;
    }

    return true;
  }
}

registerProcessor('${LIMITER_WORKLET_NAME}', ZonyxLimiterProcessor);
`;
