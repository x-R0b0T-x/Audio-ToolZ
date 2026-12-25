import test from 'node:test';
import assert from 'node:assert/strict';
import { detectAdaptiveKicks } from './dsp';
import { refineKickAttacks } from './kickAttack';

function buildDenseKickTrack(sampleRate = 44100, bpm = 130, durationSec = 8) {
  const total = sampleRate * durationSec;
  const sig = new Float32Array(total);
  const trueKicks: number[] = [];
  const period = Math.round(sampleRate * (60 / bpm));

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    sig[i] =
      0.14 * Math.sin(2 * Math.PI * 220 * t) +
      0.10 * Math.sin(2 * Math.PI * 440 * t) +
      0.06 * Math.sin(2 * Math.PI * 110 * t);
  }

  for (let pos = Math.round(sampleRate * 0.45); pos < total - sampleRate * 0.35; pos += period) {
    trueKicks.push(pos);
    const kickLen = Math.round(sampleRate * 0.22);
    for (let k = 0; k < kickLen && pos + k < total; k++) {
      const dt = k / sampleRate;
      const freq = 48 + 145 * Math.exp(-dt * 42);
      const body = Math.sin(2 * Math.PI * freq * dt) * Math.exp(-dt * 11) * 0.85;
      const click = dt < 0.004 ? Math.sin(2 * Math.PI * 1900 * dt) * (1 - dt / 0.004) * 0.32 : 0;
      sig[pos + k] += body + click;
    }
    const hatPos = pos + Math.round(period * 0.5);
    for (let k = 0; k < 3500 && hatPos + k < total; k++) {
      const dt = k / sampleRate;
      sig[hatPos + k] += (Math.sin(k * 1.7) * 0.5 + Math.sin(k * 2.9) * 0.5) * Math.exp(-dt * 45) * 0.45;
    }
  }

  return { sig, trueKicks, sampleRate };
}

test('detectAdaptiveKicks locks every kick to its surgical attack start and rejects offbeat hi-hats', () => {
  const { sig, trueKicks, sampleRate } = buildDenseKickTrack(44100, 130, 8);
  const res = detectAdaptiveKicks([sig], sampleRate);

  assert.equal(res.kickSamples.length, trueKicks.length);
  assert.ok(Math.abs(res.bpm - 130) <= 0.5);

  const errorsMs = res.kickSamples.map((k, i) => (Math.abs(k - trueKicks[i]) / sampleRate) * 1000);
  const maxErrMs = Math.max(...errorsMs);
  const meanErrMs = errorsMs.reduce((a, b) => a + b, 0) / errorsMs.length;

  assert.ok(meanErrMs <= 1.0, `mean error ${meanErrMs.toFixed(2)} ms > 1.0 ms`);
  assert.ok(maxErrMs <= 2.0, `max error ${maxErrMs.toFixed(2)} ms > 2.0 ms`);
});

test('refineKickAttacks snaps offset markers back to the exact kick attack start within 3.5 ms', () => {
  const { sig, trueKicks, sampleRate } = buildDenseKickTrack(44100, 128, 6);
  const jittered = trueKicks.map((pos, idx) => pos + (idx % 2 === 0 ? 350 : -260));
  const refined = refineKickAttacks([sig], sampleRate, jittered);

  const errorsMs = refined.map((k, i) => (Math.abs(k - trueKicks[i]) / sampleRate) * 1000);
  const maxErrMs = Math.max(...errorsMs);
  assert.ok(maxErrMs <= 3.5, `max refined error ${maxErrMs.toFixed(2)} ms > 3.5 ms`);
});

test('detectAdaptiveKicks locks strictly to 148 BPM principal beats and rejects 8th-note double-kick rolls with ringing sub tails', () => {
  const sr = 48000;
  const total = sr * 6;
  const sig = new Float32Array(total);
  const period = Math.round(sr * (60 / 148)); // 405 ms
  const half = Math.round(period / 2); // 202.5 ms
  const principalKicks: number[] = [];
  const allKicks: number[] = [];

  // 4-beat bar with an 8th-note double-kick roll on beat 1.5 (MUST be rejected as ornament)
  for (let bar = 0; bar < 3; bar++) {
    const base = Math.round(sr * 0.5) + bar * period * 4;
    principalKicks.push(base, base + period, base + period * 2, base + period * 3);
    allKicks.push(base, base + half, base + period, base + period * 2, base + period * 3);
  }

  for (const pos of allKicks) {
    // Long ringing 50 Hz tail (260 ms) so back-to-back kicks overlap heavily in the sub band!
    const kickLen = Math.round(sr * 0.26);
    for (let k = 0; k < kickLen && pos + k < total; k++) {
      const dt = k / sr;
      const freq = 50 + 170 * Math.exp(-dt * 45);
      const body = Math.sin(2 * Math.PI * freq * dt) * Math.exp(-dt * 6.5) * 0.88;
      const click = dt < 0.005 ? Math.sin(2 * Math.PI * 1600 * dt) * (1 - dt / 0.005) * 0.35 : 0;
      sig[pos + k] += body + click;
    }
  }

  const res = detectAdaptiveKicks([sig], sr);
  assert.equal(res.kickSamples.length, principalKicks.length, `Expected ${principalKicks.length} principal kicks, got ${res.kickSamples.length}`);
  assert.ok((res.diagnostics?.rejectedOrnaments ?? 0) >= 2, `Expected >= 2 double-kick ornaments rejected, got ${res.diagnostics?.rejectedOrnaments}`);
  const errorsMs = res.kickSamples.map((k, i) => (Math.abs(k - principalKicks[i]) / sr) * 1000);
  const maxErrMs = Math.max(...errorsMs);
  assert.ok(maxErrMs <= 2.5, `Expected max principal kick attack error <= 2.5 ms, got ${maxErrMs.toFixed(2)} ms`);
});

test('detectAdaptiveKicks rejects loud offbeat Eurodance synth stabs & claps at 148 BPM', () => {
  const sr = 48000;
  const total = sr * 6;
  const sig = new Float32Array(total);
  const period = Math.round(sr * (60 / 148));
  const half = Math.round(period / 2);
  const trueKicks: number[] = [];

  for (let pos = Math.round(sr * 0.4); pos < total - sr * 0.4; pos += period) {
    trueKicks.push(pos);
    // Real kick
    for (let k = 0; k < Math.round(sr * 0.22) && pos + k < total; k++) {
      const dt = k / sr;
      const freq = 50 + 150 * Math.exp(-dt * 42);
      sig[pos + k] += Math.sin(2 * Math.PI * freq * dt) * Math.exp(-dt * 9) * 0.85;
    }
    // Loud offbeat synth stab + clap (500..3000 Hz + light bass) at +half
    const stabPos = pos + half;
    for (let k = 0; k < Math.round(sr * 0.14) && stabPos + k < total; k++) {
      const dt = k / sr;
      const env = Math.exp(-dt * 18);
      const synth = (Math.sin(2 * Math.PI * 520 * dt) + Math.sin(2 * Math.PI * 780 * dt) + Math.sin(2 * Math.PI * 1560 * dt)) * 0.28;
      const clap = (Math.sin(k * 1.3) + Math.sin(k * 2.7)) * Math.exp(-dt * 40) * 0.25;
      sig[stabPos + k] += (synth + clap) * env;
    }
  }

  const res = detectAdaptiveKicks([sig], sr);
  assert.equal(res.kickSamples.length, trueKicks.length, `Expected ${trueKicks.length} kicks (no stabs/claps), got ${res.kickSamples.length}`);
  assert.ok(Math.abs(res.bpm - 148) <= 0.6, `Expected ~148 BPM, got ${res.bpm}`);
});
