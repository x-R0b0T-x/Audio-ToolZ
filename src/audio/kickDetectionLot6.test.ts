import test from 'node:test';
import assert from 'node:assert/strict';
import { detectAdaptiveKicks, detectBpmAndBeats } from './dsp';
import { zeroPhaseBandPass } from './kickClassifier';
import { extractIntegralRhythmFeatures } from './rhythmFeatures';
import { segmentTrackAdaptively } from './musicalSegmentation';

// Deterministic PRNG (Mulberry32) for reproducible snare noise / groove jitter
function makeRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addElectronicKick(
  sig: Float32Array,
  pos: number,
  sr: number,
  amp = 0.85,
  tailDecay = 10,
  clickAmp = 0.28,
  softFilter = false
) {
  const len = Math.round(sr * 0.24);
  for (let k = 0; k < len && pos + k < sig.length; k++) {
    const dt = k / sr;
    const freq = softFilter ? 48 + 75 * Math.exp(-dt * 30) : 48 + 150 * Math.exp(-dt * 42);
    // Integrated phase for realistic pitch sweep
    const phase =
      2 * Math.PI * (48 * dt + ((softFilter ? 75 : 150) / (softFilter ? 30 : 42)) * (1 - Math.exp(-dt * (softFilter ? 30 : 42))));
    const env = Math.exp(-dt * tailDecay) * (softFilter ? Math.min(1, dt / 0.0025) : 1);
    const body = Math.sin(phase) * env * amp;
    const click =
      !softFilter && dt < 0.004
        ? Math.sin(2 * Math.PI * 1900 * dt) * (1 - dt / 0.004) * clickAmp
        : 0;
    sig[pos + k] += body + click;
  }
}

function addAcousticSnare(sig: Float32Array, pos: number, sr: number, rng: () => number, amp = 0.72) {
  const len = Math.round(sr * 0.19);
  for (let k = 0; k < len && pos + k < sig.length; k++) {
    const dt = k / sr;
    // Realistic snare: 185 Hz shell body + strong broadband 2-8 kHz snare wire burst
    const shell = Math.sin(2 * Math.PI * 185 * dt) * Math.exp(-dt * 22) * amp * 0.52;
    const noise = (rng() * 2 - 1) * Math.exp(-dt * 18) * amp * 0.72;
    sig[pos + k] += shell + noise;
  }
}

function addSustainedBassNote(
  sig: Float32Array,
  pos: number,
  durSec: number,
  freqHz: number,
  sr: number,
  amp = 0.55
) {
  const len = Math.round(sr * durSec);
  for (let k = 0; k < len && pos + k < sig.length; k++) {
    const dt = k / sr;
    // Smooth bass attack (18 ms) + sustained body (typical synth/electric bass)
    const attack = Math.min(1, dt / 0.018);
    const release = dt > durSec - 0.025 ? Math.max(0, (durSec - dt) / 0.025) : 1;
    const wave =
      Math.sin(2 * Math.PI * freqHz * dt) * 0.78 +
      Math.sin(2 * Math.PI * freqHz * 2 * dt) * 0.22;
    sig[pos + k] += wave * attack * release * amp;
  }
}

function addHiHat(sig: Float32Array, pos: number, sr: number, rng: () => number, amp = 0.28) {
  const len = Math.round(sr * 0.06);
  for (let k = 0; k < len && pos + k < sig.length; k++) {
    const dt = k / sr;
    const n = (rng() * 2 - 1) * Math.exp(-dt * 55) * amp;
    sig[pos + k] += n;
  }
}

interface MatchMetrics {
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  medianAbsErrMs: number;
  meanBiasMs: number;
}

function evaluateDetection(
  detected: number[],
  groundTruth: number[],
  sampleRate: number,
  tolMs = 22
): MatchMetrics {
  const tolSamples = Math.round((sampleRate * tolMs) / 1000);
  const usedGt = new Set<number>();
  const signedErrorsMs: number[] = [];
  let tp = 0;
  let fp = 0;

  for (const d of detected) {
    let bestIdx = -1;
    let bestDist = tolSamples + 1;
    for (let i = 0; i < groundTruth.length; i++) {
      if (usedGt.has(i)) continue;
      const dist = Math.abs(d - groundTruth[i]);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      usedGt.add(bestIdx);
      tp++;
      signedErrorsMs.push(((d - groundTruth[bestIdx]) / sampleRate) * 1000);
    } else {
      fp++;
    }
  }

  const fn = groundTruth.length - tp;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  const absErrs = signedErrorsMs.map((e) => Math.abs(e)).sort((a, b) => a - b);
  const medianAbsErrMs = absErrs.length > 0 ? absErrs[Math.floor(absErrs.length / 2)] : 0;
  const meanBiasMs =
    signedErrorsMs.length > 0
      ? signedErrorsMs.reduce((a, b) => a + b, 0) / signedErrorsMs.length
      : 0;

  return { tp, fp, fn, precision, recall, f1, medianAbsErrMs, meanBiasMs };
}

test('zeroPhaseBandPass introduces 0-sample phase delay across all 4 classification bands', () => {
  const sr = 44100;
  const n = 4096;
  const imp = new Float32Array(n);
  const center = 2048;
  imp[center] = 1.0;

  const bands: Array<[number, number]> = [
    [35, 95],
    [95, 240],
    [240, 1200],
    [2000, 8000],
  ];

  for (const [lo, hi] of bands) {
    const out = zeroPhaseBandPass(imp, lo, hi, sr);
    let peakIdx = 0;
    let peakVal = -1;
    for (let i = 0; i < n; i++) {
      if (Math.abs(out[i]) > peakVal) {
        peakVal = Math.abs(out[i]);
        peakIdx = i;
      }
    }
    assert.equal(peakIdx, center, `Band ${lo}-${hi} Hz shifted impulse from ${center} to ${peakIdx}`);
  }
});

test('Mode 1 (detectBpmAndBeats) adaptively anchors markers on true attack start (<= 2.0 ms median, no late peak bias)', () => {
  const sr = 44100;
  const bpm = 126;
  const period = Math.round((sr * 60) / bpm);
  const total = sr * 10;
  const sig = new Float32Array(total);
  const trueKicks: number[] = [];

  // Background bass pad so unfiltered floor is non-zero
  for (let i = 0; i < total; i++) {
    const t = i / sr;
    sig[i] = 0.14 * Math.sin(2 * Math.PI * 110 * t) + 0.08 * Math.sin(2 * Math.PI * 220 * t);
  }
  for (let pos = Math.round(sr * 0.42); pos < total - sr * 0.4; pos += period) {
    trueKicks.push(pos);
    addElectronicKick(sig, pos, sr, 0.82, 9.5, 0.25);
  }

  const res = detectBpmAndBeats([sig], sr);
  assert.equal(res.mode, 'tempo');
  assert.equal(res.attackRefined, true);
  assert.ok(Math.abs(res.bpm - bpm) <= 0.25, `Mode 1 BPM ${res.bpm} vs ${bpm}`);

  const m = evaluateDetection(res.kickSamples, trueKicks, sr, 15);
  assert.ok(m.medianAbsErrMs <= 2.0, `Mode 1 median attack error ${m.medianAbsErrMs.toFixed(2)} ms > 2.0 ms`);
  assert.ok(
    Math.abs(m.meanBiasMs) <= 1.8,
    `Mode 1 systematic bias ${m.meanBiasMs.toFixed(2)} ms out of [-1.8, +1.8] ms`
  );
});

test('LOT 6.2 — 9-scenario annotated Mode 2 benchmark (Precision/Recall/F1 >= 95%, median attack <= 2.0 ms)', () => {
  const sr = 44100;
  const rng = makeRng(20261213);

  let totalTp = 0;
  let totalFp = 0;
  let totalFn = 0;
  const allMedianErrors: number[] = [];

  // Scenario 1: Electro / Dance 4-on-the-floor (128 BPM) + claps on 2 & 4 + offbeat hats
  {
    const bpm = 128;
    const period = Math.round((sr * 60) / bpm);
    const total = sr * 10;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    let beatIdx = 0;
    for (let pos = Math.round(sr * 0.4); pos < total - sr * 0.4; pos += period, beatIdx++) {
      gt.push(pos);
      addElectronicKick(sig, pos, sr, 0.85, 10, 0.3);
      if (beatIdx % 2 === 1) addAcousticSnare(sig, pos, sr, rng, 0.45);
      addHiHat(sig, pos + Math.round(period * 0.5), sr, rng, 0.3);
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    assert.ok(m.f1 >= 0.95, `S1 Electro F1=${m.f1.toFixed(3)} (tp=${m.tp}, fp=${m.fp}, fn=${m.fn})`);
    assert.ok(m.medianAbsErrMs <= 2.0, `S1 medianErr=${m.medianAbsErrMs.toFixed(2)} ms`);
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Scenario 2: Hardcore 195 BPM + 8th-note double kicks (Mode 2 MUST keep principal beats ONLY & reject 8th-note ornaments!)
  {
    const bpm = 195;
    const period = Math.round((sr * 60) / bpm);
    const half = Math.round(period * 0.5);
    const total = sr * 8;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    for (let bar = 0; bar < 5; bar++) {
      const base = Math.round(sr * 0.45) + bar * period * 4;
      const mainBeats = [base, base + period, base + period * 2, base + period * 3];
      for (const p of mainBeats) {
        if (p < total - sr * 0.3) {
          gt.push(p);
          addElectronicKick(sig, p, sr, 0.88, 7.5, 0.32);
        }
      }
      // 8th-note double-kick ornament (MUST be rejected, never marked!)
      if (base + half < total - sr * 0.3) {
        addElectronicKick(sig, base + half, sr, 0.86, 7.5, 0.3);
      }
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    assert.ok(m.f1 >= 0.95, `S2 Hardcore principal-only F1=${m.f1.toFixed(3)} (tp=${m.tp}, fp=${m.fp}, fn=${m.fn})`);
    assert.ok(
      (res.diagnostics?.rejectedOrnaments ?? 0) >= 3,
      `S2 should reject 8th-note double-kick ornaments, got ${res.diagnostics?.rejectedOrnaments}`
    );
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Scenario 3: Heavy sustained bass + 4-beat bass-only breakdown (MUST reject bass notes!)
  {
    const bpm = 124;
    const period = Math.round((sr * 60) / bpm);
    const total = sr * 12;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    let beatIdx = 0;
    for (let pos = Math.round(sr * 0.4); pos < total - sr * 0.5; pos += period, beatIdx++) {
      const inBassBreakdown = beatIdx >= 8 && beatIdx < 12;
      if (!inBassBreakdown) {
        gt.push(pos);
        addElectronicKick(sig, pos, sr, 0.85, 11, 0.28);
      } else {
        // Loud sustained sub-bass note (58 Hz) with no kick
        addSustainedBassNote(sig, pos, 0.44, 58, sr, 0.65);
      }
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    assert.ok(res.diagnostics && res.diagnostics.rejectedBass >= 3, `S3 should explicitly classify rejected bass notes, got ${res.diagnostics?.rejectedBass}`);
    const s3Fps = (res.diagnostics?.candidates ?? []).filter((c) => c.accepted && c.timeSec >= 4.0 && c.timeSec <= 6.5).map((c) => `${c.timeSec.toFixed(2)}s(${c.gridRole},d=${c.features.decayRatio.toFixed(2)},aJ=${c.features.atkJump.toFixed(3)},sJ=${c.features.subOnsetJump.toFixed(3)},pd=${c.features.pitchDropMs.toFixed(1)})`);
    assert.ok(m.fp === 0, `S3 Bass breakdown produced ${m.fp} false positives: ${s3Fps.join(', ')}`);
    assert.ok(m.f1 >= 0.95, `S3 Bass breakdown F1=${m.f1.toFixed(3)}`);
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Scenario 4: Rock / Acoustic Drums (Kick 1 & 3, Snare 2 & 4 + simultaneous bass on all beats!)
  {
    const bpm = 116;
    const period = Math.round((sr * 60) / bpm);
    const total = sr * 11;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    let beatIdx = 0;
    for (let pos = Math.round(sr * 0.4); pos < total - sr * 0.5; pos += period, beatIdx++) {
      // Sustained electric bass playing across all beats
      addSustainedBassNote(sig, pos, 0.46, beatIdx % 2 === 0 ? 55 : 65, sr, 0.34);
      if (beatIdx % 2 === 0) {
        gt.push(pos);
        addElectronicKick(sig, pos, sr, 0.86, 12, 0.3);
      } else {
        addAcousticSnare(sig, pos, sr, rng, 0.78);
      }
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    const d4 = res.diagnostics;
    assert.ok(
      d4 && d4.rejectedSnare >= 6,
      `S4 should reject snares, got bpm=${res.bpm} grid=${d4?.gridState} var=${d4?.hasTempoVariation} cands=${d4?.candidateCount} K=${d4?.acceptedKicks} B=${d4?.rejectedBass} S=${d4?.rejectedSnare} C=${d4?.rejectedClap} P=${d4?.rejectedOtherPerc} U=${d4?.rejectedUncertain} O=${d4?.rejectedOther} fp=${m.fp} fn=${m.fn}`
    );
    assert.ok(m.fp <= 1, `S4 Rock snares produced ${m.fp} false positives (tp=${m.tp}, fn=${m.fn})`);
    assert.ok(m.f1 >= 0.95, `S4 Rock F1=${m.f1.toFixed(3)}`);
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Scenario 5: Hip-Hop / Breakbeat (96 BPM: Principal kicks on 1 & 3 + Snares on 2 & 4 + offbeat ornaments on 2.5 & 4.75 rejected)
  {
    const bpm = 96;
    const period = Math.round((sr * 60) / bpm);
    const total = sr * 12;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    for (let bar = 0; bar < 4; bar++) {
      const b0 = Math.round(sr * 0.45) + bar * period * 4;
      for (const off of [0, period * 2]) {
        const p = b0 + off;
        if (p < total - sr * 0.35) {
          gt.push(p);
          addElectronicKick(sig, p, sr, 0.88, 10, 0.28);
        }
      }
      // Offbeat syncopated ornaments (2.5 and 4.75) MUST be rejected by Mode 2 principal-pulse rule
      for (const off of [Math.round(period * 1.5), Math.round(period * 3.75)]) {
        const p = b0 + off;
        if (p < total - sr * 0.35) {
          addElectronicKick(sig, p, sr, 0.86, 10, 0.28);
        }
      }
      addAcousticSnare(sig, b0 + period, sr, rng, 0.74);
      addAcousticSnare(sig, b0 + period * 3, sr, rng, 0.74);
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    assert.ok(m.f1 >= 0.92, `S5 Hip-Hop principal-only F1=${m.f1.toFixed(3)} (tp=${m.tp}, fp=${m.fp}, fn=${m.fn})`);
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Scenario 6: Dense compressed / soft-limited Pop mix
  {
    const bpm = 122;
    const period = Math.round((sr * 60) / bpm);
    const total = sr * 9;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    for (let i = 0; i < total; i++) {
      const t = i / sr;
      sig[i] = 0.22 * Math.sin(2 * Math.PI * 260 * t) + 0.16 * Math.sin(2 * Math.PI * 520 * t);
    }
    for (let pos = Math.round(sr * 0.4); pos < total - sr * 0.4; pos += period) {
      gt.push(pos);
      addElectronicKick(sig, pos, sr, 0.92, 10, 0.28);
    }
    // Apply brickwall tanh limiting to simulate hot master
    for (let i = 0; i < total; i++) {
      sig[i] = Math.tanh(sig[i] * 1.85);
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    assert.ok(m.f1 >= 0.95, `S6 Dense limited mix F1=${m.f1.toFixed(3)}`);
    assert.ok(m.medianAbsErrMs <= 2.0, `S6 medianErr=${m.medianAbsErrMs.toFixed(2)} ms > 2.0 ms`);
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Scenario 7: Quiet Intro (2s pad) + Kick drop + Quiet Outro (2s pad)
  {
    const bpm = 128;
    const period = Math.round((sr * 60) / bpm);
    const total = sr * 11;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    for (let i = 0; i < total; i++) {
      const t = i / sr;
      sig[i] = 0.12 * Math.sin(2 * Math.PI * 330 * t) + 0.08 * Math.sin(2 * Math.PI * 495 * t);
    }
    for (let pos = Math.round(sr * 2.2); pos < sr * 8.6; pos += period) {
      gt.push(pos);
      addElectronicKick(sig, pos, sr, 0.85, 10, 0.26);
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    assert.ok(m.fp === 0, `S7 Quiet intro/outro produced ${m.fp} false positives`);
    assert.ok(m.f1 >= 0.95, `S7 Intro/outro F1=${m.f1.toFixed(3)}`);
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Scenario 8: Soft / Low-pass filtered kicks (no beater click)
  {
    const bpm = 120;
    const period = Math.round((sr * 60) / bpm);
    const total = sr * 9;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    for (let pos = Math.round(sr * 0.4); pos < total - sr * 0.4; pos += period) {
      gt.push(pos);
      addElectronicKick(sig, pos, sr, 0.78, 10, 0, true);
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    assert.ok(m.f1 >= 0.95, `S8 Soft filtered kicks F1=${m.f1.toFixed(3)}`);
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Scenario 9: Humanized groove (±12 ms micro-timing jitter on kicks)
  {
    const bpm = 118;
    const period = Math.round((sr * 60) / bpm);
    const total = sr * 10;
    const sig = new Float32Array(total);
    const gt: number[] = [];
    for (let base = Math.round(sr * 0.45); base < total - sr * 0.45; base += period) {
      const jitter = Math.round((rng() * 2 - 1) * sr * 0.012);
      const pos = base + jitter;
      gt.push(pos);
      addElectronicKick(sig, pos, sr, 0.85, 11, 0.28);
    }
    const res = detectAdaptiveKicks([sig], sr);
    const m = evaluateDetection(res.kickSamples, gt, sr);
    assert.ok(m.f1 >= 0.95, `S9 Humanized groove F1=${m.f1.toFixed(3)}`);
    assert.ok(m.medianAbsErrMs <= 2.0, `S9 medianErr=${m.medianAbsErrMs.toFixed(2)} ms > 2.0 ms`);
    totalTp += m.tp; totalFp += m.fp; totalFn += m.fn; allMedianErrors.push(m.medianAbsErrMs);
  }

  // Global aggregate metrics across all 9 scenarios
  const globalPrecision = totalTp / (totalTp + totalFp);
  const globalRecall = totalTp / (totalTp + totalFn);
  const globalF1 = (2 * globalPrecision * globalRecall) / (globalPrecision + globalRecall);
  allMedianErrors.sort((a, b) => a - b);
  const overallMedianAttackMs = allMedianErrors[Math.floor(allMedianErrors.length / 2)];

  console.log(
    `[LOT 6.2 BENCHMARK] TP=${totalTp} FP=${totalFp} FN=${totalFn} | ` +
      `Precision=${(globalPrecision * 100).toFixed(2)}% Recall=${(globalRecall * 100).toFixed(2)}% ` +
      `F1=${(globalF1 * 100).toFixed(2)}% | MedianAttackErr=${overallMedianAttackMs.toFixed(2)} ms`
  );

  assert.ok(globalPrecision >= 0.95, `Global Precision ${(globalPrecision * 100).toFixed(2)}% < 95%`);
  assert.ok(globalRecall >= 0.95, `Global Recall ${(globalRecall * 100).toFixed(2)}% < 95%`);
  assert.ok(globalF1 >= 0.95, `Global F1 ${(globalF1 * 100).toFixed(2)}% < 95%`);
  assert.ok(overallMedianAttackMs <= 2.0, `Global median attack error ${overallMedianAttackMs.toFixed(2)} ms > 2.0 ms`);
});

test('Adaptive segmentation identifies intro, rhythmic drop, bass-only break and outro without fixed durations', () => {
  const sr = 44100;
  const total = sr * 24;
  const sig = new Float32Array(total);
  const period = Math.round((sr * 60) / 128);

  // 0..4s: quiet pad intro
  for (let i = 0; i < sr * 4; i++) {
    const t = i / sr;
    sig[i] = 0.08 * Math.sin(2 * Math.PI * 330 * t);
  }
  // 4..12s: full 128 BPM kick drop
  for (let pos = sr * 4; pos < sr * 12; pos += period) {
    addElectronicKick(sig, pos, sr, 0.88, 10, 0.3);
  }
  // 12..18s: sustained sub-bass-only break (no kicks)
  for (let pos = sr * 12; pos < sr * 18; pos += period) {
    addSustainedBassNote(sig, pos, 0.45, 55, sr, 0.62);
  }
  // 18..24s: fading outro pad
  for (let i = sr * 18; i < total; i++) {
    const t = i / sr;
    const fade = Math.max(0, 1 - (i - sr * 18) / (sr * 6));
    sig[i] = 0.09 * fade * Math.sin(2 * Math.PI * 260 * t);
  }

  const res = detectAdaptiveKicks([sig], sr);
  const segs = segmentTrackAdaptively(extractIntegralRhythmFeatures(sig, sr));
  assert.ok(segs.length >= 3, `Expected >= 3 adaptive segments, got ${segs.length}`);
  assert.ok(
    segs.some((s) => s.label === 'drop' || s.label === 'rhythmic'),
    `Expected a rhythmic/drop segment, got: ${segs.map((s) => s.label).join(', ')}`
  );
  assert.ok(
    segs.some((s) => s.label === 'bass-only' || s.label === 'break' || s.label === 'intro'),
    `Expected non-drum segment classification, got: ${segs.map((s) => s.label).join(', ')}`
  );
  // Zero false kicks during the 0..3.8s intro and 18.2..24s outro
  const introOutroFps = res.kickSamples.filter((s) => s < sr * 3.8 || s > sr * 18.2);
  assert.equal(introOutroFps.length, 0, `Unexpected kicks in intro/outro: ${introOutroFps.length}`);
});

test('Tempo engine detects 808 kicks while rejecting non-rhythmic silence', () => {
  const sr = 44100;
  // Part A: 112 BPM (0..10s) -> Part B: 136 BPM (10..20s)
  const total = sr * 20;
  const sig = new Float32Array(total);
  const p1 = Math.round((sr * 60) / 112);
  const p2 = Math.round((sr * 60) / 136);
  for (let pos = Math.round(sr * 0.4); pos < sr * 10; pos += p1) {
    // 808-style longer sub kick with initial pitch punch
    addElectronicKick(sig, pos, sr, 0.85, 5.2, 0.22);
  }
  for (let pos = sr * 10; pos < total - sr * 0.4; pos += p2) {
    addElectronicKick(sig, pos, sr, 0.85, 9.5, 0.28);
  }

  const res = detectAdaptiveKicks([sig], sr);
  assert.ok(res.bpm > 0);
  assert.ok(res.kickSamples.length >= 30, `Expected kicks across track, got ${res.kickSamples.length}`);

  // Non-rhythmic pure silence must not force a grid
  const silence = new Float32Array(sr * 4);
  const resSilent = detectAdaptiveKicks([silence], sr);
  assert.equal(resSilent.bpm, 0);
  assert.equal(resSilent.kickSamples.length, 0);
});

test('LOT 6.2 — 7 mandatory rhythmic coherence cases (129 vs 258 BPM, subdivisions, double kicks, acceleration, tempo change, breaks)', () => {
  const sr = 44100;

  // Case 1: Stable 129.0 BPM track -> Mode 1 & Mode 2 both lock to 129.0 BPM (±0.4)
  {
    const total = sr * 12;
    const sig = new Float32Array(total);
    const period = Math.round((sr * 60) / 129);
    for (let pos = Math.round(sr * 0.4); pos < total - sr * 0.4; pos += period) {
      addElectronicKick(sig, pos, sr, 0.85, 10, 0.28);
    }
    const m1 = detectBpmAndBeats([sig], sr);
    const m2 = detectAdaptiveKicks([sig], sr);
    assert.ok(Math.abs(m1.bpm - 129) <= 0.4, `Case 1 (129 BPM) Mode 1 got ${m1.bpm}`);
    assert.ok(Math.abs(m2.bpm - 129) <= 0.4, `Case 1 (129 BPM) Mode 2 got ${m2.bpm}`);
    assert.equal(m1.bpm, m2.bpm, 'Mode 1 and Mode 2 must agree on BPM');
  }

  // Case 2: Genuine 258.0 BPM Speedcore/Hardcore track -> MUST NOT be halved to 129 BPM!
  {
    const total = sr * 10;
    const sig = new Float32Array(total);
    const period = Math.round((sr * 60) / 258);
    for (let pos = Math.round(sr * 0.35); pos < total - sr * 0.35; pos += period) {
      addElectronicKick(sig, pos, sr, 0.88, 16, 0.32);
    }
    const m1 = detectBpmAndBeats([sig], sr);
    const m2 = detectAdaptiveKicks([sig], sr);
    assert.ok(Math.abs(m1.bpm - 258) <= 1.2, `Case 2 (true 258 BPM) Mode 1 got ${m1.bpm}`);
    assert.ok(Math.abs(m2.bpm - 258) <= 1.2, `Case 2 (true 258 BPM) Mode 2 got ${m2.bpm}`);
  }

  // Case 3: 129.0 BPM with kicks on beats AND weaker offbeat subdivisions -> main tempo stays 129 BPM (NOT 258!)
  {
    const total = sr * 12;
    const sig = new Float32Array(total);
    const period = Math.round((sr * 60) / 129);
    const half = Math.round(period * 0.5);
    for (let pos = Math.round(sr * 0.4); pos < total - sr * 0.4; pos += period) {
      addElectronicKick(sig, pos, sr, 0.9, 10, 0.3);
      // Weaker offbeat kick / bass-kick subdivision on every 8th-note
      addElectronicKick(sig, pos + half, sr, 0.42, 12, 0.12);
    }
    const m1 = detectBpmAndBeats([sig], sr);
    const m2 = detectAdaptiveKicks([sig], sr);
    assert.ok(Math.abs(m1.bpm - 129) <= 0.6, `Case 3 (129 BPM + offbeats) Mode 1 got ${m1.bpm}`);
    assert.ok(Math.abs(m2.bpm - 129) <= 0.6, `Case 3 (129 BPM + offbeats) Mode 2 got ${m2.bpm}`);
  }

  // Case 4: 129.0 BPM with periodic double-kick rolls -> tempo stays 129 BPM, Mode 2 marks principal beats ONLY & rejects rolls
  {
    const total = sr * 12;
    const sig = new Float32Array(total);
    const period = Math.round((sr * 60) / 129);
    const half = Math.round(period * 0.5);
    const gt: number[] = [];
    for (let bar = 0; bar < 6; bar++) {
      const b0 = Math.round(sr * 0.45) + bar * period * 4;
      const mainBeats = [b0, b0 + period, b0 + period * 2, b0 + period * 3];
      for (const k of mainBeats) {
        if (k < total - sr * 0.35) {
          gt.push(k);
          addElectronicKick(sig, k, sr, 0.86, 10, 0.28);
        }
      }
      const roll = b0 + period * 3 + half;
      if (roll < total - sr * 0.35) {
        addElectronicKick(sig, roll, sr, 0.86, 10, 0.28);
      }
    }
    const m1 = detectBpmAndBeats([sig], sr);
    const m2 = detectAdaptiveKicks([sig], sr);
    assert.ok(Math.abs(m1.bpm - 129) <= 0.6, `Case 4 (double kicks) Mode 1 got ${m1.bpm}`);
    const evalM2 = evaluateDetection(m2.kickSamples, gt, sr);
    assert.ok(evalM2.f1 >= 0.95, `Case 4 (double kicks principal-only) Mode 2 F1=${evalM2.f1.toFixed(3)}`);
    assert.ok((m2.diagnostics?.rejectedOrnaments ?? 0) >= 4, `Case 4 should reject double-kick rolls, got ${m2.diagnostics?.rejectedOrnaments}`);
  }

  // Case 5: Genuine tempo acceleration (116 -> 132 -> 148 BPM across three 8s sections)
  {
    const total = sr * 24;
    const sig = new Float32Array(total);
    const sections = [
      { start: 0.4, end: 8, bpm: 116 },
      { start: 8, end: 16, bpm: 132 },
      { start: 16, end: 23.6, bpm: 148 },
    ];
    for (const sec of sections) {
      const p = Math.round((sr * 60) / sec.bpm);
      for (let pos = Math.round(sr * sec.start); pos < Math.round(sr * sec.end); pos += p) {
        addElectronicKick(sig, pos, sr, 0.86, 10, 0.28);
      }
    }
    const m2 = detectAdaptiveKicks([sig], sr);
    assert.ok(m2.kickSamples.length >= 30, `Case 5 (acceleration) expected >= 30 kicks, got ${m2.kickSamples.length}`);
  }

  // Case 6: Distinct tempo change (108 BPM for 12s -> 138 BPM for 12s) -> distinct local BPMs / variation
  {
    const total = sr * 24;
    const sig = new Float32Array(total);
    const p1 = Math.round((sr * 60) / 108);
    const p2 = Math.round((sr * 60) / 138);
    for (let pos = Math.round(sr * 0.4); pos < sr * 12; pos += p1) {
      addElectronicKick(sig, pos, sr, 0.86, 10, 0.28);
    }
    // Add contrasting hi-hat/pad texture in part 2 so adaptive segmentation separates the two musical sections
    for (let i = sr * 12; i < total; i++) {
      sig[i] += 0.14 * Math.sin(2 * Math.PI * 440 * (i / sr));
    }
    for (let pos = sr * 12; pos < total - sr * 0.4; pos += p2) {
      addElectronicKick(sig, pos, sr, 0.88, 10, 0.3);
    }
    const m1 = detectBpmAndBeats([sig], sr);
    const m2 = detectAdaptiveKicks([sig], sr);
    assert.equal(m1.bpm, m2.bpm, 'Case 6 Mode 1 and Mode 2 must share dominant BPM');
    assert.ok(m2.kickSamples.length >= 35, `Case 6 (tempo change) expected >= 35 kicks, got ${m2.kickSamples.length}`);
  }

  // Case 7: Track with kickless breaks (drop -> 4s pad break -> drop) -> ZERO artificial kick markers in break
  {
    const total = sr * 16;
    const sig = new Float32Array(total);
    const period = Math.round((sr * 60) / 129);
    for (let i = 0; i < total; i++) {
      sig[i] = 0.08 * Math.sin(2 * Math.PI * 330 * (i / sr));
    }
    for (let pos = Math.round(sr * 0.4); pos < sr * 6; pos += period) {
      addElectronicKick(sig, pos, sr, 0.86, 10, 0.28);
    }
    // 6s..10s: pad-only break with NO kicks
    for (let pos = sr * 10; pos < total - sr * 0.4; pos += period) {
      addElectronicKick(sig, pos, sr, 0.86, 10, 0.28);
    }
    const m2 = detectAdaptiveKicks([sig], sr);
    const breakFps = m2.kickSamples.filter((s) => s > sr * 6.2 && s < sr * 9.8);
    assert.equal(breakFps.length, 0, `Case 7 (break) produced ${breakFps.length} artificial markers inside break`);
    assert.ok(Math.abs(m2.bpm - 129) <= 0.6, `Case 7 (break) BPM=${m2.bpm} vs 129`);
  }
});

test('Principal-pulse specification: 155 BPM with rolls (1/16), double kicks (1/8), triplets (1/3), empty beats & natural anticipation', () => {
  const sr = 44100;
  const bpm = 155;
  const period = Math.round((sr * 60) / bpm);
  const total = sr * 18;
  const sig = new Float32Array(total);
  const principalGt: number[] = [];

  // 44 principal beats across 18s
  for (let idx = 0; ; idx++) {
    const base = Math.round(sr * 0.45) + idx * period;
    if (base >= total - sr * 0.45) break;

    // Leave 4 empty beats in the middle (beats 20..23) -> Mode 2 MUST NOT invent markers
    if (idx >= 20 && idx <= 23) continue;

    // Natural musical anticipation/delay (±20 ms) on beats 12..15
    const offset =
      idx === 12 ? -Math.round(sr * 0.02)
      : idx === 13 ? Math.round(sr * 0.018)
      : idx === 14 ? -Math.round(sr * 0.015)
      : idx === 15 ? Math.round(sr * 0.02)
      : 0;
    const pos = base + offset;
    principalGt.push(pos);
    addElectronicKick(sig, pos, sr, 0.88, 9.5, 0.30);

    // Add 8th-note double kicks on beats 6, 7
    if (idx === 6 || idx === 7) {
      addElectronicKick(sig, base + Math.round(period * 0.5), sr, 0.84, 9.5, 0.28);
    }
    // Add 16th-note roll on beat 16
    if (idx === 16) {
      addElectronicKick(sig, base + Math.round(period * 0.25), sr, 0.82, 10, 0.28);
      addElectronicKick(sig, base + Math.round(period * 0.5), sr, 0.82, 10, 0.28);
      addElectronicKick(sig, base + Math.round(period * 0.75), sr, 0.82, 10, 0.28);
    }
    // Add triplet kicks (1/3 & 2/3) on beat 28
    if (idx === 28) {
      addElectronicKick(sig, base + Math.round(period / 3), sr, 0.82, 10, 0.28);
      addElectronicKick(sig, base + Math.round((period * 2) / 3), sr, 0.82, 10, 0.28);
    }
  }

  const m1 = detectBpmAndBeats([sig], sr);
  const m2 = detectAdaptiveKicks([sig], sr);

  assert.equal(m1.bpm, m2.bpm, 'Mode 1 and Mode 2 must share exact dominant BPM');
  assert.ok(Math.abs(m1.bpm - bpm) <= 0.4, `Expected ~155 BPM despite rolls/doubles/triplets, got ${m1.bpm}`);

  // All Mode 2 accepted markers must be principal beats ONLY (ZERO ornaments marked)
  const acceptedCands = (m2.diagnostics?.candidates ?? []).filter((c) => c.accepted);
  assert.ok(
    acceptedCands.every((c) => c.gridRole === 'beat' && c.beatSample !== undefined && c.musicalOffsetMs !== undefined),
    'Every Mode 2 marker must belong to a principal beat and expose beatSample + musicalOffsetMs'
  );
  assert.ok(
    (m2.diagnostics?.rejectedOrnaments ?? 0) >= 4,
    `Expected >= 4 ornaments (rolls/doubles/triplets) rejected, got ${m2.diagnostics?.rejectedOrnaments}`
  );

  const metrics = evaluateDetection(m2.kickSamples, principalGt, sr, 24);
  assert.equal(metrics.fp, 0, `Expected 0 false positives (no rolls/empty beats marked), got ${metrics.fp}`);
  assert.ok(metrics.recall >= 0.95, `Expected >= 95% recall on principal kicks (including ±20ms anticipation), got ${(metrics.recall * 100).toFixed(1)}%`);
  assert.ok(metrics.medianAbsErrMs <= 2.0, `Expected <= 2.0 ms median attack error, got ${metrics.medianAbsErrMs.toFixed(2)} ms`);
});
