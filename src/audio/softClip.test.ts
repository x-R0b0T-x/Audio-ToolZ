import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {
  DEFAULT_SOFTCLIP_SETTINGS,
  getSoftClipLatencySamples,
  isSoftClipNeutral,
  processSoftClip,
  sanitizeSoftClipSettings,
  softClipSample,
  softClipTransferDb,
  softClipTransferLinear,
  type SoftClipCurve,
  type SoftClipSettings,
} from './softClipDsp';
import { SOFTCLIP_WORKLET_CODE, SOFTCLIP_WORKLET_NAME, type SoftClipWorkletPacket } from './softClipWorklet';
import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
  type SerializedMasteringExportConfig,
} from './masteringExportPipeline';

function makeSine(length: number, freqHz: number, sampleRate: number, amp = 0.85): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    buf[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return buf;
}

function instantiateSoftClipWorklet(sampleRate: number) {
  let RegisteredCtor: any = null;
  const posted: SoftClipWorkletPacket[] = [];

  class MockAudioWorkletProcessor {
    port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (msg: SoftClipWorkletPacket) => {
        posted.push(msg);
      },
    };
  }

  const sandbox = {
    AudioWorkletProcessor: MockAudioWorkletProcessor,
    sampleRate,
    registerProcessor: (name: string, ctor: unknown) => {
      assert.equal(name, SOFTCLIP_WORKLET_NAME);
      RegisteredCtor = ctor;
    },
    Float32Array,
    Math,
    Number,
  };

  vm.runInNewContext(SOFTCLIP_WORKLET_CODE, sandbox);
  assert.ok(RegisteredCtor, 'ZonyxSoftClipProcessor doit être enregistré');
  const instance = new RegisteredCtor();
  return { instance, posted };
}

test('Z-SoftClip : continuité, symétrie impaire et bornage strict pour les 3 courbes', () => {
  const curves: SoftClipCurve[] = ['soft', 'warm', 'hard'];
  for (const curve of curves) {
    const thresh = 0.7;
    // Symétrie impaire : f(-x) = -f(x)
    for (const x of [0.05, 0.25, 0.5, 0.9, 2.0, 8.0]) {
      const pos = softClipSample(x, curve, thresh);
      const neg = softClipSample(-x, curve, thresh);
      assert.ok(Math.abs(pos + neg) < 1e-12, `Symétrie impaire échouée pour ${curve} à x=${x}`);
      assert.ok(Math.abs(pos) <= thresh + 1e-9, `Bornage dépassé pour ${curve} à x=${x}: ${pos} > ${thresh}`);
      assert.ok(Number.isFinite(pos));
    }
    // Gain unitaire à faible niveau (x -> 0)
    const tiny = 1e-4;
    const slope = softClipSample(tiny, curve, thresh) / tiny;
    assert.ok(Math.abs(slope - 1) < 1e-4, `Gain unitaire à 0 échoué pour ${curve}: ${slope}`);
  }
});

test('Z-SoftClip : courbe de transfert dB cohérente et neutralité au mix=0', () => {
  assert.equal(isSoftClipNeutral(DEFAULT_SOFTCLIP_SETTINGS), true);
  assert.equal(getSoftClipLatencySamples({ oversample: true }), 12);
  assert.equal(getSoftClipLatencySamples({ oversample: false }), 0);

  const s: SoftClipSettings = {
    driveDb: 12,
    thresholdDb: -6,
    outputGainDb: 0,
    curve: 'hard',
    oversample: true,
    mix: 100,
  };
  const outAt0 = softClipTransferDb(0, s);
  assert.ok(outAt0 <= -5.99, `Plafond -6 dB attendu, obtenu ${outAt0}`);

  const dryOnly = processSoftClip([makeSine(1024, 440, 48000, 0.7)], 48000, { ...s, mix: 0 });
  const ref = makeSine(1024, 440, 48000, 0.7);
  for (let i = 0; i < ref.length; i++) {
    assert.equal(dryOnly.channels[0][i], ref[i]);
  }
  assert.equal(dryOnly.maxGrDb, 0);
});

test('Z-SoftClip : sortie finie sous paramètres extrêmes sur 44.1 / 48 / 96 kHz (mono et stéréo)', () => {
  for (const sr of [44100, 48000, 96000]) {
    const chL = makeSine(2048, 1000, sr, 1.0);
    const chR = makeSine(2048, 630, sr, 0.95);
    for (const oversample of [false, true]) {
      for (const curve of ['soft', 'warm', 'hard'] as SoftClipCurve[]) {
        const res = processSoftClip([chL, chR], sr, {
          driveDb: 24,
          thresholdDb: -18,
          outputGainDb: 12,
          curve,
          oversample,
          mix: 100,
        });
        assert.equal(res.channels.length, 2);
        assert.ok(res.maxGrDb > 0);
        for (const ch of res.channels) {
          for (let i = 0; i < ch.length; i++) {
            assert.ok(Number.isFinite(ch[i]), `Échantillon non fini à sr=${sr}, os=${oversample}, curve=${curve}`);
          }
        }
      }
    }
  }
});

test('Z-SoftClip : parité numérique exacte Worklet temps réel vs DSP hors ligne (1x et 2x OS)', () => {
  const sr = 48000;
  const totalFrames = 4096; // > 85 ms pour laisser converger le lissage 8 ms
  const settleFrames = 2048;

  for (const oversample of [false, true]) {
    for (const curve of ['soft', 'warm', 'hard'] as SoftClipCurve[]) {
      const settings: SoftClipSettings = {
        driveDb: 8,
        thresholdDb: -3,
        outputGainDb: -1.5,
        curve,
        oversample,
        mix: 85,
      };
      const inL = makeSine(totalFrames, 440, sr, 0.8);
      const inR = makeSine(totalFrames, 880, sr, 0.65);

      const offline = processSoftClip([inL, inR], sr, settings);
      const { instance, posted } = instantiateSoftClipWorklet(sr);
      instance.port.onmessage?.({ data: { ...settings, bypass: false } });

      const outL = new Float32Array(totalFrames);
      const outR = new Float32Array(totalFrames);
      const block = 128;
      for (let off = 0; off < totalFrames; off += block) {
        const bInL = inL.subarray(off, off + block);
        const bInR = inR.subarray(off, off + block);
        const bOutL = new Float32Array(block);
        const bOutR = new Float32Array(block);
        const keepAlive = instance.process([[bInL, bInR]], [[bOutL, bOutR]]);
        assert.equal(keepAlive, true);
        outL.set(bOutL, off);
        outR.set(bOutR, off);
      }

      const latency = getSoftClipLatencySamples(settings);
      let sumSqErr = 0;
      let maxErr = 0;
      let count = 0;
      for (let i = settleFrames; i < totalFrames; i++) {
        const eL = Math.abs(outL[i] - offline.channels[0][i - latency]);
        const eR = Math.abs(outR[i] - offline.channels[1][i - latency]);
        sumSqErr += eL * eL + eR * eR;
        if (eL > maxErr) maxErr = eL;
        if (eR > maxErr) maxErr = eR;
        count += 2;
      }
      const rmsErr = Math.sqrt(sumSqErr / count);
      assert.ok(rmsErr < 1e-3, `Parité RMS échouée (os=${oversample}, curve=${curve}): ${rmsErr}`);
      assert.ok(maxErr < 5e-3, `Parité maxErr échouée (os=${oversample}, curve=${curve}): ${maxErr}`);
      assert.ok(posted.length >= 1, 'La télémétrie Worklet ~20 Hz doit être émise');
      assert.ok(posted.some((p) => p.clipGrDb > 0), 'clipGrDb réel doit être > 0 sous saturation');
    }
  }
});

test('Z-SoftClip : intégration dans exportMasteringPipeline avec Wet/Dry de slot', async () => {
  const sr = 48000;
  const sig = [makeSine(2048, 330, sr, 0.75), makeSine(2048, 660, sr, 0.75)];
  const config: SerializedMasteringExportConfig = {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 24,
    dither: false,
    format: 'wav',
    slots: [
      {
        uid: 'sc-1',
        effect: 'softclip',
        enabled: true,
        mix: 100,
        params: { driveDb: 10, thresholdDb: -4, outputGainDb: 0, curve: 'warm', oversample: true, mix: 100 },
      },
    ],
  };

  const result = await exportMasteringPipeline(sig, sr, config);
  assert.equal(result.channels.length, 2);
  assert.equal(result.channels[0].length, 2048);
  assert.ok(result.wavBytes && result.wavBytes.byteLength > 44);
  // Vérifie que la saturation a bien plafonné les crêtes sous -3.5 dBFS
  let peak = 0;
  for (let i = 0; i < result.channels[0].length; i++) {
    const a = Math.abs(result.channels[0][i]);
    if (a > peak) peak = a;
  }
  assert.ok(peak <= Math.pow(10, -3.5 / 20), `Crête attendue <= -3.5 dBFS, obtenue ${peak}`);
  assert.equal(sanitizeSoftClipSettings({ curve: 'invalid' as any }).curve, 'soft');
  assert.ok(Number.isFinite(softClipTransferLinear(0.5, DEFAULT_SOFTCLIP_SETTINGS)));
});
