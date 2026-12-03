export const TRANSIENT_WORKLET_NAME = 'zonyx-transient-processor-v2';

export interface TransientWorkletPacket {
  inMin: number[];
  inMax: number[];
  outMin: number[];
  outMax: number[];
  gainDb: number[];
  atkDb: number;
  pumpDb: number;
  susDb: number;
  clipped: boolean;
}

/**
 * Real-time AudioWorkletProcessor code (loaded via Blob URL so it works identically
 * in Vite dev, Vite production bundle, and Tauri webview with zero bundler path issues).
 * Runs the exact same ripple-free SPL/Kilohearts differential DSP as transientShaperDsp.ts
 * directly on the dedicated Web Audio rendering thread (~2.6 ms latency at 48 kHz).
 */
export const TRANSIENT_WORKLET_CODE = `
class TransientShaperWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.tAttack = 0;
    this.tPump = 0;
    this.tSustain = 0;
    this.tSpeed = 100;
    this.tClip = false;
    this.tOutputGain = 0;
    this.tMix = 100;
    this.tBypass = false;
    this.alive = true;

    // Smoothed live parameters (eliminates clicks & zipper noise during rapid knob drags)
    this.sAttack = 0;
    this.sPump = 0;
    this.sSustain = 0;
    this.sOutputGain = 0;
    this.sMix = 100;
    this.sActive = 1;

    // 65 Hz detector-only 1-pole sidechain HPF state
    this.scAlpha = Math.exp((-2 * Math.PI * 65) / sampleRate);
    this.scPrevL = 0;
    this.scHpL = 0;
    this.scPrevR = 0;
    this.scHpR = 0;

    // Envelopes & 2-pole gain smoothing state
    this.fastEnv = 0;
    this.medEnv = 0;
    this.slowEnv = 0;
    this.pumpLatch = 0;
    this.atkSmooth = 0;
    this.gainDb1 = 0;
    this.gainDbSmooth = 0;

    // Envelope coefficients (recomputed only when Speed changes)
    this.cFastAtk = 0;
    this.cFastRel = 0;
    this.cMedAtk = 0;
    this.cMedRel = 0;
    this.cSlowAtk = 0;
    this.cSlowRel = 0;
    this.cPumpAtk = 0;
    this.cPumpRel = 0;
    this.cAtkAtk = 0;
    this.cAtkRel = 0;
    this.cGainAtk = 0;
    this.cGainRel = 0;
    this.cGainPost = this.coeff(1.0);
    this.cParam = this.coeff(9.0);
    this.updateSpeedCoeffs(100);

    // High-resolution oscilloscope telemetry (~750 columns/sec batched 4 per packet)
    this.telInterval = Math.max(32, Math.round(sampleRate / 750));
    this.telCount = 0;
    this.telInMin = 1;
    this.telInMax = -1;
    this.telOutMin = 1;
    this.telOutMax = -1;
    this.telGainDb = 0;
    this.telAtkDb = 0;
    this.telPumpDb = 0;
    this.telSusDb = 0;
    this.telClipped = false;
    this.bInMin = [];
    this.bInMax = [];
    this.bOutMin = [];
    this.bOutMax = [];
    this.bGainDb = [];

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.dispose) {
        this.alive = false;
        return;
      }
      if (typeof msg.attack === 'number') this.tAttack = Math.max(-100, Math.min(100, msg.attack));
      if (typeof msg.pump === 'number') this.tPump = Math.max(-100, Math.min(100, msg.pump));
      if (typeof msg.sustain === 'number') this.tSustain = Math.max(-100, Math.min(100, msg.sustain));
      if (typeof msg.speed === 'number') {
        const nextSpeed = Math.max(10, Math.min(200, msg.speed));
        if (Math.abs(nextSpeed - this.tSpeed) > 0.01) {
          this.tSpeed = nextSpeed;
          this.updateSpeedCoeffs(nextSpeed);
        }
      }
      if (typeof msg.clip === 'boolean') this.tClip = msg.clip;
      if (typeof msg.outputGain === 'number') this.tOutputGain = Math.max(-12, Math.min(12, msg.outputGain));
      if (typeof msg.mix === 'number') this.tMix = Math.max(0, Math.min(100, msg.mix));
      if (typeof msg.bypass === 'boolean') this.tBypass = msg.bypass;
    };
  }

  coeff(ms) {
    const sec = Math.max(0.00005, ms * 0.001);
    return 1 - Math.exp(-1 / (sec * sampleRate));
  }

  updateSpeedCoeffs(speed) {
    const invSpeed = 1 / Math.max(0.2, speed / 100);
    this.cFastAtk = this.coeff(Math.max(0.4, 1.2 * invSpeed));
    this.cFastRel = this.coeff(Math.max(18, 34 * invSpeed));
    this.cMedAtk = this.coeff(Math.max(8, 22 * invSpeed));
    this.cMedRel = this.coeff(Math.max(35, 85 * invSpeed));
    this.cSlowAtk = this.coeff(Math.max(25, 65 * invSpeed));
    this.cSlowRel = this.coeff(Math.max(120, 280 * invSpeed));
    this.cPumpAtk = this.coeff(Math.max(3, 6 * invSpeed));
    this.cPumpRel = this.coeff(Math.max(38, 95 * invSpeed));
    this.cAtkAtk = this.coeff(Math.max(0.4, 1.0 * invSpeed));
    this.cAtkRel = this.coeff(Math.max(10, 18 * invSpeed));
    this.cGainAtk = this.coeff(Math.max(0.6, 1.2 * invSpeed));
    this.cGainRel = this.coeff(Math.max(8, 15 * invSpeed));
  }

  process(inputs, outputs) {
    if (!this.alive) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const frames = output[0].length;
    const inCh = input ? input.length : 0;
    const outCh = output.length;

    if (inCh === 0) {
      for (let c = 0; c < outCh; c++) output[c].fill(0);
      return true;
    }

    const inL = input[0];
    const inR = inCh > 1 ? input[1] : input[0];
    const outL = output[0];
    const outR = outCh > 1 ? output[1] : null;

    const EPS = 1e-7;
    const LOG20 = 20 / Math.LN10;
    const DB_TO_LIN = Math.LN10 / 20;
    const scAlpha = this.scAlpha;
    const cParam = this.cParam;
    const targetActive = this.tBypass ? 0 : 1;

    let scPrevL = this.scPrevL;
    let scHpL = this.scHpL;
    let scPrevR = this.scPrevR;
    let scHpR = this.scHpR;
    let fastEnv = this.fastEnv;
    let medEnv = this.medEnv;
    let slowEnv = this.slowEnv;
    let pumpLatch = this.pumpLatch;
    let atkSmooth = this.atkSmooth;
    let gainDb1 = this.gainDb1;
    let gainDbSmooth = this.gainDbSmooth;

    let sAttack = this.sAttack;
    let sPump = this.sPump;
    let sSustain = this.sSustain;
    let sOutputGain = this.sOutputGain;
    let sMix = this.sMix;
    let sActive = this.sActive;

    const clipOn = this.tClip;
    let inMin = this.telInMin;
    let inMax = this.telInMax;
    let outMin = this.telOutMin;
    let outMax = this.telOutMax;
    let gainPeak = this.telGainDb;
    let atkPeak = this.telAtkDb;
    let pumpPeak = this.telPumpDb;
    let susPeak = this.telSusDb;
    let clipped = this.telClipped;
    let telCount = this.telCount;

    for (let i = 0; i < frames; i++) {
      // Smooth live parameters per sample for 100% click-free real-time tweaking & A/B bypass
      sAttack += (this.tAttack - sAttack) * cParam;
      sPump += (this.tPump - sPump) * cParam;
      sSustain += (this.tSustain - sSustain) * cParam;
      sOutputGain += (this.tOutputGain - sOutputGain) * cParam;
      sMix += (this.tMix - sMix) * cParam;
      sActive += (targetActive - sActive) * cParam;

      const x0 = inL[i];
      const x1 = inR[i];

      scHpL = scAlpha * (scHpL + x0 - scPrevL);
      scPrevL = x0;
      scHpR = scAlpha * (scHpR + x1 - scPrevR);
      scPrevR = x1;

      const a0 = scHpL < 0 ? -scHpL : scHpL;
      const a1 = scHpR < 0 ? -scHpR : scHpR;
      const det = 0.55 * (a0 > a1 ? a0 : a1) + 0.45 * Math.sqrt(0.5 * (a0 * a0 + a1 * a1));

      fastEnv += (det - fastEnv) * (det > fastEnv ? this.cFastAtk : this.cFastRel);
      medEnv += (det - medEnv) * (det > medEnv ? this.cMedAtk : this.cMedRel);
      slowEnv += (det - slowEnv) * (det > slowEnv ? this.cSlowAtk : this.cSlowRel);

      const fastDb = Math.log(fastEnv + EPS) * LOG20;
      const medDb = Math.log(medEnv + EPS) * LOG20;
      const slowDb = Math.log(slowEnv + EPS) * LOG20;

      const diffFastMed = fastDb > medDb ? fastDb - medDb : 0;
      const gT = Math.max(0, Math.min(1, (fastDb + 64) * 0.05));
      const gate = gT * gT * (3 - 2 * gT);
      const atkRaw = Math.tanh(diffFastMed / 8.5) * gate;
      atkSmooth += (atkRaw - atkSmooth) * (atkRaw > atkSmooth ? this.cAtkAtk : this.cAtkRel);

      pumpLatch += (atkSmooth - pumpLatch) * (atkSmooth > pumpLatch ? this.cPumpAtk : this.cPumpRel);
      const pumpZone = Math.max(0, Math.min(1, (pumpLatch - atkSmooth * 0.85) * 1.9)) * gate;

      const decayBias = Math.tanh(Math.max(0, slowDb - fastDb + 3.5) / 10.5);
      const nonTransient = Math.max(0, 1 - atkSmooth * 1.5);
      const maxFS = fastDb > slowDb ? fastDb : slowDb;
      const sT = Math.max(0, Math.min(1, (maxFS + 62) / 22));
      const susGate = sT * sT * (3 - 2 * sT);
      const susZone = nonTransient * (0.38 + 0.62 * decayBias) * susGate;

      const atkAmount = (sAttack * 0.01) * (sAttack >= 0 ? 12.0 : 15.0);
      const pumpAmount = (sPump * 0.01) * (sPump >= 0 ? -12.0 : -8.5);
      const susAmount = (sSustain * 0.01) * (sSustain >= 0 ? 12.0 : 16.0);

      const dAtk = atkAmount * atkSmooth;
      const dPump = pumpAmount * pumpZone;
      const dSus = susAmount * susZone;

      const targetDb = Math.max(-28, Math.min(18, dAtk + dPump + dSus));
      gainDb1 += (targetDb - gainDb1) * (targetDb > gainDb1 ? this.cGainAtk : this.cGainRel);
      gainDbSmooth += (gainDb1 - gainDbSmooth) * this.cGainPost;

      const wetMix = sMix * 0.01;
      const shapedGain = Math.exp(gainDbSmooth * DB_TO_LIN);
      const outGainLin = Math.exp(sOutputGain * DB_TO_LIN);
      const wetTotal = (1 - wetMix + wetMix * shapedGain) * outGainLin;

      let y0 = x0 * wetTotal;
      let y1 = x1 * wetTotal;

      if (clipOn && sActive > 0.001) {
        const ay0 = y0 < 0 ? -y0 : y0;
        if (ay0 > 0.85) {
          const sh = 0.85 + 0.15 * Math.tanh((ay0 - 0.85) / 0.15);
          const cl = sh > 1.0 ? 1.0 : sh;
          y0 = y0 > 0 ? cl : -cl;
          if (ay0 > 0.96) clipped = true;
        }
        const ay1 = y1 < 0 ? -y1 : y1;
        if (ay1 > 0.85) {
          const sh = 0.85 + 0.15 * Math.tanh((ay1 - 0.85) / 0.15);
          const cl = sh > 1.0 ? 1.0 : sh;
          y1 = y1 > 0 ? cl : -cl;
          if (ay1 > 0.96) clipped = true;
        }
      }

      // Click-free bypass crossfade
      const finalL = x0 + (y0 - x0) * sActive;
      const finalR = x1 + (y1 - x1) * sActive;
      outL[i] = Number.isFinite(finalL) ? finalL : 0;
      if (outR) outR[i] = Number.isFinite(finalR) ? finalR : 0;

      const inMid = 0.5 * (x0 + x1);
      const outMid = 0.5 * (finalL + finalR);
      if (inMid < inMin) inMin = inMid;
      if (inMid > inMax) inMax = inMid;
      if (outMid < outMin) outMin = outMid;
      if (outMid > outMax) outMax = outMid;

      const effGain = 1 + (wetTotal - 1) * sActive;
      const effDb = Math.log(effGain > EPS ? effGain : EPS) * LOG20;
      if (Math.abs(effDb) > Math.abs(gainPeak)) gainPeak = effDb;
      const effAtk = dAtk * wetMix * sActive;
      const effPump = dPump * wetMix * sActive;
      const effSus = dSus * wetMix * sActive;
      if (Math.abs(effAtk) > Math.abs(atkPeak)) atkPeak = effAtk;
      if (Math.abs(effPump) > Math.abs(pumpPeak)) pumpPeak = effPump;
      if (Math.abs(effSus) > Math.abs(susPeak)) susPeak = effSus;

      telCount++;
      if (telCount >= this.telInterval) {
        this.bInMin.push(inMin > inMax ? 0 : Math.max(-1.5, inMin));
        this.bInMax.push(inMin > inMax ? 0 : Math.min(1.5, inMax));
        this.bOutMin.push(outMin > outMax ? 0 : Math.max(-1.5, outMin));
        this.bOutMax.push(outMin > outMax ? 0 : Math.min(1.5, outMax));
        this.bGainDb.push(gainPeak);
        telCount = 0;
        inMin = 1;
        inMax = -1;
        outMin = 1;
        outMax = -1;
        gainPeak = 0;

        if (this.bOutMax.length >= 4) {
          this.port.postMessage({
            inMin: this.bInMin,
            inMax: this.bInMax,
            outMin: this.bOutMin,
            outMax: this.bOutMax,
            gainDb: this.bGainDb,
            atkDb: atkPeak,
            pumpDb: pumpPeak,
            susDb: susPeak,
            clipped,
          });
          this.bInMin = [];
          this.bInMax = [];
          this.bOutMin = [];
          this.bOutMax = [];
          this.bGainDb = [];
          atkPeak = 0;
          pumpPeak = 0;
          susPeak = 0;
          clipped = false;
        }
      }
    }

    this.scPrevL = scPrevL;
    this.scHpL = scHpL;
    this.scPrevR = scPrevR;
    this.scHpR = scHpR;
    this.fastEnv = fastEnv;
    this.medEnv = medEnv;
    this.slowEnv = slowEnv;
    this.pumpLatch = pumpLatch;
    this.atkSmooth = atkSmooth;
    this.gainDb1 = gainDb1;
    this.gainDbSmooth = gainDbSmooth;
    this.sAttack = sAttack;
    this.sPump = sPump;
    this.sSustain = sSustain;
    this.sOutputGain = sOutputGain;
    this.sMix = sMix;
    this.sActive = sActive;
    this.telInMin = inMin;
    this.telInMax = inMax;
    this.telOutMin = outMin;
    this.telOutMax = outMax;
    this.telGainDb = gainPeak;
    this.telAtkDb = atkPeak;
    this.telPumpDb = pumpPeak;
    this.telSusDb = susPeak;
    this.telClipped = clipped;
    this.telCount = telCount;

    return true;
  }
}

registerProcessor('${TRANSIENT_WORKLET_NAME}', TransientShaperWorklet);
`;
