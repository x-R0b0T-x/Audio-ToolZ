import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeAudio, computeTruePeakDb, computeTruePeakLinear, lufsAt, stepIndexAt } from './loudness.ts';
import { LOUDNESS_WORKLET_CODE, LOUDNESS_WORKLET_NAME } from './loudnessWorklet.ts';

function sineStereo(seconds, sampleRate, amp) {
  const n = Math.round(seconds * sampleRate);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = amp * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
    l[i] = v;
    r[i] = v;
  }
  return [l, r];
}

test('analyzeAudio computes BS.1770-4 integrated LUFS, peak dBFS, short-term max, and low LRA on steady sine', async () => {
  const sr = 48000;
  const channels = sineStereo(5, sr, 0.5);
  const res = await analyzeAudio(channels, sr, { cancelled: false });
  assert.ok(res !== null);
  assert.ok(Math.abs(res.peakDb - -6.02) < 0.05, `peakDb was ${res.peakDb}`);
  assert.ok(res.integratedLufs > -8 && res.integratedLufs < -5, `integratedLufs was ${res.integratedLufs}`);
  assert.ok(Number.isFinite(res.shortTermMaxLufs));
  assert.ok(res.lra < 0.5, `steady sine LRA should be ~0, got ${res.lra}`);

  const idx = stepIndexAt(res, sr * 2);
  assert.ok(lufsAt(res, 0, idx, 4) > -12);
});

test('analyzeAudio measures positive LRA on a dynamic quiet-to-loud stereo passage', async () => {
  const sr = 48000;
  const n = sr * 8;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const amp = i < n / 2 ? 0.1 : 0.6;
    const v = amp * Math.sin((2 * Math.PI * 1000 * i) / sr);
    l[i] = v;
    r[i] = v;
  }
  const res = await analyzeAudio([l, r], sr, { cancelled: false });
  assert.ok(res !== null);
  assert.ok(res.lra > 8, `expected LRA > 8 LU for 15 dB step, got ${res.lra}`);
  assert.ok(Number.isFinite(res.momentaryMaxLufs));
  assert.ok(Number.isFinite(res.truePeakDb));
  assert.ok(res.truePeakDb >= res.peakDb - 1e-4, `truePeakDb (${res.truePeakDb}) must be >= peakDb (${res.peakDb})`);
});

test('computeTruePeakDb detects +3 dB inter-sample peaks on a 45-degree Fs/4 sine wave', () => {
  const n = 2048;
  const ch = new Float32Array(n);
  // Fs/4 sine phase-shifted by pi/4: samples hit +/-0.7071 (-3.01 dBFS), true wave peaks at +/-1.0 (0 dBTP)
  for (let i = 0; i < n; i++) {
    ch[i] = Math.sin((Math.PI / 2) * i + Math.PI / 4);
  }
  let samplePeak = 0;
  for (let i = 0; i < n; i++) samplePeak = Math.max(samplePeak, Math.abs(ch[i]));
  const samplePeakDb = 20 * Math.log10(samplePeak);
  const tpLin = computeTruePeakLinear(ch);
  const tpDb = computeTruePeakDb([ch]);

  assert.ok(Math.abs(samplePeakDb - -3.01) < 0.05, `samplePeakDb was ${samplePeakDb}`);
  assert.ok(tpLin > 0.98 && tpLin < 1.03, `truePeakLinear was ${tpLin}`);
  assert.ok(tpDb > samplePeakDb + 2.8, `expected True Peak > +2.8 dB above sample peak, got ${tpDb} vs ${samplePeakDb}`);
});

test('LOUDNESS_WORKLET_CODE registers the real-time loudness processor with 4x True Peak and K-weighting', () => {
  assert.equal(LOUDNESS_WORKLET_NAME, 'zonyx-loudness-meter');
  assert.ok(LOUDNESS_WORKLET_CODE.includes(`registerProcessor('${LOUDNESS_WORKLET_NAME}'`));
  assert.ok(LOUDNESS_WORKLET_CODE.includes('momentaryLufs'));
  assert.ok(LOUDNESS_WORKLET_CODE.includes('shortTermLufs'));
  assert.ok(LOUDNESS_WORKLET_CODE.includes('integratedLufs'));
  assert.ok(LOUDNESS_WORKLET_CODE.includes('truePeakMaxDb'));
});

test('Anomalie #4: LOUDNESS_WORKLET_CODE measures mono vs stereo accurately without +3.01 LUFS mono error and matches offline analyzeAudio', async () => {
  const sr = 48000;
  let ProcCtor = null;
  class FakeAWP {
    constructor() {
      this.port = {
        onmessage: null,
        msgs: [],
        postMessage(m) {
          this.msgs.push(m);
        },
      };
    }
  }
  const fn = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', LOUDNESS_WORKLET_CODE);
  fn(FakeAWP, (name, ctor) => {
    if (name === LOUDNESS_WORKLET_NAME) ProcCtor = ctor;
  }, sr);
  assert.ok(ProcCtor !== null);

  const totalSamples = sr * 4;
  const mono = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    mono[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sr);
  }

  // Offline reference: 1-channel mono vs 2-channel identical stereo
  const offMono = await analyzeAudio([mono], sr, { cancelled: false });
  const offStereo = await analyzeAudio([mono, mono], sr, { cancelled: false });
  assert.ok(offMono && offStereo);

  // Worklet: 1-channel mono in 128-sample blocks
  const proc = new ProcCtor();
  const outL = new Float32Array(128);
  const outR = new Float32Array(128);
  for (let off = 0; off + 128 <= totalSamples; off += 128) {
    proc.process([[mono.subarray(off, off + 128)]], [[outL, outR]]);
  }
  const wkMono = proc.port.msgs[proc.port.msgs.length - 1];
  assert.ok(wkMono);

  // Worklet: 2-channel identical stereo in 128-sample blocks
  proc.port.onmessage({ data: { type: 'reset' } });
  proc.port.msgs = [];
  for (let off = 0; off + 128 <= totalSamples; off += 128) {
    const blk = mono.subarray(off, off + 128);
    proc.process([[blk, blk]], [[outL, outR]]);
  }
  const wkStereo = proc.port.msgs[proc.port.msgs.length - 1];
  assert.ok(wkStereo);

  // Mono matches offline mono within +/- 0.1 LU
  assert.ok(
    Math.abs(wkMono.integratedLufs - offMono.integratedLufs) < 0.1,
    `mono worklet (${wkMono.integratedLufs}) vs offline (${offMono.integratedLufs})`
  );
  // Stereo matches offline stereo within +/- 0.1 LU
  assert.ok(
    Math.abs(wkStereo.integratedLufs - offStereo.integratedLufs) < 0.1,
    `stereo worklet (${wkStereo.integratedLufs}) vs offline (${offStereo.integratedLufs})`
  );
  // Stereo identical channels is +3.01 dB above mono
  const delta = wkStereo.integratedLufs - wkMono.integratedLufs;
  assert.ok(
    Math.abs(delta - 3.01) < 0.1,
    `expected stereo - mono delta ~ +3.01 LU, got ${delta}`
  );
  assert.ok(Math.abs(wkMono.truePeakMaxDb - offMono.truePeakDb) < 0.05);
});
