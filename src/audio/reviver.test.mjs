import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { getEffectHelp } from '../components/effectHelpContent.mjs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

async function loadTsModule(rel) {
  const src = read(rel);
  const { code } = transformSync(src, { loader: 'ts', format: 'esm', target: 'es2022' });
  const url = 'data:text/javascript;base64,' + Buffer.from(code, 'utf8').toString('base64');
  return import(url);
}

const reviverMod = await loadTsModule('./reviverDsp.ts');
const SR = 48000;

function rms(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / Math.max(1, buf.length));
}

function makeSine(freq, len = SR, amp = 0.25) {
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR);
  return out;
}

test('Z-Reviver neutral settings return exact input copy without modifying samples', () => {
  const { DEFAULT_REVIVER_SETTINGS, isReviverNeutral, renderReviverSlice } = reviverMod;
  const sig = makeSine(440, 8192, 0.3);
  const out = renderReviverSlice([sig, sig], SR, DEFAULT_REVIVER_SETTINGS);
  assert.equal(isReviverNeutral(DEFAULT_REVIVER_SETTINGS), true);
  assert.deepEqual(out[0], sig);
  assert.deepEqual(out[1], sig);
});

test('Z-Reviver Input adds warm harmonics while keeping output level controlled', () => {
  const { renderReviverSlice } = reviverMod;
  const sig = makeSine(220, SR, 0.32);
  const out = renderReviverSlice([sig], SR, {
    input: 75,
    shape: 0,
    life: 0,
    mix: 100,
    output: 0,
    oversample: false,
  });
  const ratio = rms(out[0]) / rms(sig);
  assert.ok(out[0].every(Number.isFinite));
  assert.ok(ratio > 0.7 && ratio < 1.35, `Expected gain compensation near unity, got ${ratio}`);
  let diff = 0;
  for (let i = 1000; i < 4000; i++) diff += Math.abs(out[0][i] - sig[i]);
  assert.ok(diff > 1, 'Saturation should enrich waveform shape');
});

test('Z-Reviver Shape boosts lows/highs and dips boxy low-mids at 330 Hz', () => {
  const { renderReviverSlice } = reviverMod;
  const opts = { input: 0, shape: 80, life: 0, mix: 100, output: 0, oversample: false };
  const lowOut = renderReviverSlice([makeSine(85, SR, 0.2)], SR, opts)[0].subarray(SR / 4);
  const mudOut = renderReviverSlice([makeSine(330, SR, 0.2)], SR, opts)[0].subarray(SR / 4);
  const highOut = renderReviverSlice([makeSine(6500, SR, 0.2)], SR, opts)[0].subarray(SR / 4);
  const refRms = rms(makeSine(330, SR, 0.2).subarray(SR / 4));
  assert.ok(rms(lowOut) > refRms * 1.15, 'Low end should be boosted');
  assert.ok(rms(mudOut) < refRms * 0.85, 'Mud band around 330 Hz should be cleared');
  assert.ok(rms(highOut) > refRms * 1.2, 'High end should be lifted');
});

test('Z-Reviver Life & 4x OS enhance transients and upper air within safe bounds', () => {
  const { renderReviverSlice } = reviverMod;
  const len = SR;
  const sig = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const burst = i >= 12000 && i < 14000 ? 0.65 : 0.14;
    sig[i] = burst * (0.6 * Math.sin((2 * Math.PI * 120 * i) / SR) + 0.4 * Math.sin((2 * Math.PI * 4500 * i) / SR));
  }
  const out = renderReviverSlice([sig, sig], SR, {
    input: 30,
    shape: 45,
    life: 85,
    mix: 100,
    output: 3,
    oversample: true,
  });
  assert.ok(out[0].every((v) => Number.isFinite(v) && Math.abs(v) <= 1.0));
  assert.ok(rms(out[0].subarray(12000, 14000)) > rms(sig.subarray(12000, 14000)));
});

test('Z-Reviver scope cache and Help registration behave cleanly', () => {
  const { renderReviverWindowWithScope } = reviverMod;
  const sig = makeSine(1000, 16000, 0.35);
  const res = renderReviverWindowWithScope([sig], SR, {
    input: 40,
    shape: 60,
    life: 70,
    mix: 100,
    output: 0,
    oversample: true,
  }, 0, sig.length, 64);
  assert.equal(res.scope.bins, 64);
  assert.equal(res.scope.inPeaks.length, 64);
  assert.equal(res.scope.inMin.length, 64);
  assert.equal(res.scope.inMax.length, 64);
  assert.equal(res.scope.outMin.length, 64);
  assert.equal(res.scope.outMax.length, 64);
  assert.ok(res.scope.inMax[10] > 0 && res.scope.inMin[10] < 0);
  assert.ok(res.scope.outMax[10] > 0 && res.scope.outMin[10] < 0);
  assert.ok(res.scope.outPeaks[32] > 0);
  assert.ok(res.scope.clarityDb > 0);
  const help = getEffectHelp('Z-Reviver');
  assert.ok(help.topics.some(([t]) => t.includes('Vie')));
  assert.doesNotMatch(JSON.stringify(help.topics), /\btu\b|\btoi\b|\bton\b|\btes\b/i);
});
