/**
 * Z-Reverb — AudioWorkletProcessor temps réel (LOT 3.3).
 *
 * Miroir exact du moteur Schroeder/Freeverb évolué de `src/audio/reverb.mjs` :
 * - 4 espaces acoustiques : Room, Hall, Plate, Chamber (tables de délais premiers dédiées).
 * - 8 filtres peignes modulés + 3 allpass + 5 taps Early Reflections + Pre-Delay (0..2000 ms).
 * - Transitions sans clic sur Size et Space (lissage doux des délais + rampe wet).
 * - Freeze sans coupure brutale (rampe 20 ms sur l'injection + feedback 0.9992 + bloqueur DC anti-dérive).
 * - Ducking interne Dry -> Wet + matrice M/S Width (0..200 %).
 * - Zéro allocation dans `process()`, latence fixe : 0 échantillon.
 * - Télémétrie temps réel ~30 Hz (`wetRms`, `duckGrDb`).
 */

import { REVERB_SPACE_PROFILES } from './reverb.mjs';

export const REVERB_WORKLET_NAME = 'zonyx-reverb-processor';

export interface ReverbWorkletPacket {
  wetRms: number;
  duckGrDb: number;
}

const PROFILES_JSON = JSON.stringify(REVERB_SPACE_PROFILES);

export const REVERB_WORKLET_CODE = `
const SPACE_PROFILES = ${PROFILES_JSON};
const SPACE_NAMES = ['room', 'hall', 'plate', 'chamber', 'spring'];

function makeDelayLine(maxSamples) {
  let size = 16;
  while (size < Math.ceil(maxSamples) + 16) size <<= 1;
  return {
    data: new Float32Array(size),
    mask: size - 1,
    limit: size - 2,
    at: 0,
  };
}

function readLine(line, delay) {
  const d = delay < 1 ? 1 : delay > line.limit ? line.limit : delay;
  const p = line.at - d;
  const q = p < 0 ? p + line.data.length : p;
  const a = q | 0;
  const f = q - a;
  return line.data[a] * (1 - f) + line.data[(a + 1) & line.mask] * f;
}

function writeLine(line, x) {
  line.data[line.at] = x;
  line.at = (line.at + 1) & line.mask;
}

class ZonyxReverbProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.disposed = false;
    this.bypass = false;

    this.space = 'hall';
    this.engine = 'schroeder';
    this.size = 50;
    this.decay = 2;
    this.preDelayMs = 20;
    this.diffusion = 70;
    this.damping = 6000;
    this.lowCut = 100;
    this.modulation = 20;
    this.rate = 0.6;
    this.targetWidth = 1.0;
    this.targetDirect = 1.0;
    this.targetRefl = 0.25;
    this.targetRev = 0.30;
    this.targetDuck = 0;
    this.targetFreeze = 0;
    this.targetGlobalMix = 1.0;

    this.curWidth = 1.0;
    this.curDirect = 1.0;
    this.curRefl = 0.25;
    this.curRev = 0.30;
    this.curDuck = 0;
    this.curFreeze = 0;
    this.curGlobalMix = 1.0;
    this.curBypassWet = 1.0;
    this.buffersCleared = false;
    this.curErGain = 1.0;
    this.targetErGain = 1.0;
    this.curDiff = 0.49;
    this.targetDiff = 0.49;

    this.smoothAlpha = 1 - Math.exp(-1 / Math.max(1, sampleRate * 0.008));
    this.delayAlpha = 1 - Math.exp(-1 / Math.max(1, sampleRate * 0.025));
    this.freezeAlpha = 1 - Math.exp(-1 / Math.max(1, sampleRate * 0.020));

    // Pré-délai jusqu'à 2.05 s
    this.preLines = [makeDelayLine(sampleRate * 2.05), makeDelayLine(sampleRate * 2.05)];
    this.curPreSamples = Math.round((20 * sampleRate) / 1000);
    this.targetPreSamples = this.curPreSamples;

    // Early reflections (jusqu'à 0.28 s)
    this.erLines = [makeDelayLine(sampleRate * 0.28), makeDelayLine(sampleRate * 0.28)];
    this.curErTaps = new Float64Array(5);
    this.targetErTaps = new Float64Array(5);

    // 2 canaux x 8 combs (max 0.068 * 2.0 + 0.002 = 0.14 s)
    this.combs = [0, 1].map((ch) =>
      Array.from({ length: 8 }, (_, k) => ({
        line: makeDelayLine(sampleRate * 0.16),
        curDelay: sampleRate * 0.04,
        targetDelay: sampleRate * 0.04,
        low: 0,
        feedback: 0.8,
        cph: Math.cos(k * 0.79 + ch * 0.43),
        sph: Math.sin(k * 0.79 + ch * 0.43),
      }))
    );

    // 2 canaux x 3 allpass (max 0.007 * 2.0 = 0.014 s)
    this.aps = [0, 1].map(() =>
      Array.from({ length: 3 }, () => ({
        line: makeDelayLine(sampleRate * 0.02),
        curDelay: Math.max(1, Math.round(sampleRate * 0.003)),
        targetDelay: Math.max(1, Math.round(sampleRate * 0.003)),
      }))
    );

    this.hpState = new Float64Array(2);
    this.hpPrev = new Float64Array(2);
    this.lpState = new Float64Array(2);
    this.dcPrevIn = new Float64Array(2);
    this.dcPrevOut = new Float64Array(2);
    this.fdnY = new Float64Array(8);
    this.fdnD = new Float64Array(8);
    this.fdnH = new Float64Array(8);

    this.lfoPhase = 0;
    this.duckAtk = Math.exp(-1 / Math.max(1, sampleRate * 0.005));
    this.duckRel = Math.exp(-1 / Math.max(1, sampleRate * 0.180));
    this.duckEnv = 0;

    this.telInterval = Math.max(128, Math.round(sampleRate / 30));
    this.telCount = 0;
    this.telWetSq = 0;
    this.telMinDuck = 1;

    this.recompute(true);

    this.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.dispose) { this.disposed = true; return; }
      if (typeof m.bypass === 'boolean') this.bypass = m.bypass;
      if (typeof m.space === 'string' && SPACE_NAMES.includes(m.space)) this.space = m.space;
      if (m.engine === 'fdn' || m.engine === 'schroeder') this.engine = m.engine;
      if (typeof m.size === 'number' && Number.isFinite(m.size)) this.size = Math.max(0, Math.min(100, m.size));
      if (typeof m.decay === 'number' && Number.isFinite(m.decay)) this.decay = Math.max(0.1, Math.min(20, m.decay));
      if (typeof m.preDelay === 'number' && Number.isFinite(m.preDelay)) this.preDelayMs = Math.max(0, Math.min(2000, m.preDelay));
      if (typeof m.diffusion === 'number' && Number.isFinite(m.diffusion)) this.diffusion = Math.max(0, Math.min(100, m.diffusion));
      if (typeof m.damping === 'number' && Number.isFinite(m.damping)) this.damping = Math.max(200, Math.min(20000, m.damping));
      if (typeof m.lowCut === 'number' && Number.isFinite(m.lowCut)) this.lowCut = Math.max(20, Math.min(2000, m.lowCut));
      if (typeof m.modulation === 'number' && Number.isFinite(m.modulation)) this.modulation = Math.max(0, Math.min(100, m.modulation));
      if (typeof m.rate === 'number' && Number.isFinite(m.rate)) this.rate = Math.max(0.05, Math.min(5, m.rate));
      if (typeof m.width === 'number' && Number.isFinite(m.width)) this.targetWidth = Math.max(0, Math.min(200, m.width)) / 100;
      if (typeof m.direct === 'number' && Number.isFinite(m.direct)) this.targetDirect = Math.max(0, Math.min(150, m.direct)) / 100;
      if (typeof m.reflections === 'number' && Number.isFinite(m.reflections)) this.targetRefl = Math.max(0, Math.min(150, m.reflections)) / 100;
      if (typeof m.reverb === 'number' && Number.isFinite(m.reverb)) this.targetRev = Math.max(0, Math.min(150, m.reverb)) / 100;
      if (typeof m.ducking === 'number' && Number.isFinite(m.ducking)) this.targetDuck = Math.max(0, Math.min(100, m.ducking)) / 100;
      if (typeof m.globalMix === 'number' && Number.isFinite(m.globalMix)) this.targetGlobalMix = Math.max(0, Math.min(100, m.globalMix)) / 100;
      if (typeof m.freeze === 'boolean') this.targetFreeze = m.freeze ? 1 : 0;

      const immediate = m.immediate === true;
      this.recompute(immediate);
      if (immediate) {
        this.curWidth = this.targetWidth;
        this.curDirect = this.targetDirect;
        this.curRefl = this.targetRefl;
        this.curRev = this.targetRev;
        this.curDuck = this.targetDuck;
        this.curFreeze = this.targetFreeze;
        this.curGlobalMix = this.targetGlobalMix;
        this.curBypassWet = this.bypass ? 0 : 1;
        this.curErGain = this.targetErGain;
        this.curDiff = this.targetDiff;
        this.curPreSamples = this.targetPreSamples;
      }
    };
  }

  recompute(immediate) {
    const profile = SPACE_PROFILES[this.space] || SPACE_PROFILES.hall;
    const scale = 0.35 + (1.65 * this.size) / 100;
    this.highA = Math.exp((-2 * Math.PI * Math.min(this.lowCut, sampleRate * 0.45)) / sampleRate);
    this.dampA = Math.exp((-2 * Math.PI * Math.min(this.damping, sampleRate * 0.45)) / sampleRate);
    this.depth = (this.modulation / 100) * sampleRate * 0.0005;
    this.omega = (2 * Math.PI * this.rate) / sampleRate;
    this.targetDiff = (this.diffusion / 100) * 0.7;
    this.targetErGain = profile.erGain;
    this.targetPreSamples = Math.round((this.preDelayMs * sampleRate) / 1000);

    for (let k = 0; k < 5; k++) {
      const td = Math.max(1, sampleRate * profile.taps[k] * scale);
      this.targetErTaps[k] = td;
      if (immediate) this.curErTaps[k] = td;
    }

    for (let ch = 0; ch < 2; ch++) {
      for (let k = 0; k < 8; k++) {
        const c = this.combs[ch][k];
        const td = sampleRate * (profile.combs[k] * scale + ch * 0.00073 + k * 0.00011);
        c.targetDelay = td;
        if (immediate) c.curDelay = td;
        c.feedback = Math.pow(10, (-3 * td) / (sampleRate * this.decay));
      }
      for (let k = 0; k < 3; k++) {
        const a = this.aps[ch][k];
        const td = Math.max(1, Math.round(profile.aps[k] * scale * sampleRate));
        a.targetDelay = td;
        if (immediate) a.curDelay = td;
      }
    }
  }

  clearBuffers() {
    for (let ch = 0; ch < 2; ch++) {
      this.preLines[ch].data.fill(0);
      this.erLines[ch].data.fill(0);
      for (let k = 0; k < 8; k++) {
        this.combs[ch][k].line.data.fill(0);
        this.combs[ch][k].low = 0;
      }
      for (let k = 0; k < 3; k++) {
        this.aps[ch][k].line.data.fill(0);
      }
    }
    this.hpState.fill(0);
    this.hpPrev.fill(0);
    this.lpState.fill(0);
    this.dcPrevIn.fill(0);
    this.dcPrevOut.fill(0);
    this.fdnY.fill(0);
    this.fdnD.fill(0);
    this.fdnH.fill(0);
    this.duckEnv = 0;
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
    const chCount = outR ? 2 : 1;

    const targetBypassWet = this.bypass ? 0 : 1;
    if (targetBypassWet === 0 && this.curBypassWet <= 1e-5) {
      this.curBypassWet = 0;
      if (!this.buffersCleared) {
        this.clearBuffers();
        this.buffersCleared = true;
      }
      for (let i = 0; i < frames; i++) {
        outL[i] = inL[i];
        if (outR) outR[i] = inR[i];
      }
      return true;
    }
    this.buffersCleared = false;

    const alpha = this.smoothAlpha;
    const dAlpha = this.delayAlpha;
    const fAlpha = this.freezeAlpha;
    const highA = this.highA;
    const dampA = this.dampA;
    const depth = this.depth;
    const omega = this.omega;
    const duckAtk = this.duckAtk;
    const duckRel = this.duckRel;

    let curWidth = this.curWidth;
    let curDirect = this.curDirect;
    let curRefl = this.curRefl;
    let curRev = this.curRev;
    let curDuck = this.curDuck;
    let curFreeze = this.curFreeze;
    let curGlobalMix = this.curGlobalMix;
    let curBypassWet = this.curBypassWet;
    let curErGain = this.curErGain;
    let curDiff = this.curDiff;
    let curPre = this.curPreSamples;
    let duckEnv = this.duckEnv;
    let lfoPhase = this.lfoPhase;

    for (let i = 0; i < frames; i++) {
      curWidth += (this.targetWidth - curWidth) * alpha;
      curDirect += (this.targetDirect - curDirect) * alpha;
      curRefl += (this.targetRefl - curRefl) * alpha;
      curRev += (this.targetRev - curRev) * alpha;
      curDuck += (this.targetDuck - curDuck) * alpha;
      curFreeze += (this.targetFreeze - curFreeze) * fAlpha;
      curGlobalMix += (this.targetGlobalMix - curGlobalMix) * alpha;
      curBypassWet += (targetBypassWet - curBypassWet) * alpha;
      curErGain += (this.targetErGain - curErGain) * alpha;
      curDiff += (this.targetDiff - curDiff) * alpha;
      curPre += (this.targetPreSamples - curPre) * dAlpha;

      const dryL = inL[i];
      const dryR = inR[i];
      const dryPk = Math.max(dryL < 0 ? -dryL : dryL, dryR < 0 ? -dryR : dryR);
      const dc = dryPk > duckEnv ? duckAtk : duckRel;
      duckEnv = dc * duckEnv + (1 - dc) * dryPk;
      const duckGain = curDuck > 0.001 ? 1 / (1 + duckEnv * curDuck * 6.0) : 1;
      if (duckGain < this.telMinDuck) this.telMinDuck = duckGain;

      const sa = depth > 0 ? Math.sin(lfoPhase) : 0;
      const ca = depth > 0 ? Math.cos(lfoPhase) : 0;
      lfoPhase += omega;
      if (lfoPhase > 6.283185307179586) lfoPhase -= 6.283185307179586;

      for (let k = 0; k < 5; k++) {
        this.curErTaps[k] += (this.targetErTaps[k] - this.curErTaps[k]) * dAlpha;
      }

      let wL = 0;
      let wR = 0;
      const injScale = 1 - curFreeze;

      for (let ch = 0; ch < chCount; ch++) {
        const src = ch === 0 ? dryL : dryR;
        let x = src;
        if (curPre >= 1) {
          x = readLine(this.preLines[ch], curPre);
          writeLine(this.preLines[ch], src);
        } else {
          writeLine(this.preLines[ch], src);
        }

        const hp = highA * (this.hpState[ch] + x - this.hpPrev[ch]);
        this.hpState[ch] = hp;
        this.hpPrev[ch] = x;
        const lp = (1 - dampA) * hp + dampA * this.lpState[ch];
        this.lpState[ch] = lp;

        let refl = 0;
        const erLine = this.erLines[ch];
        for (let k = 0; k < 5; k++) {
          refl += (readLine(erLine, this.curErTaps[k]) * (k % 2 ? -1 : 1)) / (k + 2);
        }
        writeLine(erLine, lp);

        let late = 0;
        const chCombs = this.combs[ch];
        if (this.engine === 'fdn') {
          const fdnY = this.fdnY;
          const fdnD = this.fdnD;
          const fdnH = this.fdnH;
          for (let k = 0; k < 8; k++) {
            const c = chCombs[k];
            c.curDelay += (c.targetDelay - c.curDelay) * dAlpha;
            const delayed = readLine(c.line, c.curDelay + depth * (sa * c.cph + ca * c.sph));
            fdnY[k] = delayed;
            c.low = (1 - dampA) * delayed + dampA * c.low;
            fdnD[k] = c.low;
          }
          const a0 = fdnD[0] + fdnD[1], a1 = fdnD[0] - fdnD[1], a2 = fdnD[2] + fdnD[3], a3 = fdnD[2] - fdnD[3];
          const a4 = fdnD[4] + fdnD[5], a5 = fdnD[4] - fdnD[5], a6 = fdnD[6] + fdnD[7], a7 = fdnD[6] - fdnD[7];
          const b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3;
          const b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;
          const S = 0.3535533905932738;
          fdnH[0] = (b0 + b4) * S; fdnH[1] = (b1 + b5) * S; fdnH[2] = (b2 + b6) * S; fdnH[3] = (b3 + b7) * S;
          fdnH[4] = (b0 - b4) * S; fdnH[5] = (b1 - b5) * S; fdnH[6] = (b2 - b6) * S; fdnH[7] = (b3 - b7) * S;
          const inNorm = lp * injScale * S;
          for (let k = 0; k < 8; k++) {
            const c = chCombs[k];
            const effFb = c.feedback * (1 - curFreeze) + 0.9992 * curFreeze;
            const fbIn = inNorm + fdnH[k] * effFb;
            writeLine(c.line, Number.isFinite(fbIn) ? fbIn : 0);
          }
          late = (ch === 0 ? (fdnY[0] - fdnY[2] + fdnY[4] - fdnY[6]) : (fdnY[1] - fdnY[3] + fdnY[5] - fdnY[7])) * 0.5;
        } else {
          for (let k = 0; k < 8; k++) {
            const c = chCombs[k];
            c.curDelay += (c.targetDelay - c.curDelay) * dAlpha;
            const delayed = readLine(c.line, c.curDelay + depth * (sa * c.cph + ca * c.sph));
            c.low = (1 - dampA) * delayed + dampA * c.low;
            const effFb = c.feedback * (1 - curFreeze) + 0.9992 * curFreeze;
            const fbIn = lp * injScale + c.low * effFb;
            writeLine(c.line, Number.isFinite(fbIn) ? fbIn : 0);
            late += delayed * 0.125;
          }
        }

        const chAps = this.aps[ch];
        for (let k = 0; k < 3; k++) {
          const a = chAps[k];
          a.curDelay += (a.targetDelay - a.curDelay) * dAlpha;
          const delayed = readLine(a.line, a.curDelay);
          const y = delayed - curDiff * late;
          writeLine(a.line, late + curDiff * y);
          late = y;
        }

        // Bloqueur DC anti-dérive actif lorsque Freeze est engagé
        if (curFreeze > 0.01) {
          const dcOut = late - this.dcPrevIn[ch] + 0.995 * this.dcPrevOut[ch];
          this.dcPrevIn[ch] = late;
          this.dcPrevOut[ch] = dcOut;
          late = late * (1 - curFreeze) + dcOut * curFreeze;
        }

        const wetCh = (refl * curRefl * curErGain + late * curRev) * duckGain;
        if (ch === 0) wL = wetCh;
        else wR = wetCh;
      }

      if (chCount === 2) {
        const mid = 0.5 * (wL + wR);
        const side = 0.5 * (wL - wR) * curWidth;
        wL = mid + side;
        wR = mid - side;
      }

      this.telWetSq += wL * wL + (chCount === 2 ? wR * wR : 0);

      const effMix = curGlobalMix * curBypassWet;
      const yL = dryL * curDirect + wL;
      const procL = Number.isFinite(yL) ? yL : 0;
      outL[i] =
        effMix <= 1e-6
          ? dryL
          : effMix >= 1 - 1e-6
            ? procL
            : dryL * (1 - effMix) + procL * effMix;
      if (outR) {
        const yR = dryR * curDirect + wR;
        const procR = Number.isFinite(yR) ? yR : 0;
        outR[i] =
          effMix <= 1e-6
            ? dryR
            : effMix >= 1 - 1e-6
              ? procR
              : dryR * (1 - effMix) + procR * effMix;
      }
    }

    this.curWidth = curWidth;
    this.curDirect = curDirect;
    this.curRefl = curRefl;
    this.curRev = curRev;
    this.curDuck = curDuck;
    this.curFreeze = curFreeze;
    this.curGlobalMix = curGlobalMix;
    this.curBypassWet = curBypassWet;
    this.curErGain = curErGain;
    this.curDiff = curDiff;
    this.curPreSamples = curPre;
    this.duckEnv = duckEnv;
    this.lfoPhase = lfoPhase;

    this.telCount += frames;
    if (this.telCount >= this.telInterval) {
      const wetRms = Math.sqrt(this.telWetSq / Math.max(1, this.telCount * chCount));
      const duckGrDb = this.telMinDuck < 0.999 ? -20 * Math.log10(Math.max(1e-4, this.telMinDuck)) : 0;
      this.port.postMessage({ wetRms, duckGrDb });
      this.telCount = 0;
      this.telWetSq = 0;
      this.telMinDuck = 1;
    }

    return true;
  }
}

registerProcessor('${REVERB_WORKLET_NAME}', ZonyxReverbProcessor);
`;
