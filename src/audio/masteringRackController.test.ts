import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { AudioEngine } from './engine';
import {
  isRealtimeMasteringEffect,
  MasteringRackController,
  REALTIME_MASTERING_ADAPTERS,
  resolveUsesInternalGlobalMix,
} from './masteringRackController';
import { MODULATION_WORKLET_CODE, MODULATION_WORKLET_NAME } from './modulationWorklet';
import { applyModulation } from './modulationDsp';
import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
} from './masteringExportPipeline';
import {
  MASTER_BUS_WORKLET_CODE,
  MASTER_BUS_WORKLET_NAME,
} from './masterBusWorklet';
import {
  applyCodecPreview,
  applyMasterCeiling,
  applyMasteringPre,
} from './masteringRender';

type MasterBusProcCtor = new (opts?: unknown) => {
  port: { onmessage: ((ev: { data: unknown }) => void) | null };
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
};

function loadMasterBusProcessor(sampleRate = 48000): MasterBusProcCtor {
  const holder: { ctor: MasterBusProcCtor | null } = { ctor: null };
  class FakeAWP {
    port = { onmessage: null as ((ev: { data: unknown }) => void) | null, postMessage() {} };
  }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', MASTER_BUS_WORKLET_CODE)(
    FakeAWP,
    (name: string, ctor: MasterBusProcCtor) => {
      if (name === MASTER_BUS_WORKLET_NAME) holder.ctor = ctor;
    },
    sampleRate
  );
  if (!holder.ctor) throw new Error('MasterBus processor not registered');
  return holder.ctor;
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

test('masterBusWorklet Pre stage achieves bit-level parity with applyMasteringPre on stereo and mono', () => {
  const sr = 48000;
  const n = 2048;
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    inL[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / sr);
    inR[i] = 0.3 * Math.cos((2 * Math.PI * 660 * i) / sr);
  }

  const pre = {
    inputGainDb: 3,
    outputGainDb: 0,
    trimDb: [-1, 2] as [number, number],
    pan: -0.5,
    mono: false,
    swapLR: true,
  };
  const refStereo = applyMasteringPre([inL, inR], pre);

  const Ctor = loadMasterBusProcessor(sr);
  const proc = new Ctor({ processorOptions: { stage: 'pre' } });
  proc.port.onmessage?.({ data: { stage: 'pre', ...pre, immediate: true } });

  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let off = 0; off < n; off += 128) {
    const oL = new Float32Array(128);
    const oR = new Float32Array(128);
    proc.process([[inL.subarray(off, off + 128), inR.subarray(off, off + 128)]], [[oL, oR]]);
    outL.set(oL, off);
    outR.set(oR, off);
  }

  const stereoDiff = measureDiff([outL, outR], refStereo);
  assert.ok(stereoDiff.maxErr < 1e-6, `Pre stereo maxErr=${stereoDiff.maxErr}`);
  assert.ok(stereoDiff.rmsErr < 1e-6, `Pre stereo rmsErr=${stereoDiff.rmsErr}`);

  // Mono parity
  const refMono = applyMasteringPre([inL], { ...pre, swapLR: false });
  const monoProc = new Ctor({ processorOptions: { stage: 'pre' } });
  monoProc.port.onmessage?.({ data: { stage: 'pre', ...pre, swapLR: false, immediate: true } });
  const monoOut = new Float32Array(n);
  for (let off = 0; off < n; off += 128) {
    const oL = new Float32Array(128);
    monoProc.process([[inL.subarray(off, off + 128)]], [[oL]]);
    monoOut.set(oL, off);
  }
  const monoDiff = measureDiff([monoOut], refMono);
  assert.ok(monoDiff.maxErr < 1e-6, `Pre mono maxErr=${monoDiff.maxErr}`);
  assert.ok(monoDiff.rmsErr < 1e-6, `Pre mono rmsErr=${monoDiff.rmsErr}`);
});

test('masterBusWorklet Post stage achieves parity with applyCodecPreview + applyMasterCeiling and caps sample peak <= 1.0', () => {
  const sr = 48000;
  const n = 2048;
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    inL[i] = 1.35 * Math.sin((2 * Math.PI * 1000 * i) / sr);
    inR[i] = 1.25 * Math.sin((2 * Math.PI * 1500 * i) / sr);
  }

  const ref = applyMasterCeiling(applyCodecPreview([inL, inR], sr, 'mp3-128'));

  const Ctor = loadMasterBusProcessor(sr);
  const proc = new Ctor({ processorOptions: { stage: 'post' } });
  proc.port.onmessage?.({
    data: {
      stage: 'post',
      outputGainDb: 0,
      outputTrimDb: [0, 0],
      codecPreview: 'mp3-128',
      ceilingEnabled: true,
      immediate: true,
    },
  });

  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let off = 0; off < n; off += 128) {
    const oL = new Float32Array(128);
    const oR = new Float32Array(128);
    proc.process([[inL.subarray(off, off + 128), inR.subarray(off, off + 128)]], [[oL, oR]]);
    outL.set(oL, off);
    outR.set(oR, off);
  }

  const diff = measureDiff([outL, outR], ref);
  assert.ok(diff.maxErr < 1e-6, `Post maxErr=${diff.maxErr}`);
  assert.ok(diff.rmsErr < 1e-6, `Post rmsErr=${diff.rmsErr}`);

  let maxSample = 0;
  for (let i = 0; i < n; i++) {
    maxSample = Math.max(maxSample, Math.abs(outL[i]), Math.abs(outR[i]));
  }
  assert.ok(maxSample <= 1.0 + 1e-7, `sample peak exceeded 1.0: ${maxSample}`);
});

test('masterBusWorklet smooths rapid gain jumps without step clicks', () => {
  const sr = 48000;
  const Ctor = loadMasterBusProcessor(sr);
  const proc = new Ctor({ processorOptions: { stage: 'pre' } });
  proc.port.onmessage?.({ data: { stage: 'pre', inputGainDb: -12, trimDb: [0, 0], pan: 0, mono: false, swapLR: false, immediate: true } });

  const dc = new Float32Array(128).fill(0.5);
  const o1 = new Float32Array(128);
  proc.process([[dc]], [[o1]]);

  // Jump +18 dB without immediate -> smoothed ramp
  proc.port.onmessage?.({ data: { stage: 'pre', inputGainDb: 6, trimDb: [0, 0], pan: 0, mono: false, swapLR: false } });
  const o2 = new Float32Array(128);
  proc.process([[dc]], [[o2]]);

  let maxStep = 0;
  let prev = o1[127];
  for (let i = 0; i < 128; i++) {
    maxStep = Math.max(maxStep, Math.abs(o2[i] - prev));
    prev = o2[i];
  }
  // Unsmoothed jump would be ~0.87; 8 ms smoothing keeps per-sample step < 0.005
  assert.ok(maxStep < 0.01, `expected smooth ramp without click, got maxStep=${maxStep}`);
});

test('REALTIME_MASTERING_ADAPTERS registers all 18 realtime effects and excludes offline-only or retired effects', () => {
  const expected = ['eq', 'limiter', 'filter', 'compressor', 'softclip', 'multiband', 'stereo', 'deesser', 'transient', 'reviver', 'vox', 'chorus', 'flanger', 'echo', 'reverb', 'maximizer', 'bass-control', 'unlimiter'];
  assert.deepEqual(Object.keys(REALTIME_MASTERING_ADAPTERS).sort(), [...expected].sort());
  for (const id of expected) assert.equal(isRealtimeMasteringEffect(id), true);
  for (const excluded of ['voice', 'speed-pitch', 'declick', 'noise-reduction', 'fade', null]) {
    assert.equal(isRealtimeMasteringEffect(excluded), false);
  }
});

test('MasteringRackController manages full lifecycle, chaining, latency, bypass/wet-dry/solo/delta, reorder, telemetry, and clean dispose', async () => {
  const createdWorklets: Array<{ name: string; msgs: unknown[]; port: { onmessage: ((ev: MessageEvent) => void) | null; postMessage: (m: unknown) => void }; outputs: Set<unknown>; connect: (t: unknown) => void; disconnect: () => void }> = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime(v: number) { this.value = v; },
    setTargetAtTime(v: number) { this.value = v; },
    linearRampToValueAtTime(v: number) { this.value = v; },
    cancelScheduledValues() {},
  });
  const makeNode = () => {
    const outputs = new Set<unknown>();
    return {
      gain: makeParam(1),
      delayTime: makeParam(0),
      pan: makeParam(0),
      playbackRate: makeParam(1),
      outputs,
      connect(t: unknown) { outputs.add(t); },
      disconnect(t?: unknown) { if (t) outputs.delete(t); else outputs.clear(); },
      start() {},
      stop() {},
      loop: false,
      onended: null as (() => void) | null,
    };
  };

  const ctx = {
    state: 'running',
    currentTime: 0.5,
    sampleRate: 48000,
    destination: makeNode(),
    audioWorklet: { addModule: async () => {} },
    createGain: () => makeNode(),
    createDelay: () => makeNode(),
    createStereoPanner: () => makeNode(),
    createChannelSplitter: () => makeNode(),
    createChannelMerger: () => makeNode(),
    createAnalyser: () => makeNode(),
    createBuffer: (ch: number, len: number, rate: number) => {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { getChannelData: (i: number) => data[i], length: len, sampleRate: rate, duration: len / rate };
    },
    createBufferSource: () => makeNode(),
  };

  const priorWin = (globalThis as { window?: unknown }).window;
  const priorAWN = (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode;
  (globalThis as { window?: unknown }).window = {
    AudioContext: function () { return ctx; },
    setTimeout: (cb: () => void) => { cb(); return 0; },
  };
  (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = class FakeAWN {
    name: string;
    msgs: unknown[] = [];
    outputs = new Set<unknown>();
    port: { onmessage: ((ev: MessageEvent) => void) | null; postMessage: (m: unknown) => void };
    constructor(_ctx: unknown, name: string) {
      this.name = name;
      this.port = {
        onmessage: null,
        postMessage: (m: unknown) => { this.msgs.push(m); },
      };
      createdWorklets.push(this);
    }
    connect(t: unknown) { this.outputs.add(t); }
    disconnect(t?: unknown) { if (t) this.outputs.delete(t); else this.outputs.clear(); }
  };

  try {
    const engine = new AudioEngine();
    const src = new Float32Array(4800);
    engine.play([src, src], 48000, 0, 4800, { loop: true });

    const ctrl = new MasteringRackController(engine);
    assert.equal(await ctrl.mount(), true);
    assert.equal(ctrl.isMounted(), true);

    // Add 3 modules: EQ (0), Filter Limiter (240 samples @ 48kHz), Flanger Through-Zero 4ms (192 samples)
    assert.equal(await ctrl.addSlot({ uid: 's-eq', effect: 'eq', enabled: true, mix: 100, params: { sections: [] } }), true);
    assert.equal(await ctrl.addSlot({ uid: 's-lim', effect: 'filter', enabled: true, mix: 100, params: { mode: 'limiter', ceiling: -1 } }), true);
    assert.equal(await ctrl.addSlot({ uid: 's-flg', effect: 'flanger', enabled: true, mix: 50, params: { throughZero: true, delayMs: 4 } }), true);

    assert.deepEqual(ctrl.getSlotOrder(), ['s-eq', 's-lim', 's-flg']);
    assert.equal(ctrl.getTotalLatencySamples(), 240 + 192);
    assert.equal(engine.getLiveInsertLatencySamples(), 432);

    const eqNodeBefore = ctrl.getSlotNode('s-eq');
    const limNodeBefore = ctrl.getSlotNode('s-lim');

    // Rapid parameter updates do not recreate Worklets and update latency dynamically
    for (let i = 0; i < 25; i++) {
      ctrl.updateSlotParams('s-lim', { ceiling: -0.1 * i });
    }
    assert.equal(ctrl.getSlotNode('s-lim'), limNodeBefore);

    // Switch filter mode to compressor -> latency drops from 240 to 0 (total = 192)
    ctrl.updateSlotParams('s-lim', { mode: 'compressor' });
    assert.equal(ctrl.getTotalLatencySamples(), 192);
    assert.equal(engine.getLiveInsertLatencySamples(), 192);

    // Switch back to limiter -> latency returns to 432
    ctrl.updateSlotParams('s-lim', { mode: 'limiter' });
    assert.equal(ctrl.getTotalLatencySamples(), 432);

    // Solo 's-lim' -> latency = 240
    ctrl.setSoloSlot('s-lim');
    assert.equal(ctrl.getTotalLatencySamples(), 240);
    ctrl.setSoloSlot(null);
    assert.equal(ctrl.getTotalLatencySamples(), 432);

    // Delta 's-flg' -> latency = 192
    ctrl.setDeltaSlot('s-flg');
    assert.equal(ctrl.getTotalLatencySamples(), 192);
    ctrl.setDeltaSlot(null);
    assert.equal(ctrl.getTotalLatencySamples(), 432);

    // Reorder during playback preserves Worklet instances
    ctrl.reorderSlots(['s-flg', 's-eq', 's-lim'], 6);
    assert.deepEqual(ctrl.getSlotOrder(), ['s-flg', 's-eq', 's-lim']);
    assert.equal(ctrl.getSlotNode('s-eq'), eqNodeBefore);
    assert.equal(ctrl.getSlotNode('s-lim'), limNodeBefore);

    // Global bypass -> 0 active insert latency
    ctrl.setGlobalBypass(true);
    assert.equal(ctrl.getTotalLatencySamples(), 0);
    assert.equal(engine.getLiveInsertLatencySamples(), 0);
    ctrl.setGlobalBypass(false);
    assert.equal(engine.getLiveInsertLatencySamples(), 432);

// Z-CLIPPER CONTROLLER LATENCY TEST
    // Le slot est isolé pour mesurer uniquement sa latence.
    assert.equal(
      await ctrl.addSlot({
        uid: 's-clip',
        effect: 'softclip',
        enabled: true,
        mix: 50,
        params: {
          mode: 'soft',
          driveDb: 8,
          thresholdDb: -3,
          outputGainDb: 0,
          curve: 'warm',
          oversample: false,
          oversamplingFactor: 1,
        },
      }),
      true
    );

    const clipNodeBefore = ctrl.getSlotNode('s-clip');
    assert.ok(clipNodeBefore, 'Z-Clipper Worklet was not created');

    const clipWorklet = createdWorklets.find(
      (w) => w.name === 'zonyx-softclip-processor'
    );
    assert.ok(clipWorklet, 'Z-Clipper Worklet message recorder not found');

    type ClipMessage = {
      oversample?: boolean;
      oversamplingFactor?: number;
      mix?: number;
    };

    const lastClipMessage = (): ClipMessage =>
      clipWorklet.msgs[clipWorklet.msgs.length - 1] as ClipMessage;

    ctrl.setSoloSlot('s-clip');

    // 1x : aucune latence.
    assert.equal(ctrl.getTotalLatencySamples(), 0);
    assert.equal(engine.getLiveInsertLatencySamples(), 0);
    assert.equal(lastClipMessage().oversamplingFactor, 1);

    // 2x : latence fixe de 12 échantillons.
    assert.equal(
      ctrl.updateSlotParams('s-clip', {
        oversample: true,
        oversamplingFactor: 2,
      }),
      true
    );
    assert.equal(ctrl.getTotalLatencySamples(), 12);
    assert.equal(engine.getLiveInsertLatencySamples(), 12);
    assert.equal(lastClipMessage().oversamplingFactor, 2);

    // 4x : même latence fixe de 12 échantillons.
    assert.equal(
      ctrl.updateSlotParams('s-clip', {
        oversample: true,
        oversamplingFactor: 4,
      }),
      true
    );
    assert.equal(ctrl.getTotalLatencySamples(), 12);
    assert.equal(engine.getLiveInsertLatencySamples(), 12);
    assert.equal(lastClipMessage().oversamplingFactor, 4);

    // Le Wet/Dry reste géré par le rack, pas par le Worklet.
    assert.equal(lastClipMessage().mix, 100);
    ctrl.setSlotMix('s-clip', 37);
    assert.equal(lastClipMessage().mix, 100);

    // Le changement de qualité ne doit pas recréer le Worklet.
    assert.equal(ctrl.getSlotNode('s-clip'), clipNodeBefore);

    // Retour en 1x : la latence revient à zéro.
    assert.equal(
      ctrl.updateSlotParams('s-clip', {
        oversample: false,
        oversamplingFactor: 1,
      }),
      true
    );
    assert.equal(ctrl.getTotalLatencySamples(), 0);
    assert.equal(engine.getLiveInsertLatencySamples(), 0);
    assert.equal(lastClipMessage().oversamplingFactor, 1);
    assert.equal(ctrl.getSlotNode('s-clip'), clipNodeBefore);

    // Retrait du slot et restauration de la chaîne précédente.
    assert.equal(ctrl.removeSlot('s-clip'), true);
    ctrl.setSoloSlot(null);
    assert.equal(ctrl.getTotalLatencySamples(), 432);
    assert.equal(engine.getLiveInsertLatencySamples(), 432);

    // FIN DU TEST Z-CLIPPER CONTROLLER
    // Loudness telemetry propagation & reset
    let receivedLufs = -Infinity;
    const unsub = ctrl.onLoudnessTelemetry((t) => { receivedLufs = t.momentaryLufs; });
    const loudnessWorklet = createdWorklets.find((w) => w.name === 'zonyx-loudness-meter');
    assert.ok(loudnessWorklet);
    loudnessWorklet.port.onmessage?.({
      data: {
        momentaryLufs: -11.4,
        shortTermLufs: -12.1,
        integratedLufs: -13.0,
        truePeakLeftDb: -0.9,
        truePeakRightDb: -1.0,
        truePeakMaxDb: -0.9,
        samplePeakLeftDb: -1.1,
        samplePeakRightDb: -1.2,
        rmsLeftDb: -14.0,
        rmsRightDb: -14.2,
      },
    } as MessageEvent);
    assert.equal(receivedLufs, -11.4);
    assert.equal(ctrl.getLastLoudnessTelemetry()?.truePeakMaxDb, -0.9);
    ctrl.resetLoudnessMeter();
    assert.equal(ctrl.getLastLoudnessTelemetry(), null);
    unsub();

    // Stop / resume playback keeps rack intact
    engine.stop(false);
    engine.play([src, src], 48000, 0, 4800, { loop: false });
    assert.equal(ctrl.isMounted(), true);

    // Clean dispose sends { dispose: true } to all Worklets & restores AudioEngine
    ctrl.dispose();
    assert.equal(ctrl.isMounted(), false);
    assert.equal(engine.getLiveInsertLatencySamples(), 0);
    for (const w of createdWorklets) {
      assert.ok(
        w.msgs.some((m) => (m as { dispose?: boolean })?.dispose === true),
        `Worklet ${w.name} did not receive dispose message`
      );
    }

    // Autonomous legacy modal compatibility after controller dispose
    const standalone = makeNode();
    engine.setLiveInsert(standalone as unknown as AudioNode);
    assert.equal(standalone.outputs.size, 1);
    engine.setLiveInsert(null);
    engine.stop();
  } finally {
    (globalThis as { window?: unknown }).window = priorWin;
    (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = priorAWN;
  }
});

function instantiateModulationWorklet(sampleRate: number) {
  let Ctor: any = null;
  class MockAWP {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage() {} };
  }
  vm.runInNewContext(MODULATION_WORKLET_CODE, {
    AudioWorkletProcessor: MockAWP,
    sampleRate,
    Float32Array,
    Math,
    Number,
    registerProcessor: (name: string, cls: unknown) => {
      assert.equal(name, MODULATION_WORKLET_NAME);
      Ctor = cls;
    },
  });
  assert.ok(Ctor, 'ModulationWorklet doit être enregistré');
  return new Ctor();
}

test('P3A — Chorus & Flanger : contrat Wet/Dry (Régime 1 vs Régime 2 Through-Zero), états neutres sans retard et export', async () => {
  // 1. Résolution dynamique du régime Wet/Dry
  assert.equal(resolveUsesInternalGlobalMix(REALTIME_MASTERING_ADAPTERS.echo, {}), true);
  assert.equal(resolveUsesInternalGlobalMix(REALTIME_MASTERING_ADAPTERS.reverb, {}), true);
  assert.equal(resolveUsesInternalGlobalMix(REALTIME_MASTERING_ADAPTERS.chorus, { depth: 0.5 }), false);
  assert.equal(resolveUsesInternalGlobalMix(REALTIME_MASTERING_ADAPTERS.flanger, { throughZero: false, depth: 0.5 }), false);
  assert.equal(resolveUsesInternalGlobalMix(REALTIME_MASTERING_ADAPTERS.flanger, { throughZero: true, depth: 0.5 }), true);

  // 2. États neutres -> mix=0 interne (zéro retard artificiel), états actifs Standard -> mix=1 interne
  assert.equal(REALTIME_MASTERING_ADAPTERS.chorus.toWorkletMessage({ depth: 0, feedback: 0, delayMs: 8, mix: 0.4 }).mix, 0);
  assert.equal(REALTIME_MASTERING_ADAPTERS.chorus.toWorkletMessage({ depth: 0.4, feedback: 0, delayMs: 8, mix: 0.4 }).mix, 1);
  assert.equal(REALTIME_MASTERING_ADAPTERS.flanger.toWorkletMessage({ throughZero: false, depth: 0, feedback: 0, mix: 0.5 }).mix, 0);
  assert.equal(REALTIME_MASTERING_ADAPTERS.flanger.toWorkletMessage({ throughZero: false, depth: 0.5, feedback: 0.3, mix: 0.25 }).mix, 1);
  assert.equal(REALTIME_MASTERING_ADAPTERS.flanger.toWorkletMessage({ throughZero: true, depth: 0.5, feedback: 0.3, globalMix: 35 }).mix, 0.35);

  const sr = 48000;
  const n = 4096;
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    inL[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr);
    inR[i] = 0.5 * Math.cos((2 * Math.PI * 330 * i) / sr);
  }

  // 3. Mix 0 / 50 / 100 % à l'export sans double mélange + conservation du mode autonome
  const cases = [
    { effect: 'chorus' as const, params: { rateHz: 0.6, depth: 0.4, delayMs: 8, feedback: 0, voices: 2, spread: 0.7, mix: 0.2 }, tz: false },
    { effect: 'flanger' as const, params: { rateHz: 0.4, depth: 0.6, delayMs: 2.5, feedback: 0.45, voices: 1, spread: 0.5, throughZero: false, mix: 0.25 }, tz: false },
    { effect: 'flanger' as const, params: { rateHz: 0.4, depth: 0.85, delayMs: 4.0, feedback: 0.4, voices: 1, spread: 0, throughZero: true, mix: 0.25 }, tz: true },
  ];

  for (const c of cases) {
    for (const mix of [0, 50, 100] as const) {
      const exp = await exportMasteringPipeline([inL, inR], sr, {
        version: MASTERING_EXPORT_SCHEMA_VERSION,
        pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
        post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
        bitDepth: 32,
        dither: false,
        slots: [{ uid: `mod-${c.effect}-${c.tz}`, effect: c.effect, enabled: true, mix, params: c.params }],
      });

      if (mix === 0) {
        for (let i = 0; i < n; i++) {
          assert.equal(exp.channels[0][i], inL[i], `${c.effect}(tz=${c.tz}) Mix 0% non bit-exact`);
        }
      } else if (!c.tz) {
        const wet100 = applyModulation([inL, inR], sr, { kind: c.effect, ...c.params, throughZero: false, mix: 1 });
        const expected = inL[1000] * (1 - mix / 100) + wet100[0][1000] * (mix / 100);
        assert.ok(Math.abs(exp.channels[0][1000] - expected) < 1e-6, `${c.effect} double Wet/Dry détecté à ${mix}%`);
      } else {
        const refTz = applyModulation([inL, inR], sr, { kind: 'flanger', ...c.params, throughZero: true, mix: mix / 100 });
        let maxDiff = 0;
        for (let i = 0; i < n; i++) maxDiff = Math.max(maxDiff, Math.abs(exp.channels[0][i] - refTz[0][i]));
        assert.equal(maxDiff, 0, `Flanger TZ export mismatch à ${mix}%: ${maxDiff}`);
      }
    }
  }
});

test('P3A — Flanger Through-Zero : 3 vérifications de transition (clic, latence Rack, parité + encoches + center)', async () => {
  const sr = 48000;
  const delayMs = 4.0;
  const center = Math.round((delayMs * sr) / 1000); // 192 éch.

  // --- VÉRIFICATION 1 : Absence de clic / discontinuité numérique dans ModulationWorklet ---
  const w = instantiateModulationWorklet(sr);
  w.port.onmessage?.({
    data: { kind: 'flanger', rateHz: 0.35, depth: 0.7, delayMs, feedback: 0.35, voices: 1, spread: 0, throughZero: false, mix: 0.5, bypass: false, immediate: true },
  });
  const totalBlk = 80; // ~213 ms
  const out = new Float32Array(totalBlk * 128);
  const normalSlope = 0.5 * (2 * Math.PI * 440) / sr; // ~0.0288 max delta par échantillon
  let maxDeltaBefore = 0;
  let maxDeltaSwitchToTz = 0;
  let maxDeltaSwitchToStd = 0;
  let prev = 0;

  for (let blk = 0; blk < totalBlk; blk++) {
    if (blk === 20) w.port.onmessage?.({ data: { throughZero: true } });
    if (blk === 50) w.port.onmessage?.({ data: { throughZero: false } });
    const bIn = new Float32Array(128);
    for (let i = 0; i < 128; i++) bIn[i] = 0.5 * Math.sin((2 * Math.PI * 440 * (blk * 128 + i)) / sr);
    const oL = new Float32Array(128);
    const oR = new Float32Array(128);
    w.process([[bIn, bIn]], [[oL, oR]]);
    for (let i = 0; i < 128; i++) {
      const idx = blk * 128 + i;
      if (idx > 0) {
        const d = Math.abs(oL[i] - prev);
        if (blk >= 5 && blk < 20) maxDeltaBefore = Math.max(maxDeltaBefore, d);
        if (blk >= 20 && blk < 35) maxDeltaSwitchToTz = Math.max(maxDeltaSwitchToTz, d);
        if (blk >= 50 && blk < 65) maxDeltaSwitchToStd = Math.max(maxDeltaSwitchToStd, d);
      }
      prev = oL[i];
      out[idx] = oL[i];
    }
  }
  console.log(`  [P3A TZ Check 1 — Transition delta] normalSlope=${normalSlope.toFixed(4)} before=${maxDeltaBefore.toFixed(4)} std->tz=${maxDeltaSwitchToTz.toFixed(4)} tz->std=${maxDeltaSwitchToStd.toFixed(4)}`);
  assert.ok(maxDeltaSwitchToTz < 0.08, `Discontinuité excessive Standard -> Through-Zero : ${maxDeltaSwitchToTz}`);
  assert.ok(maxDeltaSwitchToStd < 0.08, `Discontinuité excessive Through-Zero -> Standard : ${maxDeltaSwitchToStd}`);

  // --- VÉRIFICATION 2 : Cohérence de la compensation de latence Rack (pas de saut pendant la rampe) ---
  const dryDelayHistory: Array<{ op: string; val: number; time: number }> = [];
  const dryGainHistory: Array<{ op: string; val: number; time: number }> = [];
  const makeParam = (initial = 0, sink?: Array<{ op: string; val: number; time: number }>) => ({
    value: initial,
    setValueAtTime(v: number, t: number) { this.value = v; sink?.push({ op: 'set', val: v, time: t }); },
    setTargetAtTime(v: number, t: number) { this.value = v; sink?.push({ op: 'target', val: v, time: t }); },
    linearRampToValueAtTime(v: number, t: number) { this.value = v; sink?.push({ op: 'ramp', val: v, time: t }); },
    cancelScheduledValues() {},
  });
  let delayNodeIdx = 0;
  let gainNodeIdx = 0;
  const makeNode = (kind: string) => {
    const idx = kind === 'delay' ? delayNodeIdx++ : kind === 'gain' ? gainNodeIdx++ : -1;
    // dryBypassDelay est le 1er DelayNode, le slot dryDelay est le 2e DelayNode
    const delaySink = kind === 'delay' && idx === 1 ? dryDelayHistory : undefined;
    // Dans LiveAudioRack: [0]=input,[1]=output,[2]=wetBus,[3]=dryBypassBus,[4]=slot.input,[5]=slot.output,[6]=slot.wetGain,[7]=slot.dryGain
    const gainSink = kind === 'gain' && idx === 7 ? dryGainHistory : undefined;
    const node = {
      gain: makeParam(1, gainSink),
      delayTime: makeParam(0, delaySink),
      pan: makeParam(0),
      playbackRate: makeParam(1),
      connect() {},
      disconnect() {},
      start() {},
      stop() {},
      loop: false,
      onended: null,
    };
    return node;
  };
  const mockCtx = {
    state: 'running',
    currentTime: 2.0,
    sampleRate: sr,
    destination: makeNode('dest'),
    audioWorklet: { addModule: async () => {} },
    createGain: () => makeNode('gain'),
    createDelay: () => makeNode('delay'),
    createStereoPanner: () => makeNode('pan'),
    createChannelSplitter: () => makeNode('split'),
    createChannelMerger: () => makeNode('merge'),
    createAnalyser: () => makeNode('ana'),
    createBuffer: (ch: number, len: number, r: number) => {
      const d = Array.from({ length: ch }, () => new Float32Array(len));
      return { getChannelData: (i: number) => d[i], length: len, sampleRate: r, duration: len / r };
    },
    createBufferSource: () => makeNode('src'),
  };
  const priorWin = (globalThis as { window?: unknown }).window;
  const priorAWN = (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode;
  (globalThis as { window?: unknown }).window = { AudioContext: function () { return mockCtx; }, setTimeout: (cb: () => void) => { cb(); return 0; } };
  (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = class FakeAWN {
    msgs: any[] = [];
    port = { onmessage: null, postMessage: (m: any) => this.msgs.push(m) };
    constructor() {}
    connect() {}
    disconnect() {}
  };
  try {
    const engine = new AudioEngine();
    const ctrl = new MasteringRackController(engine);
    assert.equal(await ctrl.mount(), true);
    assert.equal(await ctrl.addSlot({
      uid: 'flg-tz',
      effect: 'flanger',
      enabled: true,
      mix: 50,
      params: { throughZero: false, delayMs, depth: 0.6, feedback: 0.3 },
    }), true);
    assert.equal(ctrl.getTotalLatencySamples(), 0);

    // Bascule Standard -> Through-Zero
    mockCtx.currentTime = 3.0;
    dryDelayHistory.length = 0;
    ctrl.updateSlotParams('flg-tz', { throughZero: true });
    assert.equal(ctrl.getTotalLatencySamples(), center);
    assert.equal(engine.getLiveInsertLatencySamples(), center);
    assert.equal(dryDelayHistory.length, 1);
    assert.ok(Math.abs(dryDelayHistory[0].val - center / sr) < 1e-6);
    assert.ok(Math.abs(dryDelayHistory[0].time - 3.01) < 1e-6, `dryDelay doit attendre la fin de la rampe (3.01s), obtenu ${dryDelayHistory[0].time}`);

    // Bascule Through-Zero -> Standard (dryGain vaut déjà 0 donc le délai peut revenir à 0 immédiatement)
    mockCtx.currentTime = 4.0;
    dryDelayHistory.length = 0;
    ctrl.updateSlotParams('flg-tz', { throughZero: false });
    assert.equal(ctrl.getTotalLatencySamples(), 0);
    assert.equal(engine.getLiveInsertLatencySamples(), 0);
    assert.equal(dryDelayHistory.length, 1);
    assert.equal(dryDelayHistory[0].val, 0);
    assert.ok(Math.abs(dryDelayHistory[0].time - 4.0) < 1e-6);
    console.log(`  [P3A TZ Check 2 — Rack latency scheduling] std->tz scheduled@${3.01}s (lat=${center}), tz->std scheduled@${4.0}s (lat=0)`);
    ctrl.dispose();
  } finally {
    (globalThis as { window?: unknown }).window = priorWin;
    (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = priorAWN;
  }

  // --- VÉRIFICATION 3 : Parité temps réel / export + encoches de phase à Mix 50 % + conservation de center ---
  const n = 4800;
  const tone = new Float32Array(n);
  for (let i = 0; i < n; i++) tone[i] = 0.6 * Math.sin((2 * Math.PI * 1000 * i) / sr);
  const tzParams = { rateHz: 2.0, depth: 0.5, delayMs: 2.0, feedback: 0, voices: 1, spread: 0, throughZero: true };
  const expTz = await exportMasteringPipeline([tone, tone], sr, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
    slots: [{ uid: 'tz-par', effect: 'flanger', enabled: true, mix: 50, params: tzParams }],
  });
  const wPar = instantiateModulationWorklet(sr);
  wPar.port.onmessage?.({ data: { kind: 'flanger', ...tzParams, mix: 0.5, bypass: false, immediate: true } });
  const rtPar = new Float32Array(n);
  for (let off = 0; off < n; off += 128) {
    const len = Math.min(128, n - off);
    const oL = new Float32Array(len);
    const oR = new Float32Array(len);
    wPar.process([[tone.subarray(off, off + len), tone.subarray(off, off + len)]], [[oL, oR]]);
    rtPar.set(oL, off);
  }
  let maxParErr = 0;
  let minEnv = Infinity;
  for (let i = 200; i < n; i++) {
    maxParErr = Math.max(maxParErr, Math.abs(rtPar[i] - expTz.channels[0][i]));
    if (i < n - 48) {
      let pk = 0;
      for (let k = 0; k < 48; k++) pk = Math.max(pk, Math.abs(expTz.channels[0][i + k]));
      if (pk < minEnv) minEnv = pk;
    }
  }
  assert.ok(maxParErr < 1e-3, `Parité Worklet/Export Flanger TZ échouée : maxErr=${maxParErr}`);
  assert.ok(minEnv < 0.05, `Encoche d'annulation de phase Through-Zero absente à Mix 50 % : minEnv=${minEnv}`);

  // Conservation stricte du décalage `center` sur une impulsion à l'export
  const imp = new Float32Array(1024);
  imp[0] = 0.8;
  const center2 = Math.round((2.0 * sr) / 1000); // 96 éch.
  const impConfig = (mix: number) => ({
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0] as [number, number], pan: 0, mono: false, swapLR: false },
    post: { outputGainDb: 0, outputTrimDb: [0, 0] as [number, number], ceilingEnabled: false },
    bitDepth: 32 as const,
    dither: false,
    slots: [{ uid: 'tz-imp', effect: 'flanger' as const, enabled: true, mix, params: { ...tzParams, depth: 0.25 } }],
  });
  const expImp50 = await exportMasteringPipeline([imp], sr, impConfig(50));
  const expImp100 = await exportMasteringPipeline([imp], sr, impConfig(100));
  assert.equal(expImp50.channels[0].length, imp.length);
  assert.equal(expImp50.channels[0][0], 0, 'Le décalage center ne doit pas être recadré à l’export');
  // 2 * out(50%) - out(100%) isole exactement le chemin Dry Through-Zero : impulsion pure à l'indice center2
  const isolatedDry = 2 * expImp50.channels[0][center2] - expImp100.channels[0][center2];
  assert.ok(Math.abs(isolatedDry - 0.8) < 1e-6, `Impulsion Dry TZ attendue à ${center2} (0.8), obtenu ${isolatedDry}`);
  for (let i = 0; i < imp.length; i++) {
    if (i === center2) continue;
    const d = 2 * expImp50.channels[0][i] - expImp100.channels[0][i];
    assert.ok(Math.abs(d) < 1e-6, `Dry TZ parasite à l'échantillon ${i}: ${d}`);
  }
  console.log(`  [P3A TZ Check 3 — Parity/Notch/Center] maxParErr=${maxParErr.toExponential(2)} minNotchEnv=${minEnv.toFixed(4)} isolatedDryAtCenter=${isolatedDry.toFixed(4)} (idx=${center2})`);
});
