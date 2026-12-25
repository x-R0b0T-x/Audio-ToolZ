import type { MusicalSegment, MusicalSegmentLabel } from './types';
import type { RhythmFeatureTrack } from './rhythmFeatures';

function meanRange(arr: Float32Array, a: number, b: number): number {
  const lo = Math.max(0, a);
  const hi = Math.min(arr.length, b);
  if (hi <= lo) return 0;
  let s = 0;
  for (let i = lo; i < hi; i++) s += arr[i];
  return s / (hi - lo);
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.max(0, Math.min(s.length - 1, Math.floor(s.length * p)))];
}

/**
 * Adaptive acoustic musical segmentation (Stage 2):
 * - No fixed segment duration: boundaries are placed ONLY at genuine structural/timbral
 *   changes detected by a multi-scale self-contrast novelty curve (~2.5s min segment).
 * - Preserves gradual transitions (flags buildup / transition slopes).
 * - Classifies each segment strictly from measured acoustic evidence (silence, intro,
 *   buildup, rhythmic, drop, break, bass-only, instrumental, outro).
 */
export function segmentTrackAdaptively(feat: RhythmFeatureTrack): MusicalSegment[] {
  const { numFrames, frameRate, hopSize, totalSamples, sampleRate } = feat;
  if (numFrames < 8) return [];

  const durationSec = totalSamples / sampleRate;
  // For very short clips (< 5 s), return one single coherent segment
  if (durationSec < 5.0) {
    return [buildSegment(0, 0, numFrames, feat, durationSec, 0, 1)];
  }

  // Step 1: Compress frame timelines into ~0.25s super-frames (4 Hz) for fast structural novelty
  const sfFrames = Math.max(1, Math.round(frameRate * 0.25));
  const numSf = Math.max(1, Math.floor(numFrames / sfFrames));
  const sfDim = 6;
  const sfVec = new Float32Array(numSf * sfDim);

  // Track-wide normalization factors
  const rmsSamples: number[] = [];
  const subSamples: number[] = [];
  const onsetSamples: number[] = [];
  for (let i = 0; i < numFrames; i += Math.max(1, Math.floor(numFrames / 400))) {
    rmsSamples.push(feat.rms[i]);
    subSamples.push(feat.subEnergy[i]);
    onsetSamples.push(feat.onsetLow[i]);
  }
  const refRms = Math.max(1e-5, percentile(rmsSamples, 0.85));
  const refSub = Math.max(1e-5, percentile(subSamples, 0.85));
  const refOnset = Math.max(1e-5, percentile(onsetSamples, 0.85));

  for (let s = 0; s < numSf; s++) {
    const a = s * sfFrames;
    const b = Math.min(numFrames, a + sfFrames);
    const base = s * sfDim;
    sfVec[base + 0] = Math.min(2, meanRange(feat.rms, a, b) / refRms);
    sfVec[base + 1] = Math.min(2, meanRange(feat.subEnergy, a, b) / refSub);
    sfVec[base + 2] = Math.min(2, meanRange(feat.onsetLow, a, b) / refOnset);
    sfVec[base + 3] = meanRange(feat.percussiveRatio, a, b);
    sfVec[base + 4] = Math.min(1, meanRange(feat.spectralCentroidHz, a, b) / 4000);
    sfVec[base + 5] = meanRange(feat.highFlatness, a, b);
  }

  // Step 2: Multi-scale structural novelty (contrast between left & right windows of ±2.0s and ±4.0s)
  const novelty = new Float32Array(numSf);
  const scales = [8, 16]; // 2.0s and 4.0s in 0.25s super-frames
  const leftAvg = new Float32Array(sfDim);
  const rightAvg = new Float32Array(sfDim);

  for (const halfW of scales) {
    for (let s = halfW; s < numSf - halfW; s++) {
      leftAvg.fill(0);
      rightAvg.fill(0);
      for (let j = s - halfW; j < s; j++) {
        const off = j * sfDim;
        for (let d = 0; d < sfDim; d++) leftAvg[d] += sfVec[off + d];
      }
      for (let j = s; j < s + halfW; j++) {
        const off = j * sfDim;
        for (let d = 0; d < sfDim; d++) rightAvg[d] += sfVec[off + d];
      }
      let distSq = 0;
      const inv = 1 / halfW;
      for (let d = 0; d < sfDim; d++) {
        const diff = (rightAvg[d] - leftAvg[d]) * inv;
        distSq += diff * diff;
      }
      novelty[s] += Math.sqrt(distSq) / scales.length;
    }
  }

  // Step 3: Adaptive peak-picking on novelty (minimum segment length = 2.5s = 10 super-frames)
  const minGapSf = 10;
  const novValues: number[] = [];
  for (let s = 0; s < numSf; s++) if (novelty[s] > 0) novValues.push(novelty[s]);
  const novMed = percentile(novValues, 0.5);
  const novP85 = percentile(novValues, 0.85);
  const novThresh = Math.max(0.28, novMed + (novP85 - novMed) * 0.72);

  const boundariesSf: number[] = [0];
  for (let s = minGapSf; s < numSf - minGapSf; s++) {
    const v = novelty[s];
    if (v < novThresh) continue;
    let isLocalMax = true;
    for (let j = Math.max(0, s - 4); j <= Math.min(numSf - 1, s + 4); j++) {
      if (novelty[j] > v) {
        isLocalMax = false;
        break;
      }
    }
    if (!isLocalMax) continue;
    if (s - boundariesSf[boundariesSf.length - 1] >= minGapSf) {
      boundariesSf.push(s);
    } else if (v > novelty[boundariesSf[boundariesSf.length - 1]]) {
      boundariesSf[boundariesSf.length - 1] = s;
    }
  }
  boundariesSf.push(numSf);

  // Convert super-frame boundaries to STFT frames & build preliminary segment stats
  const rawSegments: MusicalSegment[] = [];
  for (let i = 0; i + 1 < boundariesSf.length; i++) {
    const fStart = boundariesSf[i] * sfFrames;
    const fEnd = i + 1 === boundariesSf.length - 1 ? numFrames : Math.min(numFrames, boundariesSf[i + 1] * sfFrames);
    if (fEnd <= fStart) continue;
    rawSegments.push(buildSegment(i, fStart, fEnd, feat, durationSec, i, boundariesSf.length - 1));
  }

  // Step 4: Relative classification across all segments (drop vs rhythmic vs break vs bass-only vs buildup vs intro/outro)
  const activeSegs = rawSegments.filter((s) => s.energy > refRms * 0.12);
  const maxEnergy = Math.max(1e-5, ...activeSegs.map((s) => s.energy));
  const maxSub = Math.max(1e-5, ...activeSegs.map((s) => s.subEnergy));
  const maxPerc = Math.max(1e-5, ...activeSegs.map((s) => s.percussiveDensity));
  const maxOnsetDens = Math.max(0.5, ...activeSegs.map((s) => s.onsetDensityPerSec));

  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i];
    const relE = seg.energy / maxEnergy;
    const relSub = seg.subEnergy / maxSub;
    const relPerc = seg.percussiveDensity / maxPerc;
    const relOnset = seg.onsetDensityPerSec / maxOnsetDens;

    // Measure internal energy slope to detect gradual buildup / transition
    const fA = Math.floor(seg.startSample / hopSize);
    const fB = Math.min(numFrames, Math.ceil(seg.endSample / hopSize));
    const mid = (fA + fB) >> 1;
    const firstHalfE = meanRange(feat.rms, fA, mid);
    const secondHalfE = meanRange(feat.rms, mid, fB);
    const firstHalfCent = meanRange(feat.spectralCentroidHz, fA, mid);
    const secondHalfCent = meanRange(feat.spectralCentroidHz, mid, fB);
    const risingSlope =
      firstHalfE > 1e-5 && secondHalfE / firstHalfE >= 1.28 && secondHalfCent >= firstHalfCent * 1.08;
    const fallingSlope = firstHalfE > 1e-5 && secondHalfE / firstHalfE <= 0.72;

    seg.isTransition = risingSlope || fallingSlope;

    let label: MusicalSegmentLabel = 'rhythmic';
    let confidence = 0.75;

    if (relE < 0.12) {
      label = 'silence';
      confidence = 0.95;
    } else if (i === 0 && rawSegments.length > 1 && (relSub < 0.45 || relPerc < 0.5) && seg.endSec <= Math.max(30, durationSec * 0.28)) {
      label = risingSlope ? 'buildup' : 'intro';
      confidence = 0.8;
    } else if (i === rawSegments.length - 1 && rawSegments.length > 1 && (fallingSlope || (relE < 0.55 && relPerc < 0.55))) {
      label = 'outro';
      confidence = 0.8;
    } else if (risingSlope && relSub < 0.72 && i + 1 < rawSegments.length && rawSegments[i + 1].energy > seg.energy * 1.15) {
      label = 'buildup';
      confidence = 0.78;
    } else if (relSub >= 0.48 && seg.harmonicRatio >= 0.62 && relPerc < 0.52) {
      label = 'bass-only';
      confidence = 0.82;
    } else if (relPerc < 0.42 && relSub < 0.45) {
      label = relE >= 0.45 ? 'instrumental' : 'break';
      confidence = 0.76;
    } else if (relE >= 0.82 && relSub >= 0.75 && relPerc >= 0.72 && relOnset >= 0.6) {
      label = 'drop';
      confidence = 0.84;
    } else {
      label = 'rhythmic';
      confidence = 0.78;
    }

    seg.label = label;
    seg.confidence = confidence;
  }

  return rawSegments;
}

function buildSegment(
  id: number,
  fStart: number,
  fEnd: number,
  feat: RhythmFeatureTrack,
  _durationSec: number,
  _idx: number,
  _count: number
): MusicalSegment {
  const startSample = fStart * feat.hopSize;
  const endSample = Math.min(feat.totalSamples, fEnd * feat.hopSize);
  const durSec = Math.max(0.01, (endSample - startSample) / feat.sampleRate);

  const energy = meanRange(feat.rms, fStart, fEnd);
  const subEnergy = meanRange(feat.subEnergy, fStart, fEnd);
  const percussiveDensity = meanRange(feat.percussiveRatio, fStart, fEnd);
  const harmMean = meanRange(feat.harmTotal, fStart, fEnd);
  const percMean =
    meanRange(feat.percSub, fStart, fEnd) +
    meanRange(feat.percBody, fStart, fEnd) +
    meanRange(feat.percHigh, fStart, fEnd);
  const harmonicRatio = harmMean / (harmMean + percMean + 1e-9);
  const spectralCentroidHz = meanRange(feat.spectralCentroidHz, fStart, fEnd);

  // Count distinct local onset peaks inside segment to measure rhythmic density (events/sec)
  const meanOn = meanRange(feat.onsetLow, fStart, fEnd);
  const thresh = Math.max(0.015, meanOn * 1.45);
  const minPeakGap = Math.max(2, Math.round(feat.frameRate * 0.12));
  let peakCount = 0;
  let lastPeak = -minPeakGap;
  for (let f = Math.max(1, fStart); f < Math.min(feat.numFrames - 1, fEnd); f++) {
    const v = feat.onsetLow[f];
    if (
      v >= thresh &&
      v >= feat.onsetLow[f - 1] &&
      v >= feat.onsetLow[f + 1] &&
      f - lastPeak >= minPeakGap
    ) {
      peakCount++;
      lastPeak = f;
    }
  }

  return {
    id,
    startSample,
    endSample,
    startSec: startSample / feat.sampleRate,
    endSec: endSample / feat.sampleRate,
    label: 'rhythmic',
    energy,
    subEnergy,
    percussiveDensity,
    harmonicRatio,
    onsetDensityPerSec: peakCount / durSec,
    spectralCentroidHz,
    isTransition: false,
    localBpm: 0,
    localBpmConfidence: 0,
    confidence: 0.7,
  };
}
