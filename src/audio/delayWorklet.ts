/**
 * Z-Delay — AudioWorkletProcessor temps réel (LOT 3.3).
 *
 * Miroir exact des équations de `src/audio/delayDsp.ts` :
 * - Double ligne de délai circulaire G/D pré-allouée (jusqu'à 2.5 s à 192 kHz -> zéro allocation dans `process()`).
 * - Crossfade dual-tap (15 ms) lors des changements de temps de délai -> zéro clic ni effet pitch désagréable.
 * - Filtres HP/LP + saturation Tape (tanh) dans la boucle de feedback (protection anti-emballement à 95 %).
 * - Ducking interne Dry -> Wet + largeur stéréo M/S.
 * - Télémétrie temps réel ~20 Hz (`wetPeakDb`, `duckGrDb`).
 */

import { DELAY_DIVISIONS } from './musicalDelay';

export const DELAY_WORKLET_NAME = 'zonyx-delay-processor';

export interface DelayWorkletPacket {
  wetPeakDb: number;
  duckGrDb: number;
}

const DIVISION_BEATS_JSON = JSON.stringify(DELAY_DIVISIONS.map((d) => d.beats));

export const DELAY_WORKLET_CODE = `
const DIVISION_BEATS = ${DIVISION_BEATS_JSON};

class ZonyxDelayProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.disposed = false;
    this.bypass = false;

    this.modeCode = 2; // 0=off, 1=mono, 2=stereo, 3=ping-pong
    this.syncBpm = true;
    this.bpm = 120;
    this.divisionL = DIVISION_BEATS.length - 7;
    this.divisionR = DIVISION_BEATS.length - 7;
    this.timeMsL = 375;
    this.timeMsR = 375;
    this.linkLR = true;

    this.targetFb = 0.42;
    this.targetWet = 0;
    this.targetPan = 0;
    this.targetWidth = 1;
    this.targetTape = 0.15;
    this.targetWow = 0;
    this.targetFlutter = 0;
    this.targetDuck = 0;
    this.targetGlobalMix = 1;
    this.lowCutHz = 120;
    this.highCutHz = 8000;

    this.curFb = 0.42;
    this.curWet = 0;
    this.curPan = 0;
    this.curWidth = 1;
    this.curTape = 0.15;
    this.curWow = 0;
    this.curFlutter = 0;
    this.curDuck = 0;
    this.curGlobalMix = 1;
    this.curBypassWet = 1;
    this.buffersCleared = false;

    this.smoothAlpha = 1 - Math.exp(-1 / Math.max(1, sampleRate * 0.008));

    // Capacité max 2.55 s à la fréquence courante (puissance de 2)
    let ringSize = 1024;
    const maxSamples = Math.ceil(sampleRate * 2.55) + 32;
    while (ringSize < maxSamples) ringSize <<= 1;
    this.ringSize = ringSize;
    this.ringMask = ringSize - 1;
    this.bufL = new Float32Array(ringSize);
    this.bufR = new Float32Array(ringSize);
    this.writePos = 0;

    // Modulation Wow (0.55 Hz, ±3.5 ms) et Flutter (6.2 Hz, ±0.45 ms)
    this.wowInc = (2 * Math.PI * 0.55) / sampleRate;
    this.flutterInc = (2 * Math.PI * 6.2) / sampleRate;
    this.wowPhase = 0;
    this.flutterPhase = 0;
    this.wowMaxSamples = 0.0035 * sampleRate;
    this.flutterMaxSamples = 0.00045 * sampleRate;

    // Crossfade dual-tap sans clic (~15 ms) pour les changements de temps de délai
    this.xfadeLen = Math.max(64, Math.round(sampleRate * 0.015));
    const initTimes = this.computeDelaySamples();
    this.curDelayL = initTimes.dL;
    this.curDelayR = initTimes.dR;
    this.prevDelayL = this.curDelayL;
    this.prevDelayR = this.curDelayR;
    this.xfadePos = this.xfadeLen;

    this.hpA = Math.exp((-2 * Math.PI * Math.min(120, sampleRate * 0.45)) / sampleRate);
    this.lpA = Math.exp((-2 * Math.PI * Math.min(8000, sampleRate * 0.45)) / sampleRate);
    this.hpStateL = 0; this.hpPrevL = 0; this.lpStateL = 0;
    this.hpStateR = 0; this.hpPrevR = 0; this.lpStateR = 0;

    this.duckAtk = Math.exp(-1 / Math.max(1, sampleRate * 0.005));
    this.duckRel = Math.exp(-1 / Math.max(1, sampleRate * 0.180));
    this.duckEnv = 0;

    this.telInterval = Math.max(128, Math.round(sampleRate / 20));
    this.telCount = 0;
    this.telWetPeak = 0;
    this.telMinDuck = 1;

    this.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.dispose) { this.disposed = true; return; }
      if (typeof m.bypass === 'boolean') this.bypass = m.bypass;
      if (m.mode === 'off') this.modeCode = 0;
      else if (m.mode === 'mono') this.modeCode = 1;
      else if (m.mode === 'stereo') this.modeCode = 2;
      else if (m.mode === 'ping-pong') this.modeCode = 3;

      let timeChanged = false;
      if (typeof m.syncBpm === 'boolean' && m.syncBpm !== this.syncBpm) { this.syncBpm = m.syncBpm; timeChanged = true; }
      if (typeof m.bpm === 'number' && Number.isFinite(m.bpm) && m.bpm > 0) {
        const b = Math.max(20, Math.min(320, m.bpm));
        if (b !== this.bpm) { this.bpm = b; timeChanged = true; }
      }
      if (typeof m.linkLR === 'boolean' && m.linkLR !== this.linkLR) { this.linkLR = m.linkLR; timeChanged = true; }
      if (typeof m.divisionL === 'number' && Number.isFinite(m.divisionL)) {
        const d = Math.max(0, Math.min(DIVISION_BEATS.length - 1, Math.round(m.divisionL)));
        if (d !== this.divisionL) { this.divisionL = d; timeChanged = true; }
      }
      if (typeof m.divisionR === 'number' && Number.isFinite(m.divisionR)) {
        const d = Math.max(0, Math.min(DIVISION_BEATS.length - 1, Math.round(m.divisionR)));
        if (d !== this.divisionR) { this.divisionR = d; timeChanged = true; }
      }
      if (typeof m.timeMsL === 'number' && Number.isFinite(m.timeMsL)) {
        const t = Math.max(1, Math.min(2000, m.timeMsL));
        if (t !== this.timeMsL) { this.timeMsL = t; timeChanged = true; }
      }
      if (typeof m.timeMsR === 'number' && Number.isFinite(m.timeMsR)) {
        const t = Math.max(1, Math.min(2000, m.timeMsR));
        if (t !== this.timeMsR) { this.timeMsR = t; timeChanged = true; }
      }
      if (typeof m.feedback === 'number' && Number.isFinite(m.feedback)) {
        this.targetFb = Math.max(0, Math.min(95, m.feedback)) / 100;
      }
      if (typeof m.wet === 'number' && Number.isFinite(m.wet)) {
        this.targetWet = Math.max(0, Math.min(100, m.wet)) / 100;
      }
      if (typeof m.globalMix === 'number' && Number.isFinite(m.globalMix)) {
        this.targetGlobalMix = Math.max(0, Math.min(100, m.globalMix)) / 100;
      }
      if (typeof m.pan === 'number' && Number.isFinite(m.pan)) {
        this.targetPan = Math.max(-100, Math.min(100, m.pan)) / 100;
      }
      if (typeof m.width === 'number' && Number.isFinite(m.width)) {
        this.targetWidth = Math.max(0, Math.min(200, m.width)) / 100;
      }
      if (typeof m.tapeDrive === 'number' && Number.isFinite(m.tapeDrive)) {
        this.targetTape = Math.max(0, Math.min(100, m.tapeDrive)) / 100;
      }
      if (typeof m.wow === 'number' && Number.isFinite(m.wow)) {
        this.targetWow = Math.max(0, Math.min(100, m.wow)) / 100;
      }
      if (typeof m.flutter === 'number' && Number.isFinite(m.flutter)) {
        this.targetFlutter = Math.max(0, Math.min(100, m.flutter)) / 100;
      }
      if (typeof m.ducking === 'number' && Number.isFinite(m.ducking)) {
        this.targetDuck = Math.max(0, Math.min(100, m.ducking)) / 100;
      }
      if (typeof m.lowCutHz === 'number' && Number.isFinite(m.lowCutHz)) {
        this.lowCutHz = Math.max(20, Math.min(2000, m.lowCutHz));
        this.hpA = Math.exp((-2 * Math.PI * Math.min(this.lowCutHz, sampleRate * 0.45)) / sampleRate);
      }
      if (typeof m.highCutHz === 'number' && Number.isFinite(m.highCutHz)) {
        this.highCutHz = Math.max(800, Math.min(20000, m.highCutHz));
        this.lpA = Math.exp((-2 * Math.PI * Math.min(this.highCutHz, sampleRate * 0.45)) / sampleRate);
      }

      if (timeChanged || m.immediate === true) {
        const nextTimes = this.computeDelaySamples();
        if (m.immediate === true) {
          this.prevDelayL = nextTimes.dL;
          this.prevDelayR = nextTimes.dR;
          this.curDelayL = nextTimes.dL;
          this.curDelayR = nextTimes.dR;
          this.xfadePos = this.xfadeLen;
          this.curFb = this.targetFb;
          this.curWet = this.targetWet;
          this.curPan = this.targetPan;
          this.curWidth = this.targetWidth;
          this.curTape = this.targetTape;
          this.curWow = this.targetWow;
          this.curFlutter = this.targetFlutter;
          this.curDuck = this.targetDuck;
          this.curGlobalMix = this.targetGlobalMix;
          this.curBypassWet = (this.bypass || this.modeCode === 0) ? 0 : 1;
        } else if (Math.abs(nextTimes.dL - this.curDelayL) > 0.5 || Math.abs(nextTimes.dR - this.curDelayR) > 0.5) {
          this.prevDelayL = this.curDelayL;
          this.prevDelayR = this.curDelayR;
          this.curDelayL = nextTimes.dL;
          this.curDelayR = nextTimes.dR;
          this.xfadePos = 0;
        }
      }
    };
  }

  computeDelaySamples() {
    let msL, msR;
    if (!this.syncBpm) {
      msL = this.timeMsL;
      msR = this.linkLR ? this.timeMsL : this.timeMsR;
    } else {
      const beatMs = 60000 / this.bpm;
      const bL = DIVISION_BEATS[this.divisionL] || 1;
      const bR = this.linkLR ? bL : (DIVISION_BEATS[this.divisionR] || bL);
      msL = Math.max(1, Math.min(2500, beatMs * bL));
      msR = Math.max(1, Math.min(2500, beatMs * bR));
    }
    const maxAllowed = this.ringSize - 16;
    return {
      dL: Math.max(1, Math.min(maxAllowed, (msL * sampleRate) / 1000)),
      dR: Math.max(1, Math.min(maxAllowed, (msR * sampleRate) / 1000)),
    };
  }

  readFrac(buf, d) {
    const p = this.writePos - d;
    const base = Math.floor(p);
    const f = p - base;
    const i0 = base & this.ringMask;
    const i1 = (base + 1) & this.ringMask;
    return buf[i0] * (1 - f) + buf[i1] * f;
  }

  tapeSaturate(x, driveNorm) {
    if (driveNorm <= 0.001) {
      const a = x < 0 ? -x : x;
      if (a <= 0.95) return x;
      return (x < 0 ? -1 : 1) * (0.95 + 0.05 * Math.tanh((a - 0.95) / 0.05));
    }
    const drive = 1 + driveNorm * 2.5;
    return Math.tanh(x * drive) / Math.tanh(drive);
  }

  softOutputLimit(x) {
    const a = x < 0 ? -x : x;
    if (a <= 0.96) return x;
    return (x < 0 ? -1 : 1) * (0.96 + 0.04 * Math.tanh((a - 0.96) / 0.04));
  }

  clearBuffers() {
    this.bufL.fill(0);
    this.bufR.fill(0);
    this.hpStateL = 0;
    this.hpPrevL = 0;
    this.lpStateL = 0;
    this.hpStateR = 0;
    this.hpPrevR = 0;
    this.lpStateR = 0;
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

    const targetBypassWet = (this.bypass || this.modeCode === 0) ? 0 : 1;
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
    const hpA = this.hpA;
    const lpA = this.lpA;
    const duckAtk = this.duckAtk;
    const duckRel = this.duckRel;
    const modeCode = this.modeCode;
    const mask = this.ringMask;
    const maxSafeDelay = this.ringSize - 8;

    let curFb = this.curFb;
    let curWet = this.curWet;
    let curPan = this.curPan;
    let curWidth = this.curWidth;
    let curTape = this.curTape;
    let curWow = this.curWow;
    let curFlutter = this.curFlutter;
    let curDuck = this.curDuck;
    let curGlobalMix = this.curGlobalMix;
    let curBypassWet = this.curBypassWet;
    let wowPhase = this.wowPhase;
    let flutterPhase = this.flutterPhase;
    let duckEnv = this.duckEnv;
    let hpStateL = this.hpStateL, hpPrevL = this.hpPrevL, lpStateL = this.lpStateL;
    let hpStateR = this.hpStateR, hpPrevR = this.hpPrevR, lpStateR = this.lpStateR;

    for (let i = 0; i < frames; i++) {
      curFb += (this.targetFb - curFb) * alpha;
      curWet += (this.targetWet - curWet) * alpha;
      curPan += (this.targetPan - curPan) * alpha;
      curWidth += (this.targetWidth - curWidth) * alpha;
      curTape += (this.targetTape - curTape) * alpha;
      curWow += (this.targetWow - curWow) * alpha;
      curFlutter += (this.targetFlutter - curFlutter) * alpha;
      curDuck += (this.targetDuck - curDuck) * alpha;
      curGlobalMix += (this.targetGlobalMix - curGlobalMix) * alpha;
      curBypassWet += (targetBypassWet - curBypassWet) * alpha;

      const dryL = inL[i];
      const dryR = inR[i];
      const dryPk = Math.max(dryL < 0 ? -dryL : dryL, dryR < 0 ? -dryR : dryR);
      const dCoeff = dryPk > duckEnv ? duckAtk : duckRel;
      duckEnv = dCoeff * duckEnv + (1 - dCoeff) * dryPk;
      const duckGain = curDuck > 0.001 ? 1 / (1 + duckEnv * curDuck * 6.0) : 1;
      if (duckGain < this.telMinDuck) this.telMinDuck = duckGain;

      let modL = 0;
      let modR = 0;
      const wowDepth = curWow * this.wowMaxSamples;
      const fltDepth = curFlutter * this.flutterMaxSamples;
      if (wowDepth > 1e-6 || fltDepth > 1e-6) {
        modL = Math.sin(wowPhase) * wowDepth + Math.sin(flutterPhase) * fltDepth;
        modR = Math.sin(wowPhase + 1.5707963267948966) * wowDepth + Math.sin(flutterPhase + 1.0471975511965976) * fltDepth;
        wowPhase += this.wowInc;
        if (wowPhase > 6.283185307179586) wowPhase -= 6.283185307179586;
        flutterPhase += this.flutterInc;
        if (flutterPhase > 6.283185307179586) flutterPhase -= 6.283185307179586;
      }

      let tapL, tapR;
      if (this.xfadePos < this.xfadeLen) {
        const t = this.xfadePos / this.xfadeLen;
        const pL = Math.max(1, Math.min(maxSafeDelay, this.prevDelayL + modL));
        const pR = Math.max(1, Math.min(maxSafeDelay, this.prevDelayR + modR));
        const cL = Math.max(1, Math.min(maxSafeDelay, this.curDelayL + modL));
        const cR = Math.max(1, Math.min(maxSafeDelay, this.curDelayR + modR));
        tapL = this.readFrac(this.bufL, pL) * (1 - t) + this.readFrac(this.bufL, cL) * t;
        tapR = this.readFrac(this.bufR, pR) * (1 - t) + this.readFrac(this.bufR, cR) * t;
        this.xfadePos++;
      } else {
        const cL = Math.max(1, Math.min(maxSafeDelay, this.curDelayL + modL));
        const cR = Math.max(1, Math.min(maxSafeDelay, this.curDelayR + modR));
        tapL = this.readFrac(this.bufL, cL);
        tapR = this.readFrac(this.bufR, cR);
      }

      hpStateL = hpA * (hpStateL + tapL - hpPrevL);
      hpPrevL = tapL;
      lpStateL = (1 - lpA) * hpStateL + lpA * lpStateL;
      const fbL = this.tapeSaturate(lpStateL * curFb, curTape);

      hpStateR = hpA * (hpStateR + tapR - hpPrevR);
      hpPrevR = tapR;
      lpStateR = (1 - lpA) * hpStateR + lpA * lpStateR;
      const fbR = this.tapeSaturate(lpStateR * curFb, curTape);

      const inPanL = curPan <= 0 ? 1 : 1 - curPan;
      const inPanR = curPan >= 0 ? 1 : 1 + curPan;

      let injL, injR;
      if (modeCode === 1) {
        const monoIn = 0.5 * (dryL + dryR);
        injL = monoIn * inPanL + fbL;
        injR = monoIn * inPanR + fbR;
      } else if (modeCode === 3) {
        const monoIn = 0.5 * (dryL + dryR);
        const seedL = curPan <= 0 ? monoIn : 0;
        const seedR = curPan > 0 ? monoIn : 0;
        injL = seedL + fbR;
        injR = seedR + fbL;
      } else {
        injL = dryL * inPanL + fbL;
        injR = dryR * inPanR + fbR;
      }

      this.bufL[this.writePos] = Number.isFinite(injL) ? injL : 0;
      this.bufR[this.writePos] = Number.isFinite(injR) ? injR : 0;
      this.writePos = (this.writePos + 1) & mask;

      let wL, wR;
      if (outR) {
        const mid = 0.5 * (tapL + tapR);
        const side = 0.5 * (tapL - tapR) * curWidth;
        wL = (mid + side) * curWet * duckGain;
        wR = (mid - side) * curWet * duckGain;
      } else {
        wL = tapL * curWet * duckGain;
        wR = wL;
      }

      const wp = Math.max(wL < 0 ? -wL : wL, wR < 0 ? -wR : wR);
      if (wp > this.telWetPeak) this.telWetPeak = wp;

      const effMix = curGlobalMix * curBypassWet;
      const yL = dryL + wL;
      const procL = Number.isFinite(yL) ? this.softOutputLimit(yL) : 0;
      outL[i] =
        effMix <= 1e-6
          ? dryL
          : effMix >= 1 - 1e-6
            ? procL
            : dryL * (1 - effMix) + procL * effMix;
      if (outR) {
        const yR = dryR + wR;
        const procR = Number.isFinite(yR) ? this.softOutputLimit(yR) : 0;
        outR[i] =
          effMix <= 1e-6
            ? dryR
            : effMix >= 1 - 1e-6
              ? procR
              : dryR * (1 - effMix) + procR * effMix;
      }
    }

    this.curFb = curFb;
    this.curWet = curWet;
    this.curPan = curPan;
    this.curWidth = curWidth;
    this.curTape = curTape;
    this.curWow = curWow;
    this.curFlutter = curFlutter;
    this.curDuck = curDuck;
    this.curGlobalMix = curGlobalMix;
    this.curBypassWet = curBypassWet;
    this.wowPhase = wowPhase;
    this.flutterPhase = flutterPhase;
    this.duckEnv = duckEnv;
    this.hpStateL = hpStateL; this.hpPrevL = hpPrevL; this.lpStateL = lpStateL;
    this.hpStateR = hpStateR; this.hpPrevR = hpPrevR; this.lpStateR = lpStateR;

    this.telCount += frames;
    if (this.telCount >= this.telInterval) {
      const wetPeakDb = this.telWetPeak > 1e-6 ? 20 * Math.log10(this.telWetPeak) : -120;
      const duckGrDb = this.telMinDuck < 0.999 ? -20 * Math.log10(Math.max(1e-4, this.telMinDuck)) : 0;
      this.port.postMessage({ wetPeakDb, duckGrDb });
      this.telCount = 0;
      this.telWetPeak = 0;
      this.telMinDuck = 1;
    }

    return true;
  }
}

registerProcessor('${DELAY_WORKLET_NAME}', ZonyxDelayProcessor);
`;
