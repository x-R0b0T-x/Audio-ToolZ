import type {
  AudioSelection,
  AudioStats,
  BpmDetectionResult,
  FadeCurve,
  FadeDirection,
  KickCandidateClass,
  KickCandidateDiagnostic,
  MusicalSegment,
  TempoOctaveHypothesis,
} from './types';
import { refineKickAttackSingle } from './kickAttack';
import { extractIntegralRhythmFeatures } from './rhythmFeatures';
import { segmentTrackAdaptively } from './musicalSegmentation';

export function cloneChannels(channels: Float32Array[]): Float32Array[] {
  return channels.map((ch) => new Float32Array(ch));
}

export function clampSelection(
  selection: AudioSelection,
  totalSamples: number
): AudioSelection {
  const start = Math.max(0, Math.min(totalSamples, Math.round(selection.startSample)));
  const end = Math.max(0, Math.min(totalSamples, Math.round(selection.endSample)));
  return start <= end
    ? { startSample: start, endSample: end }
    : { startSample: end, endSample: start };
}

/**
 * Returns the effective sample range to process:
 * if a range is selected (end > start), use it; otherwise process the entire file.
 */
export function resolveTargetRange(
  selection: AudioSelection,
  totalSamples: number
): { start: number; end: number; isWholeFile: boolean } {
  const clamped = clampSelection(selection, totalSamples);
  if (clamped.endSample > clamped.startSample) {
    return { start: clamped.startSample, end: clamped.endSample, isWholeFile: false };
  }
  return { start: 0, end: totalSamples, isWholeFile: true };
}

export function copyRange(
  channels: Float32Array[],
  startSample: number,
  endSample: number
): Float32Array[] {
  const len = Math.max(0, endSample - startSample);
  return channels.map((ch) => {
    const slice = new Float32Array(len);
    if (len > 0) {
      slice.set(ch.subarray(startSample, endSample));
    }
    return slice;
  });
}

export function cutRange(
  channels: Float32Array[],
  startSample: number,
  endSample: number
): { channels: Float32Array[]; copied: Float32Array[]; cursorSample: number } {
  const total = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(total, startSample));
  const end = Math.max(start, Math.min(total, endSample));
  const copied = copyRange(channels, start, end);
  const removedLen = end - start;
  const nextLen = total - removedLen;

  const nextChannels = channels.map((ch) => {
    const out = new Float32Array(nextLen);
    if (start > 0) {
      out.set(ch.subarray(0, start), 0);
    }
    if (end < total) {
      out.set(ch.subarray(end), start);
    }
    return out;
  });

  return { channels: nextChannels, copied, cursorSample: start };
}

export function pasteAt(
  channels: Float32Array[],
  clipboard: Float32Array[],
  insertSample: number,
  replaceEndSample?: number
): { channels: Float32Array[]; selection: AudioSelection } {
  if (clipboard.length === 0 || (clipboard[0]?.length ?? 0) === 0) {
    return {
      channels: cloneChannels(channels),
      selection: { startSample: insertSample, endSample: insertSample },
    };
  }

  const total = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(total, insertSample));
  const end =
    replaceEndSample !== undefined
      ? Math.max(start, Math.min(total, replaceEndSample))
      : start;
  const clipLen = clipboard[0].length;
  const nextLen = start + clipLen + (total - end);

  const nextChannels = channels.map((ch, idx) => {
    const clipCh = clipboard[Math.min(idx, clipboard.length - 1)];
    const out = new Float32Array(nextLen);
    if (start > 0) {
      out.set(ch.subarray(0, start), 0);
    }
    out.set(clipCh, start);
    if (end < total) {
      out.set(ch.subarray(end), start + clipLen);
    }
    return out;
  });

  return {
    channels: nextChannels,
    selection: { startSample: start, endSample: start + clipLen },
  };
}

export function silenceRange(
  channels: Float32Array[],
  startSample: number,
  endSample: number
): Float32Array[] {
  const total = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(total, startSample));
  const end = Math.max(start, Math.min(total, endSample));
  return channels.map((ch) => {
    const out = new Float32Array(ch);
    out.fill(0, start, end);
    return out;
  });
}

export function trimToRange(
  channels: Float32Array[],
  startSample: number,
  endSample: number
): Float32Array[] {
  return copyRange(channels, startSample, endSample);
}

export function dbToLinear(db: number): number {
  if (db <= -96) return 0;
  return Math.pow(10, db / 20);
}

export function linearToDb(linear: number): number {
  if (linear <= 1e-6) return -96;
  return 20 * Math.log10(linear);
}

export function applyVolume(
  channels: Float32Array[],
  startSample: number,
  endSample: number,
  gainDb: number,
  clampOutput = true
): Float32Array[] {
  const gain = dbToLinear(gainDb);
  const total = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(total, startSample));
  const end = Math.max(start, Math.min(total, endSample));

  return channels.map((ch) => {
    const out = new Float32Array(ch);
    for (let i = start; i < end; i++) {
      let val = out[i] * gain;
      if (clampOutput) {
        if (val > 1) val = 1;
        else if (val < -1) val = -1;
      }
      out[i] = val;
    }
    return out;
  });
}

export function normalizeChannels(
  channels: Float32Array[],
  startSample: number,
  endSample: number,
  targetPeakDb: number
): { channels: Float32Array[]; appliedGainDb: number } {
  const total = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(total, startSample));
  const end = Math.max(start, Math.min(total, endSample));

  let maxPeak = 0;
  for (const ch of channels) {
    for (let i = start; i < end; i++) {
      const a = Math.abs(ch[i]);
      if (a > maxPeak) maxPeak = a;
    }
  }

  if (maxPeak < 1e-7) {
    return { channels: cloneChannels(channels), appliedGainDb: 0 };
  }

  const targetLinear = Math.min(1, dbToLinear(targetPeakDb));
  const multiplier = targetLinear / maxPeak;
  const appliedGainDb = linearToDb(multiplier);

  const outChannels = channels.map((ch) => {
    const out = new Float32Array(ch);
    for (let i = start; i < end; i++) {
      out[i] = Math.max(-1, Math.min(1, out[i] * multiplier));
    }
    return out;
  });

  return { channels: outChannels, appliedGainDb };
}

export function computeFadeGain(
  progress: number,
  direction: FadeDirection,
  curve: FadeCurve
): number {
  const t = Math.max(0, Math.min(1, progress));
  const x = direction === 'in' ? t : 1 - t;
  switch (curve) {
    case 'linear':
      return x;
    case 'exponential':
      return x * x;
    case 'scurve':
      return 0.5 - 0.5 * Math.cos(Math.PI * x);
  }
}

export function applyFade(
  channels: Float32Array[],
  startSample: number,
  endSample: number,
  direction: FadeDirection,
  curve: FadeCurve
): Float32Array[] {
  const total = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(total, startSample));
  const end = Math.max(start, Math.min(total, endSample));
  const len = end - start;
  if (len <= 1) return cloneChannels(channels);

  return channels.map((ch) => {
    const out = new Float32Array(ch);
    for (let i = 0; i < len; i++) {
      const g = computeFadeGain(i / (len - 1), direction, curve);
      out[start + i] *= g;
    }
    return out;
  });
}

/**
 * Cubic Hermite interpolation resampling of a single channel.
 * factor > 1.0 speeds up (shorter output), factor < 1.0 slows down (longer output).
 */
export function resampleChannelCubic(
  input: Float32Array,
  speedRatio: number
): Float32Array {
  if (input.length === 0 || Math.abs(speedRatio - 1) < 1e-5) {
    return new Float32Array(input);
  }
  const outLen = Math.max(1, Math.round(input.length / speedRatio));
  const out = new Float32Array(outLen);
  const last = input.length - 1;

  for (let i = 0; i < outLen; i++) {
    const pos = i * speedRatio;
    const idx = Math.floor(pos);
    const frac = pos - idx;

    const y0 = input[Math.max(0, idx - 1)];
    const y1 = input[Math.min(last, idx)];
    const y2 = input[Math.min(last, idx + 1)];
    const y3 = input[Math.min(last, idx + 2)];

    const c0 = y1;
    const c1 = 0.5 * (y2 - y0);
    const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);

    const val = ((c3 * frac + c2) * frac + c1) * frac + c0;
    out[i] = Math.max(-1, Math.min(1, val));
  }
  return out;
}

/**
 * WSOLA (Waveform Similarity Overlap-Add) time-stretching for a single channel.
 * timeScale > 1.0 = faster (shorter output); timeScale < 1.0 = slower (longer output),
 * while preserving original pitch.
 */
export function timeStretchWSOLA(
  input: Float32Array,
  sampleRate: number,
  timeScale: number
): Float32Array {
  if (input.length < 256 || Math.abs(timeScale - 1) < 1e-4) {
    return new Float32Array(input);
  }

  const winSize = Math.max(256, Math.round(sampleRate * 0.045) & ~1); // ~45ms Hann window
  const halfWin = winSize >> 1;
  const searchRadius = Math.max(32, Math.round(sampleRate * 0.012)); // +/-12ms similarity search
  const targetLen = Math.max(1, Math.round(input.length / timeScale));
  const output = new Float32Array(targetLen);
  const norm = new Float32Array(targetLen);

  // Precompute Hann window
  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  // Copy initial half-window
  const initCopy = Math.min(winSize, input.length, targetLen);
  for (let i = 0; i < initCopy; i++) {
    output[i] += input[i] * hann[i];
    norm[i] += hann[i];
  }

  const synHop = halfWin;
  let synPos = synHop;

  while (synPos < targetLen) {
    const idealAnaPos = Math.round(synPos * timeScale);
    let bestAnaPos = Math.max(0, Math.min(input.length - 1, idealAnaPos));

    // Find best cross-correlation alignment against already-written tail in output
    const overlapCheck = Math.min(halfWin, targetLen - synPos);
    if (overlapCheck > 16 && idealAnaPos > searchRadius && idealAnaPos + winSize + searchRadius < input.length) {
      let bestCorr = -Infinity;
      const minOffset = Math.max(0, idealAnaPos - searchRadius);
      const maxOffset = Math.min(input.length - winSize, idealAnaPos + searchRadius);

      for (let cand = minOffset; cand <= maxOffset; cand += 2) {
        let corr = 0;
        let energyA = 0;
        let energyB = 0;
        for (let k = 0; k < overlapCheck; k += 2) {
          const a = output[synPos + k] / Math.max(1e-4, norm[synPos + k]);
          const b = input[cand + k];
          corr += a * b;
          energyA += a * a;
          energyB += b * b;
        }
        const denom = Math.sqrt(energyA * energyB) + 1e-8;
        const score = corr / denom;
        if (score > bestCorr) {
          bestCorr = score;
          bestAnaPos = cand;
        }
      }
    }

    const availIn = Math.min(winSize, input.length - bestAnaPos);
    const availOut = Math.min(winSize, targetLen - synPos);
    const count = Math.min(availIn, availOut);

    for (let i = 0; i < count; i++) {
      const w = hann[i];
      output[synPos + i] += input[bestAnaPos + i] * w;
      norm[synPos + i] += w;
    }

    synPos += synHop;
  }

  for (let i = 0; i < targetLen; i++) {
    if (norm[i] > 1e-4) {
      output[i] = Math.max(-1, Math.min(1, output[i] / norm[i]));
    }
  }

  return output;
}

/**
 * Applies speed and pitch changes to a selected range (or whole file).
 * - speedRatio: 0.25 to 4.0 (2.0 = twice as fast / half duration)
 * - pitchSemitones: -12 to +12
 * - preservePitch: when true, speed changes keep pitch constant via WSOLA
 */
export function applySpeedAndPitch(
  channels: Float32Array[],
  sampleRate: number,
  startSample: number,
  endSample: number,
  speedRatio: number,
  pitchSemitones: number,
  preservePitch: boolean
): { channels: Float32Array[]; selection: AudioSelection } {
  const total = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(total, startSample));
  const end = Math.max(start, Math.min(total, endSample));
  const segmentLen = end - start;
  if (segmentLen <= 0) {
    return {
      channels: cloneChannels(channels),
      selection: { startSample: start, endSample: end },
    };
  }

  const pitchFactor = Math.pow(2, pitchSemitones / 12);

  const processedSegments = channels.map((ch) => {
    const seg = ch.subarray(start, end);
    if (!preservePitch && Math.abs(pitchSemitones) < 1e-4) {
      // Classic tape speed: resampling changes both speed and pitch together
      return resampleChannelCubic(seg, speedRatio);
    }

    // Independent control:
    // 1. Resample by pitchFactor (shifts pitch by pitchSemitones, alters duration by 1/pitchFactor)
    // 2. Time-stretch so final duration matches segmentLen / speedRatio
    let working = Math.abs(pitchFactor - 1) > 1e-4 ? resampleChannelCubic(seg, pitchFactor) : new Float32Array(seg);
    const stretchNeeded = preservePitch
      ? speedRatio / pitchFactor
      : 1 / pitchFactor;

    if (Math.abs(stretchNeeded - 1) > 1e-4) {
      working = timeStretchWSOLA(working, sampleRate, stretchNeeded);
    }
    return working;
  });

  const newSegLen = processedSegments[0].length;
  const nextTotal = start + newSegLen + (total - end);

  const nextChannels = channels.map((ch, idx) => {
    const out = new Float32Array(nextTotal);
    if (start > 0) out.set(ch.subarray(0, start), 0);
    out.set(processedSegments[idx], start);
    if (end < total) out.set(ch.subarray(end), start + newSegLen);
    return out;
  });

  return {
    channels: nextChannels,
    selection: { startSample: start, endSample: start + newSegLen },
  };
}

export interface PeakPair {
  min: number;
  max: number;
  rms: number;
}

export function computeWaveformPeaks(
  channelData: Float32Array,
  startSample: number,
  endSample: number,
  buckets: number
): PeakPair[] {
  const len = Math.max(0, endSample - startSample);
  if (len === 0 || buckets <= 0) return [];

  const result: PeakPair[] = new Array(buckets);
  const samplesPerBucket = len / buckets;

  for (let b = 0; b < buckets; b++) {
    const s0 = startSample + Math.floor(b * samplesPerBucket);
    const s1 = Math.min(
      channelData.length,
      Math.max(s0 + 1, startSample + Math.floor((b + 1) * samplesPerBucket))
    );
    let min = 1;
    let max = -1;
    let sumSq = 0;
    const step = Math.max(1, Math.floor((s1 - s0) / 128));
    let count = 0;

    for (let i = s0; i < s1; i += step) {
      const v = channelData[i];
      if (v < min) min = v;
      if (v > max) max = v;
      sumSq += v * v;
      count++;
    }
    if (count === 0) {
      result[b] = { min: 0, max: 0, rms: 0 };
    } else {
      result[b] = { min, max, rms: Math.sqrt(sumSq / count) };
    }
  }
  return result;
}

export function analyzeAudioStats(
  channels: Float32Array[],
  sampleRate: number,
  startSample?: number,
  endSample?: number
): AudioStats {
  const total = channels[0]?.length ?? 0;
  const start = startSample ?? 0;
  const end = endSample ?? total;
  const len = Math.max(0, end - start);

  let peakLinear = 0;
  let sumSq = 0;
  let sum = 0;
  let clippedSamples = 0;
  let count = 0;

  for (const ch of channels) {
    for (let i = start; i < end; i++) {
      const v = ch[i];
      const a = Math.abs(v);
      if (a > peakLinear) peakLinear = a;
      if (a >= 0.9999) clippedSamples++;
      sumSq += v * v;
      sum += v;
      count++;
    }
  }

  const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
  const dcOffset = count > 0 ? sum / count : 0;

  return {
    durationSeconds: sampleRate > 0 ? len / sampleRate : 0,
    totalSamples: len,
    sampleRate,
    channelCount: channels.length,
    peakLinear,
    peakDb: linearToDb(peakLinear),
    rmsDb: linearToDb(rms),
    dcOffset,
    clippedSamples,
  };
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.000';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds - Math.floor(seconds)) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/**
 * Generates a musical 10-second stereo demo track so Audio Toolz is immediately
 * playable and testable on first load with zero network requests.
 */
export function generateDemoTrack(sampleRate = 44100): Float32Array[] {
  const durationSec = 10;
  const total = sampleRate * durationSec;
  const left = new Float32Array(total);
  const right = new Float32Array(total);

  // Warm minor7/add9 arpeggio chord progression
  const chords = [
    [220.0, 261.63, 329.63, 392.0], // Am7
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [196.0, 246.94, 293.66, 392.0], // G6
    [164.81, 196.0, 246.94, 329.63], // Em7
  ];

  const chordDur = 2.5;
  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.min(3, Math.floor(t / chordDur));
    const localT = t - chordIdx * chordDur;
    const chord = chords[chordIdx];

    // Pad envelope
    const padEnv =
      Math.min(1, localT / 0.12) * Math.exp(-localT * 0.45);

    let padL = 0;
    let padR = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = chord[n];
      const detune = n % 2 === 0 ? 1.002 : 0.998;
      const oscL = Math.sin(2 * Math.PI * freq * t) + 0.18 * Math.sin(4 * Math.PI * freq * t);
      const oscR = Math.sin(2 * Math.PI * freq * detune * t + 0.4) + 0.18 * Math.sin(4 * Math.PI * freq * detune * t);
      padL += oscL * 0.11;
      padR += oscR * 0.11;
    }

    // Subtle rhythmic pluck every 0.3125s (16th/8th feel at ~96 BPM)
    const beatPeriod = 0.3125;
    const beatIdx = Math.floor(t / beatPeriod);
    const beatT = t - beatIdx * beatPeriod;
    const pluckFreq = chord[beatIdx % chord.length] * 2;
    const pluckEnv = Math.exp(-beatT * 14);
    const pluck = Math.sin(2 * Math.PI * pluckFreq * t) * pluckEnv * 0.18;
    const pan = (beatIdx % 2 === 0) ? 0.65 : 0.35;

    // Gentle soft kick pulse every 0.625s
    const kickPeriod = 0.625;
    const kickT = t % kickPeriod;
    const kickFreq = 55 + 95 * Math.exp(-kickT * 28);
    const kick = Math.sin(2 * Math.PI * kickFreq * kickT) * Math.exp(-kickT * 12) * 0.25;

    // Overall intro/outro smoothing
    const masterEnv =
      Math.min(1, t / 0.05) * Math.min(1, (durationSec - t) / 0.15);

    left[i] = Math.max(-0.95, Math.min(0.95, (padL * padEnv + pluck * pan + kick) * masterEnv));
    right[i] = Math.max(-0.95, Math.min(0.95, (padR * padEnv + pluck * (1 - pan) + kick) * masterEnv));
  }

  return [left, right];
}

interface GlobalPulseAnalysis {
  bpm: number;
  confidence: number;
  gridState: 'locked' | 'variable' | 'weak' | 'none';
  hasTempoVariation: boolean;
  tempoDecisionReason: string;
  octaveHypotheses: TempoOctaveHypothesis[];
  segments: MusicalSegment[];
  beatSamples: number[];
  kickSamples: number[];
  firstBeatSample: number;
  monoFull: Float32Array;
}

/**
 * Shared Integral Musical Pulse & Beat Grid Engine (used by BOTH Mode 1 and Mode 2):
 * 1. Performs integral full-track STFT/HPSS analysis + adaptive structural segmentation
 *    (drops, rhythmic grooves, breaks, intros, outros, buildups, silences).
 * 2. Computes 1 ms zero-lag multi-band envelopes across 100% of the track.
 * 3. Selects distributed reliable rhythmic blocks across ALL stable rhythmic/drop zones
 *    (excluding breaks, silences, and chaotic transitions/rolls from the primary tempo vote).
 * 4. Resolves the principal musical pulse (65..300 BPM) via weighted multi-zone ACF +
 *    IOI histogram + Gaussian-kernel comb + explicit musical octave disambiguation
 *    (half / base / double), exposing uncertainty when hypotheses remain close.
 * 5. Locks the global beat grid via full-track phase-lock walk + 3-pass MAD regression +
 *    adaptive causal attack-start phase alignment (zero fixed offset).
 */
function analyzeGlobalPulseAndGrid(
  channels: Float32Array[],
  sampleRate: number
): GlobalPulseAnalysis {
  const total = channels[0]?.length ?? 0;
  const emptyResult = (monoFull = new Float32Array(0)): GlobalPulseAnalysis => ({
    bpm: 0,
    confidence: 0,
    gridState: 'none',
    hasTempoVariation: false,
    tempoDecisionReason: 'Signal trop court ou silencieux',
    octaveHypotheses: [],
    segments: [],
    beatSamples: [],
    kickSamples: [],
    firstBeatSample: 0,
    monoFull,
  });

  if (total < sampleRate * 1.5 || sampleRate <= 0) {
    return emptyResult();
  }

  const numCh = channels.length;
  const monoFull = new Float32Array(total);
  let globalMaxAbs = 0;
  for (let i = 0; i < total; i++) {
    let s = 0;
    for (let c = 0; c < numCh; c++) s += channels[c][i];
    const m = s / numCh;
    monoFull[i] = m;
    const a = Math.abs(m);
    if (a > globalMaxAbs) globalMaxAbs = a;
  }

  if (globalMaxAbs < 1e-4) {
    return emptyResult(monoFull);
  }

  // Stage 1: Integral full-track spectral analysis + adaptive musical segmentation
  const integralFeatures = extractIntegralRhythmFeatures(monoFull, sampleRate);
  const segments = segmentTrackAdaptively(integralFeatures);

  // Zero-lag 3-band splitting at sample rate:
  // - Sub (< 170 Hz): kick fundamental weight (for groove & tempo confidence)
  // - Punch (170..1400 Hz): immediate beater impact with < 1 ms latency
  // - High (> 2800 Hz): hi-hats / cymbals / air (suppressed so 8th-note hats never double BPM)
  const aSub = 1 - Math.exp((-2 * Math.PI * 170) / sampleRate);
  const aMid = 1 - Math.exp((-2 * Math.PI * 1400) / sampleRate);
  const aHiCut = 1 - Math.exp((-2 * Math.PI * 2800) / sampleRate);

  const hop = Math.max(8, Math.round(sampleRate * 0.001)); // 1 ms surgical frames (1000 Hz)
  const envRate = sampleRate / hop;
  const totalFrames = Math.floor(total / hop);
  if (totalFrames < 180) {
    return emptyResult(monoFull);
  }

  const subRmsFull = new Float32Array(totalFrames);
  const punchRmsFull = new Float32Array(totalFrames);
  const highRmsFull = new Float32Array(totalFrames);
  const peakEnvFull = new Float32Array(totalFrames);

  let s1 = 0;
  let s2 = 0;
  let m1 = 0;
  let h1 = 0;

  for (let f = 0; f < totalFrames; f++) {
    const base = f * hop;
    let sumSub = 0;
    let sumPunch = 0;
    let sumHigh = 0;
    let maxFramePeak = 0;
    for (let i = 0; i < hop; i++) {
      const x = monoFull[base + i];
      const ax = Math.abs(x);
      if (ax > maxFramePeak) maxFramePeak = ax;

      s1 += aSub * (x - s1);
      s2 += aSub * (s1 - s2);
      m1 += aMid * (x - m1);
      h1 += aHiCut * (x - h1);

      const sub = s2;
      const punch = m1 - s1;
      const high = x - h1;

      sumSub += sub * sub;
      sumPunch += punch * punch;
      sumHigh += high * high;
    }
    subRmsFull[f] = Math.sqrt(sumSub / hop);
    punchRmsFull[f] = Math.sqrt(sumPunch / hop);
    highRmsFull[f] = Math.sqrt(sumHigh / hop);
    peakEnvFull[f] = maxFramePeak;
  }

  // Dual onset curves at 1 ms resolution:
  // - onsetFull: tempo/kick stability curve (Sub + Punch + Peak)
  // - attackEdgeFull: zero-lag leading attack transient curve [0..+2ms] vs [-14ms..-2ms]
  const preFrames = Math.max(8, Math.round(envRate * 0.016));
  const preEdgeFrames = Math.max(6, Math.round(envRate * 0.012));
  const currFrames = Math.max(2, Math.round(envRate * 0.004));
  const edgeCurrFrames = Math.max(2, Math.round(envRate * 0.002));
  const onsetFull = new Float32Array(totalFrames);
  const attackEdgeFull = new Float32Array(totalFrames);
  const subOnsetFull = new Float32Array(totalFrames);
  const punchOnsetFull = new Float32Array(totalFrames);

  for (let f = preFrames; f < totalFrames - currFrames; f++) {
    let preSub = 0;
    let prePunch = 0;
    let preHigh = 0;
    let prePeak = 0;
    for (let j = f - preFrames; j < f; j++) {
      preSub += subRmsFull[j];
      prePunch += punchRmsFull[j];
      preHigh += highRmsFull[j];
      prePeak += peakEnvFull[j];
    }
    preSub /= preFrames;
    prePunch /= preFrames;
    preHigh /= preFrames;
    prePeak /= preFrames;

    let currSub = 0;
    let currPunch = 0;
    let currHigh = 0;
    let currPeak = 0;
    for (let j = f; j < f + currFrames; j++) {
      currSub += subRmsFull[j];
      currPunch += punchRmsFull[j];
      currHigh += highRmsFull[j];
      if (peakEnvFull[j] > currPeak) currPeak = peakEnvFull[j];
    }
    currSub /= currFrames;
    currPunch /= currFrames;
    currHigh /= currFrames;

    const dSub = Math.max(0, currSub - preSub * 0.9);
    const dPunch = Math.max(0, currPunch - prePunch * 0.92);
    const dPeak = Math.max(0, currPeak - prePeak * 0.88);
    const dHigh = Math.max(0, currHigh - preHigh * 0.95);

    const hatMask = Math.max(0, dHigh * 0.42 - (dSub * 0.65 + dPunch * 0.55));
    subOnsetFull[f] = dSub;
    punchOnsetFull[f] = dPunch;
    onsetFull[f] = Math.max(
      0,
      dSub * 0.44 + dPunch * 0.36 + dPeak * 0.24 - hatMask
    );

    // Tighter zero-lag leading attack edge ([f..f+2ms] vs [f-14ms..f-2ms])
    let edgePrePunch = 0;
    let edgePrePeak = 0;
    let edgePreHigh = 0;
    const eLo = Math.max(0, f - preEdgeFrames - 2);
    const eHi = Math.max(eLo + 1, f - 2);
    for (let j = eLo; j < eHi; j++) {
      edgePrePunch += punchRmsFull[j];
      edgePrePeak += peakEnvFull[j];
      edgePreHigh += highRmsFull[j];
    }
    const eCount = eHi - eLo;
    edgePrePunch /= eCount;
    edgePrePeak /= eCount;
    edgePreHigh /= eCount;

    let edgeCurrPunch = 0;
    let edgeCurrPeak = 0;
    let edgeCurrHigh = 0;
    for (let j = f; j < f + edgeCurrFrames; j++) {
      edgeCurrPunch += punchRmsFull[j];
      edgeCurrHigh += highRmsFull[j];
      if (peakEnvFull[j] > edgeCurrPeak) edgeCurrPeak = peakEnvFull[j];
    }
    edgeCurrPunch /= edgeCurrFrames;
    edgeCurrHigh /= edgeCurrFrames;

    const edPunch = Math.max(0, edgeCurrPunch - edgePrePunch * 1.05);
    const edPeak = Math.max(0, edgeCurrPeak - edgePrePeak * 1.05);
    const edHigh = Math.max(0, edgeCurrHigh - edgePreHigh * 1.02);
    const edHatMask = Math.max(0, edHigh * 0.45 - (dSub * 0.6 + edPunch * 0.65));
    attackEdgeFull[f] = Math.max(
      0,
      edPunch * 0.50 + edPeak * 0.40 + dSub * 0.14 - edHatMask
    );
  }

  // Stage 2: Build distributed reliable rhythmic blocks spanning 100% of the track
  // Exclude silence, breaks, bass-only, and chaotic transitions/buildups from primary tempo vote.
  const maxBlockFrames = Math.min(totalFrames, Math.round(envRate * 18));
  const minBlockFrames = Math.min(totalFrames, Math.round(envRate * 3.5));

  interface BlockSpec {
    startFrame: number;
    lenFrames: number;
    weight: number;
    segmentId: number;
  }

  const selectGlobalRhythmicBlocks = (): BlockSpec[] => {
    if (totalFrames <= maxBlockFrames * 1.15) {
      return [{ startFrame: 0, lenFrames: totalFrames, weight: 1.0, segmentId: 0 }];
    }

    const reliableSegs = segments.filter(
      (seg) =>
        (seg.label === 'drop' || seg.label === 'rhythmic') &&
        !seg.isTransition &&
        seg.endSec - seg.startSec >= 3.0
    );
    const fallbackSegs =
      reliableSegs.length > 0
        ? reliableSegs
        : segments.filter(
            (seg) =>
              seg.label !== 'silence' &&
              seg.label !== 'break' &&
              seg.label !== 'bass-only' &&
              seg.endSec - seg.startSec >= 2.5
          );

    const rawBlocks: BlockSpec[] = [];
    for (const seg of fallbackSegs) {
      const fStart = Math.max(0, Math.floor(seg.startSample / hop));
      const fEnd = Math.min(totalFrames, Math.floor(seg.endSample / hop));
      const segFrames = fEnd - fStart;
      if (segFrames < minBlockFrames) continue;

      const labelW = seg.label === 'drop' ? 1.0 : seg.label === 'rhythmic' ? 0.92 : 0.65;
      const nSub = Math.max(1, Math.min(3, Math.ceil(segFrames / maxBlockFrames)));
      const subLen = Math.min(maxBlockFrames, Math.floor(segFrames / nSub));
      for (let k = 0; k < nSub; k++) {
        const st = fStart + Math.floor((k * (segFrames - subLen)) / Math.max(1, nSub - 1));
        let sum = 0;
        let sumSq = 0;
        let sumSub = 0;
        for (let f = st; f < st + subLen; f++) {
          const v = onsetFull[f];
          sum += v;
          sumSq += v * v;
          sumSub += subRmsFull[f];
        }
        const meanOn = sum / Math.max(1, subLen);
        const rmsOn = Math.sqrt(sumSq / Math.max(1, subLen));
        const meanSub = sumSub / Math.max(1, subLen);
        const contrast = Math.min(4.5, rmsOn / (meanOn + 1e-12));
        const durWeight = Math.min(1.0, subLen / maxBlockFrames);
        const w = labelW * durWeight * (0.45 + 0.55 * Math.min(1, contrast / 2.2)) * Math.sqrt(meanSub + 1e-5);
        if (rmsOn > 1e-5) {
          rawBlocks.push({ startFrame: st, lenFrames: subLen, weight: w, segmentId: seg.id });
        }
      }
    }

    if (rawBlocks.length === 0) {
      // Fallback: evenly distributed scan across the entire track
      const step = Math.max(1, Math.round(envRate * 4));
      for (let st = 0; st + maxBlockFrames <= totalFrames; st += step) {
        let sum = 0;
        let sumSq = 0;
        let sumSub = 0;
        for (let f = st; f < st + maxBlockFrames; f++) {
          const v = onsetFull[f];
          sum += v;
          sumSq += v * v;
          sumSub += subRmsFull[f];
        }
        const rmsOn = Math.sqrt(sumSq / maxBlockFrames);
        const meanSub = sumSub / maxBlockFrames;
        const w = rmsOn * Math.sqrt(meanSub + 1e-5);
        if (w > 1e-6) {
          rawBlocks.push({ startFrame: st, lenFrames: maxBlockFrames, weight: w, segmentId: -1 });
        }
      }
    }

    if (rawBlocks.length === 0) {
      return [{ startFrame: 0, lenFrames: Math.min(totalFrames, maxBlockFrames), weight: 1, segmentId: 0 }];
    }

    // Keep up to 8 highest-quality blocks distributed across the entire track (no overlap)
    rawBlocks.sort((a, b) => b.weight - a.weight);
    const picked: BlockSpec[] = [];
    for (const blk of rawBlocks) {
      const overlaps = picked.some(
        (p) =>
          Math.max(p.startFrame, blk.startFrame) <
          Math.min(p.startFrame + p.lenFrames, blk.startFrame + blk.lenFrames) - blk.lenFrames * 0.25
      );
      if (!overlaps) {
        picked.push(blk);
        if (picked.length >= 8) break;
      }
    }
    picked.sort((a, b) => a.startFrame - b.startFrame);
    const sumW = picked.reduce((acc, b) => acc + b.weight, 0) || 1;
    return picked.map((b) => ({ ...b, weight: b.weight / sumW }));
  };

  const blockSpecs = selectGlobalRhythmicBlocks();
  // Build smoothed curves & discrete peak-picked kick events per block
  const refracFrames = Math.max(24, Math.round(envRate * 0.145)); // >300 BPM bursts merged cleanly
  const buildWindowData = (spec: BlockSpec) => {
    const startFrame = spec.startFrame;
    const len = Math.min(spec.lenFrames, totalFrames - startFrame);
    const raw = onsetFull.subarray(startFrame, startFrame + len);
    const subRaw = subOnsetFull.subarray(startFrame, startFrame + len);
    const subLevelRaw = subRmsFull.subarray(startFrame, startFrame + len);
    const punchRaw = punchOnsetFull.subarray(startFrame, startFrame + len);
    const highRaw = highRmsFull.subarray(startFrame, startFrame + len);
    const smooth = new Float32Array(len);
    let energy = 0;
    let avg = 0;
    let subAvg = 0;
    let punchAvg = 0;
    for (let f = 0; f < len; f++) {
      avg += raw[f];
      subAvg += subRaw[f];
      punchAvg += punchRaw[f];
      const a2 = f > 1 ? raw[f - 2] : raw[f];
      const a1 = f > 0 ? raw[f - 1] : raw[f];
      const b = raw[f];
      const c1 = f + 1 < len ? raw[f + 1] : raw[f];
      const c2 = f + 2 < len ? raw[f + 2] : raw[f];
      const v = 0.1 * a2 + 0.22 * a1 + 0.36 * b + 0.22 * c1 + 0.1 * c2;
      smooth[f] = v;
      energy += v * v;
    }
    avg /= Math.max(1, len);
    subAvg /= Math.max(1, len);
    punchAvg /= Math.max(1, len);
    // Local adaptive threshold peak-picking of genuine kick attack events
    const halfWin = Math.round(envRate * 0.35);
    const peaks: Array<{ frame: number; amp: number; subAmp: number; punchAmp: number }> = [];
    for (let f = 3; f < len - 3; f++) {
      const val = smooth[f];
      if (val <= avg * 0.85) continue;
      if (
        val >= smooth[f - 1] &&
        val >= smooth[f + 1] &&
        val >= smooth[f - 2] &&
        val >= smooth[f + 2] &&
        val >= smooth[f - 3] &&
        val >= smooth[f + 3]
      ) {
        const l0 = Math.max(0, f - halfWin);
        const l1 = Math.min(len - 1, f + halfWin);
        let lSum = 0;
        for (let k = l0; k <= l1; k++) lSum += smooth[k];
        const lMean = lSum / Math.max(1, l1 - l0 + 1);
        if (val >= lMean * 1.32 + avg * 0.25) {
          const prev = peaks[peaks.length - 1];
          if (prev && f - prev.frame < refracFrames) {
            if (val > prev.amp) {
              peaks[peaks.length - 1] = {
                frame: f,
                amp: val,
                subAmp: subRaw[f],
                punchAmp: punchRaw[f],
              };
            }
          } else {
            peaks.push({
              frame: f,
              amp: val,
              subAmp: subRaw[f],
              punchAmp: punchRaw[f],
            });
          }
        }
      }
    }
    return {
      startFrame,
      len,
      weight: spec.weight,
      raw,
      subRaw,
      subLevelRaw,
      punchRaw,
      highRaw,
      smooth,
      energy,
      avg,
      subAvg,
      punchAvg,
      peaks,
    };
  };
  const windows = blockSpecs.map(buildWindowData);
  const primaryWin = windows.reduce((best, w) => (w.weight > best.weight ? w : best), windows[0]);
  const primaryStart = primaryWin.startFrame;
  if (primaryWin.energy < 1e-10 || primaryWin.avg < 1e-7) {
    return emptyResult(monoFull);
  }
  const minBpm = 65;
  const maxBpm = 300;
  // Compute weighted global ACF on 2 ms downsampled stride across ALL reliable blocks
  const ds = 2;
  const dsRate = envRate / ds;
  const dsWindows = windows.map((w) => {
    const dsLen = Math.floor(w.len / ds);
    const arr = new Float32Array(dsLen);
    let e = 0;
    for (let i = 0; i < dsLen; i++) {
      const v = 0.5 * (w.smooth[i * ds] + w.smooth[i * ds + 1]);
      arr[i] = v;
      e += v * v;
    }
    return { arr, len: dsLen, energy: e, weight: w.weight };
  });
  const maxDsLen = dsWindows.reduce((mx, d) => Math.max(mx, d.len), 0);
  const minLagDs = Math.max(8, Math.floor((dsRate * 60) / (maxBpm * 1.1)));
  const maxLagDs = Math.min(maxDsLen - 4, Math.ceil(((dsRate * 60) / minBpm) * 3.05));
  const acf = new Float32Array(maxLagDs + 1);
  for (let lag = minLagDs; lag <= maxLagDs; lag++) {
    let totalCorr = 0;
    let totalW = 0;
    for (const dw of dsWindows) {
      if (lag >= dw.len - 2) continue;
      let sum = 0;
      const limit = dw.len - lag;
      for (let f = 0; f < limit; f++) {
        sum += dw.arr[f] * dw.arr[f + lag];
      }
      const overlapScale = dw.len / Math.max(1, limit);
      totalCorr += dw.weight * ((sum * overlapScale) / (dw.energy + 1e-12));
      totalW += dw.weight;
    }
    acf[lag] = totalW > 0 ? totalCorr / totalW : 0;
  }
  const sampleAcf = (lagFrames1ms: number): number => {
    const lagFloat = lagFrames1ms / ds;
    const i0 = Math.floor(lagFloat);
    const frac = lagFloat - i0;
    if (i0 < 0 || i0 + 1 >= acf.length) return 0;
    return acf[i0] * (1 - frac) + acf[i0 + 1] * frac;
  };
  // Build Weighted Global IOI histogram across 65..300 BPM (0.5 BPM bins)
  const ioiBins = Math.round((maxBpm - minBpm) * 2) + 1;
  const ioiHist = new Float32Array(ioiBins);
  for (const w of windows) {
    for (let i = 0; i < w.peaks.length; i++) {
      for (let step = 1; step <= 3 && i + step < w.peaks.length; step++) {
        const dtFrames = w.peaks[i + step].frame - w.peaks[i].frame;
        if (dtFrames <= 0) continue;
        const bpmRaw = (envRate * 60) / dtFrames;
        const stepWeight =
          w.weight *
          (step === 1 ? 1.0 : step === 2 ? 0.5 : 0.25) *
          Math.min(w.peaks[i].amp, w.peaks[i + step].amp);
        for (const mult of [1, 2, 0.5]) {
          const b = bpmRaw * mult;
          if (b >= minBpm - 0.5 && b <= maxBpm + 0.5) {
            const centerBin = (b - minBpm) * 2;
            const bLo = Math.max(0, Math.floor(centerBin - 2));
            const bHi = Math.min(ioiBins - 1, Math.ceil(centerBin + 2));
            for (let bin = bLo; bin <= bHi; bin++) {
              const dist = Math.abs(bin - centerBin);
              ioiHist[bin] += stepWeight * Math.exp(-0.5 * dist * dist);
            }
          }
        }
      }
    }
  }
  let maxIoi = 1e-12;
  for (let i = 0; i < ioiBins; i++) {
    if (ioiHist[i] > maxIoi) maxIoi = ioiHist[i];
  }
  // Collect candidate tempos from BOTH ACF peaks and IOI histogram peaks (+ harmonic ratios)
  const candidateBpms = new Set<number>();
  const addWithHarmonics = (baseBpm: number) => {
    const ratios = [1, 2, 0.5, 1.5, 2 / 3, 3, 1 / 3];
    for (const r of ratios) {
      const b = Math.round(baseBpm * r * 2) / 2;
      if (b >= minBpm && b <= maxBpm) candidateBpms.add(b);
    }
  };
  const coarseAcf: Array<{ bpm: number; score: number }> = [];
  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.5) {
    const lag = (envRate * 60) / bpm;
    const score =
      sampleAcf(lag) + 0.45 * sampleAcf(lag * 2) + 0.2 * sampleAcf(lag * 3);
    coarseAcf.push({ bpm, score });
  }
  const acfPeaks: Array<{ bpm: number; score: number }> = [];
  for (let i = 1; i < coarseAcf.length - 1; i++) {
    if (
      coarseAcf[i].score >= coarseAcf[i - 1].score &&
      coarseAcf[i].score >= coarseAcf[i + 1].score
    ) {
      acfPeaks.push(coarseAcf[i]);
    }
  }
  acfPeaks.sort((a, b) => b.score - a.score);
  for (let i = 0; i < Math.min(7, acfPeaks.length); i++) {
    addWithHarmonics(acfPeaks[i].bpm);
  }
  const ioiPeaks: Array<{ bpm: number; score: number }> = [];
  for (let i = 1; i < ioiBins - 1; i++) {
    if (ioiHist[i] >= ioiHist[i - 1] && ioiHist[i] >= ioiHist[i + 1]) {
      ioiPeaks.push({ bpm: minBpm + i * 0.5, score: ioiHist[i] });
    }
  }
  ioiPeaks.sort((a, b) => b.score - a.score);
  for (let i = 0; i < Math.min(7, ioiPeaks.length); i++) {
    addWithHarmonics(ioiPeaks[i].bpm);
  }
  if (candidateBpms.size === 0) candidateBpms.add(120);

  // Gaussian-Kernel Comb evaluation on 1 ms curves with full musical symmetry metrics
  const evalWindowTempoFit = (
    w: ReturnType<typeof buildWindowData>,
    bpm: number,
    sigmaMs: number
  ) => {
    const periodFrames = (envRate * 60) / bpm;
    const sigmaFrames = Math.max(2.0, (envRate * sigmaMs) / 1000);
    const tolFrames = Math.ceil(sigmaFrames * 2.2);
    const phaseSteps = Math.max(24, Math.round(periodFrames / 2.2));
    const lutLen = tolFrames * 2 + 1;
    const gaussLut = new Float32Array(lutLen);
    for (let d = -tolFrames; d <= tolFrames; d++) {
      const z = d / sigmaFrames;
      gaussLut[d + tolFrames] = Math.exp(-0.5 * z * z);
    }
    const kernelMatch = (arr: Float32Array, posFloat: number) => {
      const center = Math.round(posFloat);
      const lo = Math.max(0, center - tolFrames);
      const hi = Math.min(w.len - 1, center + tolFrames);
      let best = 0;
      for (let j = lo; j <= hi; j++) {
        const wgt = gaussLut[j - center + tolFrames];
        const weighted = arr[j] * wgt;
        if (weighted > best) best = weighted;
      }
      return best;
    };
    let bestP = 0;
    let bestOnBeatSum = -Infinity;
    let bestCount = 0;
    let phaseAvgSum = 0;
    for (let p = 0; p < phaseSteps; p++) {
      const phase = (p / phaseSteps) * periodFrames;
      let comb = 0;
      let count = 0;
      for (let pos = phase; pos < w.len - 1; pos += periodFrames) {
        comb += kernelMatch(w.smooth, pos);
        count++;
      }
      const meanComb = count > 0 ? comb / count : 0;
      phaseAvgSum += meanComb;
      if (count > 0 && meanComb > bestOnBeatSum) {
        bestOnBeatSum = meanComb;
        bestP = phase;
        bestCount = count;
      }
    }
    const phaseMean = phaseSteps > 0 ? phaseAvgSum / phaseSteps : 0;
    const phaseStability = bestOnBeatSum > 1e-9 ? Math.max(0, Math.min(1, (bestOnBeatSum - phaseMean) / bestOnBeatSum)) : 0;

    let offBeatSum = 0;
    let halfKickSum = 0;
    let halfSubSum = 0;
    let halfSubLvlSum = 0;
    let halfHighSum = 0;
    let halfHits = 0;
    let thirdKickSum = 0;
    let thirdHits = 0;
    let onPunchSum = 0;
    let onSubSum = 0;
    let onSubLvlSum = 0;
    let onHighSum = 0;
    let evenKickSum = 0;
    let oddKickSum = 0;
    let evenSubSum = 0;
    let oddSubSum = 0;
    let evenHits = 0;
    let oddHits = 0;
    let evenCount = 0;
    let oddCount = 0;
    let hits = 0;
    let punchHits = 0;
    let offCount = 0;
    const hitThresh = w.avg * 0.9;
    const punchThresh = w.punchAvg * 0.65;
    let beatIdx = 0;
    for (let pos = bestP; pos < w.len - 1; pos += periodFrames, beatIdx++) {
      const val = kernelMatch(w.smooth, pos);
      const pVal = kernelMatch(w.punchRaw, pos);
      const sVal = kernelMatch(w.subRaw, pos);
      const sLvl = kernelMatch(w.subLevelRaw, pos);
      const hVal = kernelMatch(w.highRaw, pos);
      const beatKick = sVal * 0.55 + pVal * 0.45;
      const hit = val >= hitThresh ? 1 : 0;
      if (hit) hits++;
      if (pVal >= punchThresh || sVal >= w.subAvg * 0.85) punchHits++;
      onPunchSum += pVal;
      onSubSum += sVal;
      onSubLvlSum += sLvl;
      onHighSum += hVal;
      if (beatIdx % 2 === 0) {
        evenKickSum += beatKick;
        evenSubSum += sLvl;
        evenHits += hit;
        evenCount++;
      } else {
        oddKickSum += beatKick;
        oddSubSum += sLvl;
        oddHits += hit;
        oddCount++;
      }
      if (pos + periodFrames * 0.67 < w.len - 1) {
        const offHalf = kernelMatch(w.smooth, pos + periodFrames * 0.5);
        const offThird = kernelMatch(w.smooth, pos + periodFrames / 3);
        const offTwoThird = kernelMatch(w.smooth, pos + (periodFrames * 2) / 3);
        offBeatSum += Math.max(offHalf, 0.88 * offThird, 0.88 * offTwoThird);
        const halfPunch = kernelMatch(w.punchRaw, pos + periodFrames * 0.5);
        const halfSub = kernelMatch(w.subRaw, pos + periodFrames * 0.5);
        const halfSubLvl = kernelMatch(w.subLevelRaw, pos + periodFrames * 0.5);
        const halfHigh = kernelMatch(w.highRaw, pos + periodFrames * 0.5);
        if (offHalf >= hitThresh) halfHits++;
        halfKickSum += halfSub * 0.55 + halfPunch * 0.45;
        halfSubSum += halfSub;
        halfSubLvlSum += halfSubLvl;
        halfHighSum += halfHigh;
        const t1Kick = kernelMatch(w.subRaw, pos + periodFrames / 3) * 0.55 + kernelMatch(w.punchRaw, pos + periodFrames / 3) * 0.45;
        const t2Kick = kernelMatch(w.subRaw, pos + (periodFrames * 2) / 3) * 0.55 + kernelMatch(w.punchRaw, pos + (periodFrames * 2) / 3) * 0.45;
        thirdKickSum += Math.min(t1Kick, t2Kick);
        if (offThird >= hitThresh && offTwoThird >= hitThresh) thirdHits++;
        offCount++;
      }
    }
    const hitRate = bestCount > 0 ? hits / bestCount : 0;
    const kickConsist = bestCount > 0 ? punchHits / bestCount : 0;
    const offBeatMean = offCount > 0 ? offBeatSum / offCount : 0;
    const onKickMean = bestCount > 0 ? (onSubSum * 0.55 + onPunchSum * 0.45) / bestCount : 0;
    const onSubMean = bestCount > 0 ? onSubSum / bestCount : 0;
    const onSubLvlMean = bestCount > 0 ? onSubLvlSum / bestCount : 0;
    const onHighMean = bestCount > 0 ? onHighSum / bestCount : 0;
    const halfKickMean = offCount > 0 ? halfKickSum / offCount : 0;
    const halfSubMean = offCount > 0 ? halfSubSum / offCount : 0;
    const halfSubLvlMean = offCount > 0 ? halfSubLvlSum / offCount : 0;
    const halfHighMean = offCount > 0 ? halfHighSum / offCount : 0;
    const halfHitRate = offCount > 0 ? halfHits / offCount : 0;
    const thirdKickMean = offCount > 0 ? thirdKickSum / offCount : 0;
    const thirdHitRate = offCount > 0 ? thirdHits / offCount : 0;

    // Even vs Odd beat symmetry (detects double-tempo when even & odd beats differ!)
    let oddEvenSym = 1;
    if (evenCount >= 3 && oddCount >= 3) {
      const evK = evenKickSum / evenCount;
      const odK = oddKickSum / oddCount;
      const evS = evenSubSum / evenCount;
      const odS = oddSubSum / oddCount;
      const evH = evenHits / evenCount;
      const odH = oddHits / oddCount;
      const kickSym = Math.min(evK, odK) / Math.max(1e-9, Math.max(evK, odK));
      const subSym = Math.min(evS, odS) / Math.max(1e-9, Math.max(evS, odS));
      const hitSym = Math.min(evH, odH) / Math.max(1e-9, Math.max(evH, odH));
      oddEvenSym = Math.min(kickSym, subSym, hitSym);
    }

    // Half-tempo / 1/3-tempo symmetry at midpoints
    const halfKickSym = Math.min(onKickMean, halfKickMean) / Math.max(1e-9, Math.max(onKickMean, halfKickMean));
    const halfSubSym = Math.min(onSubMean, halfSubMean) / Math.max(1e-9, Math.max(onSubMean, halfSubMean));
    const halfSubLvlSym = Math.min(onSubLvlMean, halfSubLvlMean) / Math.max(1e-9, Math.max(onSubLvlMean, halfSubLvlMean));
    const isTrueDoubleTimeKicks =
      bpm * 2 <= maxBpm &&
      halfKickSym >= 0.64 &&
      halfSubSym >= 0.64 &&
      halfSubLvlSym >= 0.64 &&
      halfHitRate >= 0.72 &&
      halfHighMean <= halfSubMean * 1.8 + onHighMean * 1.15;
    const isTrueTripleTimeKicks =
      bpm * 3 <= maxBpm &&
      thirdKickMean > onKickMean * 0.62 &&
      thirdHitRate >= 0.70;
    const halfTempoPenalty = isTrueDoubleTimeKicks
      ? halfKickMean * 0.75
      : isTrueTripleTimeKicks
      ? thirdKickMean * 0.85
      : 0;

    // Penalize octave-doubled high tempos (> 165 BPM) when even vs odd beats are asymmetrical
    let doublingPenalty = 0;
    if (bpm > 165 && bpm / 2 >= minBpm && oddEvenSym < 0.72) {
      doublingPenalty = bestOnBeatSum * (0.45 + 0.55 * (1 - oddEvenSym));
    }

    const coverageScore =
      bestOnBeatSum * (0.35 + 0.65 * hitRate) * (0.7 + 0.3 * kickConsist) -
      offBeatMean * 0.18 -
      halfTempoPenalty -
      doublingPenalty;
    return {
      bestP,
      bestOnBeatSum,
      coverageScore,
      hitRate,
      oddEvenSym,
      halfKickSym,
      halfHitRate,
      phaseStability,
    };
  };

  // Weighted global evaluation of a BPM across ALL reliable rhythmic blocks
  const evalGlobalBpm = (bpm: number, sigmaMs: number) => {
    let cov = 0;
    let oddEven = 0;
    let halfSym = 0;
    let halfRate = 0;
    let hitRate = 0;
    let phaseStab = 0;
    let onBeat = 0;
    let primaryPhase = 0;
    for (const w of windows) {
      const f = evalWindowTempoFit(w, bpm, sigmaMs);
      cov += w.weight * f.coverageScore;
      oddEven += w.weight * f.oddEvenSym;
      halfSym += w.weight * f.halfKickSym;
      halfRate += w.weight * f.halfHitRate;
      hitRate += w.weight * f.hitRate;
      phaseStab += w.weight * f.phaseStability;
      onBeat += w.weight * f.bestOnBeatSum;
      if (w === primaryWin) primaryPhase = f.bestP;
    }
    const directAcf = Math.max(0, sampleAcf((envRate * 60) / bpm));
    const halfAcf = bpm / 2 >= minBpm ? Math.max(0, sampleAcf((envRate * 60) / (bpm / 2))) : 0;
    let acfOctavePenalty = 1;
    if (bpm > 165 && bpm / 2 >= minBpm) {
      if (halfAcf > directAcf * 1.10) {
        acfOctavePenalty = Math.max(0.45, directAcf / (halfAcf + 1e-9));
      } else if (bpm > 205 && halfAcf >= directAcf * 0.92 && (oddEven < 0.75 || hitRate < 0.75)) {
        // Guard against false >205 BPM double-time (e.g. 260 BPM for a 130 BPM track)
        acfOctavePenalty = 0.55;
      }
    }
    const binIdx = Math.max(0, Math.min(ioiBins - 1, Math.round((bpm - minBpm) * 2)));
    const ioiBoost = 0.28 * (ioiHist[binIdx] / maxIoi);
    const totalMetric = cov * (0.45 + 0.55 * directAcf + ioiBoost) * acfOctavePenalty;
    return {
      bpm,
      totalMetric,
      cov,
      onBeat,
      primaryPhase,
      directAcf,
      oddEven,
      halfSym,
      halfRate,
      hitRate,
      phaseStab,
    };
  };

  let chosenBpm = 120;
  let chosenScore = -Infinity;
  for (const cand of candidateBpms) {
    let localBestBpm = cand;
    let localBestMetric = -Infinity;
    for (
      let b = Math.max(minBpm, cand - 0.8);
      b <= Math.min(maxBpm, cand + 0.8) + 1e-6;
      b += 0.2
    ) {
      const ev = evalGlobalBpm(b, 10);
      if (ev.totalMetric > localBestMetric) {
        localBestMetric = ev.totalMetric;
        localBestBpm = b;
      }
    }
    if (localBestMetric > chosenScore) {
      chosenScore = localBestMetric;
      chosenBpm = localBestBpm;
    }
  }

  // Explicit global octave arbitration (half vs base vs double) across ALL reliable blocks
  const baseEval = evalGlobalBpm(chosenBpm, 8);
  const halfEval = chosenBpm / 2 >= minBpm ? evalGlobalBpm(chosenBpm / 2, 8) : null;
  const dblEval = chosenBpm * 2 <= maxBpm ? evalGlobalBpm(chosenBpm * 2, 8) : null;

  let tempoDecisionReason = `Pulsation dominante ${chosenBpm.toFixed(1)} BPM confirmée sur ${windows.length} zone(s) rythmique(s)`;
  // Demote double-tempo if half-tempo is strongly supported and double-tempo lacks uniform kick symmetry
  if (
    halfEval &&
    chosenBpm > 165 &&
    halfEval.bpm >= 75 &&
    ((baseEval.oddEven < 0.75 && halfEval.directAcf >= baseEval.directAcf * 0.88) ||
      (chosenBpm > 205 && halfEval.directAcf >= baseEval.directAcf * 0.94 && baseEval.oddEven < 0.76))
  ) {
    tempoDecisionReason = `Correction double-tempo (${chosenBpm.toFixed(1)} -> ${halfEval.bpm.toFixed(1)} BPM : asymétrie pair/impair ${(baseEval.oddEven * 100).toFixed(0)}%, ACF demi-octave ${(halfEval.directAcf * 100).toFixed(0)}%)`;
    chosenBpm = halfEval.bpm;
  }
  // Promote true double-time kicks if midpoints across ALL reliable zones carry consistent kicks,
  // OR if chosenBpm fell into slow half-time (< 82 BPM) while 2x is in the musical core (100..165 BPM)
  // with strong ACF & beat consistency (e.g. 65 BPM half-time vs 130 BPM principal pulse).
  else if (
    dblEval &&
    ((baseEval.halfSym >= 0.70 &&
      baseEval.halfRate >= 0.75 &&
      dblEval.oddEven >= 0.80 &&
      dblEval.hitRate >= 0.78) ||
      (chosenBpm < 82 &&
        dblEval.bpm >= 100 &&
        dblEval.bpm <= 165 &&
        dblEval.directAcf >= baseEval.directAcf * 0.90 &&
        dblEval.oddEven >= 0.65 &&
        dblEval.hitRate >= 0.58 &&
        baseEval.halfSym >= 0.50))
  ) {
    tempoDecisionReason = `Correction demi-tempo (${chosenBpm.toFixed(1)} -> ${dblEval.bpm.toFixed(1)} BPM : pulsation principale confirmée sur les zones stables)`;
    chosenBpm = dblEval.bpm;
  }

  const finalBaseEv = evalGlobalBpm(chosenBpm, 8);
  const finalHalfEv = chosenBpm / 2 >= minBpm ? evalGlobalBpm(chosenBpm / 2, 8) : null;
  const finalDblEv = chosenBpm * 2 <= maxBpm ? evalGlobalBpm(chosenBpm * 2, 8) : null;
  const octaveHypotheses: TempoOctaveHypothesis[] = [];
  if (finalHalfEv) {
    octaveHypotheses.push({
      bpm: Math.round(finalHalfEv.bpm * 10) / 10,
      relation: 'half',
      spectralSupport: finalHalfEv.directAcf,
      oddEvenRatio: finalHalfEv.oddEven,
      phaseStability: finalHalfEv.phaseStab,
      score: finalHalfEv.totalMetric,
      selected: false,
    });
  }
  octaveHypotheses.push({
    bpm: Math.round(finalBaseEv.bpm * 10) / 10,
    relation: 'base',
    spectralSupport: finalBaseEv.directAcf,
    oddEvenRatio: finalBaseEv.oddEven,
    phaseStability: finalBaseEv.phaseStab,
    score: finalBaseEv.totalMetric,
    selected: true,
  });
  if (finalDblEv) {
    octaveHypotheses.push({
      bpm: Math.round(finalDblEv.bpm * 10) / 10,
      relation: 'double',
      spectralSupport: finalDblEv.directAcf,
      oddEvenRatio: finalDblEv.oddEven,
      phaseStability: finalDblEv.phaseStab,
      score: finalDblEv.totalMetric,
      selected: false,
    });
  }

  // Fine 0.05 BPM + Micro 0.01 BPM sweep across all reliable blocks using tight 4.5 ms kernel
  let bestBpm = chosenBpm;
  let bestPhaseFrames = 0;
  let bestCombScore = -Infinity;
  for (
    let bpm = Math.max(minBpm, chosenBpm - 0.8);
    bpm <= Math.min(maxBpm, chosenBpm + 0.8) + 1e-6;
    bpm += 0.05
  ) {
    let sumComb = 0;
    let primaryPhase = 0;
    for (const w of windows) {
      const fit = evalWindowTempoFit(w, bpm, 5);
      sumComb += w.weight * fit.bestOnBeatSum;
      if (w === primaryWin) primaryPhase = fit.bestP;
    }
    if (sumComb > bestCombScore) {
      bestCombScore = sumComb;
      bestBpm = bpm;
      bestPhaseFrames = primaryPhase;
    }
  }
  const microCenter = bestBpm;
  for (
    let bpm = Math.max(minBpm, microCenter - 0.08);
    bpm <= Math.min(maxBpm, microCenter + 0.08) + 1e-6;
    bpm += 0.01
  ) {
    let sumComb = 0;
    let primaryPhase = 0;
    for (const w of windows) {
      const fit = evalWindowTempoFit(w, bpm, 4.5);
      sumComb += w.weight * fit.bestOnBeatSum;
      if (w === primaryWin) primaryPhase = fit.bestP;
    }
    if (sumComb > bestCombScore) {
      bestCombScore = sumComb;
      bestBpm = bpm;
      bestPhaseFrames = primaryPhase;
    }
  }

  // Locate exact START OF KICK ATTACK ("démarrer à l'attaque") for global phase-lock walk
  const initialPeriodSamples = (sampleRate * 60) / bestBpm;
  const basePreSamples = Math.min(
    Math.round(initialPeriodSamples * 0.18),
    Math.max(48, Math.round(sampleRate * 0.016))
  );
  const basePostSamples = Math.min(
    Math.round(initialPeriodSamples * 0.22),
    Math.max(64, Math.round(sampleRate * 0.02))
  );
  const crestMinAmp = globalMaxAbs * 0.07;
  const microEnvHalf = Math.max(6, Math.round(sampleRate * 0.00035)); // ~0.7 ms short window
  const maxBackWalk = Math.max(64, Math.round(sampleRate * 0.01));

  const localEnvAt = (s: number): number => {
    const e0 = Math.max(0, s - microEnvHalf);
    const e1 = Math.min(total - 1, s + microEnvHalf);
    let mx = 0;
    for (let k = e0; k <= e1; k++) {
      const a = Math.abs(monoFull[k]);
      if (a > mx) mx = a;
    }
    return mx;
  };

  const findKickAttackStart = (
    centerSample: number,
    wideSearch = false,
    tightRadiusSamples?: number
  ): number | null => {
    const pre =
      tightRadiusSamples !== undefined
        ? tightRadiusSamples
        : wideSearch
        ? Math.min(Math.round(initialPeriodSamples * 0.26), Math.round(sampleRate * 0.028))
        : basePreSamples;
    const post =
      tightRadiusSamples !== undefined
        ? tightRadiusSamples
        : wideSearch
        ? Math.min(Math.round(initialPeriodSamples * 0.28), Math.round(sampleRate * 0.032))
        : basePostSamples;

    const lo = Math.max(0, Math.round(centerSample - pre));
    const hi = Math.min(total - 1, Math.round(centerSample + post));
    if (hi <= lo) return null;

    const fLo = Math.max(0, Math.floor(lo / hop));
    const fHi = Math.min(totalFrames - 1, Math.ceil(hi / hop));
    let bestFrame = Math.min(
      totalFrames - 1,
      Math.max(0, Math.round(centerSample / hop))
    );
    let bestScore = -1;
    for (let f = fLo; f <= fHi; f++) {
      const score = attackEdgeFull[f] * 0.68 + onsetFull[f] * 0.32;
      if (score > bestScore) {
        bestScore = score;
        bestFrame = f;
      }
    }
    if (bestScore < primaryWin.avg * 0.38) return null;

    const approxSample = bestFrame * hop;
    const scanLo = Math.max(lo, approxSample - Math.round(sampleRate * 0.004));
    const scanHi = Math.min(hi, approxSample + Math.round(sampleRate * 0.012));

    let attackPeakAmp = 0;
    let attackPeakSample = approxSample;
    for (let s = scanLo; s <= scanHi; s++) {
      const a = Math.abs(monoFull[s]);
      if (a > attackPeakAmp) {
        attackPeakAmp = a;
        attackPeakSample = s;
      }
    }
    if (attackPeakAmp < crestMinAmp) return null;

    const earlyPeakThresh = attackPeakAmp * 0.58;
    let firstPeakSample = attackPeakSample;
    let firstPeakAmp = attackPeakAmp;
    for (let s = scanLo + 1; s < scanHi; s++) {
      const a = Math.abs(monoFull[s]);
      if (
        a >= earlyPeakThresh &&
        a >= Math.abs(monoFull[s - 1]) &&
        a >= Math.abs(monoFull[s + 1])
      ) {
        firstPeakSample = s;
        firstPeakAmp = a;
        break;
      }
    }

    const floorStart = Math.max(0, firstPeakSample - Math.round(sampleRate * 0.018));
    const floorEnd = Math.max(floorStart + 1, firstPeakSample - Math.round(sampleRate * 0.005));
    let floorSum = 0;
    let floorCount = 0;
    const floorStep = Math.max(1, Math.floor((floorEnd - floorStart) / 36));
    for (let s = floorStart; s < floorEnd; s += floorStep) {
      floorSum += Math.abs(monoFull[s]);
      floorCount++;
    }
    const meanAbsFloor = floorCount > 0 ? floorSum / floorCount : 0;
    const preFloor = meanAbsFloor * 1.25;
    if (firstPeakAmp <= preFloor * 1.35 + crestMinAmp * 0.3) {
      return null;
    }

    const onsetFootThresh = preFloor + (firstPeakAmp - preFloor) * 0.14;
    const walkStop = Math.max(0, firstPeakSample - maxBackWalk);
    let onsetStart = firstPeakSample;
    const stepSamples = Math.max(1, Math.round(sampleRate * 0.0002));
    for (let s = firstPeakSample; s >= walkStop; s -= stepSamples) {
      const env = localEnvAt(s);
      if (env <= onsetFootThresh) {
        onsetStart = s;
        break;
      }
      onsetStart = s;
    }

    const refineHi = Math.min(firstPeakSample, onsetStart + Math.round(sampleRate * 0.001));
    const directFoot = preFloor + (firstPeakAmp - preFloor) * 0.10;
    for (let s = onsetStart; s <= refineHi; s++) {
      if (Math.abs(monoFull[s]) >= directFoot) {
        return Math.max(0, s - 1);
      }
    }

    return onsetStart;
  };

  // Track-wide forward + backward phase-lock walk + 3-pass MAD linear regression on attack starts
  const winAnchorRaw = (primaryStart + bestPhaseFrames) * hop;
  const winMidTarget = winAnchorRaw + Math.round(primaryWin.len * 0.5) * hop;
  let anchorSample = winAnchorRaw;
  let bestCenterScore = -1;

  for (
    let idx = 0;
    winAnchorRaw + idx * initialPeriodSamples < (primaryStart + primaryWin.len) * hop;
    idx++
  ) {
    const exp = winAnchorRaw + idx * initialPeriodSamples;
    const attackStart = findKickAttackStart(exp);
    if (attackStart !== null) {
      const f = Math.min(totalFrames - 1, Math.floor(attackStart / hop));
      const prox = Math.abs(exp - winMidTarget) < initialPeriodSamples * 4 ? 1.15 : 1;
      const sc = onsetFull[f] * prox;
      if (sc > bestCenterScore) {
        bestCenterScore = sc;
        anchorSample = attackStart;
      }
    }
  }

  const matchedStarts = new Map<number, number>();
  matchedStarts.set(0, anchorSample);

  const walkDirection = (dir: 1 | -1) => {
    let cursor = anchorSample;
    let missingStreak = 0;
    for (let step = 1; ; step++) {
      const idx = dir * step;
      cursor += dir * initialPeriodSamples;
      if (dir === 1 && cursor >= total) break;
      if (dir === -1 && cursor < 0) break;

      const attackStart = findKickAttackStart(cursor, missingStreak >= 4);
      if (attackStart !== null) {
        matchedStarts.set(idx, attackStart);
        const pull = missingStreak >= 4 ? 0.65 : 0.35;
        cursor = cursor * (1 - pull) + attackStart * pull;
        missingStreak = 0;
      } else {
        missingStreak++;
      }
    }
  };

  walkDirection(1);
  walkDirection(-1);

  const detectedPairs = Array.from(matchedStarts.entries())
    .map(([idx, sample]) => ({ idx, sample }))
    .sort((a, b) => a.idx - b.idx);

  let refinedPeriodSamples = initialPeriodSamples;
  let refinedOrigin = anchorSample;

  if (detectedPairs.length >= 4) {
    let slope = initialPeriodSamples;
    let intercept = anchorSample;
    for (let pass = 0; pass < 3; pass++) {
      const residuals = detectedPairs.map((p) =>
        Math.abs(p.sample - (intercept + p.idx * slope))
      );
      const sortedRes = [...residuals].sort((a, b) => a - b);
      const mad = sortedRes[Math.floor(sortedRes.length / 2)] || 1;
      const cutoff = Math.max(sampleRate * 0.004, mad * 2.4);

      let sumW = 0;
      let sumX = 0;
      let sumY = 0;
      let sumXX = 0;
      let sumXY = 0;
      for (let i = 0; i < detectedPairs.length; i++) {
        if (pass > 0 && residuals[i] > cutoff) continue;
        const x = detectedPairs[i].idx;
        const y = detectedPairs[i].sample;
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
        if (Math.abs(nextSlope - initialPeriodSamples) <= initialPeriodSamples * 0.015) {
          slope = nextSlope;
          intercept = nextIntercept;
        }
      }
    }
    refinedPeriodSamples = slope;
    refinedOrigin = intercept;
  }

  const finalBpm = Math.max(
    minBpm,
    Math.min(maxBpm, (sampleRate * 60) / refinedPeriodSamples)
  );
  const roundedBpm = Math.round(finalBpm * 10) / 10;

  // Global Kick-Phase Disambiguation (prevents 180-degree / half-beat phase lock on offbeats or reverse-bass!):
  // Evaluates 16 candidate phase offsets across [0 .. refinedPeriodSamples) using TWO physical musical cues:
  // 1. Macro sub-body bloom: true kick onset has a valley right BEFORE the beat and full sub+punch body AFTER it;
  //    an offbeat / mid-tail lock has high sub BEFORE and flat/falling sub AFTER.
  // 2. Drop / section entry alignment: real drop entries after breaks land on the true beat phase, not +0.5*T.
  let dropConsensusLocked = false;
  {
    const periodF = refinedPeriodSamples / hop;
    const preSubSpan = Math.max(8, Math.min(55, Math.round(periodF * 0.16)));
    const postSubSpan = Math.max(20, Math.min(110, Math.round(periodF * 0.32)));
    const preAtkSpan = Math.max(6, Math.min(28, Math.round(periodF * 0.10)));
    const postAtkSpan = Math.max(8, Math.min(24, Math.round(periodF * 0.08)));
    const phaseSteps = 32;

    // Collect macro drop/section entry frames across the track (sharp rise from >=1.5s break into >=1.0s drop)
    let maxSubGlobal = 0;
    for (let f = 0; f < totalFrames; f += 25) {
      if (subRmsFull[f] > maxSubGlobal) maxSubGlobal = subRmsFull[f];
    }
    const dropEntries: number[] = [];
    const entryStep = 25; // 25 ms scan
    for (let f = 1550; f < totalFrames - 1050; f += entryStep) {
      let preS = 0;
      let preP = 0;
      let preCnt = 0;
      for (let j = f - 1500; j < f - 30; j += 30) {
        preS += subRmsFull[j];
        preP += peakEnvFull[j];
        preCnt++;
      }
      preS /= Math.max(1, preCnt);
      preP /= Math.max(1, preCnt);
      let postS = 0;
      let postP = 0;
      let postCnt = 0;
      for (let j = f; j < f + 1000; j += 25) {
        postS += subRmsFull[j];
        postP += peakEnvFull[j];
        postCnt++;
      }
      postS /= Math.max(1, postCnt);
      postP /= Math.max(1, postCnt);
      let immS = 0;
      for (let j = f; j < f + 120; j += 10) immS += subRmsFull[j];
      immS /= 12;
      if (
        postS >= maxSubGlobal * 0.22 &&
        postS > preS * 2.2 &&
        immS >= maxSubGlobal * 0.22 &&
        immS > preS * 2.4
      ) {
        // Refine to exact leading waveform edge (peakEnvFull jumps at sample 0 of the kick tok, BEFORE sub rises!)
        let edgeF = f;
        let prePkLocal = 0;
        for (let j = Math.max(0, f - 120); j < Math.max(1, f - 35); j++) prePkLocal += peakEnvFull[j];
        prePkLocal /= Math.max(1, Math.max(1, f - 35) - Math.max(0, f - 120));
        let postPkLocal = 0;
        for (let j = f; j < Math.min(totalFrames, f + 160); j++) {
          if (peakEnvFull[j] > postPkLocal) postPkLocal = peakEnvFull[j];
        }
        const pkThresh = prePkLocal + (postPkLocal - prePkLocal) * 0.50;
        for (let j = Math.max(0, f - 20); j <= Math.min(totalFrames - 1, f + 130); j++) {
          if (peakEnvFull[j] >= pkThresh) {
            edgeF = j;
            break;
          }
        }
        if (dropEntries.length === 0 || edgeF - dropEntries[dropEntries.length - 1] > 2500) {
          dropEntries.push(edgeF);
        }
      }
    }

    // Build a probe list of beat frame indices spanning all reliable blocks
    const probeBaseFrames: number[] = [];
    for (const w of windows) {
      const wStart = w.startFrame;
      const wEnd = w.startFrame + w.len;
      const firstK = Math.ceil((wStart - refinedOrigin / hop) / periodF);
      for (let k = firstK; ; k++) {
        const bf = refinedOrigin / hop + k * periodF;
        if (bf >= wEnd - postSubSpan - 2) break;
        if (bf >= wStart + preSubSpan + 4) probeBaseFrames.push(bf);
      }
    }

    if (probeBaseFrames.length >= 6) {
      let bestOffsetFrac = 0;
      let bestPhaseScore = -Infinity;
      let zeroPhaseScore = -Infinity;

      for (let sIdx = 0; sIdx < phaseSteps; sIdx++) {
        const frac = sIdx / phaseSteps;
        const shiftF = frac * periodF;
        let bloomSum = 0;
        let bloomCount = 0;
        const stride = Math.max(1, Math.floor(probeBaseFrames.length / 96));
        for (let i = 0; i < probeBaseFrames.length; i += stride) {
          const cf = Math.round(probeBaseFrames[i] + shiftF);
          if (cf < preSubSpan + 5 || cf + postSubSpan >= totalFrames) continue;
          let preSub = 0;
          for (let j = cf - preSubSpan; j < cf - 4; j += 2) preSub += subRmsFull[j];
          preSub /= Math.max(1, Math.ceil((preSubSpan - 4) / 2));
          let postSub = 0;
          for (let j = cf + 8; j < cf + postSubSpan; j += 2) postSub += subRmsFull[j];
          postSub /= Math.max(1, Math.ceil((postSubSpan - 8) / 2));

          let preAtk = 0;
          let prePk = 0;
          for (let j = cf - preAtkSpan; j < cf - 2; j += 2) {
            preAtk += punchRmsFull[j];
            prePk += peakEnvFull[j];
          }
          const preACnt = Math.max(1, Math.ceil((preAtkSpan - 2) / 2));
          preAtk /= preACnt;
          prePk /= preACnt;

          let postAtk = 0;
          let postPk = 0;
          for (let j = cf; j < cf + postAtkSpan; j += 2) {
            postAtk += punchRmsFull[j];
            postPk += peakEnvFull[j];
          }
          const postACnt = Math.max(1, Math.ceil(postAtkSpan / 2));
          postAtk /= postACnt;
          postPk /= postACnt;

          bloomSum +=
            Math.max(0, postSub - preSub) * 1.15 +
            Math.max(0, postAtk - preAtk) * 1.65 +
            Math.max(0, postPk - prePk) * 1.10;
          bloomCount++;
        }
        const meanBloom = bloomCount > 0 ? bloomSum / bloomCount : 0;

        // Drop-entry alignment bonus (rewards phase that lands strictly on drop tok entrances)
        let entryBonus = 0;
        if (dropEntries.length > 0) {
          let hits = 0;
          for (const ef of dropEntries) {
            const rel = (((ef - (refinedOrigin / hop + shiftF)) % periodF) + periodF) % periodF;
            const distF = Math.min(rel, periodF - rel);
            if (distF <= 18) hits += 1 - distF / 18;
          }
          entryBonus = (hits / dropEntries.length) * meanBloom * 0.95;
        }

        const totalScore = meanBloom + entryBonus;
        if (sIdx === 0) zeroPhaseScore = totalScore;
        if (totalScore > bestPhaseScore) {
          bestPhaseScore = totalScore;
          bestOffsetFrac = frac;
        }
      }

      // Shift global origin ONLY when confirmed by >= 2 real break->drop entries (prevents false shifts on continuous grooves)
      if (dropEntries.length >= 2 && bestOffsetFrac > 0 && bestPhaseScore > zeroPhaseScore * 1.25) {
        const shiftSamples =
          bestOffsetFrac > 0.5
            ? (bestOffsetFrac - 1) * refinedPeriodSamples
            : bestOffsetFrac * refinedPeriodSamples;
        if (Math.abs(shiftSamples) >= refinedPeriodSamples * 0.18) {
          refinedOrigin += shiftSamples;
        }
      }

      // Drop-Entry Consensus Phase Anchor:
      // On tracks with clean drop entrances after breaks (where beat 1 has NO preceding kick tail),
      // if >= 2 drop entries agree on the same phase modulo period (MAD <= 14 ms), lock the global
      // grid directly to the exact leading edge of those drop kicks (eliminates tok-to-tail lag!).
      if (dropEntries.length >= 2) {
        const entryOffsets: number[] = [];
        for (const ef of dropEntries) {
          const entrySample = ef * hop;
          const ref = refineKickAttackSingle(channels, sampleRate, entrySample, {
            searchBeforeMs: 14,
            searchAfterMs: 10,
            floorWindowMs: 18,
            thresholdRatio: 0.09,
            maxShiftMs: 14,
          });
          const s = ref.refined ? ref.sample : entrySample;
          let delta = ((s - refinedOrigin) % refinedPeriodSamples + refinedPeriodSamples) % refinedPeriodSamples;
          if (delta > refinedPeriodSamples * 0.5) delta -= refinedPeriodSamples;
          entryOffsets.push(delta);
        }
        // Pick largest tight cluster of drop-entry phase offsets (±14 ms)
        let bestCluster: number[] = [];
        for (const center of entryOffsets) {
          const cluster = entryOffsets.filter((d) => Math.abs(d - center) <= sampleRate * 0.014);
          if (cluster.length > bestCluster.length) bestCluster = cluster;
        }
        if (bestCluster.length >= 2) {
          const avgInlier = bestCluster.reduce((a, b) => a + b, 0) / bestCluster.length;
          if (Math.abs(avgInlier) <= refinedPeriodSamples * 0.25) {
            refinedOrigin += avgInlier;
            dropConsensusLocked = true;
          }
        }
      }
    }
  }

  let minBeatIdx = Math.ceil(-refinedOrigin / refinedPeriodSamples);
  while (refinedOrigin + (minBeatIdx - 1) * refinedPeriodSamples >= 0) {
    minBeatIdx--;
  }
  while (refinedOrigin + minBeatIdx * refinedPeriodSamples < 0) {
    minBeatIdx++;
  }

  // Adaptive phase alignment onto the true causal attack start (zero fixed time offset):
  // when drop-entry consensus already locked the exact leading edge of drop kicks (0 ms),
  // do NOT overwrite it with a continuous-drop median that could pull it toward a +20 ms sub tail.
  const rawGrid: number[] = [];
  for (let idx = minBeatIdx; ; idx++) {
    const s = Math.round(refinedOrigin + idx * refinedPeriodSamples);
    if (s >= total) break;
    if (s >= 0) rawGrid.push(s);
  }
  if (rawGrid.length >= 4 && !dropConsensusLocked) {
    const probeStep = Math.max(1, Math.floor(rawGrid.length / 64));
    const phaseShifts: number[] = [];
    for (let i = 0; i < rawGrid.length; i += probeStep) {
      const ref = refineKickAttackSingle(channels, sampleRate, rawGrid[i], {
        searchBeforeMs: 22,
        searchAfterMs: 16,
        floorWindowMs: 18,
        thresholdRatio: 0.09,
        maxShiftMs: 22,
      });
      if (ref.refined && ref.onsetStrength >= 0.1) {
        phaseShifts.push(ref.sample - rawGrid[i]);
      }
    }
    if (phaseShifts.length >= 4) {
      phaseShifts.sort((a, b) => a - b);
      const medianShift = phaseShifts[Math.floor(phaseShifts.length / 2)];
      refinedOrigin += medianShift;
      minBeatIdx = Math.ceil(-refinedOrigin / refinedPeriodSamples);
      while (refinedOrigin + (minBeatIdx - 1) * refinedPeriodSamples >= 0) minBeatIdx--;
      while (refinedOrigin + minBeatIdx * refinedPeriodSamples < 0) minBeatIdx++;
    }
  }

  // Check for genuine durable tempo changes across distinct rhythmic/drop segments
  // (never triggers on constant-tempo tracks or short fills/rolls; requires >= 8% BPM shift
  // and >= 35% stronger on-beat comb fit than the global BPM in that segment).
  let hasTempoVariation = false;
  const segLocalOverrides = new Map<number, { bpm: number; phaseSamples: number }>();
  if (segments.length >= 2) {
    for (const seg of segments) {
      if (seg.label === 'silence' || seg.label === 'break' || seg.label === 'bass-only') continue;
      if (seg.endSec - seg.startSec < 3.5) continue;
      const fStart = Math.max(0, Math.floor(seg.startSample / hop));
      const fLen = Math.min(Math.round(envRate * 16), Math.floor(seg.endSample / hop) - fStart);
      if (fLen < Math.round(envRate * 3.5)) continue;
      const wSeg = buildWindowData({ startFrame: fStart, lenFrames: fLen, weight: 1, segmentId: seg.id });
      const segMinBpm = Math.max(minBpm, roundedBpm * 0.65);
      const segMaxBpm = Math.min(maxBpm, roundedBpm * 1.55);
      const segCandSet = new Set<number>();
      for (const b of candidateBpms) {
        if (b >= segMinBpm && b <= segMaxBpm) segCandSet.add(b);
      }
      // Also include local IOI candidates directly from this segment's own peaks
      for (let pi = 0; pi + 1 < wSeg.peaks.length; pi++) {
        const dt = wSeg.peaks[pi + 1].frame - wSeg.peaks[pi].frame;
        if (dt > 0) {
          const lb = Math.round(((envRate * 60) / dt) * 2) / 2;
          if (lb >= segMinBpm && lb <= segMaxBpm) segCandSet.add(lb);
        }
      }
      const gFit = evalWindowTempoFit(wSeg, roundedBpm, 8);
      let bestSegBpm = roundedBpm;
      let bestSegFit = gFit;
      for (const cb of segCandSet) {
        if (Math.abs(cb - roundedBpm) / roundedBpm < 0.08) continue;
        const lf = evalWindowTempoFit(wSeg, cb, 8);
        if (lf.bestOnBeatSum > bestSegFit.bestOnBeatSum && lf.hitRate >= 0.72) {
          bestSegFit = lf;
          bestSegBpm = cb;
        }
      }
      if (
        bestSegBpm !== roundedBpm &&
        bestSegFit.bestOnBeatSum > gFit.bestOnBeatSum * 1.35 &&
        bestSegFit.hitRate >= 0.72
      ) {
        // Fine 0.2 BPM refinement on this segment
        let refinedSegBpm = bestSegBpm;
        let refinedPhase = bestSegFit.bestP;
        let bestS = bestSegFit.bestOnBeatSum;
        for (let b = Math.max(minBpm, bestSegBpm - 1.2); b <= Math.min(maxBpm, bestSegBpm + 1.2); b += 0.2) {
          const rf = evalWindowTempoFit(wSeg, b, 5);
          if (rf.bestOnBeatSum > bestS) {
            bestS = rf.bestOnBeatSum;
            refinedSegBpm = b;
            refinedPhase = rf.bestP;
          }
        }
        hasTempoVariation = true;
        seg.localBpm = Math.round(refinedSegBpm * 10) / 10;
        seg.localBpmConfidence = Math.min(1, bestSegFit.hitRate);
        segLocalOverrides.set(seg.id, {
          bpm: refinedSegBpm,
          phaseSamples: (fStart + refinedPhase) * hop,
        });
      }
    }
    // If a genuine tempo change was confirmed, propagate the new local tempo to adjacent short
    // rhythmic/drop segments whose own comb fit matches the overridden tempo better than global BPM
    if (hasTempoVariation) {
      const ovList = Array.from(segLocalOverrides.values());
      for (const seg of segments) {
        if (segLocalOverrides.has(seg.id)) continue;
        if (seg.label !== 'drop' && seg.label !== 'rhythmic') continue;
        const fStart = Math.max(0, Math.floor(seg.startSample / hop));
        const fLen = Math.min(Math.round(envRate * 12), Math.floor(seg.endSample / hop) - fStart);
        if (fLen < Math.round(envRate * 1.5)) continue;
        const wSeg = buildWindowData({ startFrame: fStart, lenFrames: fLen, weight: 1, segmentId: seg.id });
        const gFit = evalWindowTempoFit(wSeg, roundedBpm, 8);
        for (const ov of ovList) {
          const oFit = evalWindowTempoFit(wSeg, ov.bpm, 8);
          if (oFit.bestOnBeatSum > gFit.bestOnBeatSum * 1.04 && oFit.hitRate >= 0.65) {
            seg.localBpm = Math.round(ov.bpm * 10) / 10;
            seg.localBpmConfidence = Math.min(1, oFit.hitRate);
            segLocalOverrides.set(seg.id, {
              bpm: ov.bpm,
              phaseSamples: (fStart + oFit.bestP) * hop,
            });
            break;
          }
        }
        // If this segment stays on the primary tempo, locally align its phase/BPM so global MAD
        // from the contrasting-tempo section never causes drift in this section
        if (!segLocalOverrides.has(seg.id)) {
          let bestLocalBpm = roundedBpm;
          let bestLocalPhase = gFit.bestP;
          let bestLocalS = gFit.bestOnBeatSum;
          for (let b = Math.max(minBpm, roundedBpm - 1.0); b <= Math.min(maxBpm, roundedBpm + 1.0); b += 0.2) {
            const rf = evalWindowTempoFit(wSeg, b, 5);
            if (rf.bestOnBeatSum > bestLocalS) {
              bestLocalS = rf.bestOnBeatSum;
              bestLocalBpm = b;
              bestLocalPhase = rf.bestP;
            }
          }
          seg.localBpm = Math.round(bestLocalBpm * 10) / 10;
          segLocalOverrides.set(seg.id, {
            bpm: bestLocalBpm,
            phaseSamples: (fStart + bestLocalPhase) * hop,
          });
        }
      }
    }
  }

  // Build theoretical beat grid (beatSamples) + Mode 1 micro-snapped attack positions (kickSamples)
  const beatSamples: number[] = [];
  const kickSamples: number[] = [];
  const pushBeat = (s: number) => {
    if (s < 0 || s >= total) return;
    if (beatSamples.length > 0 && s - beatSamples[beatSamples.length - 1] < sampleRate * 0.16) return;
    beatSamples.push(s);
    const ref = refineKickAttackSingle(channels, sampleRate, s, {
      searchBeforeMs: 8,
      searchAfterMs: 8,
      floorWindowMs: 16,
      thresholdRatio: 0.09,
      maxShiftMs: 8,
    });
    kickSamples.push(ref.refined && ref.onsetStrength >= 0.08 ? ref.sample : s);
  };

  if (!hasTempoVariation) {
    for (let idx = minBeatIdx; ; idx++) {
      const pos = refinedOrigin + idx * refinedPeriodSamples;
      const s = Math.round(pos);
      if (s >= total) break;
      if (s < 0) continue;
      pushBeat(s);
    }
  } else {
    // Variable-tempo track: assemble segment-coherent principal-pulse beats
    for (const seg of segments) {
      const ov = segLocalOverrides.get(seg.id);
      if (ov) {
        const segPeriod = (sampleRate * 60) / ov.bpm;
        let p0 = ov.phaseSamples;
        while (p0 - segPeriod >= seg.startSample) p0 -= segPeriod;
        for (let p = p0; p < seg.endSample; p += segPeriod) {
          if (p >= seg.startSample) pushBeat(Math.round(p));
        }
      } else {
        for (let idx = minBeatIdx; ; idx++) {
          const s = Math.round(refinedOrigin + idx * refinedPeriodSamples);
          if (s >= seg.endSample) break;
          if (s >= seg.startSample) pushBeat(s);
        }
      }
    }
  }

  let weightedRatio = 0;
  for (const w of windows) {
    const fit = evalWindowTempoFit(w, bestBpm, 4.5);
    weightedRatio += w.weight * (w.avg > 0 ? fit.bestOnBeatSum / w.avg : 0);
  }
  let confidence = Math.max(0, Math.min(1, (weightedRatio - 1) / 3.5));
  // Reflect octave ambiguity honestly in confidence & gridState
  const altBest = octaveHypotheses
    .filter((h) => !h.selected)
    .reduce((mx, h) => Math.max(mx, h.score), -Infinity);
  const isAmbiguous =
    Number.isFinite(altBest) &&
    finalBaseEv.totalMetric > 0 &&
    altBest / finalBaseEv.totalMetric > 0.92;
  if (isAmbiguous) {
    confidence = Math.min(confidence, 0.58);
  }
  const gridState: 'locked' | 'variable' | 'weak' | 'none' = hasTempoVariation
    ? 'variable'
    : confidence >= 0.35 && !isAmbiguous
    ? 'locked'
    : confidence >= 0.15
    ? 'weak'
    : 'none';

  // Annotate segments with global BPM when no local tempo override exists
  for (const seg of segments) {
    if ((seg.label === 'drop' || seg.label === 'rhythmic') && !segLocalOverrides.has(seg.id)) {
      seg.localBpm = roundedBpm;
      seg.localBpmConfidence = confidence;
    }
  }

  return {
    bpm: roundedBpm,
    confidence,
    gridState,
    hasTempoVariation,
    tempoDecisionReason,
    octaveHypotheses,
    segments,
    beatSamples,
    kickSamples,
    firstBeatSample: beatSamples[0] ?? 0,
    monoFull,
  };
}

/**
 * Mode 1: Global Principal-Pulse BPM & Beat Grid Detector (65..300 BPM).
 * Uses the unified full-track musical analysis engine shared with Mode 2.
 */
export function detectBpmAndBeats(
  channels: Float32Array[],
  sampleRate: number
): BpmDetectionResult {
  const analysis = analyzeGlobalPulseAndGrid(channels, sampleRate);
  if (analysis.bpm <= 0 || analysis.beatSamples.length === 0) {
    return {
      bpm: 0,
      confidence: 0,
      firstBeatSample: 0,
      beatSamples: [],
      kickSamples: [],
      mode: 'tempo',
      attackRefined: true,
    };
  }

  return {
    bpm: analysis.bpm,
    confidence: analysis.confidence,
    firstBeatSample: analysis.firstBeatSample,
    beatSamples: analysis.beatSamples,
    kickSamples: analysis.kickSamples,
    mode: 'tempo',
    attackRefined: true,
    diagnostics: {
      mode: 'tempo',
      sampleRate,
      gridState: analysis.gridState,
      hasTempoVariation: analysis.hasTempoVariation,
      dominantBpm: analysis.bpm,
      bpmConfidence: analysis.confidence,
      tempoDecisionReason: analysis.tempoDecisionReason,
      octaveHypotheses: analysis.octaveHypotheses,
      segments: analysis.segments,
      candidateCount: analysis.beatSamples.length,
      acceptedKicks: analysis.kickSamples.length,
      rejectedOrnaments: 0,
      rejectedBass: 0,
      rejectedSnare: 0,
      rejectedOther: 0,
      backbeatSnareParity: null,
      medianAttackShiftMs: 0,
      candidates: [],
    },
  };
}

export type BpmDetectionMode = 'tempo' | 'kicks';

/**
 * Mode 2: Principal-Pulse Kick Detector (shares the exact same global analysis & beat grid as Mode 1).
 * 1. Runs analyzeGlobalPulseAndGrid() once to get the validated principal BPM, phase, segments, and theoretical beats.
 * 2. Evaluates ONLY the principal beats with an adaptive musical search window (±min(40ms, 13% of beat period))
 *    so naturally anticipated/delayed kicks are preserved while subdivisions (1/8, 1/16, triplets) are excluded.
 * 3. Rejects breaks/intros/outros without kicks, snares/claps, and sustained bass notes WITHOUT rejecting
 *    saturated Frenchcore/Hardcore kicks or quieter filtered principal kicks in secondary sections.
 * 4. Locks every accepted principal kick to its true acoustic attack start (zero fixed offset), distinguishing
 *    theoretical beatSample, real acoustic sample, and natural musicalOffsetMs.
 * 5. Scans inter-beat subdivisions/rolls/triplets strictly for diagnostic reporting (NEVER emits markers for them).
 */
export function detectAdaptiveKicks(
  channels: Float32Array[],
  sampleRate: number
): BpmDetectionResult {
  const total = channels[0]?.length ?? 0;
  if (total < sampleRate * 0.5 || sampleRate <= 0) {
    return {
      bpm: 0,
      confidence: 0,
      firstBeatSample: 0,
      beatSamples: [],
      kickSamples: [],
      mode: 'kicks',
      attackRefined: true,
    };
  }

  // Stage 1: Exact same global musical pulse, segments & theoretical beat grid as Mode 1
  const analysis = analyzeGlobalPulseAndGrid(channels, sampleRate);
  if (analysis.bpm <= 0 || analysis.beatSamples.length < 2) {
    return {
      bpm: 0,
      confidence: 0,
      firstBeatSample: 0,
      beatSamples: [],
      kickSamples: [],
      mode: 'kicks',
      attackRefined: true,
    };
  }

  const mono = analysis.monoFull;
  const segments = analysis.segments;

  // Fast causal 1-pole bands for kick verification:
  // Sub (35..135 Hz), Punch (110..300 Hz), Attack (120..2400 Hz), HighNoise (2000..7500 Hz)
  const lp = (src: Float32Array, hz: number): Float32Array => {
    const n = src.length;
    const out = new Float32Array(n);
    const a = 1 - Math.exp((-2 * Math.PI * Math.min(hz, sampleRate * 0.44)) / sampleRate);
    let y = src[0];
    for (let i = 0; i < n; i++) {
      y += a * (src[i] - y);
      out[i] = y;
    }
    return out;
  };

  const lp35 = lp(mono, 35);
  const lp110 = lp(mono, 110);
  const lp135 = lp(mono, 135);
  const lp300 = lp(mono, 300);
  const lp2000 = lp(mono, 2000);
  const lp2400 = lp(mono, 2400);
  const lp7500 = lp(mono, 7500);

  const ms = (v: number) => Math.max(1, Math.round((sampleRate * v) / 1000));
  const expectedPeriod = Math.max(ms(160), Math.round((60 / analysis.bpm) * sampleRate));
  const bodyLen = ms(38);
  const preLen = ms(18);
  const atkLen = ms(12);
  const highLen = ms(30);

  const findSegmentForSample = (sample: number): MusicalSegment | undefined => {
    for (const seg of segments) {
      if (sample >= seg.startSample && sample < seg.endSample) return seg;
    }
    return segments[segments.length - 1];
  };

  const measureKickAt = (s: number) => {
    const lo = Math.max(0, s);
    const hi = Math.min(total, s + bodyLen);
    const atkHi = Math.min(total, s + atkLen);
    const highHi = Math.min(total, s + highLen);
    const preLo = Math.max(0, s - preLen - ms(2.5));
    const preHi = Math.max(preLo + 1, s - ms(2.5));
    if (hi - lo < 8) {
      return {
        subRms: 0,
        punchRms: 0,
        atkRms: 0,
        highRms: 0,
        subJump: 0,
        atkJump: 0,
        highJump: 0,
        snareRatio: 0,
        subToBodyRatio: 0,
        punchToSubRatio: 0,
        atkToSubRatio: 0,
        decayRatio: 0.5,
      };
    }

    let sumS = 0, sumP = 0, sumA = 0, sumH = 0;
    for (let i = lo; i < hi; i++) {
      const sub = lp135[i] - lp35[i];
      const punch = lp300[i] - lp110[i];
      const atk = lp2400[i] - lp110[i];
      sumS += sub * sub;
      sumP += punch * punch;
      sumA += atk * atk;
    }
    for (let i = lo; i < highHi; i++) {
      const h = lp7500[i] - lp2000[i];
      sumH += h * h;
    }
    const n = hi - lo;
    const subRms = Math.sqrt(sumS / n);
    const punchRms = Math.sqrt(sumP / n);
    const atkRms = Math.sqrt(sumA / n);
    const highRms = Math.sqrt(sumH / Math.max(1, highHi - lo));

    let preSubSq = 0, preAtkSq = 0, preHighSq = 0;
    for (let i = preLo; i < preHi; i++) {
      const vS = lp300[i] - lp35[i];
      const vA = lp2400[i] - lp110[i];
      const vH = lp7500[i] - lp2000[i];
      preSubSq += vS * vS;
      preAtkSq += vA * vA;
      preHighSq += vH * vH;
    }
    const preN = Math.max(1, preHi - preLo);
    const preSubRms = Math.sqrt(preSubSq / preN);
    const preAtkRms = Math.sqrt(preAtkSq / preN);
    const preHighRms = Math.sqrt(preHighSq / preN);

    let atkSubSq = 0, atkHiSq = 0, highAtkSq = 0;
    for (let i = lo; i < atkHi; i++) {
      const vS = lp300[i] - lp35[i];
      const vA = lp2400[i] - lp110[i];
      const vH = lp7500[i] - lp2000[i];
      atkSubSq += vS * vS;
      atkHiSq += vA * vA;
      highAtkSq += vH * vH;
    }
    const atkN = Math.max(1, atkHi - lo);
    const subJump = Math.max(0, Math.sqrt(atkSubSq / atkN) - preSubRms * 0.92);
    const atkJump = Math.max(0, Math.sqrt(atkHiSq / atkN) - preAtkRms * 0.92);
    const highJump = Math.max(0, Math.sqrt(highAtkSq / atkN) - preHighRms * 0.95);

    const snareRatio = highRms / (subRms * 1.15 + punchRms * 0.65 + 1e-6);
    const subToBodyRatio = subRms / (subRms + punchRms + 1e-6);
    const punchToSubRatio = punchRms / (subRms + 1e-6);
    const atkToSubRatio = atkRms / (subRms + 1e-6);

    const maxSustEnd = Math.min(ms(170), Math.max(ms(90), Math.round(expectedPeriod * 0.42)));
    const sustStart = Math.min(ms(70), Math.max(ms(45), Math.round(maxSustEnd * 0.52)));
    let decayRatio = 0.5;
    if (maxSustEnd - sustStart >= ms(18) && s + maxSustEnd < total) {
      let sSust = 0;
      for (let i = s + sustStart; i < s + maxSustEnd; i++) {
        const v = lp135[i] - lp35[i];
        sSust += v * v;
      }
      const sustRms = Math.sqrt(sSust / (maxSustEnd - sustStart));
      decayRatio = subRms > 1e-6 ? sustRms / subRms : 1;
    }

    return {
      subRms,
      punchRms,
      atkRms,
      highRms,
      subJump,
      atkJump,
      highJump,
      snareRatio,
      subToBodyRatio,
      punchToSubRatio,
      atkToSubRatio,
      decayRatio,
    };
  };

  const percentile = (vals: number[], p: number) => {
    if (vals.length === 0) return 0;
    const s = [...vals].sort((a, b) => a - b);
    return s[Math.max(0, Math.min(s.length - 1, Math.floor(s.length * p)))];
  };

  // Stage 2: Adaptive musical search window around each theoretical principal beat
  // Wide enough for naturally anticipated/delayed kicks (±min(28ms, 11% of beat)),
  // narrow enough to NEVER pull in brickwall limiter pumping or 1/8, 1/3, 1/16 subdivisions.
  const adaptRadiusMs = Math.min(28, Math.max(20, (60000 / analysis.bpm) * 0.11));

  const beatRefs = analysis.beatSamples.map((beatSample, beatIdx) => {
    const ref = refineKickAttackSingle(channels, sampleRate, beatSample, {
      searchBeforeMs: adaptRadiusMs,
      searchAfterMs: adaptRadiusMs,
      floorWindowMs: 18,
      thresholdRatio: 0.09,
      maxShiftMs: adaptRadiusMs,
    });
    const seg = findSegmentForSample(beatSample);
    const musicalOffsetMs = ((ref.sample - beatSample) / sampleRate) * 1000;
    return {
      beatIdx,
      beatSample,
      sample: ref.sample,
      musicalOffsetMs,
      shiftMs: ref.shiftMs,
      segmentId: seg?.id,
      segmentLabel: seg?.label,
      m: measureKickAt(ref.sample),
    };
  });

  const activeSubVals = beatRefs.map((b) => b.m.subRms).filter((v) => v > 1e-4);
  if (activeSubVals.length === 0) {
    return {
      bpm: analysis.bpm,
      confidence: analysis.confidence,
      firstBeatSample: 0,
      beatSamples: [],
      kickSamples: [],
      mode: 'kicks',
      attackRefined: true,
    };
  }

  // Global kick references (75th percentile of clean active beats)
  const cleanPool = beatRefs.filter((b) => b.m.subRms > 1e-4 && b.m.snareRatio < 0.72);
  const refPool = cleanPool.length >= 3 ? cleanPool : beatRefs;
  const refSub = Math.max(1e-4, percentile(refPool.map((b) => b.m.subRms), 0.75));
  const refPunch = Math.max(1e-4, percentile(refPool.map((b) => b.m.punchRms), 0.75));
  const refSubJump = Math.max(1e-4, percentile(refPool.map((b) => b.m.subJump), 0.72));
  const refAtkJump = Math.max(1e-4, percentile(refPool.map((b) => b.m.atkJump), 0.72));

  // Local per-segment sub reference so quieter/filtered principal kicks in another section
  // (e.g. intro/bridge with kick timbre change) are preserved without inventing kicks in breaks
  const segRefSubMap = new Map<number, number>();
  for (const seg of segments) {
    const segBeats = beatRefs.filter(
      (b) => b.segmentId === seg.id && b.m.subRms > refSub * 0.14 && b.m.snareRatio < 0.65
    );
    if (segBeats.length >= 3) {
      segRefSubMap.set(seg.id, percentile(segBeats.map((b) => b.m.subRms), 0.75));
    }
  }

  // Alternating backbeat snare awareness (Kick on 1 & 3, Snare on 2 & 4)
  const evenBeats = beatRefs.filter((b) => b.beatIdx % 2 === 0);
  const oddBeats = beatRefs.filter((b) => b.beatIdx % 2 === 1);
  let backbeatSnareParity: 0 | 1 | null = null;
  if (evenBeats.length >= 3 && oddBeats.length >= 3) {
    const medES = percentile(evenBeats.map((b) => b.m.snareRatio), 0.55);
    const medOS = percentile(oddBeats.map((b) => b.m.snareRatio), 0.55);
    const medEJ = percentile(evenBeats.map((b) => b.m.subJump), 0.55);
    const medOJ = percentile(oddBeats.map((b) => b.m.subJump), 0.55);
    const medEH = percentile(evenBeats.map((b) => b.m.highJump), 0.55);
    const medOH = percentile(oddBeats.map((b) => b.m.highJump), 0.55);
    if (medOS > medES * 1.75 && medOH > medEH * 1.55 && medOJ < medEJ * 0.62) {
      backbeatSnareParity = 1;
    } else if (medES > medOS * 1.75 && medEH > medOH * 1.55 && medEJ < medOJ * 0.62) {
      backbeatSnareParity = 0;
    }
  }

  const diagnosticsList: KickCandidateDiagnostic[] = [];
  const finalKicks: number[] = [];

  const toDiagFeatures = (m: ReturnType<typeof measureKickAt>, gridCoherence: number) => ({
    subRms: m.subRms,
    punchRms: m.punchRms,
    midRms: m.atkRms,
    highRms: m.highRms,
    subOnsetJump: m.subJump,
    atkJump: m.atkJump,
    highOnsetJump: m.highJump,
    subToBodyRatio: m.subToBodyRatio,
    snareNoiseRatio: m.snareRatio,
    decayRatio: m.decayRatio,
    pitchDropMs: 0,
    gridCoherence,
  });

  for (const b of beatRefs) {
    const m = b.m;
    const isSnareBackbeat = backbeatSnareParity !== null && b.beatIdx % 2 === backbeatSnareParity;
    const isQuietSegment = b.segmentLabel === 'silence' || b.segmentLabel === 'break';
    const segRefSub = b.segmentId !== undefined ? segRefSubMap.get(b.segmentId) : undefined;
    // Allow quieter/filtered principal kicks ONLY in non-break segments where a clear kick sub+transient exists
    const isSoftFilteredPrincipalKick =
      !isQuietSegment &&
      segRefSub !== undefined &&
      m.subRms >= refSub * 0.22 &&
      m.subRms >= segRefSub * 0.58 &&
      m.subToBodyRatio >= 0.44 &&
      (m.subJump >= refSubJump * 0.28 || m.atkJump >= refAtkJump * 0.32) &&
      m.snareRatio < 0.50;

    let classification: KickCandidateClass = 'kick';
    let accepted = true;
    let confidence = 0.84;
    let reason = 'Kick principal confirmé sur la pulsation dominante';

    // 1. Sustained Bass note without kick (checked BEFORE low-sub fallback so sustained bass notes
    // in breakdowns are explicitly classified as 'bass' rather than generic 'other', while saturated
    // Frenchcore/Hardcore kicks with strong punch/attack are NEVER misclassified as bass!)
    const isSustainedBass =
      m.subRms >= refSub * 0.22 &&
      m.decayRatio >= 0.90 &&
      m.atkJump < refAtkJump * 0.34 &&
      m.punchRms < refPunch * 0.60;

    const minSubThresh = isQuietSegment ? refSub * 0.38 : refSub * 0.30;
    if (isSustainedBass) {
      classification = 'bass';
      accepted = false;
      confidence = 0.86;
      reason = 'Note de basse soutenue sans attaque percussive de kick';
    }
    // 2. Break / Intro / Outro / Empty beat without real kick (NEVER invent a kick)
    else if (
      !isSoftFilteredPrincipalKick &&
      (m.subRms < minSubThresh ||
        (m.subRms < refSub * 0.36 && m.atkJump < refAtkJump * 0.30 && m.subJump < refSubJump * 0.30))
    ) {
      classification = m.snareRatio >= 0.65 && m.highJump > refSub * 0.15 ? 'snare' : 'other';
      accepted = false;
      confidence = 0.88;
      reason =
        classification === 'snare'
          ? 'Caisse claire / percussion sans kick dans un passage calme'
          : 'Temps sans kick réel (break / intro / outro)';
    }
    // 3. Snare / Clap on beat (including backbeat snare layered over bass)
    else if (
      (isSnareBackbeat && m.snareRatio >= 0.35 && m.subJump < refSubJump * 0.58) ||
      (m.snareRatio >= 0.68 && m.subJump < refSubJump * 0.48 && m.atkJump < refAtkJump * 0.52)
    ) {
      classification = 'snare';
      accepted = false;
      confidence = Math.min(0.96, 0.68 + m.snareRatio * 0.22);
      reason = isSnareBackbeat
        ? 'Caisse claire sur contre-temps (motif alterné + fort contenu 2-7.5 kHz)'
        : 'Caisse claire / clap sans impact de grosse caisse';
    } else {
      const subScore = Math.min(1, m.subRms / (refSub * 0.85));
      const atkScore = Math.min(1, Math.max(m.atkJump / (refAtkJump * 0.7), m.subJump / (refSubJump * 0.7)));
      confidence = Math.max(0.55, Math.min(0.99, subScore * 0.5 + atkScore * 0.35 + 0.15));
      finalKicks.push(b.sample);
    }

    diagnosticsList.push({
      sample: b.sample,
      beatSample: b.beatSample,
      musicalOffsetMs: b.musicalOffsetMs,
      timeSec: b.sample / sampleRate,
      segmentId: b.segmentId,
      segmentLabel: b.segmentLabel,
      gridRole: 'beat',
      classification,
      accepted,
      confidence,
      reason,
      attackShiftMs: b.musicalOffsetMs,
      features: toDiagFeatures(m, 1.0),
    });
  }

  // Stage 3 (DIAGNOSTIC ONLY — ZERO markers added!):
  // Identify inter-beat subdivisions (1/8 double kicks, 1/16 rolls, 1/3 triplets) so they are
  // explicitly reported as rejected ornaments without EVER creating markers in kickSamples.
  let rejectedOrnaments = 0;
  const minClearSamples = Math.max(ms(55), Math.round(expectedPeriod * 0.16));
  const ornPositions: number[] = [];

  for (let i = 0; i + 1 < beatRefs.length; i++) {
    const bCur = beatRefs[i];
    const bNext = beatRefs[i + 1];
    const gap = bNext.beatSample - bCur.beatSample;
    if (gap < expectedPeriod * 0.8 || gap > expectedPeriod * 1.25) continue;

    const subProbes: Array<{ frac: number; role: 'half-beat' | 'sixteenth' | 'triplet'; label: string }> = [
      { frac: 0.5, role: 'half-beat', label: 'Double-kick / contre-temps 1/8 hors pulsation principale écarté' },
      { frac: 0.25, role: 'sixteenth', label: 'Roulement / subdivision 1/16 hors pulsation principale écarté' },
      { frac: 0.75, role: 'sixteenth', label: 'Roulement / subdivision 1/16 hors pulsation principale écarté' },
      { frac: 1 / 3, role: 'triplet', label: 'Triolet 1/3 hors pulsation principale écarté' },
      { frac: 2 / 3, role: 'triplet', label: 'Triolet 2/3 hors pulsation principale écarté' },
    ];

    for (const pr of subProbes) {
      const est = Math.round(bCur.beatSample + gap * pr.frac);
      if (est < ms(25) || est >= total - ms(25)) continue;
      const preM = measureKickAt(est);
      if (preM.subRms < refSub * 0.45 || preM.snareRatio >= 0.55) continue;
      if (preM.atkJump < refAtkJump * 0.30 && preM.subJump < refSubJump * 0.32) continue;

      const ref = refineKickAttackSingle(channels, sampleRate, est, {
        searchBeforeMs: 14,
        searchAfterMs: 14,
        floorWindowMs: 12,
        thresholdRatio: 0.09,
        maxShiftMs: 14,
      });
      // Must be clearly away from principal beats AND already-counted ornaments
      if (
        Math.abs(ref.sample - bCur.sample) < minClearSamples ||
        Math.abs(ref.sample - bNext.sample) < minClearSamples ||
        ornPositions.some((p) => Math.abs(p - ref.sample) < ms(45))
      ) {
        continue;
      }

      const m = measureKickAt(ref.sample);
      const isOrnamentKick =
        m.subRms >= refSub * 0.46 &&
        m.punchRms >= refPunch * 0.45 &&
        (m.atkJump >= refAtkJump * 0.30 || m.subJump >= refSubJump * 0.32) &&
        m.snareRatio < 0.55;

      if (isOrnamentKick) {
        ornPositions.push(ref.sample);
        rejectedOrnaments++;
        diagnosticsList.push({
          sample: ref.sample,
          timeSec: ref.sample / sampleRate,
          segmentId: bCur.segmentId,
          segmentLabel: bCur.segmentLabel,
          gridRole: pr.role,
          classification: 'ornament',
          accepted: false,
          confidence: 0.85,
          reason: pr.label,
          attackShiftMs: ref.shiftMs,
          features: toDiagFeatures(m, 0.5),
        });
      }
    }
  }

  finalKicks.sort((a, b) => a - b);
  diagnosticsList.sort((a, b) => a.sample - b.sample);

  const rejectedBass = diagnosticsList.filter((d) => !d.accepted && d.classification === 'bass').length;
  const rejectedSnare = diagnosticsList.filter((d) => !d.accepted && d.classification === 'snare').length;
  const rejectedOther = diagnosticsList.filter((d) => !d.accepted && d.classification === 'other').length;
  const shifts = diagnosticsList.filter((d) => d.accepted).map((d) => d.attackShiftMs);

  return {
    bpm: analysis.bpm,
    confidence: analysis.confidence,
    firstBeatSample: finalKicks[0] ?? analysis.firstBeatSample,
    beatSamples: [...finalKicks],
    kickSamples: finalKicks,
    mode: 'kicks',
    attackRefined: true,
    diagnostics: {
      mode: 'kicks',
      sampleRate,
      gridState: analysis.gridState,
      hasTempoVariation: analysis.hasTempoVariation,
      dominantBpm: analysis.bpm,
      bpmConfidence: analysis.confidence,
      tempoDecisionReason: analysis.tempoDecisionReason,
      octaveHypotheses: analysis.octaveHypotheses,
      segments: analysis.segments,
      candidateCount: diagnosticsList.length,
      acceptedKicks: finalKicks.length,
      rejectedOrnaments,
      rejectedBass,
      rejectedSnare,
      rejectedOther,
      backbeatSnareParity,
      medianAttackShiftMs: shifts.length > 0 ? percentile(shifts, 0.5) : 0,
      candidates: diagnosticsList,
    },
  };
}

/**
 * Computes left/right playback mute gains from channel count and G/D checkbox flags.
 */
export function computeChannelMuteGains(
  channelCount: number,
  enabledChannels: [boolean, boolean]
): [number, number] {
  if (channelCount <= 1) {
    const g = enabledChannels[0] ? 1 : 0;
    return [g, g];
  }
  return [enabledChannels[0] ? 1 : 0, enabledChannels[1] ? 1 : 0];
}

/**
 * Reverses audio samples in [startSample, endSample) for reverse playback.
 */
export function reverseChannelsRange(
  channels: Float32Array[],
  startSample: number,
  endSample: number
): Float32Array[] {
  const total = channels[0]?.length ?? 0;
  const safeStart = Math.max(0, Math.min(total, Math.floor(startSample)));
  const safeEnd = Math.max(safeStart, Math.min(total, Math.floor(endSample)));
  const len = safeEnd - safeStart;
  return channels.map((ch) => {
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      out[i] = ch[safeEnd - 1 - i];
    }
    return out;
  });
}

/**
 * Computes playhead sample position for forward, looped, or reverse playback.
 */
export function computePlaybackSamplePosition(params: {
  isReverse: boolean;
  isLooping: boolean;
  startSample: number;
  endSample: number;
  playedSamples: number;
}): number {
  const { isReverse, isLooping, startSample, endSample, playedSamples } = params;
  const segLen = Math.max(1, endSample - startSample);
  if (isReverse) {
    if (isLooping) {
      return endSample - (playedSamples % segLen);
    }
    return Math.max(startSample, endSample - playedSamples);
  }
  if (isLooping) {
    return startSample + (playedSamples % segLen);
  }
  return Math.min(endSample, startSample + playedSamples);
}

