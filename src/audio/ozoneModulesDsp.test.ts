import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BASS_CONTROL_PARAMS,
  DEFAULT_MAXIMIZER_PARAMS,
  DEFAULT_UNLIMITER_PARAMS,
  processBassControl,
  processMaximizer,
  processUnlimiter,
} from './ozoneModulesDsp';

function makeSine(freq: number, sr = 48000, len = 4800, amp = 0.5): Float32Array[] {
  const l = new Float32Array(len);
  const r = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const v = Math.sin((2 * Math.PI * freq * i) / sr) * amp;
    l[i] = v;
    r[i] = v;
  }
  return [l, r];
}

test('Z-Maximizer strictly respects ceiling and reports gain reduction', () => {
  const src = makeSine(440, 48000, 4800, 0.7);
  const res = processMaximizer(src, 48000, {
    ...DEFAULT_MAXIMIZER_PARAMS,
    gainDb: 10,
    ceilingDb: -1.0,
    truePeak: false,
  });
  const ceilingLin = 10 ** (-1.0 / 20);
  let maxOut = 0;
  for (let i = 0; i < res.channels[0].length; i++) {
    const a = Math.abs(res.channels[0][i]);
    if (a > maxOut) maxOut = a;
  }
  assert.ok(maxOut <= ceilingLin + 1e-4, `Expected <= ${ceilingLin}, got ${maxOut}`);
  assert.ok(res.maxGrDb < -2.0, `Expected significant gain reduction, got ${res.maxGrDb}`);
});

test('Z-Bass Control crossover isolates sub frequencies in soloBass mode', () => {
  const sub = makeSine(60, 48000, 4800, 0.4);
  const high = makeSine(4000, 48000, 4800, 0.4);

  const subRes = processBassControl(sub, 48000, {
    ...DEFAULT_BASS_CONTROL_PARAMS,
    cutoffHz: 140,
    soloBass: true,
    balanceDb: 0,
    punchDb: 0,
    sustainEnabled: false,
    peakEnabled: false,
  });
  const highRes = processBassControl(high, 48000, {
    ...DEFAULT_BASS_CONTROL_PARAMS,
    cutoffHz: 140,
    soloBass: true,
    balanceDb: 0,
    punchDb: 0,
    sustainEnabled: false,
    peakEnabled: false,
  });

  const rms = (ch: Float32Array) => {
    let s = 0;
    for (let i = 400; i < ch.length; i++) s += ch[i] * ch[i];
    return Math.sqrt(s / (ch.length - 400));
  };

  assert.ok(rms(subRes.channels[0]) > 0.2, '60 Hz sub should pass through Bass Control solo');
  assert.ok(rms(highRes.channels[0]) < 0.02, '4 kHz tone should be strongly attenuated in Bass solo');
});

test('Z-Unlimiter restores peak amplitude above threshold when amount > 0', () => {
  const src = makeSine(220, 48000, 4800, 0.65);
  const neutral = processUnlimiter(src, 48000, {
    ...DEFAULT_UNLIMITER_PARAMS,
    amountPct: 0,
    inputGainDb: 0,
    outputGainDb: 0,
  });
  const restored = processUnlimiter(src, 48000, {
    ...DEFAULT_UNLIMITER_PARAMS,
    amountPct: 100,
    thresholdDb: -12,
    inputGainDb: 0,
    outputGainDb: 0,
  });

  let peakNeutral = 0;
  let peakRestored = 0;
  for (let i = 0; i < src[0].length; i++) {
    peakNeutral = Math.max(peakNeutral, Math.abs(neutral.channels[0][i]));
    peakRestored = Math.max(peakRestored, Math.abs(restored.channels[0][i]));
  }
  assert.ok(peakRestored > peakNeutral * 1.15, `Expected expanded peak > ${peakNeutral * 1.15}, got ${peakRestored}`);
  assert.ok(restored.maxBoostDb > 1.0, `Expected maxBoostDb > 1 dB, got ${restored.maxBoostDb}`);
});
