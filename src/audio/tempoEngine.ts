import type { MusicalSegment, TempoOctaveHypothesis } from './types';
import type { RhythmFeatureTrack } from './rhythmFeatures';
import { refineKickAttackSingle } from './kickAttack';

export interface TempoAnalysisResult {
  dominantBpm: number;
  bpmConfidence: number;
  gridState: 'locked' | 'variable' | 'weak' | 'none';
  hasTempoVariation: boolean;
  tempoDecisionReason: string;
  octaveHypotheses: TempoOctaveHypothesis[];
  globalBeatSamples: number[];
  globalKickSamples: number[];
  trackedBeatSamples: number[];
  segments: MusicalSegment[];
}

function segmentRhythmicWeight(seg: MusicalSegment): number {
  switch (seg.label) {
    case 'drop':
      return 1.0;
    case 'rhythmic':
      return 0.9;
    case 'buildup':
      return seg.onsetDensityPerSec >= 1.2 ? 0.35 : 0.0;
    case 'intro':
    case 'outro':
    case 'bass-only':
    case 'instrumental':
    case 'break':
    case 'silence':
    default:
      return 0.0;
  }
}

function computeSliceAcf(
  onset: Float32Array,
  fStart: number,
  fEnd: number,
  minLag: number,
  maxLag: number
): { acf: Float32Array; energy: number; validMaxLag: number } {
  const len = fEnd - fStart;
  const acf = new Float32Array(maxLag + 1);
  if (len < minLag * 3) return { acf, energy: 0, validMaxLag: 0 };

  let mean = 0;
  for (let i = fStart; i < fEnd; i++) mean += onset[i];
  mean /= len;

  const centered = new Float32Array(len);
  let energy = 0;
  for (let i = 0; i < len; i++) {
    const v = Math.max(0, onset[fStart + i] - mean * 0.45);
    centered[i] = v;
    energy += v * v;
  }
  if (energy < 1e-6) return { acf, energy: 0, validMaxLag: 0 };

  const validMaxLag = Math.min(maxLag, Math.floor(len * 0.48));
  for (let lag = minLag; lag <= validMaxLag; lag++) {
    let sum = 0;
    const lim = len - lag;
    for (let i = 0; i < lim; i++) {
      sum += centered[i] * centered[i + lag];
    }
    acf[lag] = sum / (energy * (lim / len) + 1e-9);
  }
  return { acf, energy, validMaxLag };
}

/**
 * Unbiased harmonic comb score: averages ONLY available multiples (lag, 2*lag, 3*lag)
 * normalized by their true weight sum (never penalizes slower tempos when 2*lag/3*lag > maxLag).
 */
function unbiasedComb(acf: Float32Array, lag: number, maxLag: number): number {
  let num = acf[lag] * 0.55;
  let den = 0.55;
  if (lag * 2 <= maxLag) {
    num += acf[lag * 2] * 0.30;
    den += 0.30;
  }
  if (lag * 3 <= maxLag) {
    num += acf[lag * 3] * 0.15;
    den += 0.15;
  }
  return num / den;
}

/**
 * Evaluates a candidate BPM hypothesis on the weighted rhythmic frames:
 * - phaseFrames: optimal phase in [0..period)
 * - oddEvenRatio: symmetry between odd & even beats (detects DOUBLE-TEMPO when low)
 * - midpointRatio: kick energy at half-beat midpoints vs on-beats (detects HALF-TEMPO when high!)
 * - phaseStability: sharpness of beat alignment above random phase average
 */
function evaluateHypothesisOnSignal(
  onsetLow: Float32Array,
  onsetFull: Float32Array,
  frameMask: Float32Array,
  frameRate: number,
  bpm: number
): {
  phaseFrames: number;
  oddEvenRatio: number;
  midpointRatio: number;
  thirdPointRatio: number;
  phaseStability: number;
  meanBeatStrength: number;
} {
  const period = (60 * frameRate) / bpm;
  const n = onsetLow.length;
  const steps = Math.max(12, Math.min(72, Math.round(period)));

  const localPeak = (arr: Float32Array, f: number) =>
    Math.max(arr[Math.max(0, f - 1)], arr[f], arr[Math.min(n - 1, f + 1)]);

  let bestPhase = 0;
  let bestScore = -1;
  let minPhaseLow = Infinity;
  let minPhaseFull = Infinity;
  let sumAllPhases = 0;

  for (let pIdx = 0; pIdx < steps; pIdx++) {
    const ph = (pIdx / steps) * period;
    let sum = 0;
    let sumLow = 0;
    let sumFull = 0;
    let count = 0;
    for (let pos = ph; pos < n - 1; pos += period) {
      const f = Math.round(pos);
      const w = frameMask[f];
      if (w <= 0) continue;
      const vLow = localPeak(onsetLow, f);
      const vFull = localPeak(onsetFull, f);
      sumLow += vLow * w;
      sumFull += vFull * w;
      sum += (vLow * 0.78 + vFull * 0.22) * w;
      count += w;
    }
    const avg = count > 0 ? sum / count : 0;
    const avgL = count > 0 ? sumLow / count : 0;
    const avgF = count > 0 ? sumFull / count : 0;
    if (avgL < minPhaseLow) minPhaseLow = avgL;
    if (avgF < minPhaseFull) minPhaseFull = avgF;
    sumAllPhases += avg;
    if (avg > bestScore) {
      bestScore = avg;
      bestPhase = ph;
    }
  }
  if (!Number.isFinite(minPhaseLow)) minPhaseLow = 0;
  if (!Number.isFinite(minPhaseFull)) minPhaseFull = 0;

  const meanAllPhases = sumAllPhases / steps;
  const phaseStability =
    meanAllPhases > 1e-6 ? Math.max(0, Math.min(1, (bestScore / meanAllPhases - 1.0) / 1.4)) : 0;

  let evenLow = 0, oddLow = 0, evenFull = 0, oddFull = 0, evenW = 0, oddW = 0;
  let onBeatLow = 0, midBeatLow = 0, thirdBeatLow = 0, onBeatW = 0, midBeatW = 0, thirdBeatW = 0;
  let beatIdx = 0;

  for (let pos = bestPhase; pos < n - 1; pos += period, beatIdx++) {
    const f = Math.round(pos);
    const w = frameMask[f];
    if (w > 0) {
      const vLow = localPeak(onsetLow, f);
      const vFull = localPeak(onsetFull, f);
      onBeatLow += vLow * w;
      onBeatW += w;
      if (beatIdx % 2 === 0) {
        evenLow += vLow * w;
        evenFull += vFull * w;
        evenW += w;
      } else {
        oddLow += vLow * w;
        oddFull += vFull * w;
        oddW += w;
      }
    }

    const midF = Math.round(pos + period * 0.5);
    if (midF < n - 1 && frameMask[midF] > 0) {
      const wm = frameMask[midF];
      midBeatLow += localPeak(onsetLow, midF) * wm;
      midBeatW += wm;
    }

    const t1F = Math.round(pos + period / 3);
    const t2F = Math.round(pos + (period * 2) / 3);
    if (t1F < n - 1 && t2F < n - 1 && frameMask[t1F] > 0 && frameMask[t2F] > 0) {
      const wt = Math.min(frameMask[t1F], frameMask[t2F]);
      thirdBeatLow += Math.min(localPeak(onsetLow, t1F), localPeak(onsetLow, t2F)) * wt;
      thirdBeatW += wt;
    }
  }

  // Subtract minimum-phase baseline floor so flat/off-tempo hypotheses cannot fake 98% symmetry!
  const eLow = Math.max(0, (evenW > 0 ? evenLow / evenW : 0) - minPhaseLow * 0.92);
  const oLow = Math.max(0, (oddW > 0 ? oddLow / oddW : 0) - minPhaseLow * 0.92);
  const eFull = Math.max(0, (evenW > 0 ? evenFull / evenW : 0) - minPhaseFull * 0.92);
  const oFull = Math.max(0, (oddW > 0 ? oddFull / oddW : 0) - minPhaseFull * 0.92);
  const avgOnLow = Math.max(0, (onBeatW > 0 ? onBeatLow / onBeatW : 0) - minPhaseLow * 0.92);
  const avgMidLow = Math.max(0, (midBeatW > 0 ? midBeatLow / midBeatW : 0) - minPhaseLow * 0.92);
  const avgThirdLow = Math.max(0, (thirdBeatW > 0 ? thirdBeatLow / thirdBeatW : 0) - minPhaseLow * 0.92);

  const lowSym = Math.max(eLow, oLow) > 1e-6 ? Math.min(eLow, oLow) / Math.max(eLow, oLow) : 0;
  const fullSym = Math.max(eFull, oFull) > 1e-6 ? Math.min(eFull, oFull) / Math.max(eFull, oFull) : 0;
  const oddEvenRatio = bpm > 165 ? lowSym * 0.85 + fullSym * 0.15 : lowSym * 0.55 + fullSym * 0.45;
  const midpointRatio = avgOnLow > 1e-6 ? Math.min(1.2, avgMidLow / avgOnLow) : 0;
  const thirdPointRatio = avgOnLow > 1e-6 ? Math.min(1.2, avgThirdLow / avgOnLow) : 0;

  return {
    phaseFrames: bestPhase,
    oddEvenRatio,
    midpointRatio,
    thirdPointRatio,
    phaseStability,
    meanBeatStrength: bestScore,
  };
}

function trackBeatsDP(
  onset: Float32Array,
  frameRate: number,
  hopSize: number,
  targetBpm: number
): number[] {
  const n = onset.length;
  if (n < 16 || targetBpm <= 0) return [];

  const targetPeriod = (60 * frameRate) / Math.max(58, Math.min(300, targetBpm));
  const minStep = Math.max(3, Math.round(targetPeriod * 0.55));
  const maxStep = Math.min(n - 1, Math.round(targetPeriod * 1.65));

  const sorted: number[] = [];
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 400))) sorted.push(onset[i]);
  sorted.sort((a, b) => a - b);
  const scale = Math.max(1e-5, sorted[Math.floor(sorted.length * 0.95)] ?? 1);

  const cumScore = new Float32Array(n);
  const backPtr = new Int32Array(n);
  backPtr.fill(-1);

  const tightness = 3.8;
  for (let t = 0; t < n; t++) {
    const localScore = Math.min(2.0, onset[t] / scale);
    let bestPrev = -1;
    let bestVal = localScore;
    const pLo = Math.max(0, t - maxStep);
    const pHi = t - minStep;
    for (let p = pLo; p <= pHi; p++) {
      const gap = t - p;
      const dev = Math.log(gap / targetPeriod);
      const val = cumScore[p] + localScore - tightness * dev * dev;
      if (val > bestVal) {
        bestVal = val;
        bestPrev = p;
      }
    }
    cumScore[t] = bestVal;
    backPtr[t] = bestPrev;
  }

  let bestEnd = n - 1;
  let bestEndScore = -Infinity;
  const tailLo = Math.max(0, n - Math.round(targetPeriod * 1.5));
  for (let t = tailLo; t < n; t++) {
    if (cumScore[t] > bestEndScore) {
      bestEndScore = cumScore[t];
      bestEnd = t;
    }
  }

  const frames: number[] = [];
  let cur = bestEnd;
  while (cur >= 0) {
    frames.push(cur);
    cur = backPtr[cur];
  }
  frames.reverse();
  return frames.map((f) => Math.round(f * hopSize));
}

/**
 * Shared Unified Tempo Engine (Stage 3 for BOTH Mode 1 and Mode 2):
 * 1. Accumulates a continuous duration-weighted global autocorrelation spectrum strictly across
 *    reliable rhythmic segments (intros, outros, breaks, bass-only, silence have weight 0).
 * 2. Computes unbiased harmonic comb scores + explicit octave family evaluation (0.5x / 1x / 2x)
 *    using BOTH odd/even symmetry (rejects double-tempo) AND midpoint kick ratio (rejects half-tempo).
 * 3. Runs a PLL phase-locked beat walk + 3-pass MAD linear regression on causal kick attack starts
 *    to achieve ±0.1 BPM fractional precision and adaptive attack-start alignment.
 */
export function analyzeTrackTempo(
  channels: Float32Array[],
  feat: RhythmFeatureTrack,
  segments: MusicalSegment[]
): TempoAnalysisResult {
  const { onsetLow, onsetFull, frameRate, hopSize, numFrames, sampleRate, totalSamples } = feat;
  const minBpm = 62;
  const maxBpm = 300;

  if (numFrames < Math.round(frameRate * 1.5)) {
    return {
      dominantBpm: 0,
      bpmConfidence: 0,
      gridState: 'none',
      hasTempoVariation: false,
      tempoDecisionReason: 'Audio trop court pour une estimation de tempo fiable',
      octaveHypotheses: [],
      globalBeatSamples: [],
      globalKickSamples: [],
      trackedBeatSamples: [],
      segments,
    };
  }

  const minLag = Math.max(3, Math.floor((60 * frameRate) / maxBpm));
  const maxLag = Math.min(Math.floor(numFrames * 0.48), Math.ceil((60 * frameRate) / minBpm));
  if (maxLag <= minLag + 2) {
    return {
      dominantBpm: 0,
      bpmConfidence: 0,
      gridState: 'none',
      hasTempoVariation: false,
      tempoDecisionReason: 'Plage de périodicité insuffisante',
      octaveHypotheses: [],
      globalBeatSamples: [],
      globalKickSamples: [],
      trackedBeatSamples: [],
      segments,
    };
  }

  const updatedSegments = segments.map((s) => ({ ...s }));
  const frameMask = new Float32Array(numFrames);
  const globalAcf = new Float32Array(maxLag + 1);
  let totalSegWeight = 0;

  for (const seg of updatedSegments) {
    const wSeg = segmentRhythmicWeight(seg);
    if (wSeg <= 0 || seg.onsetDensityPerSec < 0.8) {
      seg.localBpm = 0;
      seg.localBpmConfidence = 0;
      continue;
    }
    const fStart = Math.floor(seg.startSample / hopSize);
    const fEnd = Math.min(numFrames, Math.ceil(seg.endSample / hopSize));
    if (fEnd - fStart < Math.round(frameRate * 1.8)) {
      seg.localBpm = 0;
      seg.localBpmConfidence = 0;
      continue;
    }

    const { acf, energy, validMaxLag } = computeSliceAcf(onsetLow, fStart, fEnd, minLag, maxLag);
    if (energy < 1e-6 || validMaxLag <= minLag) {
      seg.localBpm = 0;
      seg.localBpmConfidence = 0;
      continue;
    }

    // Local segment BPM: evaluate top peak + standard-range peak with local octave disambiguation
    // (separates 2-events-per-beat subdivisions from genuine double-tempo / acceleration!)
    let segBestLag = minLag;
    let segBestScore = -1;
    let segStdLag = -1;
    let segStdScore = -1;
    let meanSegAcf = 0;
    let cntSeg = 0;
    const stdLo = Math.max(minLag, Math.floor((60 * frameRate) / 165));
    const stdHi = Math.min(validMaxLag, Math.ceil((60 * frameRate) / 75));
    for (let lag = minLag; lag <= validMaxLag; lag++) {
      meanSegAcf += acf[lag];
      cntSeg++;
      const sc = unbiasedComb(acf, lag, validMaxLag);
      if (sc > segBestScore) {
        segBestScore = sc;
        segBestLag = lag;
      }
      if (lag >= stdLo && lag <= stdHi && sc > segStdScore) {
        segStdScore = sc;
        segStdLag = lag;
      }
    }
    meanSegAcf /= Math.max(1, cntSeg);
    const segPeakToMean = meanSegAcf > 1e-6 ? acf[segBestLag] / meanSegAcf : 0;
    const segConf = Math.max(0, Math.min(1, (segPeakToMean - 1.15) / 2.5));

    const refineLag = (lag: number) => {
      if (lag > minLag && lag < validMaxLag) {
        const denom = 2 * (acf[lag - 1] - 2 * acf[lag] + acf[lag + 1]);
        if (Math.abs(denom) > 1e-9) {
          return lag + Math.max(-0.5, Math.min(0.5, (acf[lag - 1] - acf[lag + 1]) / denom));
        }
      }
      return lag;
    };

    // Build local segment mask & evaluate octave hypotheses strictly inside this segment
    const segMask = new Float32Array(numFrames);
    for (let f = fStart; f < fEnd; f++) segMask[f] = 1;

    const segCandMap = new Map<number, number>();
    const seedLags = [segBestLag];
    if (segStdLag > 0 && Math.abs(segStdLag - segBestLag) > 3 && segStdScore >= segBestScore * 0.65) {
      seedLags.push(segStdLag);
    }
    for (const sl of seedLags) {
      const b = (60 * frameRate) / refineLag(sl);
      for (const mult of [0.5, 1.0, 2.0]) {
        const candBpm = b * mult;
        if (candBpm >= minBpm && candBpm <= maxBpm) {
          const k = Math.round(candBpm);
          if (!segCandMap.has(k)) segCandMap.set(k, candBpm);
        }
      }
    }

    const segHyps = Array.from(segCandMap.values()).map((candBpm) => {
      const l = Math.max(minLag, Math.min(validMaxLag, Math.round((60 * frameRate) / candBpm)));
      const directAcf = Math.max(
        acf[Math.max(minLag, l - 1)],
        acf[l],
        acf[Math.min(validMaxLag, l + 1)]
      );
      const combNorm = segBestScore > 1e-6 ? Math.min(1, unbiasedComb(acf, l, validMaxLag) / segBestScore) : 0;
      const acfNorm = acf[segBestLag] > 1e-6 ? Math.min(1, directAcf / acf[segBestLag]) : 0;
      const specSup = combNorm * 0.55 + acfNorm * 0.45;
      const pulse = evaluateHypothesisOnSignal(onsetLow, onsetFull, segMask, frameRate, candBpm);
      // True half-tempo when 2*candBpm has >= 75% direct ACF, midpointRatio(H) >= 0.72, AND 2*H itself has clean beat contrast (midpointRatio(2*H) <= 0.50)
      const doubleLag = Math.round(l * 0.5);
      const doubleAcf =
        doubleLag >= minLag && doubleLag <= validMaxLag
          ? Math.max(acf[Math.max(minLag, doubleLag - 1)], acf[doubleLag], acf[Math.min(validMaxLag, doubleLag + 1)])
          : 0;
      const dblPulse =
        doubleAcf >= directAcf * 0.75 && pulse.midpointRatio >= 0.72 && candBpm * 2 <= maxBpm
          ? evaluateHypothesisOnSignal(onsetLow, onsetFull, segMask, frameRate, candBpm * 2)
          : null;
      const isSegTrueHalf = Boolean(dblPulse && dblPulse.midpointRatio <= 0.50);
      const halfGate = isSegTrueHalf
        ? Math.max(0.32, 1.0 - (pulse.midpointRatio - 0.65) * 1.6)
        : pulse.thirdPointRatio >= 0.72
        ? Math.max(0.32, 1.0 - (pulse.thirdPointRatio - 0.65) * 1.6)
        : 1.0;
      const dblGate =
        candBpm > 165
          ? pulse.oddEvenRatio >= 0.80 && pulse.midpointRatio <= 0.78
            ? 1.0
            : Math.min(
                pulse.oddEvenRatio >= 0.80 ? 1.0 : 0.35 + 0.65 * (pulse.oddEvenRatio / 0.80),
                pulse.midpointRatio <= 0.78 ? 1.0 : Math.max(0.35, 1.0 - (pulse.midpointRatio - 0.78) * 1.8)
              )
          : 1.0;
      const score = (specSup * 0.48 + pulse.oddEvenRatio * 0.30 + pulse.phaseStability * 0.22) * halfGate * dblGate;
      return {
        bpm: Math.round(candBpm * 10) / 10,
        score: Number(score.toFixed(3)),
        oddEvenRatio: Number(pulse.oddEvenRatio.toFixed(3)),
        midpointRatio: Number(pulse.midpointRatio.toFixed(3)),
      };
    });
    segHyps.sort((a, b) => b.score - a.score);
    const segWin = segHyps[0];

    seg.localBpm = segConf >= 0.14 && segWin ? segWin.bpm : 0;
    seg.localBpmConfidence = segConf;
    seg.subdivisionRatio = segWin ? segWin.midpointRatio : 0;
    seg.localHypotheses = segHyps.slice(0, 3);

    const durSec = Math.max(1, seg.endSec - seg.startSec);
    const w = wSeg * durSec * (0.25 + 0.75 * segConf);
    for (let lag = minLag; lag <= validMaxLag; lag++) {
      globalAcf[lag] += acf[lag] * w;
    }
    for (let f = fStart; f < fEnd; f++) frameMask[f] = Math.max(frameMask[f], wSeg);
    totalSegWeight += w;
  }

  if (totalSegWeight <= 1e-5) {
    const { acf, energy, validMaxLag } = computeSliceAcf(onsetFull, 0, numFrames, minLag, maxLag);
    if (energy < 1e-6 || validMaxLag <= minLag) {
      return {
        dominantBpm: 0,
        bpmConfidence: 0,
        gridState: 'none',
        hasTempoVariation: false,
        tempoDecisionReason: 'Aucune périodicité rythmique détectée dans le signal',
        octaveHypotheses: [],
        globalBeatSamples: [],
        globalKickSamples: [],
        trackedBeatSamples: [],
        segments: updatedSegments,
      };
    }
    for (let lag = minLag; lag <= validMaxLag; lag++) globalAcf[lag] = acf[lag];
    frameMask.fill(1);
    totalSegWeight = 1;
  } else {
    for (let lag = minLag; lag <= maxLag; lag++) globalAcf[lag] /= totalSegWeight;
  }

  // Step 2: Unbiased weighted global comb spectrum
  const globalComb = new Float32Array(maxLag + 1);
  let meanGlobalAcf = 0;
  let cntGlobal = 0;
  let bestCombLag = minLag;
  let bestCombVal = -1;

  for (let lag = minLag; lag <= maxLag; lag++) {
    meanGlobalAcf += globalAcf[lag];
    cntGlobal++;
    const comb = unbiasedComb(globalAcf, lag, maxLag);
    globalComb[lag] = comb;
    if (comb > bestCombVal) {
      bestCombVal = comb;
      bestCombLag = lag;
    }
  }
  meanGlobalAcf /= Math.max(1, cntGlobal);
  const globalPeakToMean = meanGlobalAcf > 1e-6 ? globalAcf[bestCombLag] / meanGlobalAcf : 0;
  const rawConf = Math.max(0, Math.min(1, (globalPeakToMean - 1.1) / 2.6));

  if (rawConf < 0.08 || bestCombVal <= 1e-4) {
    return {
      dominantBpm: 0,
      bpmConfidence: 0,
      gridState: 'none',
      hasTempoVariation: false,
      tempoDecisionReason: 'Signal non périodique ou trop faible pour imposer une grille',
      octaveHypotheses: [],
      globalBeatSamples: [],
      globalKickSamples: [],
      trackedBeatSamples: [],
      segments: updatedSegments,
    };
  }

  // Pick top 2 distinct local peaks from globalComb (e.g. primary peak + standard-range runner-up)
  const peakLags: number[] = [bestCombLag];
  let bestStdLag = -1;
  let bestStdVal = -1;
  const stdMinLag = Math.max(minLag, Math.floor((60 * frameRate) / 165));
  const stdMaxLag = Math.min(maxLag, Math.ceil((60 * frameRate) / 78));
  for (let lag = stdMinLag; lag <= stdMaxLag; lag++) {
    if (globalComb[lag] > bestStdVal) {
      bestStdVal = globalComb[lag];
      bestStdLag = lag;
    }
  }
  if (bestStdLag > 0 && Math.abs(bestStdLag - bestCombLag) > 3 && bestStdVal >= bestCombVal * 0.55) {
    peakLags.push(bestStdLag);
  }

  // Build deduplicated octave hypothesis set (0.5x / 1x / 2x) from top spectral peaks
  const candidateMap = new Map<number, { bpm: number; relation: 'half' | 'base' | 'double' }>();
  for (const pLag of peakLags) {
    let refLag = pLag;
    if (pLag > minLag && pLag < maxLag) {
      const denom = 2 * (globalAcf[pLag - 1] - 2 * globalAcf[pLag] + globalAcf[pLag + 1]);
      if (Math.abs(denom) > 1e-9) {
        refLag = pLag + Math.max(-0.5, Math.min(0.5, (globalAcf[pLag - 1] - globalAcf[pLag + 1]) / denom));
      }
    }
    const base = (60 * frameRate) / refLag;
    const triples: Array<{ bpm: number; relation: 'half' | 'base' | 'double' }> = [
      { bpm: base * 0.5, relation: 'half' },
      { bpm: base, relation: 'base' },
      { bpm: base * 2.0, relation: 'double' },
      { bpm: base * 3.0, relation: 'double' },
    ];
    for (const c of triples) {
      if (c.bpm < minBpm || c.bpm > maxBpm) continue;
      const key = Math.round(c.bpm);
      if (!candidateMap.has(key)) candidateMap.set(key, c);
    }
  }

  // Step 3: Score every octave hypothesis using direct ACF + comb support + oddEvenRatio + strict half/double gates
  const maxGlobalDirectAcf = Math.max(1e-6, ...Array.from(globalAcf.subarray(minLag, maxLag + 1)));
  const evals = Array.from(candidateMap.values()).map((cand) => {
    const lag = Math.max(minLag, Math.min(maxLag, Math.round((60 * frameRate) / cand.bpm)));
    const localMaxComb = Math.max(
      globalComb[Math.max(minLag, lag - 1)],
      globalComb[lag],
      globalComb[Math.min(maxLag, lag + 1)]
    );
    const localDirectAcf = Math.max(
      globalAcf[Math.max(minLag, lag - 1)],
      globalAcf[lag],
      globalAcf[Math.min(maxLag, lag + 1)]
    );
    const combSupport = bestCombVal > 1e-6 ? Math.min(1, localMaxComb / bestCombVal) : 0;
    const directSupport = Math.min(1, localDirectAcf / maxGlobalDirectAcf);
    const spectralSupport = combSupport * 0.50 + directSupport * 0.50;
    const pulse = evaluateHypothesisOnSignal(onsetLow, onsetFull, frameMask, frameRate, cand.bpm);

    // 1. Half-tempo & 1/3 sub-harmonic gate:
    //    Only penalize H as half-tempo if 2*H ALSO has >= 96% of H's direct ACF AND midpointRatio >= 0.86!
    //    This prevents dense 8th-note subdivisions on a 129 BPM track from ever being misclassified as 258 BPM
    //    or letting an off-tempo 134 BPM candidate sneak ahead.
    const dblLag = Math.round(lag * 0.5);
    const dblDirectAcf =
      dblLag >= minLag && dblLag <= maxLag
        ? Math.max(globalAcf[Math.max(minLag, dblLag - 1)], globalAcf[dblLag], globalAcf[Math.min(maxLag, dblLag + 1)])
        : 0;
    const trpLag = Math.round(lag / 3);
    const trpDirectAcf =
      trpLag >= minLag && trpLag <= maxLag
        ? Math.max(globalAcf[Math.max(minLag, trpLag - 1)], globalAcf[trpLag], globalAcf[Math.min(maxLag, trpLag + 1)])
        : 0;
    const dblPulseGlobal =
      dblDirectAcf >= localDirectAcf * 0.75 && pulse.midpointRatio >= 0.72 && cand.bpm * 2 <= maxBpm
        ? evaluateHypothesisOnSignal(onsetLow, onsetFull, frameMask, frameRate, cand.bpm * 2)
        : null;
    const isQuarterSub = Boolean(
      cand.bpm < 90 && dblPulseGlobal && dblPulseGlobal.midpointRatio >= 0.72 && cand.bpm * 4 <= maxBpm
    );
    const isTrueHalf = Boolean(dblPulseGlobal && (dblPulseGlobal.midpointRatio <= 0.50 || isQuarterSub));
    const isTrueThird = trpDirectAcf >= localDirectAcf * 0.72 && pulse.thirdPointRatio >= 0.72;
    const halfTempoGate = isTrueHalf
      ? Math.max(0.32, 1.0 - (pulse.midpointRatio - 0.65) * 1.6)
      : isTrueThird
      ? Math.max(0.32, 1.0 - (pulse.thirdPointRatio - 0.65) * 1.6)
      : 1.0;

    // 2. Double-tempo & high-BPM pulse-contrast gate: above 165 BPM, a genuine fast kick pulse
    //    (Hardcore 215-290 BPM) has BOTH high odd/even symmetry (>= 0.80) AND clear inter-beat contrast
    //    (midpointRatio <= 0.78). A 268 BPM hypothesis with midpointRatio=106% has zero real beat contrast!
    const doubleTempoGate =
      cand.bpm > 165
        ? pulse.oddEvenRatio >= 0.80 && pulse.midpointRatio <= 0.78
          ? 1.0
          : Math.min(
              pulse.oddEvenRatio >= 0.80 ? 1.0 : 0.35 + 0.65 * (pulse.oddEvenRatio / 0.80),
              pulse.midpointRatio <= 0.78 ? 1.0 : Math.max(0.35, 1.0 - (pulse.midpointRatio - 0.78) * 1.8)
            )
        : 1.0;

    // 3. Segment consensus bonus: small boost (+0.06 max) proportional to reliable rhythmic segments agreeing with cand.bpm
    let segAgreeDur = 0;
    let segTotalDur = 0;
    for (const seg of updatedSegments) {
      if (seg.localBpm > 0 && segmentRhythmicWeight(seg) >= 0.6) {
        const d = Math.max(1, seg.endSec - seg.startSec);
        segTotalDur += d;
        if (Math.abs(seg.localBpm - cand.bpm) <= cand.bpm * 0.03) {
          segAgreeDur += d;
        }
      }
    }
    const segConsensusBonus = segTotalDur > 0 ? (segAgreeDur / segTotalDur) * 0.06 : 0;

    const score =
      (spectralSupport * 0.46 + pulse.oddEvenRatio * 0.32 + pulse.phaseStability * 0.22 + segConsensusBonus) *
      halfTempoGate *
      doubleTempoGate;

    return {
      bpm: Math.round(cand.bpm * 10) / 10,
      relation: cand.relation,
      spectralSupport,
      oddEvenRatio: pulse.oddEvenRatio,
      midpointRatio: pulse.midpointRatio,
      phaseStability: pulse.phaseStability,
      phaseFrames: pulse.phaseFrames,
      score,
      selected: false,
    };
  });

  evals.sort((a, b) => b.score - a.score);
  const winner = evals[0];
  winner.selected = true;

  const octaveHypotheses: TempoOctaveHypothesis[] = evals.slice(0, 5).map((e) => ({
    bpm: e.bpm,
    relation: e.relation,
    spectralSupport: Number(e.spectralSupport.toFixed(3)),
    oddEvenRatio: Number(e.oddEvenRatio.toFixed(3)),
    phaseStability: Number(e.phaseStability.toFixed(3)),
    score: Number(e.score.toFixed(3)),
    selected: e.selected,
  }));

  const runnerUp = evals[1];
  const tempoDecisionReason = runnerUp
    ? `Hypothèse ${winner.bpm.toFixed(1)} BPM (${winner.relation}) retenue (score=${winner.score.toFixed(2)}, symétrie=${(winner.oddEvenRatio * 100).toFixed(0)}%, mi-temps=${(winner.midpointRatio * 100).toFixed(0)}%, support=${(winner.spectralSupport * 100).toFixed(0)}%) devant ${runnerUp.bpm.toFixed(1)} BPM (${runnerUp.relation}, score=${runnerUp.score.toFixed(2)}, symétrie=${(runnerUp.oddEvenRatio * 100).toFixed(0)}%, mi-temps=${(runnerUp.midpointRatio * 100).toFixed(0)}%).`
    : `Hypothèse unique ${winner.bpm.toFixed(1)} BPM retenue (symétrie=${(winner.oddEvenRatio * 100).toFixed(0)}%, stabilité=${(winner.phaseStability * 100).toFixed(0)}%).`;

  // Reconcile per-segment local BPMs against dominant octave
  const confidentSegBpms: number[] = [];
  for (const seg of updatedSegments) {
    if (
      seg.localBpm > 0 &&
      seg.localBpmConfidence >= 0.48 &&
      seg.endSec - seg.startSec >= 5.5 &&
      segmentRhythmicWeight(seg) >= 0.6
    ) {
      if (Math.abs(seg.localBpm * 0.5 - winner.bpm) <= winner.bpm * 0.035) {
        seg.localBpm = Math.round((seg.localBpm * 0.5) * 10) / 10;
      } else if (Math.abs(seg.localBpm * 2.0 - winner.bpm) <= winner.bpm * 0.035) {
        seg.localBpm = Math.round((seg.localBpm * 2.0) * 10) / 10;
      }
      confidentSegBpms.push(seg.localBpm);
    }
  }

  let hasTempoVariation = false;
  if (confidentSegBpms.length >= 2) {
    const minSegBpm = Math.min(...confidentSegBpms);
    const maxSegBpm = Math.max(...confidentSegBpms);
    const ratio = maxSegBpm / Math.max(1, minSegBpm);
    if (ratio >= 1.055 && Math.abs(ratio - 2.0) > 0.12) {
      hasTempoVariation = true;
    }
  }

  // Step 4: PLL phase-locked beat walk + 3-pass MAD linear regression on causal kick attack starts
  let periodSamples = (sampleRate * 60) / winner.bpm;
  let originSample = winner.phaseFrames * hopSize;

  // Pick a genuine strong kick onset near the center of the active rhythmic region as PLL anchor
  // (avoids starting on a drifted coarse-period tick when initial lag quantization is ±0.5 frame)
  let firstActiveF = 0;
  let lastActiveF = numFrames - 1;
  while (firstActiveF < numFrames && frameMask[firstActiveF] <= 0) firstActiveF++;
  while (lastActiveF > firstActiveF && frameMask[lastActiveF] <= 0) lastActiveF--;
  const activeSpan = Math.max(1, lastActiveF - firstActiveF);
  const anchorLo = firstActiveF + Math.floor(activeSpan * 0.25);
  const anchorHi = Math.min(numFrames - 2, firstActiveF + Math.ceil(activeSpan * 0.75));
  let bestAnchorF = Math.max(1, Math.min(numFrames - 2, Math.round(winner.phaseFrames)));
  let bestAnchorScore = -1;
  for (let f = Math.max(1, anchorLo); f <= anchorHi; f++) {
    if (frameMask[f] <= 0) continue;
    const sc = onsetLow[f] * frameMask[f];
    if (sc > bestAnchorScore && onsetLow[f] >= onsetLow[f - 1] && onsetLow[f] >= onsetLow[f + 1]) {
      bestAnchorScore = sc;
      bestAnchorF = f;
    }
  }
  let anchorSample = bestAnchorF * hopSize;
  const anchorRef = refineKickAttackSingle(channels, sampleRate, anchorSample, {
    searchBeforeMs: 22,
    searchAfterMs: 22,
    floorWindowMs: 18,
    thresholdRatio: 0.09,
    maxShiftMs: 22,
  });
  if (anchorRef.refined && anchorRef.onsetStrength >= 0.05) {
    anchorSample = anchorRef.sample;
  }

  // Compute active onsetLow threshold so empty intro/outro pad frames never pollute MAD regression
  let onsetSum = 0;
  let onsetCnt = 0;
  for (let f = 0; f < numFrames; f++) {
    if (frameMask[f] > 0) {
      onsetSum += onsetLow[f];
      onsetCnt++;
    }
  }
  const minWalkOnset = (onsetCnt > 0 ? onsetSum / onsetCnt : 0) * 0.9;

  const matchedPairs: Array<{ idx: number; sample: number }> = [{ idx: 0, sample: anchorSample }];
  const walkPll = (dir: 1 | -1) => {
    let cursor = anchorSample;
    let missStreak = 0;
    for (let step = 1; ; step++) {
      cursor += dir * periodSamples;
      if (cursor < 0 || cursor >= totalSamples) break;
      const f = Math.min(numFrames - 1, Math.max(0, Math.round(cursor / hopSize)));
      if (frameMask[f] <= 0) {
        missStreak++;
        continue;
      }
      const rad = missStreak >= 2 ? 26 : 22;
      const ref = refineKickAttackSingle(channels, sampleRate, cursor, {
        searchBeforeMs: rad,
        searchAfterMs: rad,
        floorWindowMs: 18,
        thresholdRatio: 0.09,
        maxShiftMs: rad,
      });
      const rf = Math.min(numFrames - 1, Math.max(0, Math.round(ref.sample / hopSize)));
      const localPeakOnset = Math.max(
        onsetLow[Math.max(0, rf - 1)],
        onsetLow[rf],
        onsetLow[Math.min(numFrames - 1, rf + 1)]
      );
      if (ref.refined && ref.onsetStrength >= 0.05 && localPeakOnset >= minWalkOnset) {
        matchedPairs.push({ idx: dir * step, sample: ref.sample });
        const pull = missStreak >= 2 ? 0.75 : 0.65;
        cursor = cursor * (1 - pull) + ref.sample * pull;
        missStreak = 0;
      } else {
        missStreak++;
      }
    }
  };
  walkPll(1);
  walkPll(-1);

  if (matchedPairs.length >= 4 && !hasTempoVariation) {
    let slope = periodSamples;
    let intercept = anchorSample;
    for (let pass = 0; pass < 3; pass++) {
      const residuals = matchedPairs.map((p) => Math.abs(p.sample - (intercept + p.idx * slope)));
      const sortedRes = [...residuals].sort((a, b) => a - b);
      const mad = sortedRes[Math.floor(sortedRes.length / 2)] || 1;
      const cutoff = Math.max(sampleRate * 0.004, mad * 2.4);

      let sumW = 0, sumX = 0, sumY = 0, sumXX = 0, sumXY = 0;
      for (let i = 0; i < matchedPairs.length; i++) {
        if (pass > 0 && residuals[i] > cutoff) continue;
        const x = matchedPairs[i].idx;
        const y = matchedPairs[i].sample;
        sumW += 1;
        sumX += x;
        sumY += y;
        sumXX += x * x;
        sumXY += x * y;
      }
      const denom = sumW * sumXX - sumX * sumX;
      if (sumW >= 4 && Math.abs(denom) > 1e-6) {
        const nextSlope = (sumW * sumXY - sumX * sumY) / denom;
        const nextIntercept = (sumY - nextSlope * sumX) / sumW;
        if (Math.abs(nextSlope - periodSamples) <= periodSamples * 0.03) {
          slope = nextSlope;
          intercept = nextIntercept;
        }
      }
    }
    periodSamples = slope;
    originSample = intercept;
  } else {
    originSample = anchorSample;
  }

  const finalBpm = Math.round(
    Math.max(minBpm, Math.min(maxBpm, (sampleRate * 60) / periodSamples)) * 10
  ) / 10;

  let minBeatIdx = Math.ceil(-originSample / periodSamples);
  while (originSample + (minBeatIdx - 1) * periodSamples >= 0) minBeatIdx--;
  while (originSample + minBeatIdx * periodSamples < 0) minBeatIdx++;

  const globalBeatSamples: number[] = [];
  const globalKickSamples: number[] = [];
  for (let idx = minBeatIdx; ; idx++) {
    const s = Math.round(originSample + idx * periodSamples);
    if (s >= totalSamples) break;
    if (s < 0) continue;
    globalBeatSamples.push(s);
    const ref = refineKickAttackSingle(channels, sampleRate, s, {
      searchBeforeMs: 6,
      searchAfterMs: 6,
      floorWindowMs: 16,
      thresholdRatio: 0.09,
      maxShiftMs: 6,
    });
    globalKickSamples.push(ref.refined && ref.onsetStrength >= 0.08 ? ref.sample : s);
  }

  const bpmConfidence = Math.max(
    0,
    Math.min(1, rawConf * 0.55 + winner.phaseStability * 0.25 + winner.oddEvenRatio * 0.20)
  );
  const gridState: TempoAnalysisResult['gridState'] =
    hasTempoVariation ? 'variable' : bpmConfidence >= 0.36 ? 'locked' : 'weak';

  const trackedBeatSamples = trackBeatsDP(onsetLow, frameRate, hopSize, finalBpm);

  return {
    dominantBpm: finalBpm,
    bpmConfidence,
    gridState,
    hasTempoVariation,
    tempoDecisionReason,
    octaveHypotheses,
    globalBeatSamples,
    globalKickSamples,
    trackedBeatSamples,
    segments: updatedSegments,
  };
}
