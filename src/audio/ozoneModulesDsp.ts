/**
 * Studio-grade mastering DSP processors for Z-Mastering Phase 2:
 * - Z-Maximizer (IRC lookahead limiter, True Peak, Upward Compress, Soft Clip, Transient Emphasis, Stereo Independence)
 * - Z-Bass Control (Crossover, Balance, Bass Punch, Sustain Power, Peak Control + low-end waveform trace)
 * - Z-Unlimiter (Dynamic transient/peak restoration above threshold + expansion trace)
 */

export type MaximizerIrcMode = 'IRC-Transparent' | 'IRC-Crisp' | 'IRC-Balanced' | 'IRC-Pumping';
export type SoftClipMode = 'L' | 'M' | 'H';

export interface MaximizerParams {
  mode: MaximizerIrcMode;
  gainDb: number; // 0 .. +18 dB
  ceilingDb: number; // -6 .. 0 dB
  truePeak: boolean;
  character: number; // 0 (Fast) .. 10 (Transparent)
  upwardCompressDb: number; // 0 .. +8 dB
  softClipPct: number; // 0 .. 100 %
  softClipMode: SoftClipMode;
  transientEmphasisPct: number; // 0 .. 100 %
  stereoLinkTransient: number; // 0 .. 100 %
  stereoLinkSustain: number; // 0 .. 100 %
}

export const DEFAULT_MAXIMIZER_PARAMS: MaximizerParams = {
  mode: 'IRC-Transparent',
  gainDb: 0.0,
  ceilingDb: 0.0,
  truePeak: false,
  character: 5.0,
  upwardCompressDb: 0.0,
  softClipPct: 0,
  softClipMode: 'M',
  transientEmphasisPct: 0,
  stereoLinkTransient: 50,
  stereoLinkSustain: 50,
};

export interface MaximizerResult {
  channels: Float32Array[];
  grTrace: Float32Array; // 0 .. 1 normalized gain reduction points for canvas
  waveTrace: Float32Array; // 0 .. 1 output peak envelope for canvas
  maxGrDb: number; // negative dB (e.g. -2.4)
}

export interface BassControlParams {
  cutoffHz: number; // 50 .. 250 Hz
  soloBass: boolean;
  zoomPct: number; // 100 .. 400 %
  balanceDb: number; // -6 .. +6 dB (Light <-> Heavy)
  punchDb: number; // -6 .. +6 dB
  sustainEnabled: boolean;
  sustainThresholdDb: number; // -36 .. -4 dB
  sustainPct: number; // 0 .. 100 %
  sustainTone: number; // 0 (Dirty) .. 100 (Clean)
  peakEnabled: boolean;
  peakThresholdDb: number; // -24 .. 0 dB
  peakTone: number; // 0 (Dirty) .. 100 (Clean)
}

export const DEFAULT_BASS_CONTROL_PARAMS: BassControlParams = {
  cutoffHz: 120,
  soloBass: false,
  zoomPct: 200,
  balanceDb: 0.0,
  punchDb: 0.0,
  sustainEnabled: false,
  sustainThresholdDb: -18.0,
  sustainPct: 0,
  sustainTone: 65,
  peakEnabled: false,
  peakThresholdDb: 0.0,
  peakTone: 35,
};

export interface BassControlResult {
  channels: Float32Array[];
  bassWave: Float32Array; // signed -1..+1 downsampled bass waveform for canvas
  sustainGainDb: number;
  peakGainDb: number;
}

export interface UnlimiterParams {
  amountPct: number; // 0 .. 100 %
  thresholdDb: number; // -24 .. 0 dB
  inputGainDb: number; // -12 .. +12 dB
  outputGainDb: number; // -12 .. +6 dB
}

export const DEFAULT_UNLIMITER_PARAMS: UnlimiterParams = {
  amountPct: 0,
  thresholdDb: 0.0,
  inputGainDb: 0.0,
  outputGainDb: 0.0,
};

export interface UnlimiterResult {
  channels: Float32Array[];
  boostTrace: Float32Array; // dB boost trace (0 .. +9 dB)
  waveTrace: Float32Array; // 0 .. 1 input peak envelope for lower waveform
  maxBoostDb: number;
}

const dbToLin = (db: number) => 10 ** (db / 20);
const linToDb = (lin: number) => (lin > 1e-6 ? 20 * Math.log10(lin) : -120);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Z-MAXIMIZER: Studio mastering limiter with IRC release shaping, Upward Compression,
 * Soft Clipping (L/M/H), Transient Emphasis, Stereo Independence, and True Peak ceiling.
 */
export function processMaximizer(
  channels: Float32Array[],
  sampleRate: number,
  params: MaximizerParams
): MaximizerResult {
  const traceBins = 220;
  const grTrace = new Float32Array(traceBins);
  const waveTrace = new Float32Array(traceBins);
  if (!channels.length || !channels[0]?.length) {
    return { channels, grTrace, waveTrace, maxGrDb: 0 };
  }

  const numCh = Math.min(2, channels.length);
  const len = channels[0].length;
  const out = Array.from({ length: numCh }, () => new Float32Array(len));

  const drive = dbToLin(clamp(params.gainDb, 0, 18));
  const rawCeiling = dbToLin(clamp(params.ceilingDb, -6, 0));
  const ceiling = params.truePeak ? rawCeiling * 0.982 : rawCeiling;

  // IRC mode timing constants
  const modeReleaseBase =
    params.mode === 'IRC-Crisp'
      ? 0.045
      : params.mode === 'IRC-Pumping'
        ? 0.025
        : params.mode === 'IRC-Balanced'
          ? 0.085
          : 0.14;
  const charScale = 0.45 + (clamp(params.character, 0, 10) / 10) * 1.45;
  const releaseSec = modeReleaseBase * charScale;
  const releaseCoeff = Math.exp(-1 / (Math.max(0.008, releaseSec) * sampleRate));
  const fastAtkCoeff = Math.exp(-1 / (0.0008 * sampleRate));
  const slowEnvCoeff = Math.exp(-1 / (0.035 * sampleRate));
  const transFastCoeff = Math.exp(-1 / (0.0025 * sampleRate));
  const transSlowCoeff = Math.exp(-1 / (0.045 * sampleRate));

  const upwardLinMax = dbToLin(clamp(params.upwardCompressDb, 0, 8));
  const softClipAmt = clamp(params.softClipPct, 0, 100) / 100;
  const softKnee =
    params.softClipMode === 'H' ? 0.52 : params.softClipMode === 'M' ? 0.72 : 0.86;
  const transAmt = (clamp(params.transientEmphasisPct, 0, 100) / 100) * 0.75;
  const linkMix =
    0.5 * (clamp(params.stereoLinkTransient, 0, 100) / 100) +
    0.5 * (clamp(params.stereoLinkSustain, 0, 100) / 100);

  const envGain = [1, 1];
  const rmsEnv = [0, 0];
  const tFast = [0, 0];
  const tSlow = [0, 0];
  const prevSample = [0, 0];
  let minGain = 1;

  const binStep = Math.max(1, Math.floor(len / traceBins));

  for (let i = 0; i < len; i++) {
    const driven: [number, number] = [0, 0];
    const absCh: [number, number] = [0, 0];

    for (let c = 0; c < numCh; c++) {
      let s = (channels[c]?.[i] ?? channels[0][i]) * drive;

      // 1) Upward compression (gently lifts quiet material below -18 dBFS)
      const a = Math.abs(s);
      rmsEnv[c] = rmsEnv[c] * slowEnvCoeff + a * (1 - slowEnvCoeff);
      if (upwardLinMax > 1.001 && rmsEnv[c] > 1e-4 && rmsEnv[c] < 0.25) {
        const liftFactor = 1 - rmsEnv[c] / 0.25;
        const boost = 1 + (upwardLinMax - 1) * liftFactor * liftFactor;
        s *= boost;
      }

      // 2) Transient emphasis (pre-limiter punch preservation)
      if (transAmt > 0.001) {
        const aa = Math.abs(s);
        tFast[c] = tFast[c] * transFastCoeff + aa * (1 - transFastCoeff);
        tSlow[c] = tSlow[c] * transSlowCoeff + aa * (1 - transSlowCoeff);
        const crest = Math.max(0, tFast[c] - tSlow[c]);
        s *= 1 + Math.min(0.8, crest * 4.5 * transAmt);
      }

      // 3) Soft clip saturation before brickwall limiting
      if (softClipAmt > 0.001) {
        const scThreshold = ceiling * softKnee;
        const aa = Math.abs(s);
        if (aa > scThreshold) {
          const excess = aa - scThreshold;
          const span = Math.max(1e-4, ceiling - scThreshold);
          const shaped = scThreshold + span * Math.tanh(excess / span);
          const clipped = s < 0 ? -shaped : shaped;
          s = s * (1 - softClipAmt) + clipped * softClipAmt;
        }
      }

      driven[c] = s;
      // Estimate inter-sample peak when True Peak is enabled
      const interpPeak = params.truePeak
        ? Math.max(Math.abs(s), Math.abs(0.5 * (s + prevSample[c])) * 1.06)
        : Math.abs(s);
      prevSample[c] = s;
      absCh[c] = interpPeak;
    }

    const linkedPeak = numCh === 2 ? Math.max(absCh[0], absCh[1]) : absCh[0];
    let stepGr = 1;

    for (let c = 0; c < numCh; c++) {
      const det = absCh[c] * (1 - linkMix) + linkedPeak * linkMix;
      const targetGain = det > ceiling ? ceiling / det : 1;
      if (targetGain < envGain[c]) {
        envGain[c] = targetGain + (envGain[c] - targetGain) * fastAtkCoeff;
      } else {
        envGain[c] = targetGain + (envGain[c] - targetGain) * releaseCoeff;
      }
      let y = driven[c] * envGain[c];
      // Brickwall safety clamp strictly at ceiling
      if (y > ceiling) y = ceiling;
      else if (y < -ceiling) y = -ceiling;
      out[c][i] = y;
      if (envGain[c] < stepGr) stepGr = envGain[c];
    }

    if (stepGr < minGain) minGain = stepGr;
    const bin = Math.min(traceBins - 1, Math.floor(i / binStep));
    const grNorm = clamp(1 - stepGr, 0, 1);
    if (grNorm > grTrace[bin]) grTrace[bin] = grNorm;
    const outAmp = numCh === 2 ? Math.max(Math.abs(out[0][i]), Math.abs(out[1][i])) : Math.abs(out[0][i]);
    if (outAmp > waveTrace[bin]) waveTrace[bin] = Math.min(1, outAmp);
  }

  return {
    channels: out,
    grTrace,
    waveTrace,
    maxGrDb: minGain < 0.9999 ? linToDb(minGain) : 0,
  };
}

/**
 * Z-BASS CONTROL: Phase-coherent low-end crossover with Balance (Light/Heavy),
 * Bass Punch transient shaper, Sustain Power, and Peak Control.
 */
export function processBassControl(
  channels: Float32Array[],
  sampleRate: number,
  params: BassControlParams
): BassControlResult {
  const waveBins = 260;
  const bassWave = new Float32Array(waveBins);
  if (!channels.length || !channels[0]?.length) {
    return { channels, bassWave, sustainGainDb: 0, peakGainDb: 0 };
  }

  const numCh = Math.min(2, channels.length);
  const len = channels[0].length;
  const out = Array.from({ length: numCh }, () => new Float32Array(len));

  // 2nd-order Butterworth lowpass crossover (high = input - low -> phase-summed unity)
  const fc = clamp(params.cutoffHz, 50, Math.min(250, sampleRate * 0.4));
  const k = Math.tan((Math.PI * fc) / sampleRate);
  const norm = 1 / (1 + Math.SQRT2 * k + k * k);
  const b0 = k * k * norm;
  const b1 = 2 * b0;
  const b2 = b0;
  const a1 = 2 * (k * k - 1) * norm;
  const a2 = (1 - Math.SQRT2 * k + k * k) * norm;

  const balanceLin = dbToLin(clamp(params.balanceDb, -6, 6));
  const punchAmt = clamp(params.punchDb, -6, 6) / 6;
  const susThresh = dbToLin(clamp(params.sustainThresholdDb, -36, -4));
  const susAmt = (clamp(params.sustainPct, 0, 100) / 100) * 1.4;
  const susDirty = 1 - clamp(params.sustainTone, 0, 100) / 100;
  const peakThresh = dbToLin(clamp(params.peakThresholdDb, -24, 0));
  const peakDirty = 1 - clamp(params.peakTone, 0, 100) / 100;

  const fastCoeff = Math.exp(-1 / (0.004 * sampleRate));
  const slowCoeff = Math.exp(-1 / (0.075 * sampleRate));
  const susEnvCoeff = Math.exp(-1 / (0.06 * sampleRate));

  const x1 = [0, 0], x2 = [0, 0], y1 = [0, 0], y2 = [0, 0];
  const fEnv = [0, 0], sEnv = [0, 0], susEnv = [0, 0];

  let susGainAcc = 0;
  let peakGainAcc = 0;
  let susCount = 0;
  let peakCount = 0;
  const binStep = Math.max(1, Math.floor(len / waveBins));

  for (let i = 0; i < len; i++) {
    let monoLow = 0;
    for (let c = 0; c < numCh; c++) {
      const x0 = channels[c]?.[i] ?? channels[0][i];
      const low0 = b0 * x0 + b1 * x1[c] + b2 * x2[c] - a1 * y1[c] - a2 * y2[c];
      x2[c] = x1[c];
      x1[c] = x0;
      y2[c] = y1[c];
      y1[c] = low0;
      const high = x0 - low0;

      let low = low0 * balanceLin;
      const al = Math.abs(low);

      // Bass Punch (attack transient boost/cut on low band)
      fEnv[c] = fEnv[c] * fastCoeff + al * (1 - fastCoeff);
      sEnv[c] = sEnv[c] * slowCoeff + al * (1 - slowCoeff);
      if (Math.abs(punchAmt) > 0.005) {
        const trans = Math.max(0, fEnv[c] - sEnv[c]);
        const pGain = clamp(1 + punchAmt * trans * 5.2, 0.45, 2.2);
        low *= pGain;
      }

      // Sustain Power (upward lift for bass below sustain threshold + optional harmonic warmth)
      susEnv[c] = susEnv[c] * susEnvCoeff + Math.abs(low) * (1 - susEnvCoeff);
      if (params.sustainEnabled && susAmt > 0.005 && susEnv[c] > 1e-4 && susEnv[c] < susThresh) {
        const ratio = 1 - susEnv[c] / susThresh;
        const g = 1 + susAmt * ratio * 0.85;
        low *= g;
        if (susDirty > 0.05) {
          const sat = Math.tanh(low * (1 + susDirty * 2.0)) / (1 + susDirty * 0.45);
          low = low * (1 - susDirty * 0.45) + sat * (susDirty * 0.45);
        }
        susGainAcc += linToDb(g);
        susCount++;
      }

      // Peak Control (tames excessive bass peaks cleanly or with warm saturation)
      if (params.peakEnabled && Math.abs(low) > peakThresh) {
        const over = Math.abs(low) - peakThresh;
        const soft = peakThresh + over * 0.35;
        const cleanCapped = low < 0 ? -soft : soft;
        const dirtyCapped = peakThresh * Math.tanh(low / peakThresh);
        const nextLow = cleanCapped * (1 - peakDirty) + dirtyCapped * peakDirty;
        peakGainAcc += linToDb(Math.max(1e-4, Math.abs(nextLow)) / Math.max(1e-4, Math.abs(low)));
        peakCount++;
        low = nextLow;
      }

      monoLow += low / numCh;
      out[c][i] = params.soloBass ? low : high + low;
    }

    const bin = Math.min(waveBins - 1, Math.floor(i / binStep));
    if (Math.abs(monoLow) > Math.abs(bassWave[bin])) {
      bassWave[bin] = clamp(monoLow, -1, 1);
    }
  }

  return {
    channels: out,
    bassWave,
    sustainGainDb: susCount > 0 ? clamp(susGainAcc / susCount, 0, 6) : 0,
    peakGainDb: peakCount > 0 ? clamp(peakGainAcc / peakCount, -12, 0) : 0,
  };
}

/**
 * Z-UNLIMITER: Restores transient punch and dynamic range to heavily limited / squashed mixes.
 * Detects peaks pressing against `thresholdDb` and applies smooth upward dynamic expansion.
 */
export function processUnlimiter(
  channels: Float32Array[],
  sampleRate: number,
  params: UnlimiterParams
): UnlimiterResult {
  const traceBins = 220;
  const boostTrace = new Float32Array(traceBins);
  const waveTrace = new Float32Array(traceBins);
  if (!channels.length || !channels[0]?.length) {
    return { channels, boostTrace, waveTrace, maxBoostDb: 0 };
  }

  const numCh = Math.min(2, channels.length);
  const len = channels[0].length;
  const out = Array.from({ length: numCh }, () => new Float32Array(len));

  const amount = clamp(params.amountPct, 0, 100) / 100;
  const threshLin = dbToLin(clamp(params.thresholdDb, -24, 0));
  const inGain = dbToLin(clamp(params.inputGainDb, -12, 12));
  const outGain = dbToLin(clamp(params.outputGainDb, -12, 6));

  const fastCoeff = Math.exp(-1 / (0.002 * sampleRate));
  const slowCoeff = Math.exp(-1 / (0.055 * sampleRate));
  const releaseCoeff = Math.exp(-1 / (0.032 * sampleRate));

  let fastEnv = 0;
  let slowEnv = 0;
  let smoothBoost = 1;
  let maxBoostDb = 0;
  const binStep = Math.max(1, Math.floor(len / traceBins));

  for (let i = 0; i < len; i++) {
    let peakIn = 0;
    for (let c = 0; c < numCh; c++) {
      const s = (channels[c]?.[i] ?? channels[0][i]) * inGain;
      const a = Math.abs(s);
      if (a > peakIn) peakIn = a;
    }

    fastEnv = fastEnv * fastCoeff + peakIn * (1 - fastCoeff);
    slowEnv = slowEnv * slowCoeff + peakIn * (1 - slowCoeff);

    let targetBoost = 1;
    if (amount > 0.001 && peakIn > threshLin) {
      const overDb = Math.max(0, linToDb(peakIn) - params.thresholdDb);
      // Expand peaks above threshold + reinforce transient crest
      const crestBoostDb = Math.max(0, linToDb(fastEnv + 1e-5) - linToDb(slowEnv + 1e-5)) * 0.45;
      const expandDb = clamp((overDb * 0.85 + crestBoostDb) * amount, 0, 9.0);
      targetBoost = dbToLin(expandDb);
    }

    if (targetBoost > smoothBoost) {
      smoothBoost = targetBoost;
    } else {
      smoothBoost = targetBoost + (smoothBoost - targetBoost) * releaseCoeff;
    }

    const boostDb = linToDb(smoothBoost);
    if (boostDb > maxBoostDb) maxBoostDb = boostDb;

    for (let c = 0; c < numCh; c++) {
      const s = (channels[c]?.[i] ?? channels[0][i]) * inGain;
      out[c][i] = s * smoothBoost * outGain;
    }

    const bin = Math.min(traceBins - 1, Math.floor(i / binStep));
    if (boostDb > boostTrace[bin]) boostTrace[bin] = boostDb;
    if (peakIn > waveTrace[bin]) waveTrace[bin] = Math.min(1, peakIn);
  }

  return {
    channels: out,
    boostTrace,
    waveTrace,
    maxBoostDb,
  };
}
