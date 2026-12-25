import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {
  getSoftClipLatencySamples,
  processSoftClip,
  sanitizeSoftClipSettings,
  softClipTransferLinear,
  type SoftClipSettings,
} from './softClipDsp';
import { SOFTCLIP_WORKLET_CODE, SOFTCLIP_WORKLET_NAME } from './softClipWorklet';

function instantiateWorklet(sampleRate: number) {
  let Processor: any = null;
  class MockAudioWorkletProcessor {
    port = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage: (_message: unknown) => undefined,
    };
  }
  vm.runInNewContext(SOFTCLIP_WORKLET_CODE, {
    AudioWorkletProcessor: MockAudioWorkletProcessor,
    sampleRate,
    Float32Array,
    Float64Array,
    Uint8Array,
    Math,
    Number,
    registerProcessor: (name: string, ctor: unknown) => {
      assert.equal(name, SOFTCLIP_WORKLET_NAME);
      Processor = ctor;
    },
  });
  assert.ok(Processor, 'Le processeur Z-Clipper doit être enregistré');
  return new Processor();
}

function makeSignal(length: number, frequency = 997, amplitude = 1.25): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / 48000);
  }
  return out;
}

function renderWorklet(
  worklet: any,
  inputs: Float32Array[],
  settings: SoftClipSettings
): Float32Array[] {
  worklet.port.onmessage?.({ data: { ...settings, bypass: false } });
  const channels = inputs.length;
  const warmup = Array.from({ length: channels }, () => new Float32Array(128));
  const warmupOut = Array.from({ length: channels }, () => new Float32Array(128));
  for (let i = 0; i < 64; i++) worklet.process([warmup], [warmupOut]);

  const outputs = inputs.map(() => new Float32Array(inputs[0].length));
  for (let offset = 0; offset < inputs[0].length; offset += 128) {
    const frames = Math.min(128, inputs[0].length - offset);
    const inBlock = inputs.map((channel) => channel.subarray(offset, offset + frames));
    const outBlock = outputs.map(() => new Float32Array(frames));
    worklet.process([inBlock], [outBlock]);
    for (let c = 0; c < channels; c++) outputs[c].set(outBlock[c], offset);
  }
  return outputs;
}

test('Z-Clipper : Hard Clip applique un plafond réellement franc et symétrique', () => {
  const settings = sanitizeSoftClipSettings({
    mode: 'hard', driveDb: 0, thresholdDb: -6, outputGainDb: 0,
    curve: 'soft', oversample: false, mix: 100,
  });
  const ceiling = Math.pow(10, -6 / 20);
  assert.equal(settings.mode, 'hard');
  assert.ok(Math.abs(softClipTransferLinear(2, settings) - ceiling) < 1e-12);
  assert.ok(Math.abs(softClipTransferLinear(-2, settings) + ceiling) < 1e-12);
  assert.ok(Math.abs(softClipTransferLinear(0.1, settings) - 0.1) < 1e-12);
});

test('Z-Clipper : ancienne courbe hard migrée vers Soft Clip Serré, jamais Hard Clip', () => {
  const migrated = sanitizeSoftClipSettings({
    curve: 'hard', driveDb: 4, thresholdDb: -2, outputGainDb: 0,
    oversample: true, mix: 100,
  });
  assert.equal(migrated.mode, 'soft');
  assert.equal(migrated.curve, 'tight');
  assert.equal(migrated.oversamplingFactor, 2);
});

test('Z-Clipper : compatibilité des anciens réglages oversample true/false', () => {
  assert.equal(sanitizeSoftClipSettings({ oversample: true }).oversamplingFactor, 2);
  assert.equal(sanitizeSoftClipSettings({ oversample: false }).oversamplingFactor, 1);
  assert.equal(sanitizeSoftClipSettings({ oversample: true, oversamplingFactor: 4 }).oversamplingFactor, 4);
  assert.equal(sanitizeSoftClipSettings({ oversample: false, oversamplingFactor: 2 }).oversamplingFactor, 1);
  assert.equal(getSoftClipLatencySamples({ oversample: true, oversamplingFactor: 2 }), 12);
  assert.equal(getSoftClipLatencySamples({ oversample: true, oversamplingFactor: 4 }), 12);
  assert.equal(getSoftClipLatencySamples({ oversample: false, oversamplingFactor: 1 }), 0);
});

for (const factor of [2, 4] as const) {
  test(`Z-Clipper : Worklet et DSP hors ligne restent cohérents en suréchantillonnage ${factor}x, sur trois canaux`, () => {
    const sampleRate = 48000;
    const settings: SoftClipSettings = {
      mode: 'soft',
      driveDb: 18,
      thresholdDb: -4,
      outputGainDb: -1,
      curve: 'warm',
      oversample: true,
      oversamplingFactor: factor,
      mix: 100,
    };
    const inputs = [
      makeSignal(4096, 997, 1.25),
      makeSignal(4096, 1733, 1.1),
      makeSignal(4096, 3211, 1.3),
    ];
    const offline = processSoftClip(inputs, sampleRate, settings).channels;
    const worklet = instantiateWorklet(sampleRate);
    const realtime = renderWorklet(worklet, inputs, settings);

    for (let c = 0; c < inputs.length; c++) {
      let maxError = 0;
      for (let i = 12; i < inputs[c].length; i++) {
        maxError = Math.max(maxError, Math.abs(realtime[c][i] - offline[c][i - 12]));
      }
      assert.ok(maxError < 1e-6, `Canal ${c + 1}, écart Worklet/DSP trop élevé : ${maxError}`);
    }
  });
}


function measureToneAmplitude(signal: Float32Array, frequency: number, sampleRate: number, start: number): number {
  const count = signal.length - start;
  let real = 0;
  let imaginary = 0;
  for (let i = 0; i < count; i++) {
    const phase = (2 * Math.PI * frequency * i) / sampleRate;
    real += signal[start + i] * Math.cos(phase);
    imaginary -= signal[start + i] * Math.sin(phase);
  }
  return (2 / count) * Math.sqrt(real * real + imaginary * imaginary);
}

test('Z-Clipper : le FIR 4x réduit fortement le repliement harmonique', () => {
  const sampleRate = 48000;
  const length = 48000;
  const input = makeSignal(length, 10000, 0.8);
  const base: SoftClipSettings = {
    mode: 'soft', driveDb: 14, thresholdDb: 0, outputGainDb: 0,
    curve: 'soft', oversample: false, oversamplingFactor: 1, mix: 100,
  };
  const direct = processSoftClip([input], sampleRate, base).channels[0];
  const oversampled = processSoftClip([input], sampleRate, {
    ...base, oversample: true, oversamplingFactor: 4,
  }).channels[0];

  // Le 3e harmonique de 10 kHz (30 kHz) se replie à 18 kHz sans filtrage.
  const aliasDirect = measureToneAmplitude(direct, 18000, sampleRate, 1920);
  const aliasOversampled = measureToneAmplitude(oversampled, 18000, sampleRate, 1920);
  assert.ok(
    aliasOversampled < aliasDirect * 0.02,
    `Réduction d'aliasing insuffisante : direct=${aliasDirect}, 4x=${aliasOversampled}`
  );
});

test('Z-Clipper : le chemin sans suréchantillonnage conserve une latence nulle', () => {
  const input = makeSignal(1024);
  const settings: SoftClipSettings = {
    mode: 'hard', driveDb: 6, thresholdDb: -3, outputGainDb: 0,
    curve: 'soft', oversample: false, oversamplingFactor: 1, mix: 100,
  };
  assert.equal(getSoftClipLatencySamples(settings), 0);
  assert.equal(processSoftClip([input], 48000, settings).channels[0].length, input.length);
});
for (const factor of [2, 4] as const) {
  test(`Z-Clipper : latence neutre 2x et 4x - ${factor}x`, () => {
    const settings: SoftClipSettings = {
      mode: 'soft',
      driveDb: 0,
      thresholdDb: 0,
      outputGainDb: 0,
      curve: 'soft',
      oversample: true,
      oversamplingFactor: factor,
      mix: 100,
    };

    const impulse = new Float32Array(256);
    impulse[0] = 0.5;

    const offline = processSoftClip([impulse], 48000, settings).channels;
    const worklet = instantiateWorklet(48000);
    const realtime = renderWorklet(worklet, [impulse], settings);

    assert.equal(getSoftClipLatencySamples(settings), 12);
    assert.equal(offline[0].length, impulse.length);

    // Le Worklet temps réel conserve exactement sa latence causale de 12 échantillons.
    for (let i = 0; i < 12; i++) {
      assert.ok(Math.abs(realtime[0][i]) < 1e-7,
        `Worklet : signal premature a l'echantillon ${i}`);
    }
    assert.ok(Math.abs(realtime[0][12] - 0.5) < 1e-6,
      `Worklet : impulsion attendue a 12, valeur ${realtime[0][12]}`);

    // Le DSP hors ligne neutre est strictement aligné à 0 sans altération de longueur.
    assert.equal(offline[0][0], 0.5, `DSP hors ligne : impulsion attendue à 0, valeur ${offline[0][0]}`);
    for (let i = 1; i < impulse.length; i++) {
      assert.equal(offline[0][i], 0, `DSP hors ligne : signal parasite à l'échantillon ${i}`);
    }

    for (let i = 12; i < impulse.length; i++) {
      assert.ok(Math.abs(realtime[0][i] - offline[0][i - 12]) < 1e-6,
        `Ecart Worklet(+12)/DSP(0) a l'echantillon ${i}`);
    }
  });
}

test('Z-Clipper : chemin neutre sans latence en 1x', () => {
  const input = new Float32Array(64);
  input[0] = 0.5;

  const settings: SoftClipSettings = {
    mode: 'soft',
    driveDb: 0,
    thresholdDb: 0,
    outputGainDb: 0,
    curve: 'soft',
    oversample: false,
    oversamplingFactor: 1,
    mix: 100,
  };

  const output = processSoftClip([input], 48000, settings).channels[0];

  assert.equal(getSoftClipLatencySamples(settings), 0);
  assert.ok(Math.abs(output[0] - 0.5) < 1e-7);
});

test('Z-Clipper : buffer court (< 12 éch.), Mix 0 % (Hard/Soft, 1x/2x/4x) et export désactivé strictement intacts', async () => {
  const shortBuf = new Float32Array([0.1, -0.35, 0.72, -0.8, 0.4]);

  // Buffer plus court que la latence FIR (n = 5 < 12) : longueur exacte et sortie finie
  for (const factor of [1, 2, 4] as const) {
    const shortRes = processSoftClip([shortBuf], 48000, {
      mode: 'soft',
      driveDb: 12,
      thresholdDb: -3,
      outputGainDb: 0,
      curve: 'warm',
      oversample: factor > 1,
      oversamplingFactor: factor,
      mix: 100,
    });
    assert.equal(shortRes.channels[0].length, shortBuf.length);
    for (let i = 0; i < shortBuf.length; i++) {
      assert.ok(Number.isFinite(shortRes.channels[0][i]));
    }
  }

  // Mix 0 % strictement bit-identique (Hard et Soft, 1x/2x/4x, sans changement de longueur)
  for (const mode of ['soft', 'hard'] as const) {
    for (const factor of [1, 2, 4] as const) {
      const res = processSoftClip([shortBuf], 48000, {
        mode,
        driveDb: 18,
        thresholdDb: -9,
        outputGainDb: 6,
        curve: 'tight',
        oversample: factor > 1,
        oversamplingFactor: factor,
        mix: 0,
      });
      assert.equal(res.channels[0].length, shortBuf.length);
      assert.equal(res.maxGrDb, 0);
      for (let i = 0; i < shortBuf.length; i++) {
        assert.equal(res.channels[0][i], shortBuf[i], `Mix 0 % modifié (${mode}, ${factor}x, i=${i})`);
      }
    }
  }

  // Slot désactivé à l'export : bit-identique et longueur exacte
  const { exportMasteringPipeline, MASTERING_EXPORT_SCHEMA_VERSION } = await import('./masteringExportPipeline');
  const exported = await exportMasteringPipeline([shortBuf], 48000, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    slots: [
      {
        uid: 'sc-off',
        effect: 'softclip',
        enabled: false,
        mix: 100,
        params: { mode: 'hard', driveDb: 24, thresholdDb: -12, oversample: true, oversamplingFactor: 4, mix: 100 },
      },
    ],
    bitDepth: 32,
    dither: false,
  });
  assert.equal(exported.channels[0].length, shortBuf.length);
  for (let i = 0; i < shortBuf.length; i++) {
    assert.equal(exported.channels[0][i], shortBuf[i]);
  }
});
