/**
 * AudioWorkletNode temps réel pour les 3 modules natifs Z-Mastering (Étape 2.2 - Option A) :
 * - 'maximizer'    : fidèle à processMaximizer (ozoneModulesDsp.ts), latence fixe = 0 sample.
 * - 'bass-control' : fidèle à processBassControl (ozoneModulesDsp.ts), latence fixe = 0 sample.
 * - 'unlimiter'    : fidèle à processUnlimiter (ozoneModulesDsp.ts), latence fixe = 0 sample.
 *
 * DOCUMENTATION EXPLICITE SUR Z-MAXIMIZER (OPTION A) :
 * - Sample Peak (dBFS)      : garanti <= ceiling par clamp dur final (identique à processMaximizer).
 * - True Peak estimé        : lorsque `truePeak: true`, utilise la marge statique 0.982 (-0.158 dB)
 *                             et l'estimation 2 échantillons `0.5 * (s + prev) * 1.06`.
 * - True Peak mesuré 4x     : assuré séparément par `loudnessWorklet.ts` (filtre FIR 4x).
 * - Limite connue           : ne constitue PAS un limiteur True Peak 4x avec lookahead ; des crêtes
 *                             inter-échantillons extrêmes (ex. Fs/4 à 45°) peuvent dépasser ceilingDb
 *                             en dBTP. L'amélioration True Peak 4x + lookahead fera l'objet d'une
 *                             étape ultérieure dédiée.
 */

export const OZONE_WORKLET_NAME = 'zonyx-ozone-processor';

export type OzoneWorkletKind = 'maximizer' | 'bass-control' | 'unlimiter';

export const OZONE_WORKLET_CODE = `
class ZonyxOzoneProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const initKind = options && options.processorOptions && options.processorOptions.kind;
    this.kind = (initKind === 'bass-control' || initKind === 'unlimiter') ? initKind : 'maximizer';
    this.sr = sampleRate || 48000;
    this.alive = true;
    this.bypass = false;

    // Maximizer neutral defaults & state
    this.mxMode = 'IRC-Transparent';
    this.mxGainDb = 0.0;
    this.mxCeilingDb = 0.0;
    this.mxTruePeak = false;
    this.mxCharacter = 5.0;
    this.mxUpwardDb = 0.0;
    this.mxSoftClipPct = 0;
    this.mxSoftClipMode = 'M';
    this.mxTransientPct = 0;
    this.mxLinkTrans = 50;
    this.mxLinkSus = 50;
    this.mxEnvGain = [1, 1];
    this.mxRmsEnv = [0, 0];
    this.mxTFast = [0, 0];
    this.mxTSlow = [0, 0];
    this.mxPrev = [0, 0];
    this.mxMinGain = 1;

    // Bass Control neutral defaults & state
    this.bcCutoffHz = 120;
    this.bcSoloBass = false;
    this.bcBalanceDb = 0.0;
    this.bcPunchDb = 0.0;
    this.bcSustainEnabled = false;
    this.bcSustainThreshDb = -18.0;
    this.bcSustainPct = 0;
    this.bcSustainTone = 65;
    this.bcPeakEnabled = false;
    this.bcPeakThreshDb = 0.0;
    this.bcPeakTone = 35;
    this.bcX1 = [0, 0]; this.bcX2 = [0, 0];
    this.bcY1 = [0, 0]; this.bcY2 = [0, 0];
    this.bcFEnv = [0, 0]; this.bcSEnv = [0, 0]; this.bcSusEnv = [0, 0];
    this.bcB0 = 1; this.bcB1 = 0; this.bcB2 = 0; this.bcA1 = 0; this.bcA2 = 0;
    this.bcFastCoeff = Math.exp(-1 / (0.004 * this.sr));
    this.bcSlowCoeff = Math.exp(-1 / (0.075 * this.sr));
    this.bcSusCoeff = Math.exp(-1 / (0.06 * this.sr));

    // Unlimiter neutral defaults & state
    this.ulAmountPct = 0;
    this.ulThresholdDb = 0.0;
    this.ulInputGainDb = 0.0;
    this.ulOutputGainDb = 0.0;
    this.ulFastEnv = 0;
    this.ulSlowEnv = 0;
    this.ulSmoothBoost = 1;
    this.ulMaxBoostDb = 0;
    this.ulFastCoeff = Math.exp(-1 / (0.002 * this.sr));
    this.ulSlowCoeff = Math.exp(-1 / (0.055 * this.sr));
    this.ulRelCoeff = Math.exp(-1 / (0.032 * this.sr));

    this.telInterval = Math.max(128, Math.round(this.sr * 0.05));
    this.telCounter = 0;

    this.updateMaximizerCoeffs();
    this.updateBassCoeffs();

    this.port.onmessage = (event) => {
      const m = event.data;
      if (!m) return;
      if (m.dispose) { this.alive = false; return; }
      if (m.kind === 'maximizer' || m.kind === 'bass-control' || m.kind === 'unlimiter') {
        this.kind = m.kind;
      }
      if (typeof m.bypass === 'boolean') this.bypass = m.bypass;
      const p = m.params || m;

      if (this.kind === 'maximizer') {
        if (typeof p.mode === 'string') this.mxMode = p.mode;
        if (typeof p.gainDb === 'number') this.mxGainDb = Math.max(0, Math.min(18, p.gainDb));
        if (typeof p.ceilingDb === 'number') this.mxCeilingDb = Math.max(-6, Math.min(0, p.ceilingDb));
        if (typeof p.truePeak === 'boolean') this.mxTruePeak = p.truePeak;
        if (typeof p.character === 'number') this.mxCharacter = Math.max(0, Math.min(10, p.character));
        if (typeof p.upwardCompressDb === 'number') this.mxUpwardDb = Math.max(0, Math.min(8, p.upwardCompressDb));
        if (typeof p.softClipPct === 'number') this.mxSoftClipPct = Math.max(0, Math.min(100, p.softClipPct));
        if (typeof p.softClipMode === 'string') this.mxSoftClipMode = p.softClipMode;
        if (typeof p.transientEmphasisPct === 'number') this.mxTransientPct = Math.max(0, Math.min(100, p.transientEmphasisPct));
        if (typeof p.stereoLinkTransient === 'number') this.mxLinkTrans = Math.max(0, Math.min(100, p.stereoLinkTransient));
        if (typeof p.stereoLinkSustain === 'number') this.mxLinkSus = Math.max(0, Math.min(100, p.stereoLinkSustain));
        this.updateMaximizerCoeffs();
      } else if (this.kind === 'bass-control') {
        if (typeof p.cutoffHz === 'number') this.bcCutoffHz = Math.max(50, Math.min(Math.min(250, this.sr * 0.4), p.cutoffHz));
        if (typeof p.soloBass === 'boolean') this.bcSoloBass = p.soloBass;
        if (typeof p.balanceDb === 'number') this.bcBalanceDb = Math.max(-6, Math.min(6, p.balanceDb));
        if (typeof p.punchDb === 'number') this.bcPunchDb = Math.max(-6, Math.min(6, p.punchDb));
        if (typeof p.sustainEnabled === 'boolean') this.bcSustainEnabled = p.sustainEnabled;
        if (typeof p.sustainThresholdDb === 'number') this.bcSustainThreshDb = Math.max(-36, Math.min(-4, p.sustainThresholdDb));
        if (typeof p.sustainPct === 'number') this.bcSustainPct = Math.max(0, Math.min(100, p.sustainPct));
        if (typeof p.sustainTone === 'number') this.bcSustainTone = Math.max(0, Math.min(100, p.sustainTone));
        if (typeof p.peakEnabled === 'boolean') this.bcPeakEnabled = p.peakEnabled;
        if (typeof p.peakThresholdDb === 'number') this.bcPeakThreshDb = Math.max(-24, Math.min(0, p.peakThresholdDb));
        if (typeof p.peakTone === 'number') this.bcPeakTone = Math.max(0, Math.min(100, p.peakTone));
        this.updateBassCoeffs();
      } else {
        if (typeof p.amountPct === 'number') this.ulAmountPct = Math.max(0, Math.min(100, p.amountPct));
        if (typeof p.thresholdDb === 'number') this.ulThresholdDb = Math.max(-24, Math.min(0, p.thresholdDb));
        if (typeof p.inputGainDb === 'number') this.ulInputGainDb = Math.max(-12, Math.min(12, p.inputGainDb));
        if (typeof p.outputGainDb === 'number') this.ulOutputGainDb = Math.max(-12, Math.min(6, p.outputGainDb));
      }
    };
  }

  dbToLin(db) { return Math.pow(10, db / 20); }
  linToDb(lin) { return lin > 1e-6 ? 20 * Math.log10(lin) : -120; }

  updateMaximizerCoeffs() {
    this.mxDrive = this.dbToLin(this.mxGainDb);
    const rawCeil = this.dbToLin(this.mxCeilingDb);
    this.mxCeiling = this.mxTruePeak ? rawCeil * 0.982 : rawCeil;
    const modeBase =
      this.mxMode === 'IRC-Crisp' ? 0.045
      : this.mxMode === 'IRC-Pumping' ? 0.025
      : this.mxMode === 'IRC-Balanced' ? 0.085
      : 0.14;
    const charScale = 0.45 + (this.mxCharacter / 10) * 1.45;
    const relSec = Math.max(0.008, modeBase * charScale);
    this.mxRelCoeff = Math.exp(-1 / (relSec * this.sr));
    this.mxAtkCoeff = Math.exp(-1 / (0.0008 * this.sr));
    this.mxSlowEnvCoeff = Math.exp(-1 / (0.035 * this.sr));
    this.mxTransFastCoeff = Math.exp(-1 / (0.0025 * this.sr));
    this.mxTransSlowCoeff = Math.exp(-1 / (0.045 * this.sr));
    this.mxUpwardLinMax = this.dbToLin(this.mxUpwardDb);
    this.mxSoftClipAmt = this.mxSoftClipPct / 100;
    this.mxSoftKnee = this.mxSoftClipMode === 'H' ? 0.52 : this.mxSoftClipMode === 'M' ? 0.72 : 0.86;
    this.mxTransAmt = (this.mxTransientPct / 100) * 0.75;
    this.mxLinkMix = 0.5 * (this.mxLinkTrans / 100) + 0.5 * (this.mxLinkSus / 100);
  }

  updateBassCoeffs() {
    const fc = Math.max(50, Math.min(Math.min(250, this.sr * 0.4), this.bcCutoffHz));
    const k = Math.tan((Math.PI * fc) / this.sr);
    const norm = 1 / (1 + Math.SQRT2 * k + k * k);
    this.bcB0 = k * k * norm;
    this.bcB1 = 2 * this.bcB0;
    this.bcB2 = this.bcB0;
    this.bcA1 = 2 * (k * k - 1) * norm;
    this.bcA2 = (1 - Math.SQRT2 * k + k * k) * norm;
    this.bcBalanceLin = this.dbToLin(this.bcBalanceDb);
    this.bcPunchAmt = this.bcPunchDb / 6;
    this.bcSusThresh = this.dbToLin(this.bcSustainThreshDb);
    this.bcSusAmt = (this.bcSustainPct / 100) * 1.4;
    this.bcSusDirty = 1 - this.bcSustainTone / 100;
    this.bcPeakThresh = this.dbToLin(this.bcPeakThreshDb);
    this.bcPeakDirty = 1 - this.bcPeakTone / 100;
  }

  process(inputs, outputs) {
    if (!this.alive) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) return true;

    const numCh = Math.min(2, input.length);
    const outCh = output.length;
    const n = input[0].length;

    if (this.bypass) {
      for (let i = 0; i < n; i++) {
        output[0][i] = input[0][i];
        if (outCh > 1) output[1][i] = numCh > 1 ? input[1][i] : input[0][i];
      }
      return true;
    }

    if (this.kind === 'maximizer') {
      const drive = this.mxDrive, ceiling = this.mxCeiling;
      const slowEnvC = this.mxSlowEnvCoeff, upMax = this.mxUpwardLinMax;
      const transAmt = this.mxTransAmt, tfC = this.mxTransFastCoeff, tsC = this.mxTransSlowCoeff;
      const scAmt = this.mxSoftClipAmt, scThresh = ceiling * this.mxSoftKnee;
      const scSpan = Math.max(1e-4, ceiling - scThresh);
      const tp = this.mxTruePeak, linkMix = this.mxLinkMix;
      const atkC = this.mxAtkCoeff, relC = this.mxRelCoeff;
      let d0 = 0, d1 = 0, a0 = 0, a1 = 0;

      for (let i = 0; i < n; i++) {
        for (let c = 0; c < numCh; c++) {
          let s = input[c][i] * drive;
          const a = s < 0 ? -s : s;
          this.mxRmsEnv[c] = this.mxRmsEnv[c] * slowEnvC + a * (1 - slowEnvC);
          if (upMax > 1.001 && this.mxRmsEnv[c] > 1e-4 && this.mxRmsEnv[c] < 0.25) {
            const lift = 1 - this.mxRmsEnv[c] / 0.25;
            s *= 1 + (upMax - 1) * lift * lift;
          }
          if (transAmt > 0.001) {
            const aa = s < 0 ? -s : s;
            this.mxTFast[c] = this.mxTFast[c] * tfC + aa * (1 - tfC);
            this.mxTSlow[c] = this.mxTSlow[c] * tsC + aa * (1 - tsC);
            const crest = Math.max(0, this.mxTFast[c] - this.mxTSlow[c]);
            s *= 1 + Math.min(0.8, crest * 4.5 * transAmt);
          }
          if (scAmt > 0.001) {
            const aa = s < 0 ? -s : s;
            if (aa > scThresh) {
              const shaped = scThresh + scSpan * Math.tanh((aa - scThresh) / scSpan);
              const clipped = s < 0 ? -shaped : shaped;
              s = s * (1 - scAmt) + clipped * scAmt;
            }
          }
          const absS = s < 0 ? -s : s;
          const interpPeak = tp ? Math.max(absS, Math.abs(0.5 * (s + this.mxPrev[c])) * 1.06) : absS;
          this.mxPrev[c] = s;
          if (c === 0) { d0 = s; a0 = interpPeak; } else { d1 = s; a1 = interpPeak; }
        }
        const linked = numCh === 2 ? (a0 > a1 ? a0 : a1) : a0;
        for (let c = 0; c < numCh; c++) {
          const ac = c === 0 ? a0 : a1;
          const dc = c === 0 ? d0 : d1;
          const det = ac * (1 - linkMix) + linked * linkMix;
          const targetG = det > ceiling ? ceiling / det : 1;
          const coeff = targetG < this.mxEnvGain[c] ? atkC : relC;
          this.mxEnvGain[c] = targetG + (this.mxEnvGain[c] - targetG) * coeff;
          let y = dc * this.mxEnvGain[c];
          if (y > ceiling) y = ceiling;
          else if (y < -ceiling) y = -ceiling;
          output[c][i] = y;
          if (this.mxEnvGain[c] < this.mxMinGain) this.mxMinGain = this.mxEnvGain[c];
        }
        if (numCh === 1 && outCh > 1) output[1][i] = output[0][i];
      }
    } else if (this.kind === 'bass-control') {
      const b0 = this.bcB0, b1 = this.bcB1, b2 = this.bcB2, a1 = this.bcA1, a2 = this.bcA2;
      const bal = this.bcBalanceLin, punchAmt = this.bcPunchAmt;
      const fastC = this.bcFastCoeff, slowC = this.bcSlowCoeff, susC = this.bcSusCoeff;
      const susEn = this.bcSustainEnabled, susAmt = this.bcSusAmt, susTh = this.bcSusThresh, susDirty = this.bcSusDirty;
      const pkEn = this.bcPeakEnabled, pkTh = this.bcPeakThresh, pkDirty = this.bcPeakDirty;
      const solo = this.bcSoloBass;

      for (let i = 0; i < n; i++) {
        for (let c = 0; c < numCh; c++) {
          const x0 = input[c][i];
          const low0 = b0 * x0 + b1 * this.bcX1[c] + b2 * this.bcX2[c] - a1 * this.bcY1[c] - a2 * this.bcY2[c];
          this.bcX2[c] = this.bcX1[c]; this.bcX1[c] = x0;
          this.bcY2[c] = this.bcY1[c]; this.bcY1[c] = low0;
          const high = x0 - low0;
          let low = low0 * bal;
          const al = low < 0 ? -low : low;
          this.bcFEnv[c] = this.bcFEnv[c] * fastC + al * (1 - fastC);
          this.bcSEnv[c] = this.bcSEnv[c] * slowC + al * (1 - slowC);
          if (Math.abs(punchAmt) > 0.005) {
            const trans = Math.max(0, this.bcFEnv[c] - this.bcSEnv[c]);
            const pGain = Math.max(0.45, Math.min(2.2, 1 + punchAmt * trans * 5.2));
            low *= pGain;
          }
          const al2 = low < 0 ? -low : low;
          this.bcSusEnv[c] = this.bcSusEnv[c] * susC + al2 * (1 - susC);
          if (susEn && susAmt > 0.005 && this.bcSusEnv[c] > 1e-4 && this.bcSusEnv[c] < susTh) {
            const ratio = 1 - this.bcSusEnv[c] / susTh;
            low *= 1 + susAmt * ratio * 0.85;
            if (susDirty > 0.05) {
              const sat = Math.tanh(low * (1 + susDirty * 2.0)) / (1 + susDirty * 0.45);
              low = low * (1 - susDirty * 0.45) + sat * (susDirty * 0.45);
            }
          }
          const al3 = low < 0 ? -low : low;
          if (pkEn && al3 > pkTh) {
            const soft = pkTh + (al3 - pkTh) * 0.35;
            const cleanCap = low < 0 ? -soft : soft;
            const dirtyCap = pkTh * Math.tanh(low / pkTh);
            low = cleanCap * (1 - pkDirty) + dirtyCap * pkDirty;
          }
          output[c][i] = solo ? low : high + low;
        }
        if (numCh === 1 && outCh > 1) output[1][i] = output[0][i];
      }
    } else {
      const amount = this.ulAmountPct / 100;
      const threshDb = this.ulThresholdDb;
      const threshLin = this.dbToLin(threshDb);
      const inGain = this.dbToLin(this.ulInputGainDb);
      const outGain = this.dbToLin(this.ulOutputGainDb);
      const fastC = this.ulFastCoeff, slowC = this.ulSlowCoeff, relC = this.ulRelCoeff;

      for (let i = 0; i < n; i++) {
        let peakIn = 0;
        for (let c = 0; c < numCh; c++) {
          const a = Math.abs(input[c][i] * inGain);
          if (a > peakIn) peakIn = a;
        }
        this.ulFastEnv = this.ulFastEnv * fastC + peakIn * (1 - fastC);
        this.ulSlowEnv = this.ulSlowEnv * slowC + peakIn * (1 - slowC);

        let targetBoost = 1;
        if (amount > 0.001 && peakIn > threshLin) {
          const overDb = Math.max(0, this.linToDb(peakIn) - threshDb);
          const crestDb = Math.max(0, this.linToDb(this.ulFastEnv + 1e-5) - this.linToDb(this.ulSlowEnv + 1e-5)) * 0.45;
          const expandDb = Math.max(0, Math.min(9.0, (overDb * 0.85 + crestDb) * amount));
          targetBoost = this.dbToLin(expandDb);
        }
        if (targetBoost > this.ulSmoothBoost) {
          this.ulSmoothBoost = targetBoost;
        } else {
          this.ulSmoothBoost = targetBoost + (this.ulSmoothBoost - targetBoost) * relC;
        }
        const bDb = this.linToDb(this.ulSmoothBoost);
        if (bDb > this.ulMaxBoostDb) this.ulMaxBoostDb = bDb;

        const g = inGain * this.ulSmoothBoost * outGain;
        for (let c = 0; c < numCh; c++) output[c][i] = input[c][i] * g;
        if (numCh === 1 && outCh > 1) output[1][i] = output[0][i];
      }
    }

    this.telCounter += n;
    if (this.telCounter >= this.telInterval) {
      this.telCounter = 0;
      if (this.kind === 'maximizer') {
        this.port.postMessage({ kind: 'maximizer', maxGrDb: this.mxMinGain < 0.9999 ? this.linToDb(this.mxMinGain) : 0 });
        this.mxMinGain = 1;
      } else if (this.kind === 'unlimiter') {
        this.port.postMessage({ kind: 'unlimiter', maxBoostDb: this.ulMaxBoostDb });
        this.ulMaxBoostDb = 0;
      }
    }
    return true;
  }
}
registerProcessor('${OZONE_WORKLET_NAME}', ZonyxOzoneProcessor);
`;
