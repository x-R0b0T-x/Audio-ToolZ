export const REVIVER_WORKLET_NAME = 'zonyx-reviver-processor';

export interface ReviverWorkletPacket {
  inMin: number[];
  inMax: number[];
  outMin: number[];
  outMax: number[];
  clarity: number[];
  bodyDb: number;
  clarityDb: number;
  airDb: number;
}

/**
 * Real-time AudioWorkletProcessor loaded via Blob URL.
 * Mirrors reviverDsp.ts on the dedicated Web Audio rendering thread (~2.6 ms latency)
 * with smoothed parameters for click-free knob sweeps and 4x optional oversampling.
 */
export const REVIVER_WORKLET_CODE = `
class ReviverWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.tInput = 0;
    this.tShape = 0;
    this.tLife = 0;
    this.tMix = 0;
    this.tOutput = 0;
    this.tOversample = false;
    this.tBypass = false;
    this.alive = true;

    this.sInput = 0;
    this.sShape = 0;
    this.sLife = 0;
    this.sMix = 0;
    this.sOutput = 0;
    this.sActive = 1;

    this.dcAlpha = Math.exp((-2 * Math.PI * 18) / sampleRate);
    this.scAlpha = Math.exp((-2 * Math.PI * 90) / sampleRate);
    this.cFastAtk = Math.exp(-1 / Math.max(1, sampleRate * 0.0025));
    this.cFastRel = Math.exp(-1 / Math.max(1, sampleRate * 0.024));
    this.cSlowAtk = Math.exp(-1 / Math.max(1, sampleRate * 0.055));
    this.cSlowRel = Math.exp(-1 / Math.max(1, sampleRate * 0.11));
    this.cDynSmooth = Math.exp(-1 / Math.max(1, sampleRate * 0.002));
    this.cParam = Math.exp(-1 / Math.max(1, sampleRate * 0.01));

    this.fastEnv = 0;
    this.slowEnv = 0;
    this.dynGain = 1;
    this.lastShapeQ = -1;

    this.ch = [this.makeCh(), this.makeCh()];
    this.updateShapeCoeffs(0);

    this.subInterval = Math.max(32, Math.round(sampleRate / 750));
    this.subCount = 0;
    this.subInMin = 1;
    this.subInMax = -1;
    this.subOutMin = 1;
    this.subOutMax = -1;
    this.subClarity = 0;
    this.bInMin = [];
    this.bInMax = [];
    this.bOutMin = [];
    this.bOutMax = [];
    this.bClarity = [];
    this.telBodyDb = 0;
    this.telClarityDb = 0;
    this.telAirDb = 0;

    this.port.onmessage = (e) => {
      const d = e.data;
      if (!d) return;
      if (d.dispose) { this.alive = false; return; }
      if (typeof d.input === 'number') this.tInput = Math.max(0, Math.min(100, d.input));
      if (typeof d.shape === 'number') this.tShape = Math.max(0, Math.min(100, d.shape));
      if (typeof d.life === 'number') this.tLife = Math.max(0, Math.min(100, d.life));
      if (typeof d.mix === 'number') this.tMix = Math.max(0, Math.min(100, d.mix));
      if (typeof d.output === 'number') this.tOutput = Math.max(-12, Math.min(12, d.output));
      if (typeof d.oversample === 'boolean') this.tOversample = d.oversample;
      if (typeof d.bypass === 'boolean') this.tBypass = d.bypass;
    };
  }

  makeBq() {
    return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0, x1: 0, x2: 0, y1: 0, y2: 0 };
  }

  makeCh() {
    const c = {
      low: this.makeBq(),
      scoop: this.makeBq(),
      air: this.makeBq(),
      exPre: this.makeBq(),
      exPost: this.makeBq(),
      aaIn: this.makeBq(),
      aaEx: this.makeBq(),
      dcX1: 0,
      dcY1: 0,
      prevIn: 0,
      prevEx: 0,
      scPrev: 0,
      scHp: 0,
    };
    this.setHpf(c.exPre, sampleRate, 2600, 0.707);
    this.setHpf(c.exPost, sampleRate, 3200, 0.707);
    this.setLpf(c.aaIn, sampleRate * 4, sampleRate * 0.41, 0.707);
    this.setLpf(c.aaEx, sampleRate * 4, sampleRate * 0.41, 0.707);
    return c;
  }

  setLowShelf(bq, sr, freq, q, dbGain) {
    const A = Math.pow(10, dbGain / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cs = Math.cos(w0);
    const sn = Math.sin(w0);
    const alpha = (sn / 2) * Math.sqrt((A + 1 / A) * (1 / q - 1) + 2);
    const k = 2 * Math.sqrt(A) * alpha;
    const a0 = A + 1 + (A - 1) * cs + k;
    bq.b0 = (A * (A + 1 - (A - 1) * cs + k)) / a0;
    bq.b1 = (2 * A * (A - 1 - (A + 1) * cs)) / a0;
    bq.b2 = (A * (A + 1 - (A - 1) * cs - k)) / a0;
    bq.a1 = (-2 * (A - 1 + (A + 1) * cs)) / a0;
    bq.a2 = (A + 1 + (A - 1) * cs - k) / a0;
  }

  setHighShelf(bq, sr, freq, q, dbGain) {
    const A = Math.pow(10, dbGain / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cs = Math.cos(w0);
    const sn = Math.sin(w0);
    const alpha = (sn / 2) * Math.sqrt((A + 1 / A) * (1 / q - 1) + 2);
    const k = 2 * Math.sqrt(A) * alpha;
    const a0 = A + 1 - (A - 1) * cs + k;
    bq.b0 = (A * (A + 1 + (A - 1) * cs + k)) / a0;
    bq.b1 = (-2 * A * (A - 1 + (A + 1) * cs)) / a0;
    bq.b2 = (A * (A + 1 + (A - 1) * cs - k)) / a0;
    bq.a1 = (2 * (A - 1 - (A + 1) * cs)) / a0;
    bq.a2 = (A + 1 - (A - 1) * cs - k) / a0;
  }

  setPeaking(bq, sr, freq, q, dbGain) {
    const A = Math.pow(10, dbGain / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cs = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * Math.max(0.1, q));
    const a0 = 1 + alpha / A;
    bq.b0 = (1 + alpha * A) / a0;
    bq.b1 = (-2 * cs) / a0;
    bq.b2 = (1 - alpha * A) / a0;
    bq.a1 = (-2 * cs) / a0;
    bq.a2 = (1 - alpha / A) / a0;
  }

  setHpf(bq, sr, freq, q) {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cs = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    bq.b0 = (1 + cs) / 2 / a0;
    bq.b1 = -(1 + cs) / a0;
    bq.b2 = (1 + cs) / 2 / a0;
    bq.a1 = (-2 * cs) / a0;
    bq.a2 = (1 - alpha) / a0;
  }

  setLpf(bq, sr, freq, q) {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cs = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    bq.b0 = (1 - cs) / 2 / a0;
    bq.b1 = (1 - cs) / a0;
    bq.b2 = (1 - cs) / 2 / a0;
    bq.a1 = (-2 * cs) / a0;
    bq.a2 = (1 - alpha) / a0;
  }

  runBq(bq, x) {
    const y = bq.b0 * x + bq.b1 * bq.x1 + bq.b2 * bq.x2 - bq.a1 * bq.y1 - bq.a2 * bq.y2;
    bq.x2 = bq.x1; bq.x1 = x; bq.y2 = bq.y1; bq.y1 = y;
    return y;
  }

  updateShapeCoeffs(shapeNorm) {
    for (let i = 0; i < 2; i++) {
      const c = this.ch[i];
      this.setLowShelf(c.low, sampleRate, 85, 0.707, 4.5 * shapeNorm);
      this.setPeaking(c.scoop, sampleRate, 330, 0.9, -4.0 * shapeNorm);
      this.setHighShelf(c.air, sampleRate, 4200, 0.65, 5.5 * shapeNorm);
    }
  }

  warmSat(x, drive, bias) {
    const comp = 1 / Math.pow(Math.max(1, drive), 0.82);
    const y = Math.tanh(x * drive + bias * x * x) - Math.tanh(bias * x * x * 0.2);
    return Math.max(-1.6, Math.min(1.6, y * comp));
  }

  process(inputs, outputs) {
    if (!this.alive) return false;
    const inp = inputs[0];
    const out = outputs[0];
    if (!out || !out.length) return true;
    const in0 = inp && inp[0];
    const in1 = (inp && inp[1]) || in0;
    const out0 = out[0];
    const out1 = out[1] || out[0];
    const n = out0.length;

    for (let i = 0; i < n; i++) {
      this.sInput += (this.tInput - this.sInput) * (1 - this.cParam);
      this.sShape += (this.tShape - this.sShape) * (1 - this.cParam);
      this.sLife += (this.tLife - this.sLife) * (1 - this.cParam);
      this.sMix += (this.tMix - this.sMix) * (1 - this.cParam);
      this.sOutput += (this.tOutput - this.sOutput) * (1 - this.cParam);
      const tgtActive = this.tBypass ? 0 : 1;
      this.sActive += (tgtActive - this.sActive) * (1 - this.cParam);

      const inNorm = this.sInput / 100;
      const shapeNorm = this.sShape / 100;
      const lifeNorm = this.sLife / 100;
      const mixNorm = (this.sMix / 100) * this.sActive;

      const shapeQ = Math.round(shapeNorm * 200);
      if (shapeQ !== this.lastShapeQ) {
        this.lastShapeQ = shapeQ;
        this.updateShapeCoeffs(shapeNorm);
      }

      const dryL = in0 ? in0[i] : 0;
      const dryR = in1 ? in1[i] : dryL;

      const cL = this.ch[0];
      const cR = this.ch[1];
      cL.scHp = this.scAlpha * (cL.scHp + dryL - cL.scPrev); cL.scPrev = dryL;
      cR.scHp = this.scAlpha * (cR.scHp + dryR - cR.scPrev); cR.scPrev = dryR;
      const det = Math.max(Math.abs(cL.scHp), Math.abs(cR.scHp));

      this.fastEnv = det > this.fastEnv ? this.cFastAtk * this.fastEnv + (1 - this.cFastAtk) * det : this.cFastRel * this.fastEnv + (1 - this.cFastRel) * det;
      this.slowEnv = det > this.slowEnv ? this.cSlowAtk * this.slowEnv + (1 - this.cSlowAtk) * det : this.cSlowRel * this.slowEnv + (1 - this.cSlowRel) * det;
      const trDiff = Math.max(0, this.fastEnv - this.slowEnv);
      const tgtDyn = 1 + Math.min(0.65, lifeNorm * 2.2 * trDiff);
      this.dynGain = this.cDynSmooth * this.dynGain + (1 - this.cDynSmooth) * tgtDyn;

      const drive = 1 + inNorm * 3.4;
      const outGain = Math.pow(10, (this.sOutput * this.sActive) / 20);
      const os = this.tOversample;
      let frameClarity = 0;

      for (let c = 0; c < 2; c++) {
        const dry = c === 0 ? dryL : dryR;
        const st = this.ch[c];
        let x = dry;

        if (inNorm > 0.001) {
          if (os) {
            let dec = 0;
            const prev = st.prevIn;
            for (let sub = 1; sub <= 4; sub++) {
              const interp = prev + ((dry - prev) * sub) * 0.25;
              const sat = this.warmSat(interp, drive, 0.14 * inNorm);
              dec = this.runBq(st.aaIn, sat);
            }
            x = dec;
          } else {
            x = this.warmSat(dry, drive, 0.14 * inNorm);
          }
          st.dcY1 = this.dcAlpha * (st.dcY1 + x - st.dcX1);
          st.dcX1 = x;
          x = st.dcY1;
        }
        st.prevIn = dry;

        if (shapeNorm > 0.001) {
          x = this.runBq(st.low, x);
          x = this.runBq(st.scoop, x);
          x = this.runBq(st.air, x);
        }

        if (lifeNorm > 0.001) {
          x *= this.dynGain;
          const hi = this.runBq(st.exPre, dry);
          let exc = 0;
          const exDrive = 1.6 + 2.5 * lifeNorm;
          if (os) {
            let dec = 0;
            const prevEx = st.prevEx;
            for (let sub = 1; sub <= 4; sub++) {
              const interp = prevEx + ((hi - prevEx) * sub) * 0.25;
              const gen = Math.tanh(interp * exDrive) - 0.72 * interp;
              dec = this.runBq(st.aaEx, gen);
            }
            exc = dec;
          } else {
            exc = Math.tanh(hi * exDrive) - 0.72 * hi;
          }
          st.prevEx = hi;
          const cleanExc = this.runBq(st.exPost, exc);
          x += cleanExc * (0.42 * lifeNorm);
          const absExc = Math.abs(cleanExc * 0.42 * lifeNorm);
          if (absExc > frameClarity) frameClarity = absExc;
        } else {
          this.runBq(st.exPre, dry);
          st.prevEx = 0;
        }

        const mixed = dry * (1 - mixNorm) + x * mixNorm;
        let finalOut = mixed * outGain;
        const isNeutral = mixNorm <= 0.001 || (inNorm <= 0.001 && shapeNorm <= 0.001 && lifeNorm <= 0.001 && Math.abs(this.sOutput * this.sActive) < 0.001);
        if (!isNeutral) {
          const ax = Math.abs(finalOut);
          if (ax > 0.94) finalOut = Math.sign(finalOut) * (0.94 + 0.055 * Math.tanh((ax - 0.94) / 0.055));
        }

        if (c === 0) out0[i] = finalOut;
        else out1[i] = finalOut;
      }

      const rawMid = 0.5 * (dryL + dryR);
      const outMid = 0.5 * (out0[i] + out1[i]);
      const cl = Math.min(1, frameClarity * 3.5 + (this.dynGain - 1) * 1.4 + shapeNorm * 0.25 * mixNorm);
      if (rawMid < this.subInMin) this.subInMin = rawMid;
      if (rawMid > this.subInMax) this.subInMax = rawMid;
      if (outMid < this.subOutMin) this.subOutMin = outMid;
      if (outMid > this.subOutMax) this.subOutMax = outMid;
      if (cl > this.subClarity) this.subClarity = cl;

      const bm = (inNorm * 3.2 + shapeNorm * 4.5) * mixNorm;
      const cm = (this.dynGain - 1) * 12 + shapeNorm * 3.8 * mixNorm;
      const am = (shapeNorm * 5.2 + lifeNorm * 4.6) * mixNorm;
      if (bm > this.telBodyDb) this.telBodyDb = bm;
      if (cm > this.telClarityDb) this.telClarityDb = cm;
      if (am > this.telAirDb) this.telAirDb = am;

      this.subCount++;
      if (this.subCount >= this.subInterval) {
        this.bInMin.push(this.subInMin > this.subInMax ? 0 : this.subInMin);
        this.bInMax.push(this.subInMin > this.subInMax ? 0 : this.subInMax);
        this.bOutMin.push(this.subOutMin > this.subOutMax ? 0 : this.subOutMin);
        this.bOutMax.push(this.subOutMin > this.subOutMax ? 0 : this.subOutMax);
        this.bClarity.push(this.subClarity);
        this.subCount = 0;
        this.subInMin = 1;
        this.subInMax = -1;
        this.subOutMin = 1;
        this.subOutMax = -1;
        this.subClarity = 0;

        if (this.bOutMax.length >= 4) {
          this.port.postMessage({
            inMin: this.bInMin,
            inMax: this.bInMax,
            outMin: this.bOutMin,
            outMax: this.bOutMax,
            clarity: this.bClarity,
            bodyDb: this.telBodyDb,
            clarityDb: Math.min(12, this.telClarityDb),
            airDb: Math.min(12, this.telAirDb),
          });
          this.bInMin = [];
          this.bInMax = [];
          this.bOutMin = [];
          this.bOutMax = [];
          this.bClarity = [];
          this.telBodyDb = 0;
          this.telClarityDb = 0;
          this.telAirDb = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('${REVIVER_WORKLET_NAME}', ReviverWorklet);
`;
