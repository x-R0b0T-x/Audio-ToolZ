import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioEngine } from './engine';
import { MasteringRackController } from './masteringRackController';
import {
  attachRackTelemetryListener,
  hydrateRackParams,
  syncRackManagedSlot,
  type RackManagedBinding,
} from './rackManagedBinding';

function createMockRuntime() {
  const worklets: Array<{
    name: string;
    msgs: unknown[];
    outputs: Set<unknown>;
    port: { onmessage: ((ev: MessageEvent) => void) | null; postMessage: (m: unknown) => void };
    connect: (t: unknown) => void;
    disconnect: (t?: unknown) => void;
  }> = [];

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
    currentTime: 0.25,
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

  return { ctx, worklets, makeNode };
}

test('rackManaged mode routes params, bypass, Wet/Dry and telemetry exclusively to the targeted slot without overwriting AudioEngine or breaking the chain', async () => {
  const { ctx, worklets, makeNode } = createMockRuntime();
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
      worklets.push(this);
    }
    connect(t: unknown) { this.outputs.add(t); }
    disconnect(t?: unknown) { if (t) this.outputs.delete(t); else this.outputs.clear(); }
  };

  try {
    const engine = new AudioEngine();
    let setLiveInsertCalls = 0;
    let replacePreviewCalls = 0;
    const origSetLiveInsert = engine.setLiveInsert.bind(engine);
    const origReplacePreview = engine.replacePreviewAudio.bind(engine);
    engine.setLiveInsert = (node) => {
      setLiveInsertCalls++;
      return origSetLiveInsert(node);
    };
    engine.replacePreviewAudio = (...args) => {
      replacePreviewCalls++;
      return origReplacePreview(...args);
    };

    const src = new Float32Array(4800);
    engine.play([src, src], 48000, 0, 4800, { loop: true });

    const ctrl = new MasteringRackController(engine);
    assert.equal(await ctrl.mount(), true);
    assert.equal(await ctrl.addSlot({ uid: 'slot-a', effect: 'eq', enabled: true, mix: 100, params: { sections: [] } }), true);
    assert.equal(await ctrl.addSlot({ uid: 'slot-b', effect: 'filter', enabled: true, mix: 100, params: { mode: 'limiter', ceiling: -1 } }), true);
    assert.equal(await ctrl.addSlot({ uid: 'slot-c', effect: 'stereo', enabled: true, mix: 80, params: {} }), true);

    assert.equal(ctrl.getTotalLatencySamples(), 240);
    const nodeB = ctrl.getSlotNode('slot-b');
    assert.ok(nodeB);

    const syncedParams: Record<string, unknown>[] = [];
    const bypassHistory: boolean[] = [];
    const mixHistory: number[] = [];

    const binding: RackManagedBinding = {
      controller: ctrl,
      slotUid: 'slot-b',
      onParamsChange: (p) => syncedParams.push(p),
      onBypassChange: (b) => bypassHistory.push(b),
      onMixChange: (m) => mixHistory.push(m),
    };

    // Attach read-only telemetry listener (simulating opening editor for slot-b)
    let telemetryPackets = 0;
    const detach = attachRackTelemetryListener(binding, () => {
      telemetryPackets++;
    });
    nodeB.port.onmessage?.({ data: { seconds: 0.1 } } as MessageEvent);
    assert.equal(telemetryPackets, 1);

    // Sync params, bypass and Wet/Dry via rackManaged
    assert.equal(
      syncRackManagedSlot(binding, { mode: 'compressor', threshold: -12, ratio: 4 }, { bypass: false, mix: 65 }),
      true
    );
    assert.equal(ctrl.getTotalLatencySamples(), 0); // compressor mode -> 0 lookahead
    assert.equal(syncedParams.length, 1);
    assert.deepEqual(bypassHistory, [false]);
    assert.deepEqual(mixHistory, [65]);

    // Switch back to limiter and bypass slot-b
    syncRackManagedSlot(binding, { mode: 'limiter', ceiling: -0.5 }, { bypass: true, mix: 100 });
    assert.equal(ctrl.getTotalLatencySamples(), 0); // bypassed -> 0 active latency
    syncRackManagedSlot(binding, { mode: 'limiter', ceiling: -0.5 }, { bypass: false });
    assert.equal(ctrl.getTotalLatencySamples(), 240);

    // Simulate closing the editor: detach telemetry ONLY
    detach();
    assert.equal(ctrl.isMounted(), true);
    assert.deepEqual(ctrl.getSlotOrder(), ['slot-a', 'slot-b', 'slot-c']);
    assert.equal(ctrl.getSlotNode('slot-b'), nodeB);
    assert.equal(setLiveInsertCalls, 0, 'rackManaged must NEVER call audioEngine.setLiveInsert');
    assert.equal(replacePreviewCalls, 0, 'rackManaged must NEVER call audioEngine.replacePreviewAudio');
    for (const w of worklets) {
      assert.ok(
        !w.msgs.some((m) => (m as { dispose?: boolean })?.dispose === true),
        `Closing editor must NOT dispose rack worklet ${w.name}`
      );
    }

    // Cleanup controller, then verify autonomous standalone mode still works
    ctrl.dispose();
    const standalone = makeNode();
    engine.setLiveInsert(standalone as unknown as AudioNode);
    assert.equal(setLiveInsertCalls, 1);
    assert.equal(standalone.outputs.size, 1);
    engine.setLiveInsert(null);
    engine.stop();
  } finally {
    (globalThis as { window?: unknown }).window = priorWin;
    (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = priorAWN;
  }
});

test('All 6 realtime effect editors and EffectModal hydrate initialParams, skip mount push, isolate slotUid, and guard setLiveInsert', () => {
  const router = readFileSync('src/components/EffectModal.tsx', 'utf8');
  assert.ok(router.includes('rackManaged?:RackManagedBinding'));
  assert.ok(router.includes('if(latest.current.rackManaged)return;'));
  assert.ok(router.includes('if(!doc||!p.effect||p.rackManaged)return;'));
  assert.ok(router.includes("key={`${p.document.id}:${p.effect}:${p.rackManaged?.slotUid??'standalone'}`}"));

  const editors = [
    'src/components/AdvancedEffects.tsx',
    'src/components/StereoModal.tsx',
    'src/components/DeesserModal.tsx',
    'src/components/TransientModal.tsx',
    'src/components/ReviverModal.tsx',
    'src/components/ModulationModal.tsx',
  ];
  for (const file of editors) {
    const code = readFileSync(file, 'utf8');
    assert.ok(code.includes('rackManaged?: RackManagedBinding'), `${file} missing rackManaged prop`);
    assert.ok(code.includes('hydrateRackParams('), `${file} missing hydrateRackParams`);
    assert.ok(code.includes('rackSyncReadyRef'), `${file} missing mount-skip guard`);
    assert.ok(code.includes('syncRackManagedSlot('), `${file} missing syncRackManagedSlot call`);
    assert.ok(code.includes('if (!callbacks.current.rackManaged)'), `${file} missing commit guard for rackManaged`);
  }
});

test('A. Hydration: hydrateRackParams preserves non-neutral values, keeps defaults for missing/invalid keys, and clones arrays', () => {
  const defaults = {
    input: 0,
    shape: 0,
    oversample: false,
    band: 'high',
    widths: [0, 0, 0, 0],
  };
  const incoming = {
    input: 62,
    oversample: true,
    widths: [20, -10, 15, 35],
    shape: Number.NaN, // invalid -> must fall back to default 0
  };
  const hydrated = hydrateRackParams(defaults, incoming);
  assert.equal(hydrated.input, 62);
  assert.equal(hydrated.shape, 0);
  assert.equal(hydrated.oversample, true);
  assert.equal(hydrated.band, 'high');
  assert.deepEqual(hydrated.widths, [20, -10, 15, 35]);

  // Mutating hydrated array must NOT mutate incoming controller state
  hydrated.widths[0] = 99;
  assert.equal(incoming.widths[0], 20);
});

test('B. Telemetry: multi-listener WeakMap fan-out supports out-of-order unsubscribes in both orders and preserves pre-existing baseHandler', async () => {
  const { ctx, worklets } = createMockRuntime();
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
      this.port = { onmessage: null, postMessage: (m: unknown) => { this.msgs.push(m); } };
      worklets.push(this);
    }
    connect(t: unknown) { this.outputs.add(t); }
    disconnect(t?: unknown) { if (t) this.outputs.delete(t); else this.outputs.clear(); }
  };

  try {
    const engine = new AudioEngine();
    const ctrl = new MasteringRackController(engine);
    await ctrl.mount();
    await ctrl.addSlot({ uid: 's-tr', effect: 'transient', enabled: true, mix: 100, params: { attack: 25 } });
    const node = ctrl.getSlotNode('s-tr')!;

    // Pre-existing consumer on node.port.onmessage
    let baseCount = 0;
    const baseHandler = (_ev: MessageEvent) => { baseCount++; };
    node.port.onmessage = baseHandler;

    let countA = 0;
    let countB = 0;
    const binding: RackManagedBinding = { controller: ctrl, slotUid: 's-tr' };

    // Order 1: A subscribes -> B subscribes -> A unsubscribes -> B unsubscribes
    const unsubA = attachRackTelemetryListener(binding, () => { countA++; });
    const unsubB = attachRackTelemetryListener(binding, () => { countB++; });
    node.port.onmessage?.({ data: { pkt: 1 } } as MessageEvent);
    assert.deepEqual([baseCount, countA, countB], [1, 1, 1]);

    unsubA();
    node.port.onmessage?.({ data: { pkt: 2 } } as MessageEvent);
    assert.deepEqual([baseCount, countA, countB], [2, 1, 2]);

    unsubB();
    // Pre-existing baseHandler must be restored cleanly, and A must NOT resurrect!
    assert.equal(node.port.onmessage, baseHandler);
    node.port.onmessage?.({ data: { pkt: 3 } } as MessageEvent);
    assert.deepEqual([baseCount, countA, countB], [3, 1, 2]);

    // Order 2 (reverse): A subscribes -> B subscribes -> B unsubscribes -> A unsubscribes
    const unsubA2 = attachRackTelemetryListener(binding, () => { countA++; });
    const unsubB2 = attachRackTelemetryListener(binding, () => { countB++; });
    unsubB2();
    node.port.onmessage?.({ data: { pkt: 4 } } as MessageEvent);
    assert.deepEqual([baseCount, countA, countB], [4, 2, 2]);
    unsubA2();
    assert.equal(node.port.onmessage, baseHandler);

    // Worklet was never disposed or disconnected by unsubscribes
    assert.ok(!worklets.some((w) => w.msgs.some((m) => (m as { dispose?: boolean })?.dispose === true)));
    ctrl.dispose();
  } finally {
    (globalThis as { window?: unknown }).window = priorWin;
    (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = priorAWN;
  }
});

test('C. Slot isolation: switching between two EQ slots (eq-1 and eq-2) never contaminates the other slot', async () => {
  const { ctx, worklets } = createMockRuntime();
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
      this.port = { onmessage: null, postMessage: (m: unknown) => { this.msgs.push(m); } };
      worklets.push(this);
    }
    connect(t: unknown) { this.outputs.add(t); }
    disconnect(t?: unknown) { if (t) this.outputs.delete(t); else this.outputs.clear(); }
  };

  try {
    const engine = new AudioEngine();
    const ctrl = new MasteringRackController(engine);
    await ctrl.mount();
    await ctrl.addSlot({ uid: 'eq-1', effect: 'eq', enabled: true, mix: 100, params: { sections: [[1, 0, 0, 0, 0]] } });
    await ctrl.addSlot({ uid: 'eq-2', effect: 'eq', enabled: true, mix: 100, params: { sections: [[2, 0, 0, 0, 0]] } });

    const node1 = ctrl.getSlotNode('eq-1') as unknown as { msgs: unknown[] };
    const node2 = ctrl.getSlotNode('eq-2') as unknown as { msgs: unknown[] };
    const before1 = node1.msgs.length;
    const before2 = node2.msgs.length;

    const bind1: RackManagedBinding = { controller: ctrl, slotUid: 'eq-1' };
    const bind2: RackManagedBinding = { controller: ctrl, slotUid: 'eq-2' };

    syncRackManagedSlot(bind1, { sections: [[1.5, 0, 0, 0, 0]] });
    assert.equal(node1.msgs.length, before1 + 1);
    assert.equal(node2.msgs.length, before2, 'eq-1 edit must NOT touch eq-2');

    syncRackManagedSlot(bind2, { sections: [[2.5, 0, 0, 0, 0]] });
    assert.equal(node1.msgs.length, before1 + 1, 'eq-2 edit must NOT touch eq-1');
    assert.equal(node2.msgs.length, before2 + 1);

    ctrl.dispose();
  } finally {
    (globalThis as { window?: unknown }).window = priorWin;
    (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = priorAWN;
  }
});

test('D. Deferred telemetry attach via onSlotNodeReady when editor mounts before async addSlot finishes', async () => {
  const { ctx, worklets } = createMockRuntime();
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
    constructor(_c: unknown, name: string) {
      this.name = name;
      this.port = { onmessage: null, postMessage: (m) => this.msgs.push(m) };
      worklets.push(this as unknown as (typeof worklets)[number]);
    }
    connect(d: unknown) { this.outputs.add(d); }
    disconnect(d?: unknown) { if (d) this.outputs.delete(d); else this.outputs.clear(); }
  };

  try {
    const engine = new AudioEngine();
    const ctrl = new MasteringRackController(engine);
    await ctrl.mount();

    // L'éditeur s'abonne AVANT que addSlot('reviver-1') n'ait créé le Worklet
    const received: unknown[] = [];
    const detach = attachRackTelemetryListener(
      { controller: ctrl, slotUid: 'reviver-1' },
      (ev) => received.push(ev.data)
    );
    assert.equal(ctrl.getSlotNode('reviver-1'), null);

    await ctrl.addSlot({ uid: 'reviver-1', effect: 'reviver', enabled: true, mix: 100, params: {} });
    const node = ctrl.getSlotNode('reviver-1');
    assert.ok(node);

    node.port.onmessage?.({ data: { outMax: [0.5], bodyDb: -12 } } as MessageEvent);
    assert.equal(received.length, 1);

    detach();
    node.port.onmessage?.({ data: { outMax: [0.8], bodyDb: -9 } } as MessageEvent);
    assert.equal(received.length, 1);

    ctrl.dispose();
  } finally {
    (globalThis as { window?: unknown }).window = priorWin;
    (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = priorAWN;
  }
});
