export interface KickRefineOptions {
  searchBeforeMs?: number;
  searchAfterMs?: number;
  floorWindowMs?: number;
  thresholdRatio?: number;
  maxShiftMs?: number;
}

export interface KickAttackRefineDetail {
  sample: number;
  shiftMs: number;
  onsetStrength: number;
  refined: boolean;
}

/**
 * Strictly causal 1-pole bandpass (LP(highHz) - LP(lowHz)):
 * Zero pre-ringing before a transient onset.
 */
function causalBandPass(
  src: Float32Array,
  lowHz: number,
  highHz: number,
  sampleRate: number
): Float32Array {
  const n = src.length;
  const out = new Float32Array(n);
  if (n === 0) return out;
  const aHi = 1 - Math.exp((-2 * Math.PI * highHz) / sampleRate);
  const aLo = 1 - Math.exp((-2 * Math.PI * lowHz) / sampleRate);
  let yHi = src[0];
  let yLo = src[0];
  for (let i = 0; i < n; i++) {
    const x = src[i];
    yHi += aHi * (x - yHi);
    yLo += aLo * (x - yLo);
    out[i] = yHi - yLo;
  }
  return out;
}

/**
 * Strictly causal trailing RMS envelope over [i - win + 1 .. i] (zero pre-ringing).
 */
function causalRmsEnvelope(sig: Float32Array, win: number): Float32Array {
  const n = sig.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const v = sig[i];
    prefix[i + 1] = prefix[i] + v * v;
  }
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - win + 1);
    const b = i + 1;
    env[i] = Math.sqrt(Math.max(0, (prefix[b] - prefix[a]) / (b - a)));
  }
  return env;
}

/**
 * Robust lower-percentile pre-attack floor estimator (25th percentile) over [lo..hi).
 * Resistant to lingering sub tails, pads, or isolated spikes right before a kick.
 */
function lowerPercentileFloor(env: Float32Array, lo: number, hi: number, p = 0.25): number {
  const count = hi - lo;
  if (count <= 0) return 0;
  const step = Math.max(1, Math.floor(count / 48));
  const samples: number[] = [];
  for (let i = lo; i < hi; i += step) {
    samples.push(env[i]);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.max(0, Math.min(samples.length - 1, Math.floor(samples.length * p)))] ?? 0;
}

/**
 * Adaptive sample-accurate kick attack-start refiner (single candidate, ZERO fixed offset):
 * - Computes a crisp strictly causal attack envelope (120..2400 Hz, 0.5 ms trailing RMS)
 *   AND a strictly causal low-body envelope (40..320 Hz, 1.5 ms trailing RMS).
 * - Adaptively weights the two bands according to local attack contrast:
 *   * On punchy/saturated kicks (Frenchcore, Hardcore, Techno, House, Rock, Hip-Hop),
 *     the >120 Hz attack band dominates (85%) so continuous <120 Hz sub tails never drag
 *     the marker late onto the amplitude peak or energy center.
 *   * On soft/low-pass filtered sub kicks with little energy >120 Hz, automatically blends
 *     smoothly toward the 40..320 Hz band.
 * - Locates the steepest positive onset acceleration, walks backward to the true rising foot
 *   (~7% above 25th-percentile pre-attack floor), checks for a leading beater click, and snaps
 *   to a zero-crossing at/just before the rising half-cycle.
 */
export function refineKickAttackSingle(
  channels: Float32Array[],
  sampleRate: number,
  kickSample: number,
  options: KickRefineOptions = {}
): KickAttackRefineDetail {
  const total = channels[0]?.length ?? 0;
  const s = Math.min(Math.max(0, total - 1), Math.max(0, Math.round(kickSample)));
  if (total === 0 || sampleRate <= 0) {
    return { sample: s, shiftMs: 0, onsetStrength: 0, refined: false };
  }

  const ms = (v: number) => Math.max(1, Math.round((sampleRate * v) / 1000));
  const before = ms(options.searchBeforeMs ?? 18);
  const after = ms(options.searchAfterMs ?? 18);
  const floorWin = ms(options.floorWindowMs ?? 18);
  const maxShift = ms(options.maxShiftMs ?? 18);
  const ratio = options.thresholdRatio ?? 0.09;
  const pad = ms(20);
  const nCh = channels.length;

  const rmsWinAtk = Math.max(3, ms(0.85));
  const rmsWinLow = Math.max(4, ms(1.6));
  const rmsWinClick = Math.max(2, ms(0.4));
  const slopeLead = ms(2.5);
  const slopeLag = ms(1.8);
  const clickLookback = ms(3.5);
  const zcBefore = ms(0.75);
  const zcAfter = ms(0.2);

  const lo = Math.max(0, s - before - floorWin - ms(38) - pad);
  const hi = Math.min(total, s + after + pad);
  const len = hi - lo;
  if (len < 32) {
    return { sample: s, shiftMs: 0, onsetStrength: 0, refined: false };
  }

  const mono = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (let c = 0; c < nCh; c++) sum += channels[c][lo + i];
    mono[i] = sum / nCh;
  }

  const atkSig = causalBandPass(mono, 120, Math.min(2400, sampleRate * 0.44), sampleRate);
  const lowSig = causalBandPass(mono, 40, 320, sampleRate);
  const clickSig = causalBandPass(mono, 1200, Math.min(4500, sampleRate * 0.44), sampleRate);

  const atkEnv = causalRmsEnvelope(atkSig, rmsWinAtk);
  const lowEnv = causalRmsEnvelope(lowSig, rmsWinLow);
  const clickEnv = causalRmsEnvelope(clickSig, rmsWinClick);

  const centerIdx = s - lo;
  const searchLo = Math.max(pad + slopeLag, centerIdx - before);
  const searchHi = Math.min(len - slopeLead - 2, centerIdx + after);
  if (searchHi <= searchLo + 4) {
    return { sample: s, shiftMs: 0, onsetStrength: 0, refined: false };
  }

  let maxAtk = 0;
  let maxLow = 0;
  for (let i = searchLo; i < searchHi; i++) {
    if (atkEnv[i] > maxAtk) maxAtk = atkEnv[i];
    if (lowEnv[i] > maxLow) maxLow = lowEnv[i];
  }
  if (maxAtk < 1e-5 && maxLow < 1e-5) {
    return { sample: s, shiftMs: 0, onsetStrength: 0, refined: false };
  }

  // Adaptive band weight: prefer >120 Hz attack band when it has clear transient contrast
  // (immune to <120 Hz continuous sub tails), fall back smoothly to 40..320 Hz for soft filtered kicks.
  const preAtkEst = lowerPercentileFloor(atkEnv, searchLo, searchHi, 0.2);
  const atkContrast = maxAtk > 1e-6 ? (maxAtk - preAtkEst) / maxAtk : 0;
  const atkRatioToLow = maxAtk / (maxLow + 1e-6);
  const wAtk =
    atkContrast >= 0.35 && atkRatioToLow >= 0.14
      ? 0.85
      : atkContrast >= 0.2 && atkRatioToLow >= 0.08
      ? 0.65
      : 0.3;
  const wLow = 1 - wAtk;

  const invAtk = maxAtk > 1e-6 ? 1 / maxAtk : 0;
  const invLow = maxLow > 1e-6 ? 1 / maxLow : 0;
  const combEnv = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    combEnv[i] = atkEnv[i] * invAtk * wAtk + lowEnv[i] * invLow * wLow;
  }

  let bestSlope = 0;
  let bestRiseIdx = -1;
  for (let i = searchLo; i < searchHi; i++) {
    const pre = combEnv[i - slopeLag];
    const post = combEnv[i + slopeLead];
    const dLog = Math.log1p(20 * post) - Math.log1p(20 * pre);
    const dLin = post - pre;
    const distPenalty = 1 - 0.22 * (Math.abs(i - centerIdx) / Math.max(1, before + after));
    const score = (dLog * 0.55 + Math.max(0, dLin) * 1.25) * distPenalty;
    if (score > bestSlope) {
      bestSlope = score;
      bestRiseIdx = i;
    }
  }

  if (bestRiseIdx < 0 || bestSlope < 0.04) {
    return { sample: s, shiftMs: 0, onsetStrength: bestSlope, refined: false };
  }

  // Robust 25th-percentile pre-attack floor strictly before bestRiseIdx
  const floorLo = Math.max(pad, bestRiseIdx - floorWin);
  const floorHi = Math.max(floorLo + 1, bestRiseIdx - ms(2.5));
  const combFloor = lowerPercentileFloor(combEnv, floorLo, floorHi, 0.25);
  const clickFloor = lowerPercentileFloor(clickEnv, floorLo, floorHi, 0.3);

  const postPeakHi = Math.min(len - 1, bestRiseIdx + ms(8));
  let attackPeak = combEnv[bestRiseIdx];
  for (let i = bestRiseIdx; i <= postPeakHi; i++) {
    if (combEnv[i] > attackPeak) attackPeak = combEnv[i];
  }

  // Walk backward up to 14 ms to the true rising onset foot (adaptive ratio),
  // stopping at a local valley so we NEVER walk backward into the previous kick's sub tail.
  const footThresh = combFloor + ratio * Math.max(0, attackPeak - combFloor);
  const valleyArmThresh = combFloor + 0.45 * Math.max(0, attackPeak - combFloor);
  let footIdx = bestRiseIdx;
  const minBackIdx = Math.max(pad, bestRiseIdx - ms(14));
  while (footIdx > minBackIdx && combEnv[footIdx] > footThresh) {
    if (
      combEnv[footIdx] <= valleyArmThresh &&
      footIdx > minBackIdx + 2 &&
      combEnv[footIdx - 1] > combEnv[footIdx] * 1.02 &&
      combEnv[footIdx - 2] > combEnv[footIdx] * 1.04
    ) {
      break;
    }
    footIdx--;
  }

  let onsetIdx = footIdx;

  // Leading-Tok Detector (handles kicks whose 15..28 ms high-frequency tok precedes a louder sub tail,
  // e.g. Frenchcore / Hardcore / Hardstyle / Techno / EDM kicks):
  // Physically distinguishes a leading tok (HIGH >120Hz attack AND LOW <320Hz sub before footIdx)
  // from a previous kick's sub tail (HIGH <320Hz sub before footIdx -> never double-jumps backward!).
  const tokSearchLo = Math.max(pad + slopeLag, footIdx - ms(30));
  const tokSearchHi = Math.max(tokSearchLo + 1, footIdx - ms(4));
  let tokMax = 0;
  let lowBeforeSum = 0;
  let lowBeforeCnt = 0;
  for (let i = tokSearchLo; i < tokSearchHi; i++) {
    if (atkEnv[i] > tokMax) tokMax = atkEnv[i];
    lowBeforeSum += lowEnv[i];
    lowBeforeCnt++;
  }
  const lowBeforeMean = lowBeforeCnt > 0 ? lowBeforeSum / lowBeforeCnt : 0;
  let lowAfterSum = 0;
  let lowAfterCnt = 0;
  const laLo = Math.min(len - 1, footIdx + ms(3));
  const laHi = Math.min(len, footIdx + ms(16));
  for (let i = laLo; i < laHi; i++) {
    lowAfterSum += lowEnv[i];
    lowAfterCnt++;
  }
  const lowAfterMean = lowAfterCnt > 0 ? lowAfterSum / lowAfterCnt : 0;
  const preTokLo = Math.max(pad, footIdx - ms(46));
  const preTokHi = Math.max(preTokLo + 1, footIdx - ms(30));
  const preTokFloor = lowerPercentileFloor(atkEnv, preTokLo, preTokHi, 0.25);

  if (
    tokMax >= maxAtk * 0.45 &&
    tokMax >= preTokFloor * 2.2 &&
    lowBeforeMean < maxLow * 0.55 &&
    lowAfterMean > lowBeforeMean * 1.15
  ) {
    let bestTokSlope = 0;
    let bestTokRise = -1;
    const tRiseLo = Math.max(pad + slopeLag, footIdx - ms(32));
    const tRiseHi = Math.max(tRiseLo + 1, footIdx - ms(8));
    for (let i = tRiseLo; i < tRiseHi; i++) {
      const pre = atkEnv[i - slopeLag];
      const post = atkEnv[i + slopeLead];
      const sl = post - pre;
      if (sl > bestTokSlope) {
        bestTokSlope = sl;
        bestTokRise = i;
      }
    }
    if (bestTokRise >= 0 && bestTokSlope > maxAtk * 0.22) {
      const tfLo = Math.max(pad, bestTokRise - ms(16));
      const tfHi = Math.max(tfLo + 1, bestTokRise - ms(2.5));
      const localTokFloor = lowerPercentileFloor(atkEnv, tfLo, tfHi, 0.25);
      let tokLocalPeak = atkEnv[bestTokRise];
      for (let i = bestTokRise; i < Math.min(len - 1, bestTokRise + ms(8)); i++) {
        if (atkEnv[i] > tokLocalPeak) tokLocalPeak = atkEnv[i];
      }
      if (tokLocalPeak >= localTokFloor * 2.0) {
        const tokFootThresh = localTokFloor + 0.09 * Math.max(0, tokLocalPeak - localTokFloor);
        let tf = bestTokRise;
        const tfMin = Math.max(pad, bestTokRise - ms(10));
        while (tf > tfMin && atkEnv[tf] > tokFootThresh) {
          tf--;
        }
        if (tf < onsetIdx && onsetIdx - tf <= ms(32) && tf >= centerIdx - ms(22)) {
          onsetIdx = tf;
        }
      }
    }
  }

  // Also check if a crisp causal beater click precedes onsetIdx ([-3.5ms, +2.0ms])
  const cLo = Math.max(pad, onsetIdx - clickLookback);
  const cHi = Math.min(len - 2, onsetIdx + ms(2.0));
  let clickPeak = 0;
  let clickPeakIdx = -1;
  for (let i = cLo; i <= cHi; i++) {
    if (clickEnv[i] > clickPeak) {
      clickPeak = clickEnv[i];
      clickPeakIdx = i;
    }
  }
  if (clickPeakIdx >= 0 && clickPeak > Math.max(clickFloor * 2.8, maxAtk * 0.16)) {
    const clickFootThresh = clickFloor + 0.1 * (clickPeak - clickFloor);
    let cf = clickPeakIdx;
    const cfMin = Math.max(pad, clickPeakIdx - ms(3.0));
    while (cf > cfMin && clickEnv[cf] > clickFootThresh) {
      cf--;
    }
    if (cf < onsetIdx && onsetIdx - cf <= ms(3.0)) {
      onsetIdx = cf;
    }
  }

  // Snap to zero-crossing biased at/slightly before the rising onset foot (never late onto the peak)
  const zLo = Math.max(1, onsetIdx - zcBefore);
  const zHi = Math.min(len - 2, onsetIdx + zcAfter);
  let bestZc = onsetIdx;
  let bestZcCost = Infinity;
  for (let i = zLo; i <= zHi; i++) {
    const a = mono[i - 1];
    const b = mono[i];
    if ((a <= 0 && b > 0) || (a >= 0 && b < 0)) {
      const cost = i <= onsetIdx ? onsetIdx - i : (i - onsetIdx) * 1.8;
      if (cost < bestZcCost) {
        bestZcCost = cost;
        bestZc = i;
      }
    }
  }

  let sample = lo + bestZc;
  sample = Math.min(s + maxShift, Math.max(s - maxShift, sample));
  sample = Math.min(total - 1, Math.max(0, sample));
  const shiftMs = ((sample - s) / sampleRate) * 1000;

  return { sample, shiftMs, onsetStrength: bestSlope, refined: true };
}

/**
 * Batch wrapper preserving exact backward compatibility with existing callers & tests.
 */
export function refineKickAttacks(
  channels: Float32Array[],
  sampleRate: number,
  kickSamples: number[],
  options: KickRefineOptions = {}
): number[] {
  const total = channels[0]?.length ?? 0;
  if (total === 0 || sampleRate <= 0 || kickSamples.length === 0) return kickSamples.slice();

  const refined: number[] = [];
  for (const kick of kickSamples) {
    refined.push(refineKickAttackSingle(channels, sampleRate, kick, options).sample);
  }

  for (let k = 1; k < refined.length; k++) {
    if (refined[k] <= refined[k - 1]) refined[k] = refined[k - 1] + 1;
  }
  return refined;
}
