import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveAudioRack } from './liveRack';
import { AudioEngine } from './engine';

interface MockParam {
  value: number;
  history: Array<{ op: string; val: number; time: number }>;
  setValueAtTime(val: number, time: number): void;
  setTargetAtTime(val: number, time: number, tc: number): void;
  linearRampToValueAtTime(val: number, time: number): void;
  cancelScheduledValues(time: number): void;
}

interface MockNode {
  id: string;
  gain: MockParam;
  delayTime: MockParam;
  pan: MockParam;
  playbackRate: MockParam;
  outputs: Set<MockNode>;
  connect(target: MockNode): void;
  disconnect(target?: MockNode): void;
}

function makeParam(initial = 0): MockParam {
  const p: MockParam = {
    value: initial,
    history: [],
    setValueAtTime(val: number, time: number) {
      p.value = val;
      p.history.push({ op: 'set', val, time });
    },
    setTargetAtTime(val: number, time: number) {
      p.value = val;
      p.history.push({ op: 'target', val, time });
    },
    linearRampToValueAtTime(val: number, time: number) {
      p.value = val;
      p.history.push({ op: 'ramp', val, time });
    },
    cancelScheduledValues(time: number) {
      p.history.push({ op: 'cancel', val: p.value, time });
    },
  };
  return p;
}

function createMockContext(sampleRate = 48000) {
  let seq = 0;
  const createdDelays: MockNode[] = [];
  const makeNode = (kind: string): MockNode => {
    const n: MockNode = {
      id: `${kind}#${++seq}`,
      gain: makeParam(1),
      delayTime: makeParam(0),
      pan: makeParam(0),
      playbackRate: makeParam(1),
      outputs: new Set(),
      connect(target: MockNode) {
        n.outputs.add(target);
      },
      disconnect(target?: MockNode) {
        if (target) n.outputs.delete(target);
        else n.outputs.clear();
      },
    };
    return n;
  };
  const ctx = {
    state: 'running',
    currentTime: 1.0,
    sampleRate,
    destination: makeNode('dest'),
    createGain: () => makeNode('gain'),
    createDelay: () => {
      const node = makeNode('delay');
      createdDelays.push(node);
      return node;
    },
    createStereoPanner: () => makeNode('panner'),
    createChannelSplitter: () => makeNode('splitter'),
    createChannelMerger: () => makeNode('merger'),
    createAnalyser: () => makeNode('analyser'),
    createBuffer: (ch: number, len: number, rate: number) => {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { getChannelData: (i: number) => data[i], length: len, sampleRate: rate, duration: len / rate };
    },
    createBufferSource: () => {
      const n = makeNode('src') as MockNode & {
        loop: boolean;
        onended: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      n.loop = false;
      n.onended = null;
      n.start = () => {};
      n.stop = () => {};
      return n;
    },
    makeProcessor: (label: string) => makeNode(label),
  };
  return { ...ctx, createdDelays };
}

test('LiveAudioRack wires slots in order, supports click-free bypass/wet-dry ramps, latency compensation, solo and reorder', () => {
  const ctx = createMockContext(48000);
  const rack = new LiveAudioRack(ctx as unknown as AudioContext);

  const eq = ctx.makeProcessor('eq');
  const comp = ctx.makeProcessor('comp');

  rack.addSlot({ uid: 's1', node: eq as unknown as AudioNode, enabled: true, mix: 100, latencySamples: 128 });
  rack.addSlot({ uid: 's2', node: comp as unknown as AudioNode, enabled: true, mix: 50, latencySamples: 64 });

  assert.deepEqual(rack.getSlotOrder(), ['s1', 's2']);
  assert.equal(rack.getTotalLatencySamples(), 192);

  // Bypass s1 -> latency drops to s2 only
  rack.updateSlot('s1', { enabled: false }, 8);
  assert.equal(rack.getTotalLatencySamples(), 64);

  // Re-enable s1 and solo s1 -> latency is only s1
  rack.updateSlot('s1', { enabled: true }, 8);
  rack.setSoloSlot('s1', 8);
  assert.equal(rack.getTotalLatencySamples(), 128);

  // Clear solo and reorder
  rack.setSoloSlot(null, 8);
  rack.reorder(['s2', 's1']);
  assert.deepEqual(rack.getSlotOrder(), ['s2', 's1']);
  assert.equal(rack.getTotalLatencySamples(), 192);

  // Global bypass -> 0 active insert latency, ramp applied on wet/dry buses
  rack.setGlobalBypass(true, 10);
  assert.equal(rack.isGlobalBypassed(), true);
  assert.equal(rack.getTotalLatencySamples(), 0);

  // Remove slot and dispose cleanly
  assert.equal(rack.removeSlot('s2'), true);
  assert.deepEqual(rack.getSlotOrder(), ['s1']);
  rack.dispose();
  assert.deepEqual(rack.getSlotOrder(), []);
});

test('AudioEngine.setLiveInsertChain supports multi-node chaining, click-free bypass and latency tracking', () => {
  const ctx = createMockContext(48000);
  const prior = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    AudioContext: function () {
      return ctx;
    },
    setTimeout: (cb: () => void) => {
      cb();
      return 0;
    },
  };
  try {
    const engine = new AudioEngine();
    const n1 = ctx.makeProcessor('m1');
    const n2 = ctx.makeProcessor('m2');

    engine.setLiveInsertChain([n1 as unknown as AudioNode, n2 as unknown as AudioNode], {
      latencySamples: 256,
      bypassed: false,
      rampMs: 8,
    });
    assert.equal(n1.outputs.has(n2), true);
    assert.equal(engine.getLiveInsertLatencySamples(), 256);

    engine.setLiveInsertBypass(true, 8);
    assert.equal(engine.getLiveInsertLatencySamples(), 0);

    engine.setLiveInsertBypass(false, 8);
    assert.equal(engine.getLiveInsertLatencySamples(), 256);

    engine.clearLiveInsertChain(8);
    assert.equal(n1.outputs.size, 0);
    assert.equal(engine.getLiveInsertLatencySamples(), 0);
  } finally {
    (globalThis as { window?: unknown }).window = prior;
  }
});

test('Anomalie #1 & #3: AudioEngine.setLiveInsertEndpoints wires LiveAudioRack 2-port subgraph and crossfades dual-bus swaps during playback', async () => {
  const ctx = createMockContext(48000);
  const prior = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    AudioContext: function () {
      return ctx;
    },
    setTimeout: (cb: () => void) => {
      cb();
      return 0;
    },
  };
  try {
    const engine = new AudioEngine();
    const source = new Float32Array(4800);
    engine.play([source], 48000, 0, 4800, { loop: false });

    const rack = new LiveAudioRack(ctx as unknown as AudioContext);
    const eq = ctx.makeProcessor('eq');
    const comp = ctx.makeProcessor('comp');
    rack.addSlot({ uid: 'eq', node: eq as unknown as AudioNode, enabled: true, mix: 100, latencySamples: 128 });
    rack.addSlot({ uid: 'comp', node: comp as unknown as AudioNode, enabled: true, mix: 80, latencySamples: 64 });

    // Wire 2-port rack into AudioEngine
    engine.setLiveInsertEndpoints(rack.input, rack.output, {
      latencySamples: rack.getTotalLatencySamples(),
      rampMs: 8,
    });
    assert.equal(engine.getLiveInsertLatencySamples(), 192);
    assert.equal((rack.output as unknown as MockNode).outputs.size, 1);

    // Swap during active playback to a legacy single-node insert via setLiveInsert -> dual-bus crossfade
    const legacy = ctx.makeProcessor('legacy');
    engine.setLiveInsert(legacy as unknown as AudioNode);
    assert.equal(engine.getLiveInsertLatencySamples(), 0);
    assert.equal(legacy.outputs.size, 1);

    // Wait for delayed disconnect of previous bus (> 8ms + 20ms)
    await new Promise((r) => setTimeout(r, 45));
    assert.equal((rack.output as unknown as MockNode).outputs.size, 0);

    // Clear completely -> no lingering connections
    engine.clearLiveInsertChain(0);
    assert.equal(legacy.outputs.size, 0);
    rack.dispose();
    engine.stop();
  } finally {
    (globalThis as { window?: unknown }).window = prior;
  }
});

test('Anomalie #2 & #3: LiveAudioRack keeps dryBypassDelay synced on enabled/latency changes and preserves processor instances on crossfaded reorder', async () => {
  const ctx = createMockContext(48000);
  const rack = new LiveAudioRack(ctx as unknown as AudioContext);
  const eq = ctx.makeProcessor('eq');
  const lim = ctx.makeProcessor('lim');

  rack.addSlot({ uid: 'eq', node: eq as unknown as AudioNode, enabled: true, mix: 100, latencySamples: 240 });
  rack.addSlot({ uid: 'lim', node: lim as unknown as AudioNode, enabled: true, mix: 100, latencySamples: 480 });
  assert.equal(rack.getTotalLatencySamples(), 720);
  assert.ok(Math.abs(rack.getDryBypassDelaySeconds() - 720 / 48000) < 1e-9);

  // Bypass 'lim' -> dryBypassDelay must drop immediately to 240 / 48000
  rack.updateSlot('lim', { enabled: false }, 8);
  assert.equal(rack.getTotalLatencySamples(), 240);
  assert.ok(Math.abs(rack.getDryBypassDelaySeconds() - 240 / 48000) < 1e-9);

  // Re-enable 'lim' -> dryBypassDelay returns to 720 / 48000
  rack.updateSlot('lim', { enabled: true }, 8);
  assert.equal(rack.getTotalLatencySamples(), 720);
  assert.ok(Math.abs(rack.getDryBypassDelaySeconds() - 720 / 48000) < 1e-9);

  // Change latency of 'eq' -> dryBypassDelay tracks 120 + 480 = 600
  rack.updateSlot('eq', { latencySamples: 120 }, 8);
  assert.equal(rack.getTotalLatencySamples(), 600);
  assert.ok(Math.abs(rack.getDryBypassDelaySeconds() - 600 / 48000) < 1e-9);

  // Crossfaded reorder preserves processor instances and updates order
  rack.reorder(['lim', 'eq'], 5);
  assert.deepEqual(rack.getSlotOrder(), ['lim', 'eq']);
  assert.equal(rack.getSlotProcessor('eq'), eq as unknown as AudioNode);
  assert.equal(rack.getSlotProcessor('lim'), lim as unknown as AudioNode);

  await new Promise((r) => setTimeout(r, 20));
  assert.equal(rack.getSlotProcessor('eq'), eq as unknown as AudioNode);
  assert.equal(rack.getSlotProcessor('lim'), lim as unknown as AudioNode);
  rack.dispose();
});

// Z-CLIPPER LIVE RACK LATENCY TEST
test('Z-Clipper LiveAudioRack aligns the Dry delay at 1x, 2x and 4x', () => {
  const ctx = createMockContext(48000);
  const rack = new LiveAudioRack(ctx as unknown as AudioContext);

  try {
    const processor = ctx.makeProcessor('z-clipper');

    rack.addSlot({
      uid: 'z-clipper-latency',
      node: processor as unknown as AudioNode,
      enabled: true,
      mix: 50,
      latencySamples: 0,
    });

    // Le premier délai appartient au bypass global.
    // Le second appartient à la branche Dry du slot.
    const dryDelay = ctx.createdDelays[1];

    assert.ok(dryDelay, 'Le DelayNode Dry doit exister');

    // 1x : latence nulle.
    assert.equal(dryDelay.delayTime.value, 0);
    assert.equal(rack.getTotalLatencySamples(), 0);

    // 2x : 12 échantillons à 48 kHz.
    rack.updateSlot('z-clipper-latency', { latencySamples: 12 });
    assert.ok(Math.abs(dryDelay.delayTime.value - 12 / 48000) < 1e-12);
    assert.equal(rack.getTotalLatencySamples(), 12);

    // 4x : toujours 12 échantillons.
    rack.updateSlot('z-clipper-latency', { latencySamples: 12 });
    assert.ok(Math.abs(dryDelay.delayTime.value - 0.00025) < 1e-12);
    assert.equal(rack.getTotalLatencySamples(), 12);

    // Retour en 1x.
    rack.updateSlot('z-clipper-latency', { latencySamples: 0 });
    assert.equal(dryDelay.delayTime.value, 0);
    assert.equal(rack.getTotalLatencySamples(), 0);
  } finally {
    rack.dispose();
  }
});