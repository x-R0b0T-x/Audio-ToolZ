export const MODULATION_WORKLET_NAME = 'zonyx-modulation-processor';

/**
 * Real-time AudioWorkletProcessor for Z-Chorus & Z-Flanger (loaded via Blob URL).
 * Runs stereo multi-voice (1..4) modulated delay lines, feedback, spread, and
 * through-zero flanging directly on the Web Audio rendering thread (~2.6 ms latency).
 */
export const MODULATION_WORKLET_CODE = `
class ModulationWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.alive = true;
    this.kind = 'chorus';
    this.tRateHz = 0.05;
    this.tDepth = 0;
    this.tDelayMs = 5;
    this.tFeedback = 0;
    this.tVoices = 1;
    this.tSpread = 0;
    this.tMix = 0;
    this.tThroughZero = false;
    this.tBypass = false;

    this.sRateHz = 0.05;
    this.sDepth = 0;
    this.sDelayMs = 5;
    this.sFeedback = 0;
    this.sSpread = 0;
    this.sMix = 0;
    this.sTz = 0;
    this.sActive = 1;
    this.cParam = 1 - Math.exp(-1 / (0.01 * sampleRate));

    // Ring buffer sized cleanly up to 70 ms (> max chorus delay 45 ms)
    const maxSamples = Math.ceil(sampleRate * 0.07) + 16;
    let size = 64;
    while (size < maxSamples) size <<= 1;
    this.size = size;
    this.mask = size - 1;
    this.lineL = new Float32Array(size);
    this.lineR = new Float32Array(size);
    this.dryL = new Float32Array(size);
    this.dryR = new Float32Array(size);
    this.write = 0;
    this.prevWetL = 0;
    this.prevWetR = 0;
    this.phase = 0;

    this.port.onmessage = (event) => {
      const m = event.data;
      if (!m) return;
      if (m.dispose) { this.alive = false; return; }
      if (m.kind === 'chorus' || m.kind === 'flanger') this.kind = m.kind;
      if (typeof m.rateHz === 'number') this.tRateHz = Math.max(0.01, Math.min(40, m.rateHz));
      if (typeof m.depth === 'number') this.tDepth = Math.max(0, Math.min(1, m.depth));
      if (typeof m.delayMs === 'number') this.tDelayMs = Math.max(0.1, Math.min(45, m.delayMs));
      if (typeof m.feedback === 'number') this.tFeedback = Math.max(-0.95, Math.min(0.95, m.feedback));
      if (typeof m.voices === 'number') this.tVoices = Math.max(1, Math.min(4, Math.round(m.voices)));
      if (typeof m.spread === 'number') this.tSpread = Math.max(0, Math.min(1, m.spread));
      if (typeof m.mix === 'number') this.tMix = Math.max(0, Math.min(1, m.mix));
      if (typeof m.throughZero === 'boolean') this.tThroughZero = m.throughZero;
      if (typeof m.bypass === 'boolean') this.tBypass = m.bypass;
      if (m.immediate === true) {
        this.sRateHz = this.tRateHz;
        this.sDepth = this.tDepth;
        this.sDelayMs = this.tDelayMs;
        this.sFeedback = this.tFeedback;
        this.sSpread = this.tSpread;
        this.sMix = this.tMix;
        this.sTz = this.kind === 'flanger' && this.tThroughZero ? 1 : 0;
        this.sActive = this.tBypass ? 0 : 1;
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

    const isChorus = this.kind === 'chorus';
    const voices = isChorus ? this.tVoices : 1;
    const targetTz = !isChorus && this.tThroughZero ? 1 : 0;
    const spMs = sampleRate * 0.001;
    const mask = this.mask;
    const maxDelay = this.size - 4;
    const lineL = this.lineL;
    const lineR = this.lineR;
    const dryL = this.dryL;
    const dryR = this.dryR;
    const cParam = this.cParam;
    const targetActive = this.tBypass ? 0 : 1;
    const invSr = 1 / sampleRate;
    const TWO_PI = Math.PI * 2;

    let write = this.write;
    let prevWetL = this.prevWetL;
    let prevWetR = this.prevWetR;
    let phase = this.phase;
    let sRate = this.sRateHz;
    let sDepth = this.sDepth;
    let sDelay = this.sDelayMs;
    let sFb = this.sFeedback;
    let sSpread = this.sSpread;
    let sMix = this.sMix;
    let sTz = this.sTz;
    let sActive = this.sActive;

    for (let i = 0; i < frames; i++) {
      sRate += (this.tRateHz - sRate) * cParam;
      sDepth += (this.tDepth - sDepth) * cParam;
      sDelay += (this.tDelayMs - sDelay) * cParam;
      sFb += (this.tFeedback - sFb) * cParam;
      sSpread += (this.tSpread - sSpread) * cParam;
      sMix += (this.tMix - sMix) * cParam;
      sTz += (targetTz - sTz) * cParam;
      sActive += (targetActive - sActive) * cParam;

      const xL = inL[i];
      const xR = inR[i];
      const fb = isChorus ? 0 : sFb;
      lineL[write] = xL + fb * prevWetL;
      lineR[write] = xR + fb * prevWetR;
      dryL[write] = xL;
      dryR[write] = xR;

      phase += sRate * invSr;
      if (phase >= 1) phase -= Math.floor(phase);

      const offsetR = sSpread * 0.5;
      let wetL = 0;
      let wetR = 0;
      for (let v = 0; v < voices; v++) {
        const pL = phase + v / voices;
        const pR = pL + offsetR;
        const lfoL = Math.sin(pL * TWO_PI);
        const lfoR = Math.sin(pR * TWO_PI);
        const msL = isChorus ? sDelay * (1 + 0.5 * sDepth * lfoL) : sDelay * (1 + sDepth * lfoL);
        const msR = isChorus ? sDelay * (1 + 0.5 * sDepth * lfoR) : sDelay * (1 + sDepth * lfoR);

        const dL = Math.max(0.5, Math.min(maxDelay, msL * spMs));
        const posL = write - dL;
        const i0L = Math.floor(posL);
        const fL = posL - i0L;
        const aL = i0L & mask;
        wetL += lineL[aL] * (1 - fL) + lineL[(aL + 1) & mask] * fL;

        const dR = Math.max(0.5, Math.min(maxDelay, msR * spMs));
        const posR = write - dR;
        const i0R = Math.floor(posR);
        const fR = posR - i0R;
        const aR = i0R & mask;
        wetR += lineR[aR] * (1 - fR) + lineR[(aR + 1) & mask] * fR;
      }
      wetL /= voices;
      wetR /= voices;
      prevWetL = wetL;
      prevWetR = wetR;

      let dryOutL = xL;
      let dryOutR = xR;
      if (!isChorus && (sTz > 1e-6 || targetTz > 0)) {
        const centerSamp = Math.max(0, Math.min(maxDelay, Math.round(sDelay * spMs)));
        const tzDryL = dryL[(write - centerSamp) & mask];
        const tzDryR = dryR[(write - centerSamp) & mask];
        if (sTz >= 1 - 1e-6) {
          dryOutL = tzDryL;
          dryOutR = tzDryR;
        } else if (sTz > 1e-6) {
          dryOutL = xL * (1 - sTz) + tzDryL * sTz;
          dryOutR = xR * (1 - sTz) + tzDryR * sTz;
        }
      }

      const effMix = sMix * sActive;
      let yL = dryOutL * (1 - effMix) + wetL * effMix;
      let yR = dryOutR * (1 - effMix) + wetR * effMix;
      if (yL > 1) yL = 1; else if (yL < -1) yL = -1;
      if (yR > 1) yR = 1; else if (yR < -1) yR = -1;

      outL[i] = Number.isFinite(yL) ? yL : 0;
      if (outR) outR[i] = Number.isFinite(yR) ? yR : 0;
      write = (write + 1) & mask;
    }

    this.write = write;
    this.prevWetL = prevWetL;
    this.prevWetR = prevWetR;
    this.phase = phase;
    this.sRateHz = sRate;
    this.sDepth = sDepth;
    this.sDelayMs = sDelay;
    this.sFeedback = sFb;
    this.sSpread = sSpread;
    this.sMix = sMix;
    this.sTz = sTz;
    this.sActive = sActive;
    return true;
  }
}

registerProcessor('${MODULATION_WORKLET_NAME}', ModulationWorklet);
`;
