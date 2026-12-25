import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCodecPreview,
  applyMasteringPre,
  blendMasteringWetDry,
  computeGainMatchDb,
  MASTERING_FADER_MIN,
  NEUTRAL_MASTERING_PRE,
  renderMastering,
  renderModuleDelta,
  stereoWidthFromKnob,
} from './masteringRender';
import type { MasteringChain } from './types';

function makeStereo(len = 256, leftVal = 0.5, rightVal = 0.25): Float32Array[] {
  const l = new Float32Array(len).fill(leftVal);
  const r = new Float32Array(len).fill(rightVal);
  return [l, r];
}

test('neutral mastering pre returns original channel references untouched', () => {
  const src = makeStereo(64);
  const out = applyMasteringPre(src, NEUTRAL_MASTERING_PRE);
  assert.strictEqual(out, src);
});

test('input gain scales amplitude accurately across +6 dB to -18 dB', () => {
  const src = makeStereo(32, 0.5, -0.5);
  const minus6 = applyMasteringPre(src, { ...NEUTRAL_MASTERING_PRE, inputGainDb: -6.0206 });
  assert.ok(Math.abs(minus6[0][0] - 0.25) < 1e-3);
  assert.ok(Math.abs(minus6[1][0] + 0.25) < 1e-3);

  const atMin = applyMasteringPre(src, { ...NEUTRAL_MASTERING_PRE, inputGainDb: MASTERING_FADER_MIN });
  const expectedMin = 0.5 * 10 ** (MASTERING_FADER_MIN / 20);
  assert.ok(Math.abs(atMin[0][0] - expectedMin) < 1e-4);

  const muted = applyMasteringPre(src, { ...NEUTRAL_MASTERING_PRE, inputGainDb: -Infinity });
  assert.equal(muted[0][0] + 0, 0);
  assert.equal(muted[1][0] + 0, 0);
});

test('per-channel trim and continuous Stereo <-> Mono M/S width work accurately', () => {
  assert.equal(stereoWidthFromKnob(0), 1);
  assert.equal(stereoWidthFromKnob(1), 0);
  assert.equal(stereoWidthFromKnob(-1), 2);

  const src = makeStereo(16, 0.8, 0.2);
  // Right (pan = +1) -> pure Mono (0.5 / 0.5)
  const monoOut = applyMasteringPre(src, { ...NEUTRAL_MASTERING_PRE, pan: 1 });
  assert.ok(Math.abs(monoOut[0][0] - 0.5) < 1e-5);
  assert.ok(Math.abs(monoOut[1][0] - 0.5) < 1e-5);

  // Left (pan = -1) -> wide Stereo (mid=0.5, side=0.3*2=0.6 -> 1.1 / -0.1)
  const wideOut = applyMasteringPre(src, { ...NEUTRAL_MASTERING_PRE, pan: -1 });
  assert.ok(Math.abs(wideOut[0][0] - 1.1) < 1e-5);
  assert.ok(Math.abs(wideOut[1][0] - -0.1) < 1e-5);
});

test('mono source ignores right trim and pan safely', () => {
  const monoSrc = [new Float32Array(16).fill(0.4)];
  const out = applyMasteringPre(monoSrc, {
    inputGainDb: 0,
    trimDb: [6.0206, -12],
    pan: 1,
    mono: true,
  });
  assert.equal(out.length, 1);
  assert.ok(Math.abs(out[0][0] - 0.8) < 1e-3);
});

test('renderMastering blends enabled slots in order and skips disabled slots', () => {
  const src = makeStereo(16, 0.2, 0.2);
  const wet1 = makeStereo(16, 0.8, 0.8);
  const wet2 = makeStereo(16, 0.0, 0.0);

  const blended = blendMasteringWetDry(src, wet1, 50);
  assert.ok(Math.abs(blended[0][0] - 0.5) < 1e-5);

  const chain: MasteringChain = {
    inputGainDb: 0,
    trimDb: [0, 0],
    pan: 0,
    mono: false,
    slots: [
      { uid: '1', effect: 'eq', enabled: true, mix: 50, params: {}, output: wet1 },
      { uid: '2', effect: 'compressor', enabled: false, mix: 100, params: {}, output: wet2 },
    ],
  };

  const out = renderMastering(src, 48000, chain);
  assert.ok(Math.abs(out[0][0] - 0.5) < 1e-5);
});

test('master bus brickwall ceiling strictly caps output at <= 0.0 dBFS', () => {
  const hot = makeStereo(32, 1.8, -2.5);
  const chain: MasteringChain = {
    inputGainDb: 6,
    trimDb: [0, 0],
    pan: 0,
    mono: false,
    slots: [],
  };
  const out = renderMastering(hot, 48000, chain);
  for (const ch of out) {
    for (let i = 0; i < ch.length; i++) {
      assert.ok(Math.abs(ch[i]) <= 1.0, `Expected <= 1.0, got ${ch[i]}`);
    }
  }
});

test('swapLR swaps left and right channels cleanly', () => {
  const src = makeStereo(16, 0.7, 0.2);
  const out = applyMasteringPre(src, { ...NEUTRAL_MASTERING_PRE, swapLR: true });
  assert.ok(Math.abs(out[0][0] - 0.2) < 1e-5);
  assert.ok(Math.abs(out[1][0] - 0.7) < 1e-5);
});

test('renderModuleDelta outputs exact wet minus dry difference', () => {
  const dry = makeStereo(16, 0.2, 0.2);
  const wet = makeStereo(16, 0.6, 0.6);
  const deltaFull = renderModuleDelta(dry, wet, 100);
  const deltaHalf = renderModuleDelta(dry, wet, 50);
  assert.ok(Math.abs(deltaFull[0][0] - 0.4) < 1e-5);
  assert.ok(Math.abs(deltaHalf[0][0] - 0.2) < 1e-5);
});

test('computeGainMatchDb measures loudness offset between source and processed', () => {
  const src = makeStereo(256, 0.25, 0.25);
  const loud = makeStereo(256, 0.5, 0.5);
  const db = computeGainMatchDb(src, loud);
  assert.ok(Math.abs(db - 6.0206) < 0.05);
});

test('soloSlotUid isolates a single module and codec preview preserves length', () => {
  const src = makeStereo(64, 0.2, 0.2);
  const wet1 = makeStereo(64, 0.8, 0.8);
  const wet2 = makeStereo(64, 0.1, 0.1);
  const chain: MasteringChain = {
    inputGainDb: 0,
    outputGainDb: 0,
    trimDb: [0, 0],
    pan: 0,
    mono: false,
    slots: [
      { uid: 's1', effect: 'eq', enabled: true, mix: 100, params: {}, output: wet1 },
      { uid: 's2', effect: 'compressor', enabled: true, mix: 100, params: {}, output: wet2 },
    ],
  };
  const soloed = renderMastering(src, 48000, chain, 2, { soloSlotUid: 's1' });
  assert.ok(Math.abs(soloed[0][0] - 0.8) < 1e-5);

  const codecOut = applyCodecPreview(src, 48000, 'mp3-128');
  assert.equal(codecOut.length, 2);
  assert.equal(codecOut[0].length, 64);
});
