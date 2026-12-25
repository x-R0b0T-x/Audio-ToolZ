export const DEESSER_WORKLET_NAME = 'zonyx-deesser-processor';

export interface DeesserWorkletPacket {
  grDb: number;
}

/**
 * Real-time AudioWorkletProcessor for Z-Deesser (loaded via Blob URL).
 * Runs the exact same phase-coherent LR4 + 2nd-order Butterworth all-pass
 * split-band crossover & stereo-linked sibilance detector as deesserDsp.ts
 * directly on the Web Audio rendering thread (~2.6 ms latency, zero buffer swaps).
 */
export const DEESSER_WORKLET_CODE = `
const BAND_SPECS = {
  'low-hi': { lowHz: 1000, highHz: 4000, openTop: false },
  'mid-hi': { lowHz: 2000, highHz: 4000, openTop: false },
  'high': { lowHz: 5000, highHz: 10000, openTop: false },
  'hi-end': { lowHz: 5000, highHz: 20000, openTop: true },
};

function makeBiquad(type, freq, sr) {
  const fc = Math.max(20, Math.min(sr * 0.45, freq));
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

function stepBiquad(x, c, st) {
  const y = c.b0 * x + st.z1;
  st.z1 = c.b1 * x - c.a1 * y + st.z2;
  st.z2 = c.b2 * x - c.a2 * y;
  return y;
}

function createSplitter() {
  const z = () => ({ z1: 0, z2: 0 });
  return {
    lpLow1: z(), lpLow2: z(), hpLow1: z(), hpLow2: z(),
    lpHigh1: z(), lpHigh2: z(), hpHigh1: z(), hpHigh2: z(), apHigh: z(),
  };
}

class DeesserWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.alive = true;
    this.band = 'high';
    this.listenMode = 'normal';
    this.tProcessing = 0;
    this.tIntensity = 0;
    this.tSharpness = 0;
    this.tMix = 0;
    this.tBypass = false;

    this.sProcessing = 0;
    this.sIntensity = 0;
    this.sSharpness = 0;
    this.sMix = 0;
    this.sActive = 1;

    this.cParam = this.coeff(8.0);
    this.cFullEnv = this.coeff(16.0);
    this.splitL = createSplitter();
    this.splitR = createSplitter();
    this.useHighSplit = false;
    this.lpLowCo = null;
    this.hpLowCo = null;
    this.lpHighCo = null;
    this.hpHighCo = null;
    this.apHighCo = null;
    this.updateBand('high');

    this.bandEnv = 0;
    this.fullEnv = 0;
    this.grSmooth = 0;

    this.telInterval = Math.max(128, Math.round(sampleRate / 125));
    this.telCount = 0;
    this.telPeakGr = 0;

    this.port.onmessage = (event) => {
      const m = event.data;
      if (!m) return;
      if (m.dispose) { this.alive = false; return; }
      if (typeof m.band === 'string' && m.band !== this.band && BAND_SPECS[m.band]) {
        this.updateBand(m.band);
      }
      if (typeof m.listenMode === 'string') this.listenMode = m.listenMode;
      if (typeof m.processing === 'number') this.tProcessing = Math.max(0, Math.min(100, m.processing));
      if (typeof m.intensity === 'number') this.tIntensity = Math.max(0, Math.min(100, m.intensity));
      if (typeof m.sharpness === 'number') this.tSharpness = Math.max(0, Math.min(100, m.sharpness));
      if (typeof m.mix === 'number') this.tMix = Math.max(0, Math.min(100, m.mix));
      if (typeof m.bypass === 'boolean') this.tBypass = m.bypass;
    };
  }

  coeff(ms) {
    const sec = Math.max(0.00005, ms * 0.001);
    return 1 - Math.exp(-1 / (sec * sampleRate));
  }

  updateBand(bandId) {
    this.band = bandId;
    const spec = BAND_SPECS[bandId] || BAND_SPECS['high'];
    this.useHighSplit = !spec.openTop && spec.highHz < sampleRate * 0.44;
    this.lpLowCo = makeBiquad('lp', spec.lowHz, sampleRate);
    this.hpLowCo = makeBiquad('hp', spec.lowHz, sampleRate);
    this.lpHighCo = this.useHighSplit ? makeBiquad('lp', spec.highHz, sampleRate) : null;
    this.hpHighCo = this.useHighSplit ? makeBiquad('hp', spec.highHz, sampleRate) : null;
    this.apHighCo = this.useHighSplit ? makeBiquad('ap', spec.highHz, sampleRate) : null;
    this.splitL = createSplitter();
    this.splitR = createSplitter();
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

    const EPS = 1e-9;
    const LOG20 = 20 / Math.LN10;
    const DB_TO_LIN = Math.LN10 / 20;
    const cParam = this.cParam;
    const cFullEnv = this.cFullEnv;
    const targetActive = this.tBypass ? 0 : 1;
    const mode = this.listenMode;
    const useHigh = this.useHighSplit;
    const lpLowCo = this.lpLowCo;
    const hpLowCo = this.hpLowCo;
    const lpHighCo = this.lpHighCo;
    const hpHighCo = this.hpHighCo;
    const apHighCo = this.apHighCo;
    const spL = this.splitL;
    const spR = this.splitR;

    let sProc = this.sProcessing;
    let sInt = this.sIntensity;
    let sSharp = this.sSharpness;
    let sMix = this.sMix;
    let sActive = this.sActive;
    let bandEnv = this.bandEnv;
    let fullEnv = this.fullEnv;
    let grSmooth = this.grSmooth;
    let telCount = this.telCount;
    let telPeakGr = this.telPeakGr;

    // Envelope coefficients updated once per 128-sample block (~2.6 ms)
    const sharpNorm = sSharp * 0.01;
    const atkMs = 3.5 - sharpNorm * 3.25;
    const relMs = 55.0 - sharpNorm * 35.0;
    const cDetAtk = this.coeff(Math.max(0.2, atkMs * 0.8));
    const cDetRel = this.coeff(Math.max(8, relMs * 0.55));
    const cGrAtk = this.coeff(Math.max(0.25, atkMs));
    const cGrRel = this.coeff(Math.max(12, relMs));

    for (let i = 0; i < frames; i++) {
      sProc += (this.tProcessing - sProc) * cParam;
      sInt += (this.tIntensity - sInt) * cParam;
      sSharp += (this.tSharpness - sSharp) * cParam;
      sMix += (this.tMix - sMix) * cParam;
      sActive += (targetActive - sActive) * cParam;

      const xL = inL[i];
      const xR = inR[i];

      const belowL = stepBiquad(stepBiquad(xL, lpLowCo, spL.lpLow1), lpLowCo, spL.lpLow2);
      const aboveLowL = stepBiquad(stepBiquad(xL, hpLowCo, spL.hpLow1), hpLowCo, spL.hpLow2);
      const belowR = stepBiquad(stepBiquad(xR, lpLowCo, spR.lpLow1), lpLowCo, spR.lpLow2);
      const aboveLowR = stepBiquad(stepBiquad(xR, hpLowCo, spR.hpLow1), hpLowCo, spR.hpLow2);

      let bandL, compL, bandR, compR;
      if (useHigh) {
        bandL = stepBiquad(stepBiquad(aboveLowL, lpHighCo, spL.lpHigh1), lpHighCo, spL.lpHigh2);
        const aboveHighL = stepBiquad(stepBiquad(aboveLowL, hpHighCo, spL.hpHigh1), hpHighCo, spL.hpHigh2);
        compL = stepBiquad(belowL, apHighCo, spL.apHigh) + aboveHighL;

        bandR = stepBiquad(stepBiquad(aboveLowR, lpHighCo, spR.lpHigh1), lpHighCo, spR.lpHigh2);
        const aboveHighR = stepBiquad(stepBiquad(aboveLowR, hpHighCo, spR.hpHigh1), hpHighCo, spR.hpHigh2);
        compR = stepBiquad(belowR, apHighCo, spR.apHigh) + aboveHighR;
      } else {
        bandL = aboveLowL; compL = belowL;
        bandR = aboveLowR; compR = belowR;
      }

      const abL = bandL < 0 ? -bandL : bandL;
      const abR = bandR < 0 ? -bandR : bandR;
      const bandDet = abL > abR ? abL : abR;
      const afL = xL < 0 ? -xL : xL;
      const afR = xR < 0 ? -xR : xR;
      const fullDet = afL > afR ? afL : afR;

      bandEnv += (bandDet - bandEnv) * (bandDet > bandEnv ? cDetAtk : cDetRel);
      fullEnv += (fullDet - fullEnv) * cFullEnv;

      const bandDb = Math.log(bandEnv + EPS) * LOG20;
      const fullDb = Math.log(fullEnv + EPS) * LOG20;
      const relExcess = Math.max(0, Math.min(4.5, (bandDb - fullDb + 12.0) * 0.25));
      const effectiveDb = bandDb + relExcess;

      const thresholdDb = -48.0 * (sProc * 0.01);
      const engage = Math.min(1, sProc * 0.2);
      const intNorm = sInt * 0.01;
      const ratio = 1.6 + Math.pow(intNorm, 1.35) * 10.4;
      const slope = 1 - 1 / ratio;
      const maxGrDb = 6.0 + intNorm * 18.0;
      const kneeDb = 14.0 - (sSharp * 0.01) * 13.5;
      const halfKnee = kneeDb * 0.5;

      const over = effectiveDb - thresholdDb;
      let targetGrDb = 0;
      if (sProc > 0.05) {
        if (over <= -halfKnee) targetGrDb = 0;
        else if (over < halfKnee && kneeDb > 0.05) {
          const u = over + halfKnee;
          targetGrDb = slope * ((u * u) / (2 * kneeDb));
        } else {
          targetGrDb = slope * over;
        }
        targetGrDb = Math.max(0, Math.min(maxGrDb, targetGrDb * engage));
      }

      grSmooth += (targetGrDb - grSmooth) * (targetGrDb > grSmooth ? cGrAtk : cGrRel);

      const wetMix = sMix * 0.01;
      const bandGainLin = Math.exp(-grSmooth * DB_TO_LIN);
      const effGain = 1 - wetMix * (1 - bandGainLin);

      let yL, yR;
      if (mode === 'filter') {
        yL = bandL; yR = bandR;
      } else if (mode === 'diff') {
        yL = bandL * (1 - effGain); yR = bandR * (1 - effGain);
      } else {
        yL = compL + bandL * effGain; yR = compR + bandR * effGain;
      }

      const finL = xL + (yL - xL) * sActive;
      const finR = xR + (yR - xR) * sActive;
      outL[i] = Number.isFinite(finL) ? finL : 0;
      if (outR) outR[i] = Number.isFinite(finR) ? finR : 0;

      const visGr = grSmooth * wetMix * sActive;
      if (visGr > telPeakGr) telPeakGr = visGr;

      telCount++;
      if (telCount >= this.telInterval) {
        this.port.postMessage({ grDb: telPeakGr });
        telCount = 0;
        telPeakGr = 0;
      }
    }

    this.sProcessing = sProc;
    this.sIntensity = sInt;
    this.sSharpness = sSharp;
    this.sMix = sMix;
    this.sActive = sActive;
    this.bandEnv = bandEnv;
    this.fullEnv = fullEnv;
    this.grSmooth = grSmooth;
    this.telCount = telCount;
    this.telPeakGr = telPeakGr;
    return true;
  }
}

registerProcessor('${DEESSER_WORKLET_NAME}', DeesserWorklet);
`;
