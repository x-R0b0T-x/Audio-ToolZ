import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildVoxChainFromMacros,
  createNeutralVoxModules,
  DEFAULT_VOX_SETTINGS,
  isVoxNeutral,
  processVox,
  VOX_PRESETS,
} from './voxDsp';
import { getVoxLatencySamples } from './voxRealtimeChain';
import { getNeutralMasteringSlotParams } from './effectNeutralStates';
import { exportMasteringPipeline, MASTERING_EXPORT_SCHEMA_VERSION } from './masteringExportPipeline';
import { getModulePresets } from './modulePresetLibrary';
import { isRealtimeMasteringEffect } from './masteringRackController';

function makeVocalSignal(sr: number, len: number): Float32Array[] {
  const l = new Float32Array(len);
  const r = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3 * t);
    const v = env * (0.4 * Math.sin(2 * Math.PI * 210 * t) + 0.25 * Math.sin(2 * Math.PI * 1850 * t) + 0.1 * Math.sin(2 * Math.PI * 6200 * t));
    l[i] = v;
    r[i] = v * 0.95;
  }
  return [l, r];
}

test('Z-VoX : neutralité bit-exacte (mode Simple intensity=0 et mode Avancé tout OFF)', () => {
  const src = makeVocalSignal(48000, 4096);
  assert.equal(isVoxNeutral(DEFAULT_VOX_SETTINGS), true);
  const r1 = processVox(src, 48000, DEFAULT_VOX_SETTINGS);
  assert.deepEqual(r1.channels[0], src[0]);
  assert.equal(r1.appliedModules.length, 0);

  const r2 = processVox(src, 48000, {
    mode: 'advanced',
    macros: DEFAULT_VOX_SETTINGS.macros,
    modules: createNeutralVoxModules(),
    outputGainDb: 0,
  });
  assert.deepEqual(r2.channels[0], src[0]);
});

test('Z-VoX Mode Simple : les 6 macros et presets orchestrent réellement les moteurs partagés', () => {
  const src = makeVocalSignal(48000, 8192);
  const pop = VOX_PRESETS.find((p) => p.id === 'pop-lead')!;
  const chain = buildVoxChainFromMacros(pop.macros);
  assert.ok(!chain.some((m) => (m.id as string) === 'voice'), 'Z-Voice ne doit plus figurer dans la chaîne Z-VoX');
  assert.ok(chain.some((m) => m.id === 'eq' && m.enabled));
  assert.ok(chain.some((m) => m.id === 'compressor' && m.enabled));
  assert.ok(chain.some((m) => m.id === 'reverb' && m.enabled));

  const res = processVox(src, 48000, {
    mode: 'simple',
    macros: pop.macros,
    modules: chain,
    outputGainDb: pop.outputGainDb,
  });
  assert.ok(res.appliedModules.length >= 4);
  let diff = 0;
  for (let i = 0; i < src[0].length; i++) {
    assert.ok(Number.isFinite(res.channels[0][i]));
    diff = Math.max(diff, Math.abs(res.channels[0][i] - src[0][i]));
  }
  assert.ok(diff > 0.05, 'Le preset Pop Lead doit modifier sensiblement le signal audio');
});

test('Z-VoX Mode Avancé : réordonner la chaîne modifie réellement le résultat DSP + Mix module 0/50/100', () => {
  const sr = 48000;
  const src = makeVocalSignal(sr, 6144);
  const makeModules = (order: 'comp-first' | 'clip-first') => {
    const comp = {
      id: 'compressor' as const,
      enabled: true,
      mix: 100,
      params: { mode: 'compressor', input: 0, threshold: -18, ratio: 6, knee: 2, attack: 2, release: 60, makeup: 6, ceiling: 0 },
    };
    const clip = {
      id: 'clipper' as const,
      enabled: true,
      mix: 100,
      params: { mode: 'hard', curve: 'tight', driveDb: 6, thresholdDb: -3, outputGainDb: 0, oversample: false, mix: 100 },
    };
    return order === 'comp-first' ? [comp, clip] : [clip, comp];
  };

  const a = processVox(src, sr, { mode: 'advanced', macros: DEFAULT_VOX_SETTINGS.macros, modules: makeModules('comp-first'), outputGainDb: 0 });
  const b = processVox(src, sr, { mode: 'advanced', macros: DEFAULT_VOX_SETTINGS.macros, modules: makeModules('clip-first'), outputGainDb: 0 });
  assert.deepEqual(a.appliedModules, ['compressor', 'clipper']);
  assert.deepEqual(b.appliedModules, ['clipper', 'compressor']);

  let orderDiff = 0;
  for (let i = 0; i < src[0].length; i++) {
    orderDiff = Math.max(orderDiff, Math.abs(a.channels[0][i] - b.channels[0][i]));
  }
  assert.ok(orderDiff > 0.01, `L'ordre DSP doit correspondre à l'ordre visuel (diff=${orderDiff})`);

  // Mix 50 % exact sur un module seul
  const clipOnly = makeModules('clip-first')[0];
  const m100 = processVox(src, sr, { mode: 'advanced', macros: DEFAULT_VOX_SETTINGS.macros, modules: [{ ...clipOnly, mix: 100 }], outputGainDb: 0 }).channels[0];
  const m50 = processVox(src, sr, { mode: 'advanced', macros: DEFAULT_VOX_SETTINGS.macros, modules: [{ ...clipOnly, mix: 50 }], outputGainDb: 0 }).channels[0];
  let mixErr = 0;
  for (let i = 0; i < src[0].length; i++) mixErr = Math.max(mixErr, Math.abs(m50[i] - 0.5 * (src[0][i] + m100[i])));
  assert.ok(mixErr < 1e-6);

  // Preuve statique : voxDsp.ts réutilise les moteurs existants sans duplication DSP et sans intégration Z-Voice
  const voxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/audio/voxDsp.ts'), 'utf8');
  assert.ok(!voxSrc.includes("from './voiceDsp'"), 'voxDsp.ts ne doit plus importer voiceDsp');
  assert.ok(voxSrc.includes("from './advancedDsp'"));
  assert.ok(voxSrc.includes("from './deesserDsp'"));
  assert.ok(voxSrc.includes("from './softClipDsp'"));
  assert.ok(voxSrc.includes("from './delayDsp'"));
  assert.ok(voxSrc.includes("from './reverb.mjs'"));
});

test('Z-VoX Z-Mastering : adaptateur temps réel, presets, neutre, Mix 0/50/100 % et export hors ligne', async () => {
  const sr = 48000;
  const src = makeVocalSignal(sr, 4096);

  assert.equal(isRealtimeMasteringEffect('vox'), true);
  const presets = getModulePresets('vox');
  assert.ok(presets.length >= 5, 'La bibliothèque Z-Mastering doit exposer les presets Z-VoX');
  assert.equal(presets[0].isNeutral, true);

  const neutralParams = getNeutralMasteringSlotParams('vox');
  assert.equal(getVoxLatencySamples(sr, neutralParams), 0);

  const runExport = (mix: number, params: Record<string, unknown>) =>
    exportMasteringPipeline(src, sr, {
      version: MASTERING_EXPORT_SCHEMA_VERSION,
      pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
      post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
      bitDepth: 32,
      dither: false,
      slots: [{ uid: 'vox-slot', effect: 'vox', enabled: true, mix, params }],
    });

  // Neutre strictement bit-exact
  const expNeutral = await runExport(100, neutralParams);
  assert.deepEqual(expNeutral.channels[0], src[0]);

  // Preset actif Pop Lead : latence active cohérente (clipper oversampling 2× = 12 éch., sans Z-Voice), Mix 0/50/100 % exact sans double Wet/Dry
  const popPreset = presets.find((p) => p.id === 'vox-pop-lead')!;
  assert.equal(getVoxLatencySamples(sr, popPreset.params), 12);
  const exp0 = await runExport(0, popPreset.params);
  const exp50 = await runExport(50, popPreset.params);
  const exp100 = await runExport(100, popPreset.params);
  assert.deepEqual(exp0.channels[0], src[0]);
  let maxBlendErr = 0;
  let maxDelta = 0;
  for (let i = 0; i < src[0].length; i++) {
    const expected50 = src[0][i] * 0.5 + exp100.channels[0][i] * 0.5;
    maxBlendErr = Math.max(maxBlendErr, Math.abs(exp50.channels[0][i] - expected50));
    maxDelta = Math.max(maxDelta, Math.abs(exp100.channels[0][i] - src[0][i]));
  }
  assert.ok(maxDelta > 0.05, 'Export Z-VoX actif doit modifier sensiblement le signal');
  assert.ok(maxBlendErr < 1e-6, `Mix slot 50 % Z-VoX doit être linéaire exact (err=${maxBlendErr})`);
});

test('Z-VoX Tone bandpass (Radio / Téléphone / Mégaphone) modifie réellement le spectre', () => {
  const sr = 48000;
  const n = 4096;
  const srcL = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    // Grave 100 Hz + médium 1.2 kHz + aigu 9 kHz
    srcL[i] = 0.3 * Math.sin(2 * Math.PI * 100 * t) + 0.3 * Math.sin(2 * Math.PI * 1200 * t) + 0.3 * Math.sin(2 * Math.PI * 9000 * t);
  }
  const src = [srcL, srcL.slice()];
  const neutralRes = processVox(src, sr, DEFAULT_VOX_SETTINGS);
  assert.deepEqual(neutralRes.channels[0], src[0]);

  const radioRes = processVox(src, sr, {
    mode: 'advanced',
    macros: DEFAULT_VOX_SETTINGS.macros,
    outputGainDb: 0,
    modules: [
      { id: 'eq', enabled: true, mix: 100, params: { lowCutHz: 480, highCutHz: 3100, lowMidDb: 0, presenceDb: 4, airDb: 0 } },
    ],
  });
  let rmsIn = 0, rmsOut = 0;
  for (let i = 512; i < n; i++) {
    rmsIn += src[0][i] * src[0][i];
    rmsOut += radioRes.channels[0][i] * radioRes.channels[0][i];
  }
  assert.ok(Math.sqrt(rmsOut / (n - 512)) < Math.sqrt(rmsIn / (n - 512)) * 0.9, 'Le filtrage Téléphone doit atténuer les graves et les aigus');
});

test('Z-VoX Bloc 5 (SFX) : les 8 moteurs créatifs (sat/mic/radio/telephone/amp/chorus/phaser/widen) sont réellement opérationnels', () => {
  const sr = 48000;
  const src = makeVocalSignal(sr, 4096);
  const sfxTypes = ['sat', 'mic', 'radio', 'telephone', 'amp', 'chorus', 'phaser', 'widen'] as const;
  for (const sfxType of sfxTypes) {
    const params = { sfxType, sfxDepth: 70, mode: 'soft', curve: 'warm', driveDb: 6.5, thresholdDb: -2.5, outputGainDb: -1 };
    const r0 = processVox(src, sr, { mode: 'advanced', macros: DEFAULT_VOX_SETTINGS.macros, outputGainDb: 0, modules: [{ id: 'clipper', enabled: true, mix: 0, params }] });
    const r50 = processVox(src, sr, { mode: 'advanced', macros: DEFAULT_VOX_SETTINGS.macros, outputGainDb: 0, modules: [{ id: 'clipper', enabled: true, mix: 50, params }] });
    const r100 = processVox(src, sr, { mode: 'advanced', macros: DEFAULT_VOX_SETTINGS.macros, outputGainDb: 0, modules: [{ id: 'clipper', enabled: true, mix: 100, params }] });
    assert.deepEqual(r0.channels[0], src[0], `${sfxType}: Mix 0 % doit être bit-exact`);
    let maxDiff = 0;
    let maxMixErr = 0;
    for (let i = 0; i < src[0].length; i++) {
      const y = r100.channels[0][i];
      assert.ok(Number.isFinite(y) && Math.abs(y) <= 1.5, `${sfxType}: valeur hors bornes (${y})`);
      maxDiff = Math.max(maxDiff, Math.abs(y - src[0][i]));
      maxMixErr = Math.max(maxMixErr, Math.abs(r50.channels[0][i] - 0.5 * (src[0][i] + y)));
    }
    assert.ok(maxDiff > 0.01, `${sfxType}: doit modifier sensiblement le signal (diff=${maxDiff})`);
    assert.ok(maxMixErr < 1e-5, `${sfxType}: Mix 50 % doit être linéaire exact (err=${maxMixErr})`);
  }
});

test('Z-VoX inputGainDb : neutre bit-exact à 0 dB et mise à l’échelle exacte à +6 dB', () => {
  const sr = 48000;
  const src = makeVocalSignal(sr, 2048);
  const neutral = {
    mode: 'advanced' as const,
    macros: DEFAULT_VOX_SETTINGS.macros,
    modules: createNeutralVoxModules(),
    inputGainDb: 0,
    outputGainDb: 0,
  };
  assert.equal(isVoxNeutral(neutral), true);
  assert.deepEqual(processVox(src, sr, neutral).channels[0], src[0]);

  const boosted = { ...neutral, inputGainDb: 6 };
  assert.equal(isVoxNeutral(boosted), false);
  const out = processVox(src, sr, boosted).channels[0];
  const expectedGain = Math.pow(10, 6 / 20);
  let maxErr = 0;
  for (let i = 0; i < src[0].length; i++) {
    maxErr = Math.max(maxErr, Math.abs(out[i] - src[0][i] * expectedGain));
  }
  assert.ok(maxErr < 1e-6, `inputGainDb +6 dB doit scaler exactement le signal (err=${maxErr})`);
});

test('Z-VoX SPACE : Réverbération audible, Delay Stéréo et Ping-Pong alterné G/D sur impulsion', () => {
  const sr = 48000;
  // Impulsion brève au début (10 ms) suivie de silence (0,9 s) pour mesurer les échos et la queue
  const n = Math.round(sr * 0.9);
  const impL = new Float32Array(n);
  const impR = new Float32Array(n);
  for (let i = 0; i < 480; i++) {
    const v = 0.7 * Math.sin((2 * Math.PI * 660 * i) / sr) * Math.sin((Math.PI * i) / 480);
    impL[i] = v;
    impR[i] = v;
  }
  const src = [impL, impR];

  // 1. Reverb activée par mix seul (même depuis params neutres reverb=0/reflections=0) -> queue audible
  const revRes = processVox(src, sr, {
    mode: 'advanced',
    macros: DEFAULT_VOX_SETTINGS.macros,
    outputGainDb: 0,
    modules: [{ id: 'reverb', enabled: true, mix: 60, params: { space: 'hall', decay: 2.2, reverb: 0, reflections: 0 } }],
  });
  let revTailPeak = 0;
  for (let i = Math.round(sr * 0.08); i < Math.round(sr * 0.5); i++) {
    revTailPeak = Math.max(revTailPeak, Math.abs(revRes.channels[0][i]), Math.abs(revRes.channels[1][i]));
  }
  assert.ok(revTailPeak > 0.03, `La réverbération SPACE doit produire une queue audible (peak=${revTailPeak})`);

  // 2. Delay Stéréo à 250 ms (1/4 à 120 BPM) : écho net vers 250 ms sur les deux canaux
  const stRes = processVox(src, sr, {
    mode: 'advanced',
    macros: DEFAULT_VOX_SETTINGS.macros,
    outputGainDb: 0,
    modules: [{ id: 'delay', enabled: true, mix: 65, params: { mode: 'stereo', syncBpm: false, timeMsL: 250, timeMsR: 250, feedback: 45, wet: 0 } }],
  });
  let stEchoL = 0, stEchoR = 0;
  for (let i = Math.round(sr * 0.245); i < Math.round(sr * 0.27); i++) {
    stEchoL = Math.max(stEchoL, Math.abs(stRes.channels[0][i]));
    stEchoR = Math.max(stEchoR, Math.abs(stRes.channels[1][i]));
  }
  assert.ok(stEchoL > 0.1 && stEchoR > 0.1, `Delay Stéréo doit générer un écho net sur G et D (L=${stEchoL}, R=${stEchoR})`);

  // 3. Delay Ping-Pong à 200 ms : 1er écho à Gauche (~200 ms), 2e écho à Droite (~400 ms)
  const ppRes = processVox(src, sr, {
    mode: 'advanced',
    macros: DEFAULT_VOX_SETTINGS.macros,
    outputGainDb: 0,
    modules: [{ id: 'delay', enabled: true, mix: 80, params: { mode: 'ping-pong', syncBpm: false, timeMsL: 200, timeMsR: 200, feedback: 60, wet: 80, pan: 0, width: 100 } }],
  });
  let e1L = 0, e1R = 0, e2L = 0, e2R = 0;
  for (let i = Math.round(sr * 0.195); i < Math.round(sr * 0.22); i++) {
    e1L = Math.max(e1L, Math.abs(ppRes.channels[0][i]));
    e1R = Math.max(e1R, Math.abs(ppRes.channels[1][i]));
  }
  for (let i = Math.round(sr * 0.395); i < Math.round(sr * 0.42); i++) {
    e2L = Math.max(e2L, Math.abs(ppRes.channels[0][i]));
    e2R = Math.max(e2R, Math.abs(ppRes.channels[1][i]));
  }
  assert.ok(e1L > 0.15 && e1R < e1L * 0.25, `Ping-Pong écho 1 doit être à Gauche (L=${e1L}, R=${e1R})`);
  assert.ok(e2R > 0.08 && e2L < e2R * 0.25, `Ping-Pong écho 2 doit rebondir à Droite (L=${e2L}, R=${e2R})`);
});

test('Z-VoX : retrait complet et ciblé de Z-Voice dans le catalogue, le sanitize et le Worklet', () => {
  const mods = createNeutralVoxModules();
  assert.equal(mods.length, 6);
  assert.ok(!mods.some((m) => (m.id as string) === 'voice'));

  const voxRtSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/audio/voxRealtimeChain.ts'), 'utf8');
  assert.ok(!voxRtSrc.includes('voiceWorklet'), 'voxRealtimeChain.ts ne doit plus référencer voiceWorklet');
  assert.ok(!voxRtSrc.includes('voiceDsp'), 'voxRealtimeChain.ts ne doit plus référencer voiceDsp');

  const voxUiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/VoxModal.tsx'), 'utf8');
  assert.ok(!voxUiSrc.includes('voiceSlot'), 'VoxModal.tsx ne doit plus référencer voiceSlot');
  assert.ok(!voxUiSrc.includes('Z-Voice'), 'VoxModal.tsx ne doit plus afficher ni référencer Z-Voice');
});
