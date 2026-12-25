import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {
  applyDelayToDocumentRange,
  DEFAULT_DELAY_SETTINGS,
  processDelay,
  resolveDelayTimesMs,
  sanitizeDelaySettings,
  type DelaySettings,
} from './delayDsp';
import { DELAY_DIVISIONS } from './musicalDelay';
import { hydrateRackParams } from './rackManagedBinding';
import { DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, type DelayWorkletPacket } from './delayWorklet';
import { renderReverb, REVERB_SPACES, reverbSettings } from './reverb.mjs';
import { REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, type ReverbWorkletPacket } from './reverbWorklet';
import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
  type SerializedMasteringExportConfig,
} from './masteringExportPipeline';
import { isRealtimeMasteringEffect, REALTIME_MASTERING_ADAPTERS } from './masteringRackController';

function instantiateWorklet<T>(code: string, expectedName: string, sampleRate: number) {
  let RegisteredCtor: any = null;
  const posted: T[] = [];

  class MockAudioWorkletProcessor {
    port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (msg: T) => {
        posted.push(msg);
      },
    };
  }

  const sandbox = {
    AudioWorkletProcessor: MockAudioWorkletProcessor,
    sampleRate,
    registerProcessor: (name: string, ctor: unknown) => {
      assert.equal(name, expectedName);
      RegisteredCtor = ctor;
    },
    Float32Array,
    Float64Array,
    Int32Array,
    Math,
    Number,
    Array,
    Object,
  };

  vm.runInNewContext(code, sandbox);
  assert.ok(RegisteredCtor, `Worklet ${expectedName} doit être enregistré`);
  return { instance: new RegisteredCtor(), posted };
}

test('Z-Delay : stabilité stricte à 95 % de feedback, protection anti-emballement et aucun écrêtage dur', () => {
  const sr = 48000;
  const n = 96000; // 2 secondes
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  for (let i = 0; i < 8000; i++) {
    inL[i] = 0.9 * Math.sin((2 * Math.PI * 440 * i) / sr);
    inR[i] = 0.9 * Math.sin((2 * Math.PI * 554 * i) / sr);
  }

  const res = processDelay([inL, inR], sr, {
    mode: 'ping-pong',
    syncBpm: false,
    timeMsL: 85,
    timeMsR: 110,
    linkLR: false,
    feedback: 95,
    lowCutHz: 150,
    highCutHz: 7000,
    tapeDrive: 35,
    ducking: 0,
    width: 140,
    pan: -30,
    wet: 85,
  });

  let peak = 0;
  for (const ch of res.channels) {
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      assert.ok(Number.isFinite(v), 'Échantillon non fini sous feedback 95 %');
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
  }
  assert.ok(peak <= 1.0 + 1e-6, `Emballement détecté sous feedback 95 % : peak=${peak}`);
  assert.ok(res.maxWetPeak > 0.05, 'Les répétitions doivent être audibles');
});

test('Z-Delay : parité numérique Worklet temps réel vs DSP hors ligne + changement de temps sans clic + Ducking', () => {
  for (const sr of [44100, 48000, 96000]) {
    const n = 5120; // > sampleRate/20 même à 96 kHz pour vérifier aussi la télémétrie 20 Hz
    const inL = new Float32Array(n);
    const inR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const env = i < 600 ? 1 : 0.1;
      inL[i] = 0.65 * env * Math.sin((2 * Math.PI * 330 * i) / sr);
      inR[i] = 0.55 * env * Math.sin((2 * Math.PI * 495 * i) / sr);
    }

    const settings: DelaySettings = sanitizeDelaySettings({
      mode: 'stereo',
      syncBpm: false,
      timeMsL: 22,
      timeMsR: 31,
      linkLR: false,
      feedback: 55,
      lowCutHz: 180,
      highCutHz: 6000,
      tapeDrive: 30,
      ducking: 45,
      width: 130,
      pan: 0,
      wet: 65,
    });

    const offline = processDelay([inL, inR], sr, settings, { includeTail: false });
    const { instance, posted } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...settings, bypass: false, immediate: true } });

    const outL = new Float32Array(n);
    const outR = new Float32Array(n);
    for (let off = 0; off < n; off += 128) {
      const bL = new Float32Array(128);
      const bR = new Float32Array(128);
      instance.process([[inL.subarray(off, off + 128), inR.subarray(off, off + 128)]], [[bL, bR]]);
      outL.set(bL, off);
      outR.set(bR, off);
    }

    let sumSq = 0;
    let maxErr = 0;
    for (let i = 0; i < n; i++) {
      const eL = Math.abs(outL[i] - offline.channels[0][i]);
      const eR = Math.abs(outR[i] - offline.channels[1][i]);
      sumSq += eL * eL + eR * eR;
      if (eL > maxErr) maxErr = eL;
      if (eR > maxErr) maxErr = eR;
    }
    const rmsErr = Math.sqrt(sumSq / (2 * n));
    assert.ok(rmsErr < 1e-4, `Parité Z-Delay RMS échouée @ ${sr} Hz : ${rmsErr}`);
    assert.ok(maxErr < 1e-3, `Parité Z-Delay maxErr échouée @ ${sr} Hz : ${maxErr}`);
    assert.ok(posted.length >= 1);
  }

  // Test changement brutal de temps de délai en lecture : crossfade dual-tap sans clic
  const sr = 48000;
  const { instance } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr);
  instance.port.onmessage?.({
    data: { ...DEFAULT_DELAY_SETTINGS, mode: 'stereo', syncBpm: false, timeMsL: 40, timeMsR: 40, wet: 70, feedback: 60, immediate: true },
  });
  let maxDelta = 0;
  let prev = 0;
  for (let blk = 0; blk < 40; blk++) {
    if (blk === 20) {
      instance.port.onmessage?.({ data: { timeMsL: 280, timeMsR: 350, linkLR: false } });
    }
    const src = new Float32Array(128);
    for (let i = 0; i < 128; i++) src[i] = 0.5 * Math.sin((2 * Math.PI * 220 * (blk * 128 + i)) / sr);
    const oL = new Float32Array(128);
    const oR = new Float32Array(128);
    instance.process([[src, src]], [[oL, oR]]);
    for (let i = 0; i < 128; i++) {
      if (blk >= 18) {
        const d = Math.abs(oL[i] - prev);
        if (d > maxDelta) maxDelta = d;
      }
      prev = oL[i];
    }
  }
  assert.ok(maxDelta < 0.35, `Discontinuité excessive au changement de temps : ${maxDelta}`);

  // Vérification du Ducking : avec ducking=90, le Wet est inférieur à ducking=0 pendant le signal Dry fort
  const dryLoud = [new Float32Array(4096).map((_, i) => 0.8 * Math.sin((2 * Math.PI * 440 * i) / sr))];
  const noDuck = processDelay(dryLoud, sr, { mode: 'mono', syncBpm: false, timeMsL: 15, feedback: 40, wet: 80, ducking: 0 }, { wetOnly: true });
  const withDuck = processDelay(dryLoud, sr, { mode: 'mono', syncBpm: false, timeMsL: 15, feedback: 40, wet: 80, ducking: 90 }, { wetOnly: true });
  assert.ok(withDuck.maxWetPeak < noDuck.maxWetPeak * 0.5, 'Le Ducking doit nettement atténuer le Wet pendant un Dry fort');
  assert.ok(resolveDelayTimesMs({ ...DEFAULT_DELAY_SETTINGS, syncBpm: true, bpm: 120, divisionL: 10 }).msL > 0);
});

test('Z-Reverb : 4 espaces distincts (Room/Hall/Plate/Chamber), Freeze sans dérive DC et transitions sans clic', () => {
  const sr = 48000;
  const imp = new Float32Array(4096);
  imp[0] = 0.9;
  const sig = [imp, new Float32Array(imp)];

  // 1. Les 4 espaces produisent des queues valides et distinctes
  const energies: number[] = [];
  for (const space of REVERB_SPACES) {
    const r = renderReverb(sig, sr, { space, size: 60, decay: 1.8, reflections: 30, reverb: 40 }, { maxTailSamples: 4096 });
    let e = 0;
    for (let i = 0; i < r.wet[0].length; i++) {
      assert.ok(Number.isFinite(r.wet[0][i]));
      e += r.wet[0][i] * r.wet[0][i];
    }
    assert.ok(e > 1e-4, `L'espace ${space} doit produire une queue audible`);
    energies.push(e);
  }
  // Room et Plate ont des signatures énergétiques différentes
  assert.notEqual(energies[0].toFixed(4), energies[2].toFixed(4));

  // 2. Freeze longue durée dans le Worklet : pas de coupure brutale ni de dérive DC
  const { instance, posted } = instantiateWorklet<ReverbWorkletPacket>(REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, sr);
  instance.port.onmessage?.({
    data: { ...reverbSettings({ space: 'hall', size: 70, decay: 3.0, reflections: 20, reverb: 45, freeze: false }), immediate: true },
  });

  // Alimente pendant 0.25 s, puis active Freeze pendant 2.0 s sur entrée silencieuse
  const silent = new Float32Array(128);
  let sumFreeze = 0;
  let countFreeze = 0;
  let maxFreezeAbs = 0;
  let energyEnd = 0;

  for (let blk = 0; blk < 840; blk++) {
    if (blk === 94) {
      instance.port.onmessage?.({ data: { freeze: true } });
    }
    if (blk === 350) {
      // Transition de taille et d'espace en direct
      instance.port.onmessage?.({ data: { size: 85, space: 'chamber' } });
    }
    const inBuf = new Float32Array(128);
    if (blk < 94) {
      for (let i = 0; i < 128; i++) inBuf[i] = 0.6 * Math.sin((2 * Math.PI * 330 * (blk * 128 + i)) / sr);
    }
    const oL = new Float32Array(128);
    const oR = new Float32Array(128);
    instance.process([[blk < 94 ? inBuf : silent, blk < 94 ? inBuf : silent]], [[oL, oR]]);
    if (blk >= 120) {
      for (let i = 0; i < 128; i++) {
        assert.ok(Number.isFinite(oL[i]), 'Échantillon non fini en mode Freeze');
        sumFreeze += oL[i];
        countFreeze++;
        const a = Math.abs(oL[i]);
        if (a > maxFreezeAbs) maxFreezeAbs = a;
        if (blk >= 780) energyEnd += oL[i] * oL[i];
      }
    }
  }

  const dcMean = Math.abs(sumFreeze / Math.max(1, countFreeze));
  assert.ok(dcMean < 5e-3, `Dérive DC excessive en Freeze : ${dcMean}`);
  assert.ok(maxFreezeAbs < 1.5, `Emballement en Freeze : max=${maxFreezeAbs}`);
  assert.ok(energyEnd > 1e-4, 'La queue Freeze doit rester soutenue sans coupure brutale');
  assert.ok(posted.length >= 1, 'La télémétrie ReverbWorklet doit être émise');
});

test('Z-Reverb : parité temps réel Worklet vs reverb.mjs + Ducking + intégration exportMasteringPipeline (echo & reverb)', async () => {
  for (const sr of [44100, 48000, 96000]) {
    const n = 2048;
    const inL = new Float32Array(n);
    const inR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      inL[i] = 0.5 * Math.sin((2 * Math.PI * 260 * i) / sr);
      inR[i] = 0.45 * Math.sin((2 * Math.PI * 390 * i) / sr);
    }
    const s = reverbSettings({
      space: 'plate',
      size: 55,
      decay: 1.6,
      preDelay: 0,
      diffusion: 75,
      damping: 7000,
      lowCut: 140,
      modulation: 0,
      rate: 0.5,
      width: 110,
      direct: 100,
      reflections: 20,
      reverb: 35,
      ducking: 35,
      freeze: false,
    });

    const offline = renderReverb([inL, inR], sr, s, { maxTailSamples: 0 });
    const { instance } = instantiateWorklet<ReverbWorkletPacket>(REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...s, bypass: false, immediate: true } });

    const outL = new Float32Array(n);
    const outR = new Float32Array(n);
    for (let off = 0; off < n; off += 128) {
      const bL = new Float32Array(128);
      const bR = new Float32Array(128);
      instance.process([[inL.subarray(off, off + 128), inR.subarray(off, off + 128)]], [[bL, bR]]);
      outL.set(bL, off);
      outR.set(bR, off);
    }

    let sumSq = 0;
    for (let i = 0; i < n; i++) {
      const eL = outL[i] - offline.channels[0][i];
      const eR = outR[i] - offline.channels[1][i];
      sumSq += eL * eL + eR * eR;
    }
    const rmsErr = Math.sqrt(sumSq / (2 * n));
    assert.ok(rmsErr < 1e-3, `Parité Z-Reverb RMS échouée @ ${sr} Hz : ${rmsErr}`);
  }

  // Vérification registre temps réel + export combiné echo + reverb
  assert.equal(isRealtimeMasteringEffect('echo'), true);
  assert.equal(isRealtimeMasteringEffect('reverb'), true);
  assert.equal(REALTIME_MASTERING_ADAPTERS.echo.getLatencySamples(48000, {}), 0);
  assert.equal(REALTIME_MASTERING_ADAPTERS.reverb.getLatencySamples(48000, {}), 0);

  const sr = 48000;
  const sig = [
    new Float32Array(2048).map((_, i) => 0.6 * Math.sin((2 * Math.PI * 300 * i) / sr)),
    new Float32Array(2048).map((_, i) => 0.6 * Math.sin((2 * Math.PI * 450 * i) / sr)),
  ];
  const config: SerializedMasteringExportConfig = {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 24,
    dither: false,
    format: 'wav',
    slots: [
      {
        uid: 'dly-1',
        effect: 'echo',
        enabled: true,
        mix: 100,
        params: { ...DEFAULT_DELAY_SETTINGS, mode: 'stereo', syncBpm: false, timeMsL: 20, feedback: 40, wet: 50 },
      },
      {
        uid: 'rev-1',
        effect: 'reverb',
        enabled: true,
        mix: 100,
        params: reverbSettings({ space: 'room', reflections: 25, reverb: 30, ducking: 20 }),
      },
    ],
  };

  const exp = await exportMasteringPipeline(sig, sr, config);
  assert.equal(exp.cancelled, false);
  assert.equal(exp.channels[0].length, 2048);
  assert.ok(exp.wavBytes && exp.wavBytes.byteLength > 44);

  // Vérification de l'intégration UI (createVisualLoop + rackManaged) dans DelayModal et ReverbModal
  const delayUi = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DelayModal.tsx'), 'utf8');
  const reverbUi = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ReverbModal.tsx'), 'utf8');
  assert.ok(delayUi.includes('createVisualLoop(') && delayUi.includes('syncRackManagedSlot('));
  assert.ok(reverbUi.includes('createVisualLoop(') && reverbUi.includes('syncRackManagedSlot('));
});

test('P3A — Z-Delay globalMix (0/50/100 %), zéro double Wet/Dry, transparence crêtes > 0.96 et indépendance du feedback', async () => {
  const sr = 48000;
  const n = 4096;
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    inL[i] = (i < 512 ? 0.99 : 0.4) * Math.sin((2 * Math.PI * 330 * i) / sr);
    inR[i] = (i < 512 ? 0.99 : 0.35) * Math.cos((2 * Math.PI * 440 * i) / sr);
  }
  const baseParams = sanitizeDelaySettings({
    mode: 'stereo',
    syncBpm: false,
    timeMsL: 25,
    timeMsR: 35,
    linkLR: false,
    feedback: 80,
    lowCutHz: 120,
    highCutHz: 8000,
    tapeDrive: 30,
    ducking: 35,
    width: 125,
    pan: 0,
    wet: 75,
  });

  // 1. Mix 0 % / 50 % / 100 % : Export vs DSP autonome et Worklet
  assert.equal(REALTIME_MASTERING_ADAPTERS.echo.usesInternalGlobalMix, true);
  for (const mix of [0, 50, 100] as const) {
    const dsp = processDelay([inL, inR], sr, { ...baseParams, globalMix: mix }, { includeTail: false }).channels;
    const exp = await exportMasteringPipeline([inL, inR], sr, {
      version: MASTERING_EXPORT_SCHEMA_VERSION,
      pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
      post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
      bitDepth: 32,
      dither: false,
      slots: [{ uid: 'dly-p3a', effect: 'echo', enabled: true, mix, params: baseParams as unknown as Record<string, unknown> }],
    });
    const { instance } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...baseParams, globalMix: mix, bypass: false, immediate: true } });
    const rtL = new Float32Array(n);
    const rtR = new Float32Array(n);
    for (let off = 0; off < n; off += 128) {
      const bL = new Float32Array(128);
      const bR = new Float32Array(128);
      instance.process([[inL.subarray(off, off + 128), inR.subarray(off, off + 128)]], [[bL, bR]]);
      rtL.set(bL, off);
      rtR.set(bR, off);
    }

    let maxDspExp = 0;
    let maxRtExp = 0;
    for (let i = 0; i < n; i++) {
      maxDspExp = Math.max(maxDspExp, Math.abs(exp.channels[0][i] - dsp[0][i]), Math.abs(exp.channels[1][i] - dsp[1][i]));
      maxRtExp = Math.max(maxRtExp, Math.abs(rtL[i] - exp.channels[0][i]), Math.abs(rtR[i] - exp.channels[1][i]));
    }
    if (mix === 0) {
      // Transparence stricte bit-exacte à 0 % même sur crêtes > 0.96
      for (let i = 0; i < n; i++) {
        assert.equal(dsp[0][i], inL[i], `Delay DSP Mix 0% non bit-exact à i=${i}`);
        assert.equal(exp.channels[0][i], inL[i], `Delay Export Mix 0% non bit-exact à i=${i}`);
        assert.equal(rtL[i], inL[i], `Delay Worklet Mix 0% non bit-exact à i=${i}`);
      }
    } else if (mix === 100) {
      // Comportement autonome strictement identique à 100 %
      const autoRef = processDelay([inL, inR], sr, baseParams, { includeTail: false }).channels;
      for (let i = 0; i < n; i++) {
        assert.equal(exp.channels[0][i], autoRef[0][i]);
        assert.equal(exp.channels[1][i], autoRef[1][i]);
      }
    }
    assert.ok(maxDspExp < 1e-6, `Delay Export/DSP mismatch à ${mix}%: ${maxDspExp}`);
    assert.ok(maxRtExp < 1e-3, `Delay Worklet/Export mismatch à ${mix}%: ${maxRtExp}`);
    console.log(`  [P3A Delay Mix ${mix}%] maxDspExp=${maxDspExp.toExponential(2)} maxRtExp=${maxRtExp.toExponential(2)}`);
  }

  // 2. Indépendance du feedback et des buffers internes lors d'une séquence 100% -> 0% -> 100%
  const runSeq = (dropMixToZero: boolean) => {
    const { instance } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...baseParams, timeMsL: 25, timeMsR: 25, linkLR: true, feedback: 78, wet: 80, globalMix: 100, immediate: true } });
    const totalBlocks = 120; // 320 ms
    const outTail = new Float32Array(totalBlocks * 128);
    let maxZeroErr = 0;
    for (let blk = 0; blk < totalBlocks; blk++) {
      if (dropMixToZero && blk === 30) {
        instance.port.onmessage?.({ data: { globalMix: 0, immediate: true } });
      }
      if (dropMixToZero && blk === 60) {
        instance.port.onmessage?.({ data: { globalMix: 100, immediate: true } });
      }
      const bInL = new Float32Array(128);
      const bInR = new Float32Array(128);
      if (blk < 10) {
        for (let i = 0; i < 128; i++) {
          bInL[i] = 0.7 * Math.sin((2 * Math.PI * 520 * (blk * 128 + i)) / sr);
          bInR[i] = bInL[i];
        }
      }
      const oL = new Float32Array(128);
      const oR = new Float32Array(128);
      instance.process([[bInL, bInR]], [[oL, oR]]);
      if (dropMixToZero && blk >= 30 && blk < 60) {
        for (let i = 0; i < 128; i++) maxZeroErr = Math.max(maxZeroErr, Math.abs(oL[i] - bInL[i]));
      }
      outTail.set(oL, blk * 128);
    }
    return { outTail, maxZeroErr };
  };
  const refAlways100 = runSeq(false);
  const toggled = runSeq(true);
  assert.equal(toggled.maxZeroErr, 0, 'Delay Mix 0% en milieu de lecture doit être bit-exact');
  let tailEnergyRef = 0;
  let maxTailDiff = 0;
  for (let i = 62 * 128; i < 120 * 128; i++) {
    tailEnergyRef += refAlways100.outTail[i] * refAlways100.outTail[i];
    maxTailDiff = Math.max(maxTailDiff, Math.abs(toggled.outTail[i] - refAlways100.outTail[i]));
  }
  assert.ok(tailEnergyRef > 0.1, 'La queue de feedback doit être fortement active après retour à 100 %');
  assert.equal(maxTailDiff, 0, `Les états internes du Delay ont été altérés par globalMix=0 : diff=${maxTailDiff}`);
});

test('P3A — Z-Reverb globalMix (0/50/100 %), Direct=0 %, Freeze, zéro double Wet/Dry et indépendance des queues', async () => {
  const sr = 48000;
  const n = 2048;
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    inL[i] = 0.55 * Math.sin((2 * Math.PI * 280 * i) / sr);
    inR[i] = 0.5 * Math.cos((2 * Math.PI * 420 * i) / sr);
  }
  const baseParams = reverbSettings({
    space: 'plate',
    size: 60,
    decay: 2.0,
    preDelay: 0,
    diffusion: 70,
    damping: 6500,
    lowCut: 120,
    modulation: 0,
    rate: 0.5,
    width: 110,
    direct: 0, // Cas critique : Direct = 0 %
    reflections: 35,
    reverb: 55,
    ducking: 20,
    freeze: false,
  });

  assert.equal(REALTIME_MASTERING_ADAPTERS.reverb.usesInternalGlobalMix, true);

  // 1. Transparence stricte à globalMix = 0 % même avec direct=0, freeze=true, et reflections=reverb=0
  for (const extra of [
    { direct: 0, freeze: true },
    { direct: 0, reflections: 0, reverb: 0 },
  ]) {
    const p = reverbSettings({ ...baseParams, ...extra, globalMix: 0 });
    const dsp0 = renderReverb([inL, inR], sr, p, { maxTailSamples: 0 }).channels;
    const exp0 = await exportMasteringPipeline([inL, inR], sr, {
      version: MASTERING_EXPORT_SCHEMA_VERSION,
      pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
      post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
      bitDepth: 32,
      dither: false,
      slots: [{ uid: 'rev-0', effect: 'reverb', enabled: true, mix: 0, params: { ...baseParams, ...extra } }],
    });
    const { instance } = instantiateWorklet<ReverbWorkletPacket>(REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...p, bypass: false, immediate: true } });
    const rtL = new Float32Array(n);
    for (let off = 0; off < n; off += 128) {
      const bL = new Float32Array(128);
      const bR = new Float32Array(128);
      instance.process([[inL.subarray(off, off + 128), inR.subarray(off, off + 128)]], [[bL, bR]]);
      rtL.set(bL, off);
    }
    for (let i = 0; i < n; i++) {
      assert.equal(dsp0[0][i], inL[i]);
      assert.equal(exp0.channels[0][i], inL[i]);
      assert.equal(rtL[i], inL[i]);
    }
  }

  // 2. Mix 50 % et 100 % : Export == DSP (globalMix), zéro double mélange, parité Worklet
  for (const mix of [50, 100] as const) {
    const dsp = renderReverb([inL, inR], sr, { ...baseParams, globalMix: mix }, { maxTailSamples: 0 }).channels;
    const exp = await exportMasteringPipeline([inL, inR], sr, {
      version: MASTERING_EXPORT_SCHEMA_VERSION,
      pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
      post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
      bitDepth: 32,
      dither: false,
      slots: [{ uid: 'rev-p3a', effect: 'reverb', enabled: true, mix, params: baseParams }],
    });
    const { instance } = instantiateWorklet<ReverbWorkletPacket>(REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...baseParams, globalMix: mix, bypass: false, immediate: true } });
    const rtL = new Float32Array(n);
    const rtR = new Float32Array(n);
    for (let off = 0; off < n; off += 128) {
      const bL = new Float32Array(128);
      const bR = new Float32Array(128);
      instance.process([[inL.subarray(off, off + 128), inR.subarray(off, off + 128)]], [[bL, bR]]);
      rtL.set(bL, off);
      rtR.set(bR, off);
    }

    let maxDspExp = 0;
    let sumSqRt = 0;
    for (let i = 0; i < n; i++) {
      maxDspExp = Math.max(maxDspExp, Math.abs(exp.channels[0][i] - dsp[0][i]), Math.abs(exp.channels[1][i] - dsp[1][i]));
      const eL = rtL[i] - exp.channels[0][i];
      const eR = rtR[i] - exp.channels[1][i];
      sumSqRt += eL * eL + eR * eR;
    }
    const rmsRtExp = Math.sqrt(sumSqRt / (2 * n));
    if (mix === 100) {
      const autoRef = renderReverb([inL, inR], sr, baseParams, { maxTailSamples: 0 }).channels;
      for (let i = 0; i < n; i++) assert.equal(exp.channels[0][i], autoRef[0][i]);
    }
    assert.ok(maxDspExp < 1e-6, `Reverb Export/DSP mismatch à ${mix}%: ${maxDspExp}`);
    assert.ok(rmsRtExp < 1e-3, `Reverb Worklet/Export RMS mismatch à ${mix}%: ${rmsRtExp}`);
    console.log(`  [P3A Reverb Mix ${mix}%] maxDspExp=${maxDspExp.toExponential(2)} rmsRtExp=${rmsRtExp.toExponential(2)}`);
  }

  // 3. Indépendance des queues et du Freeze lors d'une séquence 100% -> 0% -> 100%
  // Freeze est engagé instantanément à blk=35 pour isoler strictement globalMix sans
  // confondre avec la rampe exponentielle de curFreeze lors d'un message `immediate: true`.
  const runRevSeq = (dropToZero: boolean) => {
    const { instance } = instantiateWorklet<ReverbWorkletPacket>(REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...baseParams, freeze: false, globalMix: 100, immediate: true } });
    const totalBlocks = 140;
    const out = new Float32Array(totalBlocks * 128);
    let maxZeroErr = 0;
    for (let blk = 0; blk < totalBlocks; blk++) {
      if (blk === 35) instance.port.onmessage?.({ data: { freeze: true, immediate: true } });
      if (dropToZero && blk === 60) instance.port.onmessage?.({ data: { globalMix: 0, immediate: true } });
      if (dropToZero && blk === 95) instance.port.onmessage?.({ data: { globalMix: 100, immediate: true } });
      const bIn = new Float32Array(128);
      if (blk < 30) {
        for (let i = 0; i < 128; i++) bIn[i] = 0.6 * Math.sin((2 * Math.PI * 330 * (blk * 128 + i)) / sr);
      }
      const oL = new Float32Array(128);
      const oR = new Float32Array(128);
      instance.process([[bIn, bIn]], [[oL, oR]]);
      if (dropToZero && blk >= 60 && blk < 95) {
        for (let i = 0; i < 128; i++) maxZeroErr = Math.max(maxZeroErr, Math.abs(oL[i] - bIn[i]));
      }
      out.set(oL, blk * 128);
    }
    return { out, maxZeroErr };
  };
  const refRev = runRevSeq(false);
  const togRev = runRevSeq(true);
  assert.equal(togRev.maxZeroErr, 0, 'Reverb Mix 0% en cours de Freeze doit être bit-exact');
  let tailEnergy = 0;
  let maxTailDiff = 0;
  for (let i = 98 * 128; i < 140 * 128; i++) {
    tailEnergy += refRev.out[i] * refRev.out[i];
    maxTailDiff = Math.max(maxTailDiff, Math.abs(togRev.out[i] - refRev.out[i]));
  }
  assert.ok(tailEnergy > 0.05, 'La queue Freeze doit continuer après retour à 100 %');
  assert.equal(maxTailDiff, 0, `Les états internes de Z-Reverb ont été altérés par globalMix=0 : diff=${maxTailDiff}`);
  console.log(`  [P3A Reverb 100->0->100%] maxZeroErr=${togRev.maxZeroErr} tailEnergy=${tailEnergy.toFixed(4)} maxTailDiff=${maxTailDiff.toExponential(2)}`);
});

test('V2.1 — Z-Delay Wow/Flutter parité, Ping-Pong pan=0 alterné, init constructeur et bypass sans clic', () => {
  // 1. Constructeur aligné sur DEFAULT_DELAY_SETTINGS sans immediate:true
  const { instance: wkInit } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, 48000);
  const expectedMs = resolveDelayTimesMs(DEFAULT_DELAY_SETTINGS).msL;
  const wkMs = (wkInit.curDelayL / 48000) * 1000;
  assert.ok(Math.abs(wkMs - expectedMs) < 0.05, `Init délai mismatch: wk=${wkMs}ms expected=${expectedMs}ms`);

  // 2. Ping-Pong pan=0 alterne réellement L/R
  const imp = new Float32Array(24000);
  imp[0] = 0.8;
  const pp = processDelay([imp, imp.slice()], 48000, {
    mode: 'ping-pong', syncBpm: false, timeMsL: 80, timeMsR: 80, linkLR: true,
    feedback: 60, pan: 0, wet: 100, tapeDrive: 0, lowCutHz: 20, highCutHz: 20000,
  });
  let maxLRDiff = 0;
  for (let i = 0; i < imp.length; i++) maxLRDiff = Math.max(maxLRDiff, Math.abs(pp.channels[0][i] - pp.channels[1][i]));
  assert.ok(maxLRDiff > 0.3, `Ping-Pong pan=0 doit alterner G/D (maxLRDiff=${maxLRDiff})`);

  // 3. Wow/Flutter : parité DSP/Worklet (44.1 / 48 / 96 kHz) + stabilité feedback 95 %
  for (const sr of [44100, 48000, 96000]) {
    const n = 4096;
    const inL = new Float32Array(n).map((_, i) => 0.55 * Math.sin((2 * Math.PI * 370 * i) / sr));
    const inR = new Float32Array(n).map((_, i) => 0.55 * Math.cos((2 * Math.PI * 440 * i) / sr));
    const s = sanitizeDelaySettings({
      mode: 'stereo', syncBpm: false, timeMsL: 18, timeMsR: 22, linkLR: false,
      feedback: 80, wow: 65, flutter: 45, tapeDrive: 25, wet: 70, ducking: 0,
    });
    const off = processDelay([inL, inR], sr, s, { includeTail: false }).channels;
    const { instance } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...s, bypass: false, immediate: true } });
    let sumSq = 0;
    for (let o = 0; o < n; o += 128) {
      const bL = new Float32Array(128), bR = new Float32Array(128);
      instance.process([[inL.subarray(o, o + 128), inR.subarray(o, o + 128)]], [[bL, bR]]);
      for (let i = 0; i < 128; i++) {
        assert.ok(Number.isFinite(bL[i]) && Number.isFinite(bR[i]));
        const eL = bL[i] - off[0][o + i], eR = bR[i] - off[1][o + i];
        sumSq += eL * eL + eR * eR;
      }
    }
    const rms = Math.sqrt(sumSq / (2 * n));
    assert.ok(rms < 1e-3, `Parité Wow/Flutter @ ${sr} Hz échouée: rms=${rms}`);
  }

  // 4. Lissage globalMix sans immediate:true + rampe bypass sans clic
  const sr = 48000;
  const { instance: wk } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr);
  wk.port.onmessage?.({
    data: { ...DEFAULT_DELAY_SETTINGS, mode: 'stereo', syncBpm: false, timeMsL: 20, timeMsR: 20, feedback: 75, wet: 85, globalMix: 100, immediate: true },
  });
  let prev = 0, maxBypassStep = 0;
  for (let b = 0; b < 50; b++) {
    if (b === 30) wk.port.onmessage?.({ data: { bypass: true } });
    const src = new Float32Array(128);
    if (b < 20) for (let i = 0; i < 128; i++) src[i] = 0.7 * Math.sin((2 * Math.PI * 440 * (b * 128 + i)) / sr);
    const oL = new Float32Array(128), oR = new Float32Array(128);
    wk.process([[src, src]], [[oL, oR]]);
    if (b >= 30 && b < 36) {
      for (let i = 0; i < 128; i++) {
        maxBypassStep = Math.max(maxBypassStep, Math.abs(oL[i] - prev));
        prev = oL[i];
      }
    } else {
      prev = oL[127];
    }
  }
  assert.ok(maxBypassStep < 0.08, `Clic détecté au bypass Z-Delay : step=${maxBypassStep}`);
});

test('V2.1 — Z-Reverb mode Spring, moteur FDN 8x8 Hadamard (stabilité, parité 44.1/48/88.2/96 kHz, bypass sans clic)', () => {
  const imp = new Float32Array(4096);
  imp[0] = 0.85;
  const springRes = renderReverb([imp, imp.slice()], 48000, { space: 'spring', engine: 'schroeder', size: 50, decay: 1.8, reflections: 30, reverb: 40 }, { maxTailSamples: 4096 });
  const hallRes = renderReverb([imp, imp.slice()], 48000, { space: 'hall', engine: 'schroeder', size: 50, decay: 1.8, reflections: 30, reverb: 40 }, { maxTailSamples: 4096 });
  const fdnRes = renderReverb([imp, imp.slice()], 48000, { space: 'hall', engine: 'fdn', size: 65, decay: 2.5, reflections: 25, reverb: 45 }, { maxTailSamples: 4096 });
  let eSpring = 0, eHall = 0, eFdn = 0;
  for (let i = 0; i < 4096; i++) {
    assert.ok(Number.isFinite(springRes.wet[0][i]) && Number.isFinite(fdnRes.wet[0][i]));
    eSpring += springRes.wet[0][i] ** 2;
    eHall += hallRes.wet[0][i] ** 2;
    eFdn += fdnRes.wet[0][i] ** 2;
  }
  assert.ok(eSpring > 1e-4 && eFdn > 1e-4);
  assert.notEqual(eSpring.toFixed(4), eHall.toFixed(4), 'Spring doit avoir une signature distincte de Hall');

  // Parité FDN 8x8 DSP vs Worklet sur 4 fréquences (avec preDelay & modulation actifs)
  for (const sr of [44100, 48000, 88200, 96000]) {
    const n = 4096;
    const inL = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 260 * i) / sr));
    const inR = new Float32Array(n).map((_, i) => 0.45 * Math.cos((2 * Math.PI * 390 * i) / sr));
    const s = reverbSettings({
      space: 'spring', engine: 'fdn', size: 58, decay: 2.2, preDelay: 12,
      diffusion: 80, damping: 5500, lowCut: 160, modulation: 30, rate: 0.9,
      width: 120, direct: 100, reflections: 25, reverb: 40, ducking: 20,
    });
    const off = renderReverb([inL, inR], sr, s, { maxTailSamples: 0 }).channels;
    const { instance } = instantiateWorklet<ReverbWorkletPacket>(REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, sr);
    instance.port.onmessage?.({ data: { ...s, bypass: false, immediate: true } });
    let sumSq = 0;
    for (let o = 0; o < n; o += 128) {
      const bL = new Float32Array(128), bR = new Float32Array(128);
      instance.process([[inL.subarray(o, o + 128), inR.subarray(o, o + 128)]], [[bL, bR]]);
      for (let i = 0; i < 128; i++) {
        assert.ok(Number.isFinite(bL[i]) && Number.isFinite(bR[i]));
        const eL = bL[i] - off[0][o + i], eR = bR[i] - off[1][o + i];
        sumSq += eL * eL + eR * eR;
      }
    }
    const rms = Math.sqrt(sumSq / (2 * n));
    assert.ok(rms < 1e-4, `Parité FDN 8x8 @ ${sr} Hz échouée: rms=${rms}`);
  }

  // Bypass sans clic Z-Reverb FDN
  const { instance: wk } = instantiateWorklet<ReverbWorkletPacket>(REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, 48000);
  wk.port.onmessage?.({ data: { ...reverbSettings({ space: 'hall', engine: 'fdn', size: 65, decay: 3.0, preDelay: 0, direct: 0, reflections: 40, reverb: 60 }), immediate: true } });
  let prev = 0, maxBypassStep = 0;
  for (let b = 0; b < 50; b++) {
    if (b === 30) wk.port.onmessage?.({ data: { bypass: true } });
    const src = new Float32Array(128);
    if (b < 20) for (let i = 0; i < 128; i++) src[i] = 0.7 * Math.sin((2 * Math.PI * 330 * (b * 128 + i)) / 48000);
    const oL = new Float32Array(128), oR = new Float32Array(128);
    wk.process([[src, src]], [[oL, oR]]);
    if (b >= 30 && b < 36) {
      for (let i = 0; i < 128; i++) {
        maxBypassStep = Math.max(maxBypassStep, Math.abs(oL[i] - prev));
        prev = oL[i];
      }
    } else {
      prev = oL[127];
    }
  }
  assert.ok(maxBypassStep < 0.08, `Clic détecté au bypass Z-Reverb FDN : step=${maxBypassStep}`);
});

test('P4 — Initialisation rack Z-Delay sans retouche + parité délai affiché / entendu (divisionL 10 vs 11)', () => {
  const sr = 48000;
  // Vérification explicite des indices hérités (sans changement silencieux des anciens projets)
  assert.equal(DELAY_DIVISIONS[10].label, '1/4 droite');
  assert.equal(DELAY_DIVISIONS[11].label, '1/2 triolet');
  assert.equal(DEFAULT_DELAY_SETTINGS.divisionL, 11);

  const ms10 = resolveDelayTimesMs({ ...DEFAULT_DELAY_SETTINGS, syncBpm: true, bpm: 120, divisionL: 10 }).msL;
  const ms11 = resolveDelayTimesMs({ ...DEFAULT_DELAY_SETTINGS, syncBpm: true, bpm: 120, divisionL: 11 }).msL;
  assert.ok(Math.abs(ms10 - 500) < 1e-6, `1/4 droite @ 120 BPM attendu 500 ms, obtenu ${ms10}`);
  assert.ok(Math.abs(ms11 - 666.6666667) < 1e-3, `1/2 triolet @ 120 BPM attendu 666.67 ms, obtenu ${ms11}`);

  // Vérifie que addSlot envoie bien immediate: true pour echo & reverb
  const rackSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/audio/masteringRackController.ts'), 'utf8');
  assert.ok(rackSrc.includes("input.effect === 'echo' || input.effect === 'reverb'"), 'addSlot doit cibler echo & reverb');
  assert.ok(rackSrc.includes('immediate: true'), 'addSlot doit envoyer immediate: true');

  // Parité délai affiché == échantillon d'arrivée exact dès le premier message d'init (sans retouche)
  const expectedIdx = Math.round((ms11 * sr) / 1000);
  const total = expectedIdx + 2048;
  const imp = new Float32Array(total);
  imp[0] = 0.8;

  const adapter = REALTIME_MASTERING_ADAPTERS.echo;
  const initMsg = adapter.toWorkletMessage({
    ...DEFAULT_DELAY_SETTINGS,
    mode: 'stereo',
    syncBpm: true,
    bpm: 120,
    divisionL: 11,
    divisionR: 11,
    feedback: 0,
    wet: 80,
    globalMix: 100,
    lowCutHz: 20,
    highCutHz: 20000,
    tapeDrive: 0,
  });

  const { instance } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr);
  instance.port.onmessage?.({ data: { ...initMsg, immediate: true } });

  const outL = new Float32Array(total);
  const outR = new Float32Array(total);
  for (let off = 0; off < total; off += 128) {
    const len = Math.min(128, total - off);
    const bL = new Float32Array(len);
    const bR = new Float32Array(len);
    instance.process([[imp.subarray(off, off + len), imp.subarray(off, off + len)]], [[bL, bR]]);
    outL.set(bL, off);
    outR.set(bR, off);
  }

  // Pic après t=0 doit tomber exactement à expectedIdx (et aucun signal parasite avant)
  let peakIdx = -1;
  let peakVal = 0;
  for (let i = 100; i < total; i++) {
    const a = Math.abs(outL[i]);
    if (a > peakVal) { peakVal = a; peakIdx = i; }
  }
  assert.ok(peakVal > 0.4, `Premier écho attendu audible, peak=${peakVal}`);
  assert.ok(Math.abs(peakIdx - expectedIdx) <= 2, `Arrivée attendue @ ${expectedIdx}, obtenue @ ${peakIdx}`);
});

test('P4 — Z-Delay Ping-Pong exhaustif (pan -100/0/+100, linkLR on/off, mono/stéréo, presets, parité export)', async () => {
  const sr = 48000;
  const delayLMs = 30;
  const delayRMs = 55;
  const dL = Math.round((delayLMs * sr) / 1000); // 1440
  const dR = Math.round((delayRMs * sr) / 1000); // 2640
  const total = 8192;

  const peakAround = (ch: Float32Array, center: number) => {
    let m = 0;
    for (let i = Math.max(0, center - 8); i < Math.min(ch.length, center + 8); i++) {
      const a = Math.abs(ch[i]);
      if (a > m) m = a;
    }
    return m;
  };

  for (const pan of [-100, 0, 100]) {
    for (const linkLR of [true, false]) {
      for (const isMono of [true, false]) {
        const imp = new Float32Array(total);
        imp[0] = 0.75;
        const input = isMono ? [imp] : [imp, imp.slice()];
        const s = sanitizeDelaySettings({
          mode: 'ping-pong',
          syncBpm: false,
          linkLR,
          timeMsL: delayLMs,
          timeMsR: delayRMs,
          feedback: 65,
          lowCutHz: 20,
          highCutHz: 20000,
          tapeDrive: 0,
          ducking: 0,
          width: 100,
          pan,
          wet: 80,
          globalMix: 100,
        });
        const res = processDelay(input, sr, s, { wetOnly: true, includeTail: false });
        assert.equal(res.channels.length, 2, 'Ping-Pong doit toujours produire une sortie stéréo');

        const stepR = linkLR ? dL : dR;
        const e1 = pan <= 0 ? dL : stepR;
        const e2 = dL + stepR;
        const e3 = pan <= 0 ? 2 * dL + stepR : dL + 2 * stepR;
        const firstCh = pan <= 0 ? 0 : 1;
        const secondCh = 1 - firstCh;

        // 1er écho sur canal de départ uniquement
        assert.ok(peakAround(res.channels[firstCh], e1) > 0.3, `pan=${pan} link=${linkLR} mono=${isMono}: 1er écho absent`);
        assert.ok(peakAround(res.channels[secondCh], e1) < 1e-4, `pan=${pan} link=${linkLR} mono=${isMono}: fuite 1er écho`);
        // 2e écho alterné sur le canal opposé uniquement
        assert.ok(peakAround(res.channels[secondCh], e2) > 0.15, `pan=${pan} link=${linkLR} mono=${isMono}: 2e écho absent`);
        assert.ok(peakAround(res.channels[firstCh], e2) < 1e-4, `pan=${pan} link=${linkLR} mono=${isMono}: fuite 2e écho`);
        // 3e écho revenu sur le canal initial
        assert.ok(peakAround(res.channels[firstCh], e3) > 0.08, `pan=${pan} link=${linkLR} mono=${isMono}: 3e écho absent`);
        assert.ok(peakAround(res.channels[secondCh], e3) < 1e-4, `pan=${pan} link=${linkLR} mono=${isMono}: fuite 3e écho`);
      }
    }
  }

  // Parité temps réel (Worklet) / hors ligne / exportMasteringPipeline pour Ping-Pong pan = 0
  const n = 5120;
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  inL[0] = 0.7;
  inR[0] = 0.5;
  const ppParams = sanitizeDelaySettings({
    mode: 'ping-pong', syncBpm: false, linkLR: false, timeMsL: 25, timeMsR: 40,
    feedback: 60, lowCutHz: 150, highCutHz: 9000, tapeDrive: 20, ducking: 0, width: 120, pan: 0, wet: 70,
  });
  const off = processDelay([inL, inR], sr, { ...ppParams, globalMix: 100 }, { includeTail: false }).channels;
  const { instance } = instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr);
  instance.port.onmessage?.({ data: { ...ppParams, globalMix: 100, bypass: false, immediate: true } });
  let maxErr = 0;
  for (let o = 0; o < n; o += 128) {
    const bL = new Float32Array(128), bR = new Float32Array(128);
    instance.process([[inL.subarray(o, o + 128), inR.subarray(o, o + 128)]], [[bL, bR]]);
    for (let i = 0; i < 128; i++) {
      maxErr = Math.max(maxErr, Math.abs(bL[i] - off[0][o + i]), Math.abs(bR[i] - off[1][o + i]));
    }
  }
  assert.ok(maxErr < 1e-4, `Parité Worklet/DSP Ping-Pong pan=0 échouée : maxErr=${maxErr}`);

  const cfg: SerializedMasteringExportConfig = {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
    slots: [{ uid: 'pp1', effect: 'echo', enabled: true, mix: 100, params: ppParams as unknown as Record<string, unknown> }],
  };
  const exp = await exportMasteringPipeline([inL, inR], sr, cfg);
  assert.equal(exp.channels[0].length, n, 'Export Z-Mastering ne doit jamais changer la durée');
  let maxExpErr = 0;
  for (let i = 0; i < n; i++) {
    maxExpErr = Math.max(maxExpErr, Math.abs(exp.channels[0][i] - off[0][i]), Math.abs(exp.channels[1][i] - off[1][i]));
  }
  assert.ok(maxExpErr < 1e-6, `Parité Export Ping-Pong échouée : maxExpErr=${maxExpErr}`);

  // Presets Ping-Pong et Dub présents dans DelayModal.tsx
  const delayModal = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DelayModal.tsx'), 'utf8');
  assert.ok(delayModal.includes("id: 'pingpong'") && delayModal.includes("id: 'dub'"), 'Presets Ping-Pong et Dub préservés');
});

test('P4 — Bypass autonome sans clic, drainage buffers et neutralité bit-exacte (Z-Delay & Z-Reverb)', () => {
  const sr = 48000;
  const runToggleStress = (
    create: () => { process: (i: Float32Array[][], o: Float32Array[][]) => boolean; port: { onmessage: ((e: { data: unknown }) => void) | null } },
    initMsg: Record<string, unknown>,
    name: string
  ) => {
    const inst = create();
    inst.port.onmessage?.({ data: { ...initMsg, bypass: false, immediate: true } });

    const totalBlocks = 150; // ~400 ms
    let prev = 0;
    let maxStep = 0;
    let maxStepAt = '';

    for (let blk = 0; blk < totalBlocks; blk++) {
      if (blk === 20) inst.port.onmessage?.({ data: { bypass: true } });
      if (blk === 40) inst.port.onmessage?.({ data: { bypass: false } });
      if (blk === 60) inst.port.onmessage?.({ data: { bypass: true } });
      if (blk === 105) inst.port.onmessage?.({ data: { bypass: false } });

      const inBuf = new Float32Array(128);
      if (blk < 102) {
        for (let i = 0; i < 128; i++) inBuf[i] = 0.65 * Math.sin((2 * Math.PI * 330 * (blk * 128 + i)) / sr);
      }
      const oL = new Float32Array(128);
      const oR = new Float32Array(128);
      inst.process([[inBuf, inBuf]], [[oL, oR]]);

      // Mesurer discontinuité maximale lors des bascules ON/OFF sur signal continu (blk < 102)
      if (blk >= 19 && blk < 102) {
        for (let i = 0; i < 128; i++) {
          const d = Math.abs(oL[i] - prev);
          if (d > maxStep) { maxStep = d; maxStepAt = `${blk}:${i} prev=${prev.toFixed(4)} cur=${oL[i].toFixed(4)}`; }
          prev = oL[i];
        }
      } else {
        prev = oL[127];
      }

      // Une fois la rampe de bypass stabilisée (bloc 98..101, > 100 ms après bypass=true au bloc 60) -> sortie bit-exacte + buffers drainés
      if (blk >= 98 && blk < 102) {
        for (let i = 0; i < 128; i++) {
          assert.equal(oL[i], inBuf[i], `${name}: bypass stabilisé doit être bit-exact (L bloc ${blk})`);
          assert.equal(oR[i], inBuf[i], `${name}: bypass stabilisé doit être bit-exact (R bloc ${blk})`);
        }
      }

      // Après réactivation ON sur silence (bloc 106+), aucune résurgence d'anciennes queues (buffers drainés)
      if (blk >= 106) {
        for (let i = 0; i < 128; i++) {
          assert.equal(oL[i], 0, `${name}: buffers non drainés après bypass (L bloc ${blk} i=${i})`);
          assert.equal(oR[i], 0, `${name}: buffers non drainés après bypass (R bloc ${blk} i=${i})`);
        }
      }
    }
    assert.ok(maxStep < 0.12, `${name}: clic excessif lors des bascules répétées ON/OFF (maxStep=${maxStep} @ ${maxStepAt})`);
  };

  runToggleStress(
    () => instantiateWorklet<DelayWorkletPacket>(DELAY_WORKLET_CODE, DELAY_WORKLET_NAME, sr).instance,
    { ...DEFAULT_DELAY_SETTINGS, mode: 'stereo', syncBpm: false, timeMsL: 25, timeMsR: 25, feedback: 70, wet: 80 },
    'Z-Delay'
  );
  runToggleStress(
    () => instantiateWorklet<ReverbWorkletPacket>(REVERB_WORKLET_CODE, REVERB_WORKLET_NAME, sr).instance,
    reverbSettings({ space: 'hall', size: 65, decay: 2.5, preDelay: 5, direct: 100, reflections: 35, reverb: 50 }),
    'Z-Reverb'
  );
});

test('P4 — Préservation des queues autonomes Z-Delay (fin de document & sélection partielle sans décalage)', () => {
  const sr = 48000;
  const settings: Partial<DelaySettings> = {
    mode: 'stereo',
    syncBpm: false,
    timeMsL: 50,
    timeMsR: 50,
    linkLR: true,
    feedback: 55,
    lowCutHz: 20,
    highCutHz: 20000,
    tapeDrive: 0,
    ducking: 0,
    wet: 70,
  };

  // 1. Fin de document : prolonge la piste pour conserver les répétitions
  const docEndLen = 4800; // 100 ms
  const endL = new Float32Array(docEndLen);
  endL[0] = 0.8;
  const endRes = applyDelayToDocumentRange([endL, endL.slice()], sr, 0, docEndLen, settings);
  assert.ok(endRes.tailSamples > 0, 'tailSamples doit être > 0 en fin de document');
  assert.ok(endRes.channels[0].length > docEndLen, 'La longueur doit être prolongée pour la queue');
  let tailEnergy = 0;
  for (let i = docEndLen; i < endRes.channels[0].length; i++) tailEnergy += endRes.channels[0][i] ** 2;
  assert.ok(tailEnergy > 1e-3, 'La queue prolongée doit contenir les répétitions audibles');

  // 2. Sélection partielle : pas de décalage du marqueur qui suit et mélange de la queue sur la suite
  const longLen = sr * 2; // 2 s (suffisant pour absorber la queue)
  const pL = new Float32Array(longLen);
  pL[1000] = 0.8; // impulsion dans la sélection [1000, 3000)
  const markerIdx = longLen - 500;
  pL[markerIdx] = 0.42; // marqueur témoin après la fin de queue
  const partRes = applyDelayToDocumentRange([pL, pL.slice()], sr, 1000, 3000, settings);
  assert.equal(partRes.channels[0].length, longLen, 'Sélection partielle interne ne doit pas rallonger le fichier');
  assert.equal(partRes.channels[0][markerIdx], pL[markerIdx], 'Le marqueur après la queue ne doit subir ni décalage ni altération');
  // 1er écho à 1000 + 2400 = 3400 (> rangeEnd=3000) doit être présent et audible
  assert.ok(Math.abs(partRes.channels[0][3400]) > 0.3, 'La queue de la sélection partielle doit déborder proprement sur la suite');
});

test('P4 — Fallbacks rack neutres pour anciens projets (Z-Delay & Z-Reverb)', () => {
  const delayModal = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DelayModal.tsx'), 'utf8');
  const reverbModal = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ReverbModal.tsx'), 'utf8');
  assert.ok(!delayModal.includes('wet: p.rackManaged ? 30 : 0'), 'DelayModal ne doit plus forcer wet: 30 en fallback rack');
  assert.ok(
    !reverbModal.includes("reflections: 22, reverb: 28, space: 'hall'"),
    'ReverbModal ne doit plus forcer reflections: 22, reverb: 28 en fallback rack'
  );

  // Ancien projet sans paramètres -> état strictement neutre
  const emptyDelay = sanitizeDelaySettings(hydrateRackParams({ ...DEFAULT_DELAY_SETTINGS, wet: 0 }, {}));
  assert.equal(emptyDelay.wet, 0);
  const emptyRev = reverbSettings(
    hydrateRackParams({ ...reverbSettings({ direct: 100, reflections: 0, reverb: 0 }) } as unknown as Record<string, unknown>, undefined)
  );
  assert.equal(emptyRev.reflections, 0);
  assert.equal(emptyRev.reverb, 0);

  // Ancien projet avec paramètres valides -> jamais écrasés
  const savedDelay = sanitizeDelaySettings(hydrateRackParams({ ...DEFAULT_DELAY_SETTINGS, wet: 0 }, { wet: 45, feedback: 62 }));
  assert.equal(savedDelay.wet, 45);
  assert.equal(savedDelay.feedback, 62);
  const savedRev = reverbSettings(
    hydrateRackParams({ ...reverbSettings({ direct: 100, reflections: 0, reverb: 0 }) } as unknown as Record<string, unknown>, {
      reflections: 18,
      reverb: 32,
      freeze: true,
    })
  );
  assert.equal(savedRev.reflections, 18);
  assert.equal(savedRev.reverb, 32);
  assert.equal(savedRev.freeze, true);
});
