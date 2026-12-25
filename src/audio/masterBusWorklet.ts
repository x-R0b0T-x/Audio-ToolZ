/**
 * AudioWorkletNode Master Bus (Pre / Post) pour Z-Mastering temps réel.
 * - Stage 'pre'  : Input Gain, Trim G/D, Panoramique M/S continu (Stereo <-> Mono), Mono, Swap L/R.
 * - Stage 'post' : Output Gain, Trim Out G/D, Codec Preview (Butterworth 2e ordre + quantification),
 *                  plafond de sécurité Sample Peak 0.0 dBFS (soft-knee tanh identique à masteringRender.ts).
 *
 * NOTE IMPORTANTE : le plafond de sécurité 0.0 dBFS protège les échantillons (dBFS) et ne garantit
 * pas à lui seul un plafond True Peak (dBTP) ; la mesure True Peak 4x reste assurée séparément par
 * loudnessWorklet.ts.
 */

export const MASTER_BUS_WORKLET_NAME = 'zonyx-master-bus-processor';

export type MasterBusStage = 'pre' | 'post';

export interface MasterPreBusParams {
  inputGainDb: number;
  trimDb: [number, number];
  pan: number; // -1 (wide 200%) .. 0 (neutral) .. +1 (mono 0%)
  mono: boolean;
  swapLR: boolean;
  bypass?: boolean;
  immediate?: boolean;
}

export interface MasterPostBusParams {
  outputGainDb: number;
  outputTrimDb: [number, number];
  codecPreview: 'off' | 'mp3-128' | 'aac-128' | 'mp3-320';
  ceilingEnabled: boolean;
  bypass?: boolean;
  immediate?: boolean;
}

export const DEFAULT_MASTER_PRE_PARAMS: MasterPreBusParams = {
  inputGainDb: 0,
  trimDb: [0, 0],
  pan: 0,
  mono: false,
  swapLR: false,
  bypass: false,
};

export const DEFAULT_MASTER_POST_PARAMS: MasterPostBusParams = {
  outputGainDb: 0,
  outputTrimDb: [0, 0],
  codecPreview: 'off',
  ceilingEnabled: true,
  bypass: false,
};

export const MASTER_BUS_WORKLET_CODE = `
class ZonyxMasterBusProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const initStage = options && options.processorOptions && options.processorOptions.stage;
    this.stage = initStage === 'post' ? 'post' : 'pre';
    this.sr = sampleRate || 48000;
    this.alive = true;
    this.bypass = false;

    // Smoothed parameters (8 ms exponential smoothing)
    this.smoothAlpha = 1 - Math.exp(-1 / Math.max(1, this.sr * 0.008));

    // Pre stage state
    this.tGainL = 1; this.sGainL = 1;
    this.tGainR = 1; this.sGainR = 1;
    this.tWidth = 1; this.sWidth = 1;
    this.swapLR = false;

    // Post stage state
    this.codecMode = 'off';
    this.ceilingEnabled = true;
    this.cB0 = 1; this.cB1 = 0; this.cB2 = 0; this.cA1 = 0; this.cA2 = 0;
    this.cQuant = 0;
    this.x1L = 0; this.x2L = 0; this.y1L = 0; this.y2L = 0;
    this.x1R = 0; this.x2R = 0; this.y1R = 0; this.y2R = 0;

    this.port.onmessage = (event) => {
      const m = event.data;
      if (!m) return;
      if (m.dispose) { this.alive = false; return; }
      if (m.stage === 'pre' || m.stage === 'post') this.stage = m.stage;
      if (typeof m.bypass === 'boolean') this.bypass = m.bypass;
      const immediate = Boolean(m.immediate);

      if (this.stage === 'pre') {
        const inDb = Number.isFinite(m.inputGainDb) ? m.inputGainDb : 0;
        const trimL = Array.isArray(m.trimDb) && Number.isFinite(m.trimDb[0]) ? m.trimDb[0] : 0;
        const trimR = Array.isArray(m.trimDb) && Number.isFinite(m.trimDb[1]) ? m.trimDb[1] : 0;
        this.tGainL = Math.pow(10, (inDb + trimL) / 20);
        this.tGainR = Math.pow(10, (inDb + trimR) / 20);
        const pan = Number.isFinite(m.pan) ? Math.max(-1, Math.min(1, m.pan)) : 0;
        this.tWidth = m.mono ? 0 : Math.max(0, Math.min(2, 1 - pan));
        if (typeof m.swapLR === 'boolean') this.swapLR = m.swapLR;
        if (immediate) {
          this.sGainL = this.tGainL;
          this.sGainR = this.tGainR;
          this.sWidth = this.tWidth;
        }
      } else {
        const outDb = Number.isFinite(m.outputGainDb) ? m.outputGainDb : 0;
        const trimL = Array.isArray(m.outputTrimDb) && Number.isFinite(m.outputTrimDb[0]) ? m.outputTrimDb[0] : 0;
        const trimR = Array.isArray(m.outputTrimDb) && Number.isFinite(m.outputTrimDb[1]) ? m.outputTrimDb[1] : 0;
        this.tGainL = Math.pow(10, (outDb + trimL) / 20);
        this.tGainR = Math.pow(10, (outDb + trimR) / 20);
        if (typeof m.ceilingEnabled === 'boolean') this.ceilingEnabled = m.ceilingEnabled;
        if (typeof m.codecPreview === 'string' && m.codecPreview !== this.codecMode) {
          this.updateCodecFilter(m.codecPreview);
        }
        if (immediate) {
          this.sGainL = this.tGainL;
          this.sGainR = this.tGainR;
        }
      }
    };
  }

  updateCodecFilter(mode) {
    this.codecMode = mode;
    this.x1L = 0; this.x2L = 0; this.y1L = 0; this.y2L = 0;
    this.x1R = 0; this.x2R = 0; this.y1R = 0; this.y2R = 0;
    if (mode === 'off') {
      this.cQuant = 0;
      return;
    }
    const cutoff = mode === 'mp3-128' ? 15800 : mode === 'aac-128' ? 17200 : 19400;
    this.cQuant = mode === 'mp3-128' ? 2048 : mode === 'aac-128' ? 4096 : 16384;
    const fc = Math.min(cutoff, this.sr * 0.45);
    const k = Math.tan((Math.PI * fc) / this.sr);
    const norm = 1 / (1 + Math.SQRT2 * k + k * k);
    this.cB0 = k * k * norm;
    this.cB1 = 2 * this.cB0;
    this.cB2 = this.cB0;
    this.cA1 = 2 * (k * k - 1) * norm;
    this.cA2 = (1 - Math.SQRT2 * k + k * k) * norm;
  }

  softCeiling(s) {
    const KNEE = 0.985;
    const HEADROOM = 1 - KNEE;
    const a = s < 0 ? -s : s;
    if (a <= KNEE) return s;
    const capped = KNEE + HEADROOM * Math.tanh((a - KNEE) / HEADROOM);
    const lim = capped > 1 ? 1 : capped;
    return s < 0 ? -lim : lim;
  }

  process(inputs, outputs) {
    if (!this.alive) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) return true;

    const isMono = input.length === 1;
    const inL = input[0];
    const inR = isMono ? null : input[1];
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : null;
    const n = inL.length;

    if (this.bypass) {
      for (let i = 0; i < n; i++) {
        outL[i] = inL[i];
        if (outR) outR[i] = inR ? inR[i] : inL[i];
      }
      return true;
    }

    const alpha = this.smoothAlpha;

    if (this.stage === 'pre') {
      const swap = this.swapLR && !isMono;
      for (let i = 0; i < n; i++) {
        this.sGainL += (this.tGainL - this.sGainL) * alpha;
        this.sGainR += (this.tGainR - this.sGainR) * alpha;
        this.sWidth += (this.tWidth - this.sWidth) * alpha;

        if (isMono) {
          const y = inL[i] * this.sGainL;
          outL[i] = y;
          if (outR) outR[i] = y;
        } else {
          const rawL = swap ? inR[i] : inL[i];
          const rawR = swap ? inL[i] : inR[i];
          const l = rawL * this.sGainL;
          const r = rawR * this.sGainR;
          const mid = 0.5 * (l + r);
          const side = 0.5 * (l - r) * this.sWidth;
          outL[i] = mid + side;
          if (outR) outR[i] = mid - side;
        }
      }
      return true;
    }

    // Post stage: Output gain + optional codec preview + optional 0.0 dBFS sample-peak safety ceiling
    const useCodec = this.codecMode !== 'off' && this.cQuant > 0;
    const useCeil = this.ceilingEnabled;
    const b0 = this.cB0, b1 = this.cB1, b2 = this.cB2, a1 = this.cA1, a2 = this.cA2, q = this.cQuant;

    for (let i = 0; i < n; i++) {
      this.sGainL += (this.tGainL - this.sGainL) * alpha;
      this.sGainR += (this.tGainR - this.sGainR) * alpha;

      let yL = inL[i] * this.sGainL;
      if (useCodec) {
        const fL = b0 * yL + b1 * this.x1L + b2 * this.x2L - a1 * this.y1L - a2 * this.y2L;
        this.x2L = this.x1L; this.x1L = yL;
        this.y2L = this.y1L; this.y1L = fL;
        yL = Math.round(fL * q) / q;
      }
      if (useCeil) yL = this.softCeiling(yL);
      outL[i] = yL;

      if (outR) {
        if (isMono) {
          outR[i] = yL;
        } else {
          let yR = inR[i] * this.sGainR;
          if (useCodec) {
            const fR = b0 * yR + b1 * this.x1R + b2 * this.x2R - a1 * this.y1R - a2 * this.y2R;
            this.x2R = this.x1R; this.x1R = yR;
            this.y2R = this.y1R; this.y1R = fR;
            yR = Math.round(fR * q) / q;
          }
          if (useCeil) yR = this.softCeiling(yR);
          outR[i] = yR;
        }
      }
    }
    return true;
  }
}
registerProcessor('${MASTER_BUS_WORKLET_NAME}', ZonyxMasterBusProcessor);
`;
