import type {
  KickCandidateClass,
  KickCandidateDiagnostic,
  KickCandidateFeatures,
  KickDetectionDiagnostics,
  MusicalSegment,
} from './types';
import { refineKickAttackSingle } from './kickAttack';
import { extractIntegralRhythmFeatures, type RhythmFeatureTrack } from './rhythmFeatures';
import { segmentTrackAdaptively } from './musicalSegmentation';
import { analyzeTrackTempo, type TempoAnalysisResult } from './tempoEngine';

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designButterworthLP(fc: number, fs: number): BiquadCoeffs {
  const clampedFc = Math.max(10, Math.min(fs * 0.45, fc));
  const w0 = (2 * Math.PI * clampedFc) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / Math.SQRT2;
  const a0 = 1 + alpha;
  return {
    b0: ((1 - cosW0) * 0.5) / a0,
    b1: (1 - cosW0) / a0,
    b2: ((1 - cosW0) * 0.5) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function designButterworthHP(fc: number, fs: number): BiquadCoeffs {
  const clampedFc = Math.max(10, Math.min(fs * 0.45, fc));
  const w0 = (2 * Math.PI * clampedFc) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / Math.SQRT2;
  const a0 = 1 + alpha;
  return {
    b0: ((1 + cosW0) * 0.5) / a0,
    b1: -(1 + cosW0) / a0,
    b2: ((1 + cosW0) * 0.5) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function runBiquadInPlace(buf: Float32Array, c: BiquadCoeffs, reverse: boolean): void {
  const n = buf.length;
  if (n === 0) return;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  if (!reverse) {
    for (let i = 0; i < n; i++) {
      const x0 = buf[i];
      const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
      buf[i] = y0;
    }
  } else {
    for (let i = n - 1; i >= 0; i--) {
      const x0 = buf[i];
      const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
      buf[i] = y0;
    }
  }
}

/**
 * Zero-phase 4th-order Butterworth bandpass (filtfilt: forward + backward 2nd-order HP + LP).
 * Guarantees ZERO phase/group delay across all bands so B1..B4 are strictly sample-aligned
 * for spectral/energy classification (never used for causal onset edge picking).
 */
export function zeroPhaseBandPass(
  src: Float32Array,
  lowHz: number,
  highHz: number,
  sampleRate: number
): Float32Array {
  const out = new Float32Array(src);
  if (out.length < 8) return out;
  const hp = designButterworthHP(lowHz, sampleRate);
  const lp = designButterworthLP(highHz, sampleRate);
  runBiquadInPlace(out, hp, false);
  runBiquadInPlace(out, hp, true);
  runBiquadInPlace(out, lp, false);
  runBiquadInPlace(out, lp, true);
  return out;
}

export interface MultibandEnergyBank {
  sub: Float32Array;   // B1: 35..95 Hz
  punch: Float32Array; // B2: 95..240 Hz
  mid: Float32Array;   // B3: 240..1200 Hz
  high: Float32Array;  // B4: 2000..8000 Hz
  sampleRate: number;
}

export function buildMultibandEnergyBank(
  mono: Float32Array,
  sampleRate: number
): MultibandEnergyBank {
  return {
    sub: zeroPhaseBandPass(mono, 35, 95, sampleRate),
    punch: zeroPhaseBandPass(mono, 95, 240, sampleRate),
    mid: zeroPhaseBandPass(mono, 240, 1200, sampleRate),
    high: zeroPhaseBandPass(mono, 2000, Math.min(8000, sampleRate * 0.44), sampleRate),
    sampleRate,
  };
}

function rmsRange(buf: Float32Array, lo: number, hi: number): number {
  const a = Math.max(0, lo);
  const b = Math.min(buf.length, hi);
  if (b <= a) return 0;
  let sum = 0;
  for (let i = a; i < b; i++) {
    const v = buf[i];
    sum += v * v;
  }
  return Math.sqrt(sum / (b - a));
}

function peakOffsetInWindow(buf: Float32Array, start: number, len: number, step = 4): number {
  const a = Math.max(0, start);
  const b = Math.min(buf.length, start + len);
  if (b <= a) return 0;
  const win = Math.max(4, step * 2);
  let bestVal = -1;
  let bestIdx = a;
  for (let i = a; i < b; i += step) {
    let sum = 0;
    const end = Math.min(b, i + win);
    for (let j = i; j < end; j++) {
      const v = buf[j];
      sum += v * v;
    }
    const val = sum / Math.max(1, end - i);
    if (val > bestVal) {
      bestVal = val;
      bestIdx = i;
    }
  }
  return bestIdx - a;
}

function maxRange(arr: Float32Array, a: number, b: number): number {
  const lo = Math.max(0, a);
  const hi = Math.min(arr.length, b);
  let m = 0;
  for (let i = lo; i < hi; i++) if (arr[i] > m) m = arr[i];
  return m;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(sorted.length * p)));
  return sorted[idx];
}

export function extractKickCandidateFeatures(
  bank: MultibandEnergyBank,
  feat: RhythmFeatureTrack | null,
  sample: number,
  expectedPeriodSamples: number,
  gridCoherence: number
): KickCandidateFeatures {
  const sr = bank.sampleRate;
  const ms = (v: number) => Math.max(1, Math.round((sr * v) / 1000));

  const bodyLen = ms(40);
  const preLen = ms(20);
  const preGap = ms(3);
  const atkLen = ms(16);
  const fastAtkLen = ms(10);
  const highWinLen = ms(32);

  const preLo = sample - preLen - preGap;
  const preHi = sample - preGap;

  const subRms = rmsRange(bank.sub, sample, sample + bodyLen);
  const punchRms = rmsRange(bank.punch, sample, sample + bodyLen);
  const midRms = rmsRange(bank.mid, sample, sample + ms(28));
  const highRms = rmsRange(bank.high, sample, sample + highWinLen);

  const preSub = rmsRange(bank.sub, preLo, preHi);
  const prePunch = rmsRange(bank.punch, preLo, preHi);
  const preMid = rmsRange(bank.mid, preLo, preHi);
  const preHigh = rmsRange(bank.high, preLo, preHi);

  const atkSub = rmsRange(bank.sub, sample, sample + ms(22));
  const atkPunch = rmsRange(bank.punch, sample, sample + atkLen);
  const atkMid = rmsRange(bank.mid, sample, sample + fastAtkLen);
  const atkHigh = rmsRange(bank.high, sample, sample + ms(22));

  const subOnsetJump =
    Math.max(0, atkSub - preSub * 0.92) * 0.72 +
    Math.max(0, atkPunch - prePunch * 0.92) * 0.45;
  const atkJump =
    Math.max(0, atkPunch - prePunch * 0.92) * 0.65 +
    Math.max(0, atkMid - preMid * 0.92) * 0.55;
  const highOnsetJump = Math.max(0, atkHigh - preHigh * 0.95);

  // Instant attack slope in first 8 ms
  const earlyPeak = rmsRange(bank.punch, sample, sample + ms(8)) + rmsRange(bank.sub, sample, sample + ms(8));
  const attackSlope = Math.max(0, earlyPeak - (preSub + prePunch) * 0.9);

  const lowBody = subRms + punchRms;
  const subToBodyRatio = lowBody > 1e-6 ? subRms / lowBody : 0;
  const snareNoiseRatio = highRms / (subRms * 1.15 + punchRms * 0.6 + 1e-6);

  // Decay ratio adapted to tempo so fast double-kicks don't overlap sustain window
  const maxSustainEnd = Math.min(ms(175), Math.max(ms(95), Math.round(expectedPeriodSamples * 0.42)));
  const sustainStart = Math.min(ms(72), Math.max(ms(45), Math.round(maxSustainEnd * 0.52)));
  let decayRatio = 0.5;
  if (maxSustainEnd - sustainStart >= ms(18)) {
    const sustSub = rmsRange(bank.sub, sample + sustainStart, sample + maxSustainEnd);
    const sustPunch = rmsRange(bank.punch, sample + sustainStart, sample + maxSustainEnd);
    const sustLow = sustSub + sustPunch * 0.6;
    const initLow = subRms + punchRms * 0.6;
    decayRatio = initLow > 1e-6 ? sustLow / initLow : 1;
  }

  // Equal-width window pitch-drop check (no artificial ramp bias on bass notes)
  const searchLen = ms(32);
  const subPeakOff = peakOffsetInWindow(bank.sub, sample, searchLen, Math.max(2, Math.round(sr / 6000)));
  const punchPeakOff = peakOffsetInWindow(bank.punch, sample, searchLen, Math.max(2, Math.round(sr / 6000)));
  const pitchDropMs = punchRms >= subRms * 0.28 ? ((subPeakOff - punchPeakOff) / sr) * 1000 : 0;

  // STFT + HPSS contextual descriptors around `sample` (±12 ms around onset)
  let fluxSub = 0;
  let fluxBody = 0;
  let fluxHigh = 0;
  let percussiveRatio = 0.5;
  let highFlatness = 0;

  if (feat && feat.numFrames > 0) {
    const fCenter = Math.round(sample / feat.hopSize);
    const fRad = Math.max(1, Math.round((feat.frameRate * 14) / 1000));
    const fLo = Math.max(0, fCenter - 1);
    const fHi = Math.min(feat.numFrames, fCenter + fRad + 1);
    fluxSub = maxRange(feat.fluxSub, fLo, fHi);
    fluxBody = maxRange(feat.fluxBody, fLo, fHi);
    fluxHigh = maxRange(feat.fluxHigh, fLo, fHi);
    percussiveRatio = maxRange(feat.percussiveRatio, fLo, fHi);
    highFlatness = maxRange(feat.highFlatness, fLo, fHi);
  }

  return {
    subRms,
    punchRms,
    midRms,
    highRms,
    subOnsetJump,
    atkJump,
    highOnsetJump,
    subToBodyRatio,
    snareNoiseRatio,
    decayRatio,
    pitchDropMs,
    gridCoherence,
    fluxSub,
    fluxBody,
    fluxHigh,
    percussiveRatio,
    highFlatness,
    attackSlope,
  };
}

/**
 * Signal-first onset peak picker on the STFT low/mid onset curves.
 * Finds real acoustic events anywhere in the track (syncopations, double-kicks, live drift)
 * without forcing events onto empty beats or breaks.
 */
function pickSignalOnsetCandidates(feat: RhythmFeatureTrack): number[] {
  const { onsetLow, fluxSub, fluxBody, numFrames, frameRate, hopSize } = feat;
  if (numFrames < 8) return [];

  const minGapFrames = Math.max(3, Math.round(frameRate * 0.088)); // ~88 ms min spacing
  const localWin = Math.max(12, Math.round(frameRate * 0.55));

  // Global floor so pure silence never triggers candidates
  const sampleVals: number[] = [];
  for (let i = 0; i < numFrames; i += Math.max(1, Math.floor(numFrames / 400))) {
    sampleVals.push(onsetLow[i]);
  }
  const globalP85 = percentile(sampleVals, 0.85);
  const globalFloor = Math.max(0.018, globalP85 * 0.22);

  const peaks: number[] = [];
  let lastPeak = -minGapFrames;

  for (let f = 2; f < numFrames - 2; f++) {
    const v = onsetLow[f] + fluxSub[f] * 0.35 + fluxBody[f] * 0.15;
    if (v < globalFloor) continue;
    const vPrev = onsetLow[f - 1] + fluxSub[f - 1] * 0.35 + fluxBody[f - 1] * 0.15;
    const vNext = onsetLow[f + 1] + fluxSub[f + 1] * 0.35 + fluxBody[f + 1] * 0.15;
    if (v < vPrev || v < vNext) continue;

    // Adaptive local mean threshold over ±0.55 s
    const lo = Math.max(0, f - localWin);
    const hi = Math.min(numFrames, f + localWin);
    let sum = 0;
    for (let j = lo; j < hi; j++) {
      sum += onsetLow[j] + fluxSub[j] * 0.35 + fluxBody[j] * 0.15;
    }
    const localMean = sum / Math.max(1, hi - lo);
    if (v < localMean * 1.65) continue;

    if (f - lastPeak >= minGapFrames) {
      peaks.push(Math.round(f * hopSize));
      lastPeak = f;
    } else if (peaks.length > 0) {
      const prevF = Math.round(peaks[peaks.length - 1] / hopSize);
      const prevV = onsetLow[prevF] + fluxSub[prevF] * 0.35 + fluxBody[prevF] * 0.15;
      if (v > prevV) {
        peaks[peaks.length - 1] = Math.round(f * hopSize);
        lastPeak = f;
      }
    }
  }

  return peaks;
}

export interface SharedMusicalAnalysis {
  mono: Float32Array;
  sampleRate: number;
  feat: RhythmFeatureTrack;
  segments: MusicalSegment[];
  tempoAnalysis: TempoAnalysisResult;
}

/**
 * Shared Stages 1-3 used by BOTH Mode 1 (Tempo) and Mode 2 (Adaptive Kicks):
 * 1. Integral STFT + ring-buffer HPSS analysis.
 * 2. Adaptive acoustic musical segmentation.
 * 3. Segment-weighted global tempogram, octave hypothesis disambiguation & DP beat tracking.
 */
export function analyzeSharedMusicalStructure(
  channels: Float32Array[],
  sampleRate: number
): SharedMusicalAnalysis | null {
  const total = channels[0]?.length ?? 0;
  if (total < sampleRate * 0.5 || sampleRate <= 0) return null;

  const numCh = channels.length;
  const mono = new Float32Array(total);
  let maxAbs = 0;
  for (let i = 0; i < total; i++) {
    let s = 0;
    for (let c = 0; c < numCh; c++) s += channels[c][i];
    const m = s / numCh;
    mono[i] = m;
    const a = Math.abs(m);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs < 1e-4) return null;

  const feat = extractIntegralRhythmFeatures(mono, sampleRate);
  const rawSegments = segmentTrackAdaptively(feat);
  const tempoAnalysis = analyzeTrackTempo(channels, feat, rawSegments);
  return {
    mono,
    sampleRate,
    feat,
    segments: tempoAnalysis.segments,
    tempoAnalysis,
  };
}

export interface AdaptiveKickClassificationResult {
  kickSamples: number[];
  tempoAnalysis: TempoAnalysisResult;
  diagnostics: KickDetectionDiagnostics;
}

/**
 * Stage 4 (Mode 2) Contextual Kick Classifier operating on the shared Stages 1-3 analysis.
 */
export function classifyAdaptiveKicks(
  channels: Float32Array[],
  shared: SharedMusicalAnalysis
): AdaptiveKickClassificationResult {
  const { mono, sampleRate, feat, segments, tempoAnalysis } = shared;
  const ms = (v: number) => Math.max(1, Math.round((sampleRate * v) / 1000));

  const effectiveBpm = tempoAnalysis.dominantBpm;
  const expectedPeriod =
    effectiveBpm > 0
      ? Math.max(ms(160), Math.round((60 / effectiveBpm) * sampleRate))
      : ms(500);

  const bank = buildMultibandEnergyBank(mono, sampleRate);

  const findSegmentFor = (sample: number): MusicalSegment | undefined => {
    for (let i = 0; i < segments.length; i++) {
      if (sample >= segments[i].startSample && sample <= segments[i].endSample) {
        return segments[i];
      }
    }
    return segments[segments.length - 1];
  };

  // Helper: distance to nearest grid beat / subdivision (soft cue, NEVER a hard requirement)
  const guideGrid =
    tempoAnalysis.hasTempoVariation && tempoAnalysis.trackedBeatSamples.length >= 4
      ? tempoAnalysis.trackedBeatSamples
      : tempoAnalysis.globalBeatSamples;

  const gridRelationFor = (
    sample: number
  ): { role: 'beat' | 'half-beat' | 'sixteenth' | 'onset'; coherence: number; beatParity: 0 | 1 | null } => {
    if (guideGrid.length < 2) {
      return { role: 'onset', coherence: 0.4, beatParity: null };
    }
    // Binary search nearest beat
    let lo = 0;
    let hi = guideGrid.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (guideGrid[mid] < sample) lo = mid + 1;
      else hi = mid;
    }
    let bestIdx = lo;
    let bestDist = Math.abs(guideGrid[lo] - sample);
    if (lo > 0 && Math.abs(guideGrid[lo - 1] - sample) < bestDist) {
      bestIdx = lo - 1;
      bestDist = Math.abs(guideGrid[lo - 1] - sample);
    }

    const beatTol = Math.min(ms(28), expectedPeriod * 0.12);
    if (bestDist <= beatTol) {
      return {
        role: 'beat',
        coherence: 1 - (bestDist / Math.max(1, beatTol)) * 0.2,
        beatParity: (bestIdx % 2) as 0 | 1,
      };
    }

    // Check 1/2 (half-beat) and 1/4, 3/4 (16th-note) between surrounding beats
    const leftIdx = guideGrid[bestIdx] <= sample ? bestIdx : Math.max(0, bestIdx - 1);
    const rightIdx = Math.min(guideGrid.length - 1, leftIdx + 1);
    if (rightIdx > leftIdx) {
      const gap = guideGrid[rightIdx] - guideGrid[leftIdx];
      if (gap > expectedPeriod * 0.7 && gap < expectedPeriod * 1.35) {
        const frac = (sample - guideGrid[leftIdx]) / gap;
        if (Math.abs(frac - 0.5) <= 0.11) {
          return { role: 'half-beat', coherence: 0.85, beatParity: null };
        }
        if (Math.abs(frac - 0.25) <= 0.09 || Math.abs(frac - 0.75) <= 0.09) {
          return { role: 'sixteenth', coherence: 0.72, beatParity: null };
        }
      }
    }

    return { role: 'onset', coherence: 0.45, beatParity: null };
  };

  // Stage 4: Build unified candidate list (Signal-first onsets + non-silent beat positions)
  const signalOnsets = pickSignalOnsetCandidates(feat);
  const rawPool: Array<{ estSample: number; source: 'signal' | 'beat'; beatIdx?: number }> = [];

  for (const s of signalOnsets) {
    rawPool.push({ estSample: s, source: 'signal' });
  }
  for (let i = 0; i < guideGrid.length; i++) {
    const s = guideGrid[i];
    const seg = findSegmentFor(s);
    if (seg && seg.label === 'silence') continue;
    rawPool.push({ estSample: s, source: 'beat', beatIdx: i });
  }

  rawPool.sort((a, b) => a.estSample - b.estSample);

  // Merge duplicates within 75 ms (prefer signal onset position if both exist)
  const mergedRaw: Array<{ estSample: number; beatIdx?: number }> = [];
  const mergeGap = ms(75);
  for (const item of rawPool) {
    const prev = mergedRaw[mergedRaw.length - 1];
    if (prev && item.estSample - prev.estSample < mergeGap) {
      if (item.beatIdx !== undefined && prev.beatIdx === undefined) {
        prev.beatIdx = item.beatIdx;
      }
    } else {
      mergedRaw.push({ estSample: item.estSample, beatIdx: item.beatIdx });
    }
  }

  // Refine every candidate onto its true causal attack start
  const evaluated = mergedRaw.map((item) => {
    const ref = refineKickAttackSingle(channels, sampleRate, item.estSample, {
      searchBeforeMs: 24,
      searchAfterMs: 24,
      floorWindowMs: 18,
      thresholdRatio: 0.09,
      maxShiftMs: 24,
    });
    const rel = gridRelationFor(ref.sample);
    const seg = findSegmentFor(ref.sample);
    const features = extractKickCandidateFeatures(bank, feat, ref.sample, expectedPeriod, rel.coherence);
    return {
      sample: ref.sample,
      attackShiftMs: ref.shiftMs,
      gridRole: rel.role,
      beatParity: rel.beatParity,
      segment: seg,
      features,
    };
  });

  // Deduplicate post-refinement collisions within 78 ms (keep stronger subOnsetJump)
  evaluated.sort((a, b) => a.sample - b.sample);
  const dedupedEval: typeof evaluated = [];
  const postMergeGap = ms(78);
  for (const item of evaluated) {
    const prev = dedupedEval[dedupedEval.length - 1];
    if (prev && item.sample - prev.sample < postMergeGap) {
      if (item.features.subOnsetJump > prev.features.subOnsetJump) {
        dedupedEval[dedupedEval.length - 1] = item;
      }
    } else {
      dedupedEval.push(item);
    }
  }

  // Compute robust kick references primarily from rhythmic/drop segments (immune to bass-only breaks & quiet intros)
  const rhythmicPool = dedupedEval.filter(
    (c) =>
      (!c.segment || c.segment.label === 'rhythmic' || c.segment.label === 'drop' || c.segment.label === 'buildup') &&
      c.features.subRms > 1e-4 &&
      c.features.snareNoiseRatio < 0.72 &&
      c.features.subOnsetJump > 1e-4
  );
  const fallbackPool = dedupedEval.filter((c) => c.features.subRms > 1e-4 || c.features.punchRms > 1e-4);
  const refPool = rhythmicPool.length >= 3 ? rhythmicPool : fallbackPool;

  if (refPool.length === 0) {
    return {
      kickSamples: [],
      tempoAnalysis,
      diagnostics: {
        mode: 'kicks',
        sampleRate,
        gridState: tempoAnalysis.gridState,
        hasTempoVariation: tempoAnalysis.hasTempoVariation,
        dominantBpm: tempoAnalysis.dominantBpm,
        bpmConfidence: tempoAnalysis.bpmConfidence,
        tempoDecisionReason: tempoAnalysis.tempoDecisionReason,
        octaveHypotheses: tempoAnalysis.octaveHypotheses,
        segments,
        candidateCount: 0,
        acceptedKicks: 0,
        rejectedBass: 0,
        rejectedSnare: 0,
        rejectedClap: 0,
        rejectedOtherPerc: 0,
        rejectedUncertain: 0,
        rejectedOther: 0,
        backbeatSnareParity: null,
        medianAttackShiftMs: 0,
        candidates: [],
      },
    };
  }

  // Anchor kick reference on the upper-tier clean percussive candidates so weak bass ripples
  // can never dilute the track's reference kick strength!
  const maxPoolSubJump = Math.max(1e-4, ...refPool.map((b) => b.features.subOnsetJump));
  const strongRefPool = refPool.filter((b) => b.features.subOnsetJump >= maxPoolSubJump * 0.3);
  const finalRefPool = strongRefPool.length >= 3 ? strongRefPool : refPool;

  const refSub = Math.max(1e-4, percentile(finalRefPool.map((b) => b.features.subRms), 0.75));
  const refPunch = Math.max(1e-4, percentile(finalRefPool.map((b) => b.features.punchRms), 0.75));
  const refSubJump = Math.max(1e-4, percentile(finalRefPool.map((b) => b.features.subOnsetJump), 0.72));
  const refAtkJump = Math.max(1e-4, percentile(finalRefPool.map((b) => b.features.atkJump), 0.72));
  const refFluxSub = Math.max(1e-4, percentile(finalRefPool.map((b) => b.features.fluxSub ?? 0), 0.72));

  // Alternating backbeat snare detection (Kick 1&3, Snare 2&4)
  const evenBeats = dedupedEval.filter((c) => c.gridRole === 'beat' && c.beatParity === 0);
  const oddBeats = dedupedEval.filter((c) => c.gridRole === 'beat' && c.beatParity === 1);
  let backbeatSnareParity: 0 | 1 | null = null;

  if (evenBeats.length >= 3 && oddBeats.length >= 3) {
    const medEvenSnare = percentile(evenBeats.map((b) => b.features.snareNoiseRatio), 0.55);
    const medOddSnare = percentile(oddBeats.map((b) => b.features.snareNoiseRatio), 0.55);
    const medEvenHighJ = percentile(evenBeats.map((b) => b.features.highOnsetJump), 0.55);
    const medOddHighJ = percentile(oddBeats.map((b) => b.features.highOnsetJump), 0.55);
    const medEvenSubJ = percentile(evenBeats.map((b) => b.features.subOnsetJump), 0.55);
    const medOddSubJ = percentile(oddBeats.map((b) => b.features.subOnsetJump), 0.55);

    if (
      medOddSnare > medEvenSnare * 1.8 &&
      medOddHighJ > medEvenHighJ * 1.6 &&
      medOddSubJ < medEvenSubJ * 0.65
    ) {
      backbeatSnareParity = 1;
    } else if (
      medEvenSnare > medOddSnare * 1.8 &&
      medEvenHighJ > medOddHighJ * 1.6 &&
      medEvenSubJ < medOddSubJ * 0.65
    ) {
      backbeatSnareParity = 0;
    }
  }

  const classifyCandidate = (
    c: (typeof dedupedEval)[number]
  ): { classification: KickCandidateClass; accepted: boolean; confidence: number; reason: string } => {
    const f = c.features;
    const segLabel = c.segment?.label ?? 'rhythmic';
    const isSnareBackbeat =
      backbeatSnareParity !== null && c.gridRole === 'beat' && c.beatParity === backbeatSnareParity;

    // 0. Silence / pure quiet break
    if (segLabel === 'silence' || (f.subRms < refSub * 0.16 && f.punchRms < refPunch * 0.18 && f.highRms < refSub * 0.25)) {
      return {
        classification: 'other',
        accepted: false,
        confidence: 0.92,
        reason: 'Segment silencieux ou énergie insuffisante',
      };
    }

    const isOnBeat = c.gridRole === 'beat';
    const minSub = isOnBeat ? refSub * 0.22 : refSub * 0.42;
    const minSubJump = isOnBeat ? refSubJump * 0.20 : refSubJump * 0.34;
    const minAtkJump = isOnBeat ? refAtkJump * 0.16 : refAtkJump * 0.30;

    const hasSubEnergy = f.subRms >= minSub || (f.subRms >= minSub * 0.72 && f.punchRms >= refPunch * 0.55);
    const hasLowTransient =
      f.subOnsetJump >= minSubJump ||
      (f.atkJump >= minAtkJump && f.subRms >= refSub * 0.32) ||
      ((f.fluxSub ?? 0) >= refFluxSub * 0.45 && f.subRms >= minSub);

    // 1. Snare vs Clap vs High Percussion discrimination (uses BOTH zero-phase bands AND STFT flux/flatness!)
    const stftSnareFluxDominance =
      (f.fluxHigh ?? 0) > (f.fluxSub ?? 0) * 1.35 && (f.highFlatness ?? 0) >= 0.22;
    const strongHighBurst =
      f.snareNoiseRatio >= 0.70 && f.highOnsetJump >= f.subOnsetJump * 0.72;
    const snareBodySignature =
      f.subToBodyRatio < 0.38 &&
      f.snareNoiseRatio >= 0.40 &&
      f.subOnsetJump < refSubJump * 0.55;
    const backbeatSnareMatch =
      isSnareBackbeat &&
      (f.snareNoiseRatio >= 0.34 || stftSnareFluxDominance) &&
      f.subOnsetJump < refSubJump * 0.58;

    if (backbeatSnareMatch || snareBodySignature || (strongHighBurst && f.subOnsetJump < refSubJump * 0.52)) {
      const isClap = f.punchRms < refPunch * 0.14 && f.subRms < refSub * 0.18;
      const conf = Math.min(0.99, 0.65 + Math.min(0.32, f.snareNoiseRatio * 0.26));
      return {
        classification: isClap ? 'clap' : 'snare',
        accepted: false,
        confidence: conf,
        reason: isClap
          ? 'Clap (éclat 1-8 kHz sans corps sub ni corps de caisse claire)'
          : backbeatSnareMatch
          ? 'Caisse claire sur contre-temps (motif alterné + flux/bruit 2-8 kHz sans saut sub)'
          : 'Caisse claire (bruit de timbre 2-8 kHz dominant et faible sub profond 35-95 Hz)',
      };
    }

    // 2. Sustained / Legato Bass discrimination (context-aware: respects 808 kicks with real initial attack!)
    const pitchDropEvidence = f.pitchDropMs >= 1.8 && f.pitchDropMs <= 24;
    const weakPercussiveOnset = (f.percussiveRatio ?? 0.5) < 0.36 && f.atkJump < refAtkJump * 0.45;
    const sustainedBassProfile =
      f.subRms >= minSub * 0.75 &&
      f.decayRatio >= 0.78 &&
      f.atkJump < refAtkJump * 0.45 &&
      (f.decayRatio >= 0.86 || !pitchDropEvidence);

    const bassOnlySegmentLeak =
      segLabel === 'bass-only' &&
      f.atkJump < refAtkJump * 0.55 &&
      (f.decayRatio >= 0.70 || weakPercussiveOnset);

    const legatoBassProfile =
      f.subRms >= minSub * 0.75 &&
      !hasLowTransient &&
      f.snareNoiseRatio < 0.36;

    if (sustainedBassProfile || bassOnlySegmentLeak || legatoBassProfile) {
      return {
        classification: 'bass',
        accepted: false,
        confidence: Math.min(0.96, 0.7 + Math.min(0.25, (f.decayRatio - 0.5) * 0.4)),
        reason: bassOnlySegmentLeak
          ? 'Note de basse dans un segment basse seule (profil tonal soutenu sans attaque kick)'
          : sustainedBassProfile
          ? 'Note de basse soutenue (enveloppe longue sans attaque percussive ni pitch-drop)'
          : 'Note de basse liée (énergie sub présente sans saut transitoire)',
      };
    }

    // 3. Other percussions (hi-hats, rimshots, toms, synth stabs without true sub)
    if (!hasSubEnergy) {
      const isHighPerc = f.highOnsetJump > refSub * 0.12 || (f.fluxHigh ?? 0) > (f.fluxSub ?? 0) * 1.2;
      return {
        classification: isHighPerc ? 'other-perc' : 'other',
        accepted: false,
        confidence: 0.82,
        reason: isHighPerc
          ? 'Autre percussion (hi-hat, tom ou stab aigu sans fondamentale sub)'
          : 'Énergie sous-grave trop faible par rapport au kick de référence',
      };
    }

    if (!hasLowTransient) {
      return {
        classification: 'uncertain',
        accepted: false,
        confidence: 0.58,
        reason: 'Événement incertain (présence grave mais saut transitoire insuffisant)',
      };
    }

    // 4. Off-beat / syncopated candidates: stricter verification so offbeat bass/stabs never leak
    if (!isOnBeat) {
      const strongOffBeatKick =
        f.subRms >= refSub * (c.gridRole === 'half-beat' ? 0.44 : 0.50) &&
        (f.subOnsetJump >= refSubJump * 0.38 || f.atkJump >= refAtkJump * 0.42) &&
        f.snareNoiseRatio < 0.52 &&
        !(f.decayRatio >= 0.78 && f.atkJump < refAtkJump * 0.55);

      if (!strongOffBeatKick) {
        const cls: KickCandidateClass =
          f.snareNoiseRatio >= 0.46
            ? 'snare'
            : f.subRms >= refSub * 0.35 && f.decayRatio >= 0.68
            ? 'bass'
            : 'uncertain';
        return {
          classification: cls,
          accepted: false,
          confidence: 0.74,
          reason:
            cls === 'bass'
              ? 'Basse sur contre-temps rejetée (profil soutenu)'
              : cls === 'snare'
              ? 'Caisse claire / percussion aiguë sur contre-temps rejetée'
              : 'Candidat hors-temps incertain (seuil de confirmation kick non atteint)',
        };
      }
    }

    // 5. Final kick confidence score (tempo grid coherence acts strictly as a soft cue, never a forced trigger)
    const subScore = Math.min(1, f.subRms / (refSub * 0.85));
    const jumpScore = Math.min(
      1,
      Math.max(f.subOnsetJump / (refSubJump * 0.85), f.atkJump / (refAtkJump * 0.85))
    );
    const cleanScore = Math.max(0, 1 - f.snareNoiseRatio * 0.55);
    const decayBonus = f.decayRatio < 0.74 ? 0.08 : 0;
    const pitchBonus = pitchDropEvidence ? 0.07 : 0;
    const gridCueBonus = f.gridCoherence >= 0.7 ? 0.06 : 0;
    const confidence = Math.max(
      0.35,
      Math.min(
        0.99,
        subScore * 0.34 + jumpScore * 0.34 + cleanScore * 0.16 + decayBonus + pitchBonus + gridCueBonus
      )
    );

    // Uncertain events must NOT automatically emit a kick marker
    if (confidence < 0.54) {
      return {
        classification: 'uncertain',
        accepted: false,
        confidence,
        reason: `Événement incertain (confiance ${(confidence * 100).toFixed(0)}% < 54%)`,
      };
    }

    return {
      classification: 'kick',
      accepted: true,
      confidence,
      reason:
        c.gridRole === 'beat'
          ? `Kick confirmé (${segLabel}, sub 35-95 Hz + flux transitoire)`
          : c.gridRole === 'half-beat'
          ? `Double-kick / contre-temps 1/8 confirmé (${segLabel})`
          : c.gridRole === 'sixteenth'
          ? `Kick syncopé 1/16 confirmé (${segLabel})`
          : `Kick hors-grille détecté par attaque acoustique (${segLabel})`,
    };
  };

  const diagnosticsList: KickCandidateDiagnostic[] = [];
  const acceptedKicks: number[] = [];

  for (const c of dedupedEval) {
    const verdict = classifyCandidate(c);
    diagnosticsList.push({
      sample: c.sample,
      timeSec: c.sample / sampleRate,
      segmentId: c.segment?.id,
      segmentLabel: c.segment?.label,
      gridRole: c.gridRole,
      classification: verdict.classification,
      accepted: verdict.accepted,
      confidence: verdict.confidence,
      reason: verdict.reason,
      attackShiftMs: c.attackShiftMs,
      features: c.features,
    });
    if (verdict.accepted) {
      acceptedKicks.push(c.sample);
    }
  }

  acceptedKicks.sort((a, b) => a - b);
  diagnosticsList.sort((a, b) => a.sample - b.sample);

  const dedupedKicks: number[] = [];
  for (const s of acceptedKicks) {
    if (dedupedKicks.length === 0 || s - dedupedKicks[dedupedKicks.length - 1] >= ms(85)) {
      dedupedKicks.push(s);
    }
  }

  const rejectedBass = diagnosticsList.filter((d) => !d.accepted && d.classification === 'bass').length;
  const rejectedSnare = diagnosticsList.filter((d) => !d.accepted && d.classification === 'snare').length;
  const rejectedClap = diagnosticsList.filter((d) => !d.accepted && d.classification === 'clap').length;
  const rejectedOtherPerc = diagnosticsList.filter((d) => !d.accepted && d.classification === 'other-perc').length;
  const rejectedUncertain = diagnosticsList.filter((d) => !d.accepted && d.classification === 'uncertain').length;
  const rejectedOther = diagnosticsList.filter((d) => !d.accepted && d.classification === 'other').length;
  const shifts = diagnosticsList.filter((d) => d.accepted).map((d) => d.attackShiftMs);
  const medianAttackShiftMs = shifts.length > 0 ? percentile(shifts, 0.5) : 0;

  return {
    kickSamples: dedupedKicks,
    tempoAnalysis,
    diagnostics: {
      mode: 'kicks',
      sampleRate,
      gridState: tempoAnalysis.gridState,
      hasTempoVariation: tempoAnalysis.hasTempoVariation,
      dominantBpm: tempoAnalysis.dominantBpm,
      bpmConfidence: tempoAnalysis.bpmConfidence,
      tempoDecisionReason: tempoAnalysis.tempoDecisionReason,
      octaveHypotheses: tempoAnalysis.octaveHypotheses,
      segments,
      candidateCount: diagnosticsList.length,
      acceptedKicks: dedupedKicks.length,
      rejectedBass,
      rejectedSnare,
      rejectedClap,
      rejectedOtherPerc,
      rejectedUncertain,
      rejectedOther,
      backbeatSnareParity,
      medianAttackShiftMs,
      candidates: diagnosticsList,
    },
  };
}
