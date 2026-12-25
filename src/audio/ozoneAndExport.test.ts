import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BASS_CONTROL_PARAMS,
  DEFAULT_MAXIMIZER_PARAMS,
  DEFAULT_UNLIMITER_PARAMS,
  processBassControl,
  processMaximizer,
  processUnlimiter,
} from './ozoneModulesDsp';
import { OZONE_WORKLET_CODE, OZONE_WORKLET_NAME, type OzoneWorkletKind } from './ozoneWorklet';
import { MASTER_BUS_WORKLET_CODE, MASTER_BUS_WORKLET_NAME } from './masterBusWorklet';
import {
  applyTpdfDither16,
  createSplitMix32,
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
  type ExportProgressEvent,
  type SerializedMasteringExportConfig,
} from './masteringExportPipeline';
import {
  isRealtimeMasteringEffect,
  REALTIME_MASTERING_ADAPTERS,
} from './masteringRackController';

type WorkletProcCtor = new (opts?: unknown) => {
  port: { onmessage: ((ev: { data: unknown }) => void) | null };
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
};

function loadWorklet(code: string, expectedName: string, sampleRate: number): WorkletProcCtor {
  const holder: { ctor: WorkletProcCtor | null } = { ctor: null };
  class FakeAWP {
    port = { onmessage: null as ((ev: { data: unknown }) => void) | null, postMessage() {} };
  }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', code)(
    FakeAWP,
    (name: string, ctor: WorkletProcCtor) => {
      if (name === expectedName) holder.ctor = ctor;
    },
    sampleRate
  );
  if (!holder.ctor) throw new Error(`Processor ${expectedName} not registered`);
  return holder.ctor;
}

function runWorkletBlocks(
  proc: InstanceType<WorkletProcCtor>,
  channels: Float32Array[]
): Float32Array[] {
  const numCh = channels.length;
  const len = channels[0].length;
  const out = Array.from({ length: numCh }, () => new Float32Array(len));
  for (let off = 0; off < len; off += 128) {
    const end = Math.min(len, off + 128);
    const inBlk = channels.map((ch) => ch.subarray(off, end));
    const outBlk = Array.from({ length: numCh }, () => new Float32Array(end - off));
    proc.process([inBlk], [outBlk]);
    for (let c = 0; c < numCh; c++) out[c].set(outBlk[c], off);
  }
  return out;
}

function measureDiff(a: Float32Array[], b: Float32Array[]): { maxErr: number; rmsErr: number } {
  let maxErr = 0;
  let sumSq = 0;
  let count = 0;
  for (let c = 0; c < a.length; c++) {
    const len = Math.min(a[c].length, b[c].length);
    for (let i = 0; i < len; i++) {
      const d = Math.abs(a[c][i] - b[c][i]);
      if (d > maxErr) maxErr = d;
      sumSq += d * d;
      count++;
    }
  }
  return { maxErr, rmsErr: count > 0 ? Math.sqrt(sumSq / count) : 0 };
}

function makeRichSignal(sampleRate: number, seconds: number, stereo: boolean): Float32Array[] {
  const n = Math.round(sampleRate * seconds);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const sub = 0.45 * Math.sin(2 * Math.PI * 75 * t);
    const mid = 0.25 * Math.sin(2 * Math.PI * 950 * t);
    const hit = i % 1024 < 24 ? 0.9 * Math.exp(-(i % 1024) / 6) : 0;
    l[i] = sub + mid + hit;
    r[i] = sub * 0.95 - mid * 0.8 + hit * 0.85;
  }
  return stereo ? [l, r] : [l];
}

test('ozoneWorklet achieves < 1e-6 parity with ozoneModulesDsp across 44.1/48/96 kHz, mono/stereo, weak/loud/transient signals', () => {
  const kinds: OzoneWorkletKind[] = ['maximizer', 'bass-control', 'unlimiter'];
  for (const sr of [44100, 48000, 96000]) {
    const Ctor = loadWorklet(OZONE_WORKLET_CODE, OZONE_WORKLET_NAME, sr);
    for (const stereo of [false, true]) {
      const sig = makeRichSignal(sr, 0.15, stereo);
      for (const kind of kinds) {
        const proc = new Ctor({ processorOptions: { kind } });
        let ref: Float32Array[];
        if (kind === 'maximizer') {
          const p = { ...DEFAULT_MAXIMIZER_PARAMS, gainDb: 6, ceilingDb: -0.2, truePeak: true };
          proc.port.onmessage?.({ data: { kind, params: p } });
          ref = processMaximizer(sig, sr, p).channels;
        } else if (kind === 'bass-control') {
          const p = { ...DEFAULT_BASS_CONTROL_PARAMS, cutoffHz: 140, balanceDb: 2.5, punchDb: 3 };
          proc.port.onmessage?.({ data: { kind, params: p } });
          ref = processBassControl(sig, sr, p).channels;
        } else {
          const p = { ...DEFAULT_UNLIMITER_PARAMS, amountPct: 70, thresholdDb: -8 };
          proc.port.onmessage?.({ data: { kind, params: p } });
          ref = processUnlimiter(sig, sr, p).channels;
        }
        const live = runWorkletBlocks(proc, sig);
        const diff = measureDiff(live, ref);
        assert.ok(diff.maxErr < 1e-6, `${kind} sr=${sr} stereo=${stereo} maxErr=${diff.maxErr}`);
        assert.ok(diff.rmsErr < 1e-6, `${kind} sr=${sr} stereo=${stereo} rmsErr=${diff.rmsErr}`);
      }
    }
  }
});

test('Z-Maximizer Option A enforces sample peak ceiling on inter-sample Fs/4 45deg wave and Z-Unlimiter is transparent on weak signals', () => {
  const sr = 48000;
  const n = 2048;
  const fs4 = new Float32Array(n);
  for (let i = 0; i < n; i++) fs4[i] = 1.2 * Math.sin((Math.PI / 2) * i + Math.PI / 4);
  const Ctor = loadWorklet(OZONE_WORKLET_CODE, OZONE_WORKLET_NAME, sr);

  const mxProc = new Ctor({ processorOptions: { kind: 'maximizer' } });
  const mxParams = { ...DEFAULT_MAXIMIZER_PARAMS, gainDb: 4, ceilingDb: -1.0, truePeak: true };
  mxProc.port.onmessage?.({ data: { kind: 'maximizer', params: mxParams } });
  const mxOut = runWorkletBlocks(mxProc, [fs4, fs4]);
  const expectedCeil = 10 ** (-1.0 / 20) * 0.982;
  let maxSample = 0;
  for (let i = 0; i < n; i++) maxSample = Math.max(maxSample, Math.abs(mxOut[0][i]));
  assert.ok(maxSample <= expectedCeil + 1e-6, `maxSample ${maxSample} exceeded ${expectedCeil}`);

  // Weak signal (-30 dBFS) below Unlimiter threshold (-6 dB) -> unity passthrough
  const weak = new Float32Array(n);
  for (let i = 0; i < n; i++) weak[i] = 0.03 * Math.sin((2 * Math.PI * 440 * i) / sr);
  const ulProc = new Ctor({ processorOptions: { kind: 'unlimiter' } });
  ulProc.port.onmessage?.({ data: { kind: 'unlimiter', params: { amountPct: 80, thresholdDb: -6, inputGainDb: 0, outputGainDb: 0 } } });
  const ulOut = runWorkletBlocks(ulProc, [weak]);
  assert.ok(measureDiff(ulOut, [weak]).maxErr < 1e-6);
});

test('Full multi-effect chain parity: simulated realtime chain matches exportMasteringPipeline (< 1e-6)', async () => {
  const sr = 48000;
  const sig = makeRichSignal(sr, 0.2, true);

  const config: SerializedMasteringExportConfig = {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 1.5, trimDb: [-0.5, 0.5], pan: -0.2, mono: false, swapLR: false },
    slots: [
      { uid: 's1', effect: 'bass-control', enabled: true, mix: 100, params: { ...DEFAULT_BASS_CONTROL_PARAMS, balanceDb: 2 } },
      { uid: 's2', effect: 'unlimiter', enabled: false, mix: 100, params: { ...DEFAULT_UNLIMITER_PARAMS } }, // bypassed
      { uid: 's3', effect: 'maximizer', enabled: true, mix: 100, params: { ...DEFAULT_MAXIMIZER_PARAMS, gainDb: 3, ceilingDb: -0.3 } },
    ],
    post: { outputGainDb: -0.5, outputTrimDb: [0, 0], ceilingEnabled: true },
    bitDepth: 32,
    dither: false,
  };

  // Simulated realtime chain
  const BusCtor = loadWorklet(MASTER_BUS_WORKLET_CODE, MASTER_BUS_WORKLET_NAME, sr);
  const OzCtor = loadWorklet(OZONE_WORKLET_CODE, OZONE_WORKLET_NAME, sr);
  const preProc = new BusCtor({ processorOptions: { stage: 'pre' } });
  preProc.port.onmessage?.({ data: { stage: 'pre', ...config.pre, immediate: true } });
  const bcProc = new OzCtor({ processorOptions: { kind: 'bass-control' } });
  bcProc.port.onmessage?.({ data: { kind: 'bass-control', params: config.slots[0].params } });
  const mxProc = new OzCtor({ processorOptions: { kind: 'maximizer' } });
  mxProc.port.onmessage?.({ data: { kind: 'maximizer', params: config.slots[2].params } });
  const postProc = new BusCtor({ processorOptions: { stage: 'post' } });
  postProc.port.onmessage?.({ data: { stage: 'post', ...config.post, codecPreview: 'off', immediate: true } });

  let rt = runWorkletBlocks(preProc, sig);
  rt = runWorkletBlocks(bcProc, rt);
  rt = runWorkletBlocks(mxProc, rt);
  rt = runWorkletBlocks(postProc, rt);

  const exported = await exportMasteringPipeline(sig, sr, config);
  assert.equal(exported.cancelled, false);
  const diff = measureDiff(rt, exported.channels);
  assert.ok(diff.maxErr < 1e-6, `Chain parity maxErr=${diff.maxErr}`);
  assert.ok(diff.rmsErr < 1e-6, `Chain parity rmsErr=${diff.rmsErr}`);
});

test('Listening-only features (soloBass, deesser listenMode, extra monitoring flags) never alter exported WAV', async () => {
  const sr = 48000;
  const sig = makeRichSignal(sr, 0.1, true);
  const cleanConfig: SerializedMasteringExportConfig = {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [
      { uid: 'bc', effect: 'bass-control', enabled: true, mix: 70, params: { ...DEFAULT_BASS_CONTROL_PARAMS, soloBass: false } },
      { uid: 'ds', effect: 'deesser', enabled: true, mix: 100, params: { processing: 40, listenMode: 'normal' } },
    ],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: true },
    bitDepth: 24,
    dither: false,
  };
  const pollutedConfig = {
    ...cleanConfig,
    codecPreview: 'mp3-128',
    soloSlotUid: 'bc',
    deltaActive: true,
    bypassActive: true,
    gainMatchActive: true,
    dimActive: true,
    slots: [
      { uid: 'bc', effect: 'bass-control' as const, enabled: true, mix: 70, params: { ...DEFAULT_BASS_CONTROL_PARAMS, soloBass: true } },
      { uid: 'ds', effect: 'deesser' as const, enabled: true, mix: 100, params: { processing: 40, listenMode: 'diff' } },
    ],
  } as SerializedMasteringExportConfig;

  const r1 = await exportMasteringPipeline(sig, sr, cleanConfig);
  const r2 = await exportMasteringPipeline(sig, sr, pollutedConfig);
  assert.ok(r1.wavBytes && r2.wavBytes);
  assert.deepEqual(r1.wavBytes, r2.wavBytes);
});

test('TPDF 16-bit dithering is deterministic with seed, skipped on 32-bit float, and WAV 16/24/32 headers are valid', async () => {
  const sr = 48000;
  const n = Math.round(sr * 0.05);
  const sigL = new Float32Array(n);
  const sigR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    sigL[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr);
    sigR[i] = 0.5 * Math.cos((2 * Math.PI * 660 * i) / sr);
  }
  const sig = [sigL, sigR];

  // Deterministic TPDF 16-bit
  const d1 = applyTpdfDither16(sig, createSplitMix32(42));
  const d2 = applyTpdfDither16(sig, createSplitMix32(42));
  assert.deepEqual(d1[0], d2[0]);
  const diffFromDry = measureDiff(d1, sig);
  assert.ok(diffFromDry.maxErr > 0 && diffFromDry.maxErr <= 1 / 32768 + 1e-9);

  // 16, 24, 32-bit WAV headers & bit-exact float32 without dithering
  for (const bitDepth of [16, 24, 32] as const) {
    const cfg: SerializedMasteringExportConfig = {
      version: MASTERING_EXPORT_SCHEMA_VERSION,
      pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
      slots: [],
      post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
      bitDepth,
      dither: true,
      ditherSeed: 1234,
    };
    const res = await exportMasteringPipeline(sig, sr, cfg);
    assert.ok(res.wavBytes);
    const view = new DataView(res.wavBytes.buffer, res.wavBytes.byteOffset, res.wavBytes.byteLength);
    const riff = String.fromCharCode(...res.wavBytes.subarray(0, 4));
    const wave = String.fromCharCode(...res.wavBytes.subarray(8, 12));
    assert.equal(riff, 'RIFF');
    assert.equal(wave, 'WAVE');
    assert.equal(view.getUint16(20, true), bitDepth === 32 ? 3 : 1);
    assert.equal(view.getUint16(22, true), 2);
    assert.equal(view.getUint32(24, true), sr);
    assert.equal(view.getUint16(34, true), bitDepth);
    if (bitDepth === 32) {
      // Dither MUST NOT alter 32-bit float
      assert.equal(measureDiff(res.channels, sig).maxErr, 0);
    }
  }
});

test('exportMasteringPipeline emits live progress and cancels cleanly before start, between modules, and mid-dither', async () => {
  const sr = 48000;
  const sig = makeRichSignal(sr, 0.2, true);
  const cfg: SerializedMasteringExportConfig = {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [
      { uid: 's1', effect: 'bass-control', enabled: true, mix: 100, params: { ...DEFAULT_BASS_CONTROL_PARAMS } },
      { uid: 's2', effect: 'maximizer', enabled: true, mix: 100, params: { ...DEFAULT_MAXIMIZER_PARAMS } },
    ],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: true },
    bitDepth: 16,
    dither: true,
    ditherSeed: 7,
  };

  // 1. Live monotonic progress
  const events: ExportProgressEvent[] = [];
  const okRes = await exportMasteringPipeline(sig, sr, cfg, {
    chunkSize: 4096,
    onProgress: (ev) => events.push(ev),
  });
  assert.equal(okRes.cancelled, false);
  assert.ok(events.length >= 6);
  assert.equal(events[events.length - 1].pct, 100);
  for (let i = 1; i < events.length; i++) {
    assert.ok(events[i].pct >= events[i - 1].pct);
  }

  // 2. Cancel before start
  const preCancel = await exportMasteringPipeline(sig, sr, cfg, { shouldCancel: () => true });
  assert.equal(preCancel.cancelled, true);
  assert.equal(preCancel.wavBytes, null);
  assert.equal(preCancel.channels.length, 0);

  // 3. Cancel between modules
  let cancelBetween = false;
  const stagesSeen: string[] = [];
  const midCancel = await exportMasteringPipeline(sig, sr, cfg, {
    shouldCancel: () => cancelBetween,
    onProgress: (ev) => {
      stagesSeen.push(ev.stage);
      if (ev.stage === 'slot:bass-control:done') cancelBetween = true;
    },
  });
  assert.equal(midCancel.cancelled, true);
  assert.equal(midCancel.wavBytes, null);
  assert.equal(midCancel.channels.length, 0);
  assert.ok(!stagesSeen.includes('done'));

  // 4. Cancel mid-dither (chunked)
  let cancelDither = false;
  const ditherCancel = await exportMasteringPipeline(sig, sr, cfg, {
    chunkSize: 4096,
    shouldCancel: () => cancelDither,
    onProgress: (ev) => {
      if (ev.stage === 'master-post') cancelDither = true;
    },
  });
  assert.equal(ditherCancel.cancelled, true);
  assert.equal(ditherCancel.wavBytes, null);
  assert.equal(ditherCancel.channels.length, 0);
});

test('REALTIME_MASTERING_ADAPTERS registers all 18 realtime mastering modules (without retired Z-Voice) and ignores legacy voice slots on export', async () => {
  assert.equal(Object.keys(REALTIME_MASTERING_ADAPTERS).length, 18);
  assert.equal(isRealtimeMasteringEffect('voice'), false);
  for (const id of ['maximizer', 'bass-control', 'unlimiter'] as const) {
    assert.equal(isRealtimeMasteringEffect(id), true);
    assert.equal(REALTIME_MASTERING_ADAPTERS[id].getLatencySamples(48000, {}), 0);
  }
  const sr = 48000;
  const dry = [new Float32Array(256).fill(0.25), new Float32Array(256).fill(-0.25)];
  const legacyRes = await exportMasteringPipeline(dry, sr, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
    slots: [{ uid: 'legacy-voice', effect: 'voice' as unknown as 'vox', enabled: true, mix: 100, params: { noiseReduction: 80 } }],
  });
  assert.equal(legacyRes.cancelled, false);
  assert.deepEqual(legacyRes.channels[0], dry[0]);
});
