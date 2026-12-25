import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNeutralPresetEntry,
  getNeutralMasteringSlotParams,
  NEUTRAL_BASS_CONTROL_PARAMS,
  NEUTRAL_CHORUS_PARAMS,
  NEUTRAL_CLICK_PARAMS,
  NEUTRAL_COMPRESSOR_PARAMS,
  NEUTRAL_DEESSER_PARAMS,
  NEUTRAL_DELAY_PARAMS,
  NEUTRAL_DENOISER_PARAMS,
  NEUTRAL_FLANGER_PARAMS,
  NEUTRAL_LIMITER_PARAMS,
  NEUTRAL_MAXIMIZER_PARAMS,
  NEUTRAL_PITCHER_PARAMS,
  NEUTRAL_REVERB_PARAMS,
  NEUTRAL_REVIVER_PARAMS,
  NEUTRAL_SOFTCLIP_PARAMS,
  NEUTRAL_STEREO_PARAMS,
  NEUTRAL_TRANSIENT_PARAMS,
  NEUTRAL_UNLIMITER_PARAMS,
} from './effectNeutralStates';
import {
  REALTIME_MASTERING_ADAPTERS,
  type RealtimeMasteringEffectId,
} from './masteringRackController';
import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
  type SerializedMasteringExportConfig,
} from './masteringExportPipeline';
import { SOFTCLIP_WORKLET_CODE, SOFTCLIP_WORKLET_NAME } from './softClipWorklet';
import { REVIVER_WORKLET_CODE, REVIVER_WORKLET_NAME } from './reviverWorklet';
import { OZONE_WORKLET_CODE, OZONE_WORKLET_NAME } from './ozoneWorklet';
import { applySpeedAndPitch, applyVolume } from './dsp';
import { applySpectralNoiseReduction, captureNoiseProfile } from './studioDsp';
import { removeClicks } from './declick.mjs';
import { hydrateRackParams } from './rackManagedBinding';

const SAMPLE_RATE = 44100;

function makeStereoSignal(length = 4096, peakScale = 0.72): Float32Array[] {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, i / 64) * Math.min(1, (length - 1 - i) / 64);
    const l =
      0.45 * Math.sin(2 * Math.PI * 80 * t) +
      0.30 * Math.sin(2 * Math.PI * 440 * t) +
      0.18 * Math.sin(2 * Math.PI * 3200 * t) +
      0.07 * Math.sin(2 * Math.PI * 9500 * t);
    const r =
      0.45 * Math.sin(2 * Math.PI * 80 * t + 0.25) +
      0.28 * Math.sin(2 * Math.PI * 523.25 * t + 0.1) +
      0.20 * Math.sin(2 * Math.PI * 3600 * t) +
      0.07 * Math.sin(2 * Math.PI * 10200 * t);
    left[i] = l * peakScale * env;
    right[i] = r * peakScale * env;
  }
  return [left, right];
}

function maxAbsDiff(a: Float32Array[], b: Float32Array[]): number {
  assert.equal(a.length, b.length, 'channel count mismatch');
  let max = 0;
  for (let ch = 0; ch < a.length; ch++) {
    assert.equal(a[ch].length, b[ch].length, `channel ${ch} length mismatch`);
    for (let i = 0; i < a[ch].length; i++) {
      const d = Math.abs(a[ch][i] - b[ch][i]);
      if (d > max) max = d;
    }
  }
  return max;
}

interface WorkletInstance {
  port: { onmessage: ((ev: { data: unknown }) => void) | null; postMessage: (msg: unknown) => void };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

function instantiateWorklet(
  code: string,
  expectedName: string,
  options?: { processorOptions?: Record<string, unknown> }
): WorkletInstance {
  let Ctor: (new (opts?: Record<string, unknown>) => WorkletInstance) | null = null;
  class MockAudioWorkletProcessor {
    port = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage: (_msg: unknown) => {},
    };
  }
  const registerProcessor = (name: string, cls: new (opts?: Record<string, unknown>) => WorkletInstance) => {
    if (name === expectedName) Ctor = cls;
  };
  const fn = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', code);
  fn(MockAudioWorkletProcessor, registerProcessor, SAMPLE_RATE);
  assert.ok(Ctor, `Worklet ${expectedName} did not register`);
  return new (Ctor as new (opts?: Record<string, unknown>) => WorkletInstance)(options);
}

function runWorkletStereo(proc: WorkletInstance, input: Float32Array[]): Float32Array[] {
  const n = input[0].length;
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  const block = 128;
  for (let off = 0; off < n; off += block) {
    const len = Math.min(block, n - off);
    const inL = input[0].subarray(off, off + len);
    const inR = input[1].subarray(off, off + len);
    const oL = new Float32Array(len);
    const oR = new Float32Array(len);
    proc.process([[inL, inR]], [[oL, oR]]);
    outL.set(oL, off);
    outR.set(oR, off);
  }
  return [outL, outR];
}

const ALL_MASTERING_EFFECTS: RealtimeMasteringEffectId[] = [
  'eq',
  'compressor',
  'limiter',
  'filter',
  'softclip',
  'stereo',
  'deesser',
  'transient',
  'reviver',
  'chorus',
  'flanger',
  'echo',
  'reverb',
  'maximizer',
  'bass-control',
  'unlimiter',
];

function makeNeutralExportConfig(
  slots: SerializedMasteringExportConfig['slots']
): SerializedMasteringExportConfig {
  return {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: {
      inputGainDb: 0,
      trimDb: [0, 0],
      pan: 0,
      mono: false,
      swapLR: false,
    },
    slots,
    post: {
      outputGainDb: 0,
      outputTrimDb: [0, 0],
      ceilingEnabled: false,
    },
    bitDepth: 32,
    dither: false,
  };
}

function maxAbsDiffAligned(a: Float32Array[], b: Float32Array[], delaySamples = 0): number {
  let max = 0;
  for (let c = 0; c < Math.min(a.length, b.length); c++) {
    const n = Math.min(a[c].length, b[c].length);
    for (let i = delaySamples; i < n; i++) {
      const d = Math.abs(b[c][i] - a[c][i - delaySamples]);
      if (d > max) max = d;
    }
  }
  return max;
}

test('LOT 6.3 — All 16 Z-Mastering / LiveAudioRack effects are strictly transparent at neutral (explicit params AND empty fallback)', async () => {
  const input = makeStereoSignal(4096, 0.72);
  const hotInput = makeStereoSignal(4096, 0.98);

  for (const effect of ALL_MASTERING_EFFECTS) {
    const neutralParams = getNeutralMasteringSlotParams(effect);
    const softclipDelay = 0;

    // 1. Explicit neutral params via export pipeline
    const resExplicit = await exportMasteringPipeline(
      input,
      SAMPLE_RATE,
      makeNeutralExportConfig([
        { uid: `n-${effect}`, effect, enabled: true, mix: 100, params: neutralParams },
      ])
    );
    const diffExplicit = maxAbsDiffAligned(input, resExplicit.channels, softclipDelay);
    assert.ok(
      diffExplicit <= 1e-5,
      `[${effect}] explicit neutral altered signal by ${diffExplicit.toExponential(3)}`
    );

    // 2. Empty params fallback ({}) via export pipeline
    const resEmpty = await exportMasteringPipeline(
      input,
      SAMPLE_RATE,
      makeNeutralExportConfig([
        { uid: `e-${effect}`, effect, enabled: true, mix: 100, params: {} },
      ])
    );
    const diffEmpty = maxAbsDiffAligned(input, resEmpty.channels, softclipDelay);
    assert.ok(
      diffEmpty <= 1e-5,
      `[${effect}] empty-params fallback altered signal by ${diffEmpty.toExponential(3)}`
    );

    // 3. Hot signal (-0.45 dBFS = 0.95, and -0.17 dBFS = 0.98) must remain unaltered
    if (
      effect === 'limiter' ||
      effect === 'filter' ||
      effect === 'compressor' ||
      effect === 'softclip' ||
      effect === 'reviver' ||
      effect === 'maximizer' ||
      effect === 'bass-control' ||
      effect === 'unlimiter'
    ) {
      const testHot = effect === 'limiter' || effect === 'filter' ? makeStereoSignal(4096, 0.95) : hotInput;
      const resHot = await exportMasteringPipeline(
        testHot,
        SAMPLE_RATE,
        makeNeutralExportConfig([
          { uid: `h-${effect}`, effect, enabled: true, mix: 100, params: neutralParams },
        ])
      );
      const diffHot = maxAbsDiffAligned(testHot, resHot.channels, softclipDelay);
      assert.ok(
        diffHot <= 1e-5,
        `[${effect}] hot-peak neutral altered signal by ${diffHot.toExponential(3)}`
      );
    }

    // 4. Adapter latency must match declared algorithmic latency at neutral
    const adapter = REALTIME_MASTERING_ADAPTERS[effect];
    const expectedLatency =
      effect === 'limiter' || effect === 'filter'
        ? Math.max(1, Math.round((5 * SAMPLE_RATE) / 1000))
        : effect === 'softclip'
          ? 12
          : 0;
    assert.equal(
      adapter.getLatencySamples(SAMPLE_RATE, neutralParams),
      expectedLatency,
      `[${effect}] unexpected latency samples at neutral`
    );
  }
});

test('LOT 6.3 — Full 15-module Z-Mastering chain at neutral is transparent end-to-end', async () => {
  const input = makeStereoSignal(4096, 0.85);
  const uniqueEffects = ALL_MASTERING_EFFECTS.filter((e) => e !== 'filter');
  const slots = uniqueEffects.map((effect, idx) => ({
    uid: `chain-${idx}-${effect}`,
    effect,
    enabled: true,
    mix: 100,
    params: getNeutralMasteringSlotParams(effect),
  }));

  const res = await exportMasteringPipeline(
    input,
    SAMPLE_RATE,
    makeNeutralExportConfig(slots)
  );

  const diff = maxAbsDiffAligned(input, res.channels, 0);
  assert.ok(diff <= 1e-4, `Full 15-module neutral chain altered signal by ${diff.toExponential(3)}`);
});

test('LOT 6.3 — Real-time AudioWorklets (SoftClip, Reviver, Maximizer, Bass Control, Unlimiter) are bit-transparent at neutral', () => {
  const hotInput = makeStereoSignal(2048, 0.98);

  // 1. SoftClip Worklet (oversample: false -> 0 latency; oversample: true -> exact 1-sample delay)
  const scProc0 = instantiateWorklet(SOFTCLIP_WORKLET_CODE, SOFTCLIP_WORKLET_NAME);
  scProc0.port.onmessage?.({
    data: REALTIME_MASTERING_ADAPTERS.softclip.toWorkletMessage({
      ...NEUTRAL_SOFTCLIP_PARAMS,
      oversample: false,
    }),
  });
  const scOut0 = runWorkletStereo(scProc0, hotInput);
  assert.ok(
    maxAbsDiff(hotInput, scOut0) <= 1e-6,
    `SoftClip worklet (oversample=false) neutral diff: ${maxAbsDiff(hotInput, scOut0)}`
  );

  const scProcOs = instantiateWorklet(SOFTCLIP_WORKLET_CODE, SOFTCLIP_WORKLET_NAME);
  scProcOs.port.onmessage?.({
    data: REALTIME_MASTERING_ADAPTERS.softclip.toWorkletMessage(NEUTRAL_SOFTCLIP_PARAMS),
  });
  const scOutOs = runWorkletStereo(scProcOs, hotInput);
  const maxDelayedDiff = maxAbsDiffAligned(hotInput, scOutOs, 12);
  assert.ok(
    maxDelayedDiff <= 1e-6,
    `SoftClip worklet (oversample=true, 12-sample aligned) neutral diff: ${maxDelayedDiff}`
  );

  // 2. Reviver Worklet (including with mix: 100 as sent by LiveAudioRack on >0.94 peaks)
  const revProc = instantiateWorklet(REVIVER_WORKLET_CODE, REVIVER_WORKLET_NAME);
  revProc.port.onmessage?.({
    data: REALTIME_MASTERING_ADAPTERS.reviver.toWorkletMessage(NEUTRAL_REVIVER_PARAMS),
  });
  const revOut = runWorkletStereo(revProc, hotInput);
  assert.ok(
    maxAbsDiff(hotInput, revOut) <= 1e-6,
    `Reviver worklet neutral diff: ${maxAbsDiff(hotInput, revOut)}`
  );

  // 3. Ozone Worklet — Maximizer, Bass Control, Unlimiter (both constructor default AND explicit message)
  for (const kind of ['maximizer', 'bass-control', 'unlimiter'] as const) {
    const procDefault = instantiateWorklet(OZONE_WORKLET_CODE, OZONE_WORKLET_NAME, {
      processorOptions: { kind },
    });
    const outDefault = runWorkletStereo(procDefault, hotInput);
    assert.ok(
      maxAbsDiff(hotInput, outDefault) <= 1e-6,
      `Ozone worklet (${kind}) constructor default diff: ${maxAbsDiff(hotInput, outDefault)}`
    );

    const procExplicit = instantiateWorklet(OZONE_WORKLET_CODE, OZONE_WORKLET_NAME, {
      processorOptions: { kind },
    });
    procExplicit.port.onmessage?.({
      data: REALTIME_MASTERING_ADAPTERS[kind].toWorkletMessage(getNeutralMasteringSlotParams(kind)),
    });
    const outExplicit = runWorkletStereo(procExplicit, hotInput);
    assert.ok(
      maxAbsDiff(hotInput, outExplicit) <= 1e-6,
      `Ozone worklet (${kind}) explicit neutral diff: ${maxAbsDiff(hotInput, outExplicit)}`
    );
  }
});

test('LOT 6.3 — LiveAudioRack Worklet adapter messages carry exact neutral defaults for empty params', () => {
  const compMsg = REALTIME_MASTERING_ADAPTERS.compressor.toWorkletMessage({}) as {
    params: Record<string, unknown>;
  };
  assert.equal(compMsg.params.threshold, 0);
  assert.equal(compMsg.params.ratio, 1);
  assert.equal(compMsg.params.knee, 0);
  assert.equal(compMsg.params.makeup, 0);

  const limMsg = REALTIME_MASTERING_ADAPTERS.limiter.toWorkletMessage({}) as Record<string, unknown>;
  assert.equal(limMsg.inputGainDb, 0);
  assert.equal(limMsg.ceilingDb, 0);
  assert.equal(limMsg.truePeak, false);

  const chorusMsg = REALTIME_MASTERING_ADAPTERS.chorus.toWorkletMessage({}) as Record<string, unknown>;
  assert.equal(chorusMsg.depth, 0);
  assert.equal(chorusMsg.mix, 0);

  const flangerMsg = REALTIME_MASTERING_ADAPTERS.flanger.toWorkletMessage({}) as Record<string, unknown>;
  assert.equal(flangerMsg.depth, 0);
  assert.equal(flangerMsg.mix, 0);

  const reverbMsg = REALTIME_MASTERING_ADAPTERS.reverb.toWorkletMessage({}) as Record<string, unknown>;
  assert.equal(reverbMsg.direct, 100);
  assert.equal(reverbMsg.reflections, 0);
  assert.equal(reverbMsg.reverb, 0);

  const delayMsg = REALTIME_MASTERING_ADAPTERS.echo.toWorkletMessage({}) as Record<string, unknown>;
  assert.equal(delayMsg.wet, 0);
});

test('LOT 6.3 — Standalone offline effects (Volume, Pitcher, Denoiser, Click) are transparent at neutral', () => {
  const input = makeStereoSignal(4096, 0.72);

  // Volume 0 dB
  const volOut = applyVolume(input, 0, 0, input[0].length);
  assert.equal(maxAbsDiff(input, volOut), 0, 'Volume 0 dB must be bit-identical');

  // Speed & Pitch (speed: 1, pitch: 0)
  const pitchOut = applySpeedAndPitch(
    input,
    SAMPLE_RATE,
    0,
    input[0].length,
    NEUTRAL_PITCHER_PARAMS.speed,
    NEUTRAL_PITCHER_PARAMS.pitch,
    true
  );
  assert.ok(maxAbsDiff(input, pitchOut.channels) <= 1e-6, 'Pitcher neutral must be transparent');

  // Spectral Denoiser (reduction: 0)
  const profile = captureNoiseProfile(input, SAMPLE_RATE, 0, 1024);
  const denoiseOut = applySpectralNoiseReduction(
    input,
    0,
    input[0].length,
    profile,
    {
      reductionDb: NEUTRAL_DENOISER_PARAMS.reduction,
      sensitivity: NEUTRAL_DENOISER_PARAMS.sens,
      smoothing: 0,
    }
  );
  assert.equal(maxAbsDiff(input, denoiseOut), 0, 'Denoiser reduction=0 must be bit-identical');

  // Click / Pop / Crackle remover (neutral conservative defaults on clean continuous audio)
  const cleanContinuous = [new Float32Array(8192), new Float32Array(8192)];
  for (let i = 0; i < 8192; i++) {
    const t = i / SAMPLE_RATE;
    cleanContinuous[0][i] = 0.5 * Math.sin(2 * Math.PI * 440 * t);
    cleanContinuous[1][i] = 0.5 * Math.sin(2 * Math.PI * 523.25 * t);
  }
  const clickRes = removeClicks(cleanContinuous, SAMPLE_RATE, {
    tolerance: NEUTRAL_CLICK_PARAMS.tolerance,
    maxMs: NEUTRAL_CLICK_PARAMS.maxMs,
    popStrength: NEUTRAL_CLICK_PARAMS.popStrength,
    decrackle: NEUTRAL_CLICK_PARAMS.decrackle,
    stereoVinyl: NEUTRAL_CLICK_PARAMS.stereoVinyl,
  });
  assert.equal(clickRes.clicks.length, 0, 'De-click neutral must detect 0 clicks on clean signal');
  assert.equal(
    maxAbsDiff(cleanContinuous, clickRes.channels),
    0,
    'De-click neutral must be bit-identical on clean signal'
  );
});

test('LOT 6.3 — Existing configured slots and saved projects are preserved on hydration', () => {
  const savedComp = { threshold: -18, ratio: 4, makeup: 3.5 };
  const hydratedComp = hydrateRackParams(
    { ...NEUTRAL_COMPRESSOR_PARAMS },
    savedComp
  );
  assert.equal(hydratedComp.threshold, -18);
  assert.equal(hydratedComp.ratio, 4);
  assert.equal(hydratedComp.makeup, 3.5);
  assert.equal(hydratedComp.knee, 0);

  const savedMax = { gainDb: 5.5, ceilingDb: -1.0, truePeak: true };
  const hydratedMax = hydrateRackParams(
    { ...NEUTRAL_MAXIMIZER_PARAMS },
    savedMax
  );
  assert.equal(hydratedMax.gainDb, 5.5);
  assert.equal(hydratedMax.ceilingDb, -1.0);
  assert.equal(hydratedMax.truePeak, true);
  assert.equal(hydratedMax.softClipPct, 0);
});

test('LOT 6.3 — Preset foundation (LOT 6.5) builds valid neutral preset entries for all effects', () => {
  const entries = [
    createNeutralPresetEntry(NEUTRAL_COMPRESSOR_PARAMS),
    createNeutralPresetEntry(NEUTRAL_LIMITER_PARAMS),
    createNeutralPresetEntry(NEUTRAL_SOFTCLIP_PARAMS),
    createNeutralPresetEntry(NEUTRAL_STEREO_PARAMS),
    createNeutralPresetEntry(NEUTRAL_DEESSER_PARAMS),
    createNeutralPresetEntry(NEUTRAL_TRANSIENT_PARAMS),
    createNeutralPresetEntry(NEUTRAL_REVIVER_PARAMS),
    createNeutralPresetEntry(NEUTRAL_CHORUS_PARAMS),
    createNeutralPresetEntry(NEUTRAL_FLANGER_PARAMS),
    createNeutralPresetEntry(NEUTRAL_DELAY_PARAMS),
    createNeutralPresetEntry(NEUTRAL_REVERB_PARAMS),
    createNeutralPresetEntry(NEUTRAL_MAXIMIZER_PARAMS),
    createNeutralPresetEntry(NEUTRAL_BASS_CONTROL_PARAMS),
    createNeutralPresetEntry(NEUTRAL_UNLIMITER_PARAMS),
  ];

  for (const entry of entries) {
    assert.equal(entry.id, 'neutral');
    assert.equal(entry.isNeutral, true);
    assert.ok(entry.labelFr.length > 0);
    assert.ok(entry.labelEn.length > 0);
    assert.ok(entry.params && typeof entry.params === 'object');
  }
});
