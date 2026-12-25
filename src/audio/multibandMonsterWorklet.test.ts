import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildParametricTransferCurve,
  createNeutralMultibandSettings,
  getMultibandMonsterLatencySamples,
  MASTER_TP_DEFAULT_MARGIN_DB,
  NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
  type MultibandBandCount,
  type MultibandMonsterSettings,
} from './multibandMonsterCore';
import { measureIndependentTruePeak16xDb, processMultibandMonster } from './multibandMonsterDsp';
import {
  FACTORY_MULTIBAND_PRESETS,
  MemoryPresetStorage,
  MultibandPresetStore,
} from './multibandMonsterPresets';
import { MULTIBAND_MONSTER_ADAPTER_SPEC, MULTIBAND_WORKLET_NAME } from './multibandMonsterWorklet';
import { REALTIME_MASTERING_ADAPTERS } from './masteringRackController';
import { exportMasteringPipeline, MASTERING_EXPORT_SCHEMA_VERSION } from './masteringExportPipeline';
import { getNeutralMasteringSlotParams } from './effectNeutralStates';
import { getModulePresets } from './modulePresetLibrary';

// Mock minimal de AudioWorkletGlobalScope pour tester ZonyxMultibandMonsterProcessor directement en Node
type PostedMsg = Record<string, unknown>;
class MockAudioWorkletProcessor {
  readonly port: {
    onmessage: ((ev: { data: unknown }) => void) | null;
    postMessage: (data: PostedMsg) => void;
    posted: PostedMsg[];
  };

  constructor() {
    const posted: PostedMsg[] = [];
    this.port = {
      onmessage: null,
      posted,
      postMessage: (data: PostedMsg) => {
        posted.push(data);
      },
    };
  }
}

(globalThis as unknown as { AudioWorkletProcessor?: unknown }).AudioWorkletProcessor = MockAudioWorkletProcessor;
(globalThis as unknown as { sampleRate?: number }).sampleRate = 48000;
(globalThis as unknown as { currentTime?: number }).currentTime = 0;

async function createProcessorInstance(
  sr: number,
  settings?: Partial<MultibandMonsterSettings>,
  bypass = false
) {
  (globalThis as unknown as { sampleRate: number }).sampleRate = sr;
  const mod = await import('./multibandMonsterWorkletProcessor');
  return new mod.ZonyxMultibandMonsterProcessor({
    processorOptions: { settings, bypass },
  });
}

function makeStereoSine(len: number, freq: number, fs: number, amp = 0.5): [Float32Array, Float32Array] {
  const l = new Float32Array(len);
  const r = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const v = amp * Math.sin((2 * Math.PI * freq * i) / fs);
    l[i] = v;
    r[i] = v;
  }
  return [l, r];
}

test('Worklet : parité exacte (< 1e-6) avec processMultibandMonster hors ligne (même cœur DSP)', async () => {
  const fs = 48000;
  const N = 4096;
  const [srcL, srcR] = makeStereoSine(N, 220, fs, 0.7);
  const preset = FACTORY_MULTIBAND_PRESETS.find((p) => p.id === 'zmm-master-loud')!.settings;

  const offline = processMultibandMonster([srcL, srcR], fs, preset);
  const lat = offline.latencySamples;
  const proc = await createProcessorInstance(fs, preset, false);

  const total = N + lat;
  const rtL = new Float32Array(N);
  const rtR = new Float32Array(N);
  const inL = new Float32Array(128);
  const inR = new Float32Array(128);
  const outL = new Float32Array(128);
  const outR = new Float32Array(128);

  let pos = 0;
  while (pos < total) {
    const block = Math.min(128, total - pos);
    for (let i = 0; i < block; i++) {
      const idx = pos + i;
      inL[i] = idx < N ? srcL[idx] : 0;
      inR[i] = idx < N ? srcR[idx] : 0;
    }
    proc.process([[inL.subarray(0, block), inR.subarray(0, block)]], [[outL.subarray(0, block), outR.subarray(0, block)]]);
    for (let i = 0; i < block; i++) {
      const outIdx = pos + i - lat;
      if (outIdx >= 0 && outIdx < N) {
        rtL[outIdx] = outL[i];
        rtR[outIdx] = outR[i];
      }
    }
    pos += block;
  }

  let maxDiff = 0;
  for (let i = 0; i < N; i++) {
    maxDiff = Math.max(maxDiff, Math.abs(offline.channels[0][i] - rtL[i]), Math.abs(offline.channels[1][i] - rtR[i]));
  }
  assert.ok(maxDiff < 1e-6, `Divergence Worklet / Hors ligne = ${maxDiff}`);
});

test('Worklet : bypass temps réel sans clic ni coupure et aligné en latence', async () => {
  const fs = 48000;
  const preset = FACTORY_MULTIBAND_PRESETS.find((p) => p.id === 'zmm-master-warm')!.settings;
  const proc = await createProcessorInstance(fs, preset, false);

  const total = 4096;
  const [srcL, srcR] = makeStereoSine(total, 440, fs, 0.5);
  const fullOutL = new Float32Array(total);
  const outL = new Float32Array(128);
  const outR = new Float32Array(128);

  for (let pos = 0; pos < total; pos += 128) {
    if (pos === 1536) proc.handleMessage({ bypass: true });
    if (pos === 2560) proc.handleMessage({ bypass: false });
    proc.process([[srcL.subarray(pos, pos + 128), srcR.subarray(pos, pos + 128)]], [[outL, outR]]);
    fullOutL.set(outL, pos);
  }

  // Vérifier continuité autour des deux commutations de bypass (pas de saut brutal / clic)
  let maxJumpBypass = 0;
  for (let i = 1500; i < 3200; i++) {
    const diff = Math.abs(fullOutL[i] - fullOutL[i - 1]);
    if (diff > maxJumpBypass) maxJumpBypass = diff;
    assert.ok(Number.isFinite(fullOutL[i]));
  }
  // Pour un sinus 440 Hz @ 48 kHz amp 0.5, pente max naturelle ~ 0.029/éch. ; sans clic < 0.08
  assert.ok(maxJumpBypass < 0.08, `Clic détecté lors de la commutation bypass : saut max = ${maxJumpBypass}`);
});

test('Worklet : chargement séquentiel des 45 presets d’usine sans clic, sans NaN ni reset intempestif', async () => {
  const fs = 48000;
  const proc = await createProcessorInstance(fs, NEUTRAL_MULTIBAND_MONSTER_SETTINGS, false);
  const inL = new Float32Array(128);
  const inR = new Float32Array(128);
  const outL = new Float32Array(128);
  const outR = new Float32Array(128);

  let phase = 0;
  const step = (2 * Math.PI * 330) / fs;

  for (const preset of FACTORY_MULTIBAND_PRESETS) {
    proc.handleMessage({ settings: preset.settings });
    for (let q = 0; q < 4; q++) {
      for (let i = 0; i < 128; i++) {
        const v = 0.45 * Math.sin(phase);
        phase += step;
        inL[i] = v;
        inR[i] = v;
      }
      const alive = proc.process([[inL, inR]], [[outL, outR]]);
      assert.equal(alive, true);
      for (let i = 0; i < 128; i++) {
        assert.ok(Number.isFinite(outL[i]) && Number.isFinite(outR[i]), `NaN/Inf sur preset ${preset.id}`);
        assert.ok(Math.abs(outL[i]) < 4 && Math.abs(outR[i]) < 4, `Explosion sur preset ${preset.id}`);
      }
    }
  }
});

test('Worklet : protection True Peak 4x vérifiée contre référence 16x sur 44.1..96 kHz', async () => {
  const ceilingDb = -1.0;
  for (const fs of [44100, 48000, 88200, 96000]) {
    const N = 2048;
    const sigL = new Float32Array(N);
    const sigR = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const v = 2.0 * Math.sin((2 * Math.PI * 20000 * i) / fs + 0.7);
      sigL[i] = v;
      sigR[i] = v;
    }
    const settings: MultibandMonsterSettings = {
      ...NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
      truePeakProtection: true,
      masterCeilingDb: ceilingDb,
      truePeakSafetyMarginDb: MASTER_TP_DEFAULT_MARGIN_DB,
    };
    const proc = await createProcessorInstance(fs, settings, false);
    const outAllL = new Float32Array(N);
    const outAllR = new Float32Array(N);
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);

    for (let pos = 0; pos < N; pos += 128) {
      proc.process([[sigL.subarray(pos, pos + 128), sigR.subarray(pos, pos + 128)]], [[outL, outR]]);
      outAllL.set(outL, pos);
      outAllR.set(outR, pos);
    }
    const tp16 = measureIndependentTruePeak16xDb([outAllL, outAllR]);
    assert.ok(tp16 <= ceilingDb, `Dépassement True Peak 16x via Worklet @ ${fs} Hz (20 kHz) : ${tp16.toFixed(2)} dBTP`);
  }
});

test('Adaptateur MULTIBAND_MONSTER_ADAPTER_SPEC : latence, messages et relais Wet/Dry interne', () => {
  assert.equal(MULTIBAND_MONSTER_ADAPTER_SPEC.effect, 'multiband');
  assert.equal(MULTIBAND_MONSTER_ADAPTER_SPEC.workletName, MULTIBAND_WORKLET_NAME);
  assert.equal(MULTIBAND_MONSTER_ADAPTER_SPEC.usesInternalGlobalMix, true);

  const loud = FACTORY_MULTIBAND_PRESETS.find((p) => p.id === 'zmm-master-loud')!.settings;
  const latAdapter = MULTIBAND_MONSTER_ADAPTER_SPEC.getLatencySamples(48000, loud as unknown as Record<string, unknown>);
  const latCore = getMultibandMonsterLatencySamples(48000, loud);
  assert.equal(latAdapter, latCore);

  const msg = MULTIBAND_MONSTER_ADAPTER_SPEC.toWorkletMessage(loud as unknown as Record<string, unknown>, {
    bypass: false,
    externalSlotMix: 62,
  });
  assert.equal(msg.bypass, false);
  assert.equal(msg.settings?.globalMix, 62);
});

// ============================================================================
// SOUS-ÉTAPE 2B.2 : INTÉGRATION Z-MASTERING, EXPORT, SOLO & ZÉRO DOUBLE WET/DRY
// ============================================================================

test('2B.2 : REALTIME_MASTERING_ADAPTERS.multiband, état neutre et bibliothèque unifiée', () => {
  const adapter = REALTIME_MASTERING_ADAPTERS.multiband;
  assert.ok(adapter);
  assert.equal(adapter.usesInternalGlobalMix, true);
  assert.equal(typeof adapter.createNode, 'function');

  const neutral = getNeutralMasteringSlotParams('multiband');
  assert.equal(adapter.getLatencySamples(48000, neutral), 0);

  const presets = getModulePresets('multiband');
  assert.equal(presets.length, FACTORY_MULTIBAND_PRESETS.length);
  assert.equal(presets[0].id, 'neutral');
});

test('2B.2 : exportMasteringPipeline multiband (3/4/5 bandes) : zéro double Wet/Dry, zéro peigne et neutralisation du Solo', async () => {
  const fs = 48000;
  const N = 8192;
  const [sine150L, sine150R] = makeStereoSine(N, 150, fs, 0.4);

  // 1. Zéro double Wet/Dry et zéro filtrage en peigne à 50 % exactement sur la fréquence de coupure 150 Hz
  const base5 = createNeutralMultibandSettings(5);
  base5.crossoversHz = [150, 600, 2500, 7000];
  base5.truePeakProtection = true;
  base5.masterCeilingDb = 0;

  const expRes = await exportMasteringPipeline([sine150L, sine150R], fs, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [
      {
        uid: 'mb-1',
        effect: 'multiband',
        enabled: true,
        mix: 50,
        params: base5 as unknown as Record<string, unknown>,
      },
    ],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
  });

  // Parité exacte avec processMultibandMonster(..., { globalMix: 50 }) (preuve d'absence de double Wet/Dry)
  // Fenêtre de 16 cycles exacts de 150 Hz @ 48 kHz (16 * 320 = 5120 éch.) pour mesure RMS exacte
  const direct = processMultibandMonster([sine150L, sine150R], fs, { ...base5, globalMix: 50 });
  let maxDiff = 0;
  let rmsIn = 0;
  let rmsOut = 0;
  for (let i = 2048; i < 2048 + 5120; i++) {
    maxDiff = Math.max(maxDiff, Math.abs(expRes.channels[0][i] - direct.channels[0][i]));
    rmsIn += sine150L[i] * sine150L[i];
    rmsOut += expRes.channels[0][i] * expRes.channels[0][i];
  }
  assert.ok(maxDiff < 1e-6, `Divergence export vs DSP direct (double Wet/Dry suspecté) : ${maxDiff}`);
  assert.ok(Math.abs(10 * Math.log10(rmsOut / rmsIn)) < 0.02, 'Filtrage en peigne détecté à 50 % Wet/Dry sur 150 Hz');

  // 2. Neutralisation stricte du Solo à l'export (mode 5 bandes avec bande 0 en Solo)
  const [lowL] = makeStereoSine(N, 60, fs, 0.35);
  const [hiL] = makeStereoSine(N, 8000, fs, 0.35);
  const sumSig = Float32Array.from({ length: N }, (_, i) => lowL[i] + hiL[i]);
  const soloSettings = createNeutralMultibandSettings(5);
  soloSettings.bands[0].solo = true;
  soloSettings.truePeakProtection = true;
  soloSettings.masterCeilingDb = 0;

  const expSolo = await exportMasteringPipeline([sumSig, sumSig], fs, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [
      {
        uid: 'mb-solo',
        effect: 'multiband',
        enabled: true,
        mix: 100,
        params: soloSettings as unknown as Record<string, unknown>,
      },
    ],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
  });

  // Sans solo, toute l'énergie (60 Hz + 8000 Hz) doit être préservée à l'export
  let rmsSumIn = 0;
  let rmsSumOut = 0;
  for (let i = 2048; i < N - 512; i++) {
    rmsSumIn += sumSig[i] * sumSig[i];
    rmsSumOut += expSolo.channels[0][i] * expSolo.channels[0][i];
  }
  assert.ok(
    Math.abs(10 * Math.log10(rmsSumOut / rmsSumIn)) < 0.1,
    'Le mode Solo de bande ne doit JAMAIS altérer le fichier exporté'
  );
});

// ============================================================================
// SOUS-ÉTAPE 2B.3 : VALIDATION FINALE (3/4/5 BANDES, WET/DRY, MUTE/SOLO/BYPASS, PERSISTANCE)
// ============================================================================

test('2B.3 : parité temps réel (Worklet 128 éch.) / export hors ligne en 3, 4 et 5 bandes', async () => {
  const fs = 48000;
  const N = 4096;
  const [srcL, srcR] = makeStereoSine(N, 220, fs, 0.65);

  for (const bandCount of [3, 4, 5] as MultibandBandCount[]) {
    const cfg = createNeutralMultibandSettings(bandCount);
    cfg.truePeakProtection = true;
    cfg.masterCeilingDb = -0.5;
    cfg.bands[0].curve = buildParametricTransferCurve(-16, 3.0, 4);
    cfg.bands[0].saturationMode = 'soft';
    cfg.bands[0].saturationThresholdDb = -2.0;
    cfg.bands[bandCount - 1].curve = buildParametricTransferCurve(-18, 2.5, 4);

    // Export complet via masteringExportPipeline
    const exp = await exportMasteringPipeline([srcL, srcR], fs, {
      version: MASTERING_EXPORT_SCHEMA_VERSION,
      pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
      slots: [
        {
          uid: `mb-${bandCount}`,
          effect: 'multiband',
          enabled: true,
          mix: 75,
          params: cfg as unknown as Record<string, unknown>,
        },
      ],
      post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
      bitDepth: 32,
      dither: false,
    });

    // Traitement temps réel via ZonyxMultibandMonsterProcessor (blocs 128 éch.)
    const rtSettings = { ...cfg, globalMix: 75 };
    const lat = getMultibandMonsterLatencySamples(fs, rtSettings);
    const proc = await createProcessorInstance(fs, rtSettings, false);
    const total = N + lat;
    const rtL = new Float32Array(N);
    const rtR = new Float32Array(N);
    const inL = new Float32Array(128);
    const inR = new Float32Array(128);
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);

    let pos = 0;
    while (pos < total) {
      const block = Math.min(128, total - pos);
      for (let i = 0; i < block; i++) {
        const idx = pos + i;
        inL[i] = idx < N ? srcL[idx] : 0;
        inR[i] = idx < N ? srcR[idx] : 0;
      }
      proc.process(
        [[inL.subarray(0, block), inR.subarray(0, block)]],
        [[outL.subarray(0, block), outR.subarray(0, block)]]
      );
      for (let i = 0; i < block; i++) {
        const outIdx = pos + i - lat;
        if (outIdx >= 0 && outIdx < N) {
          rtL[outIdx] = outL[i];
          rtR[outIdx] = outR[i];
        }
      }
      pos += block;
    }

    let maxDiff = 0;
    for (let i = 0; i < N; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(exp.channels[0][i] - rtL[i]), Math.abs(exp.channels[1][i] - rtR[i]));
    }
    assert.ok(maxDiff < 1e-6, `Divergence temps réel / export en ${bandCount} bandes : ${maxDiff}`);
  }
});

test('2B.3 : Wet/Dry à 0, 25, 50, 75 et 100 % dans exportMasteringPipeline sans double mix ni peigne', async () => {
  const fs = 48000;
  const N = 8192;
  const [sineL, sineR] = makeStereoSine(N, 150, fs, 0.4);
  const cfg = createNeutralMultibandSettings(4);
  cfg.crossoversHz = [150, 800, 3500];
  cfg.truePeakProtection = true;
  cfg.masterCeilingDb = 0;

  for (const mixPct of [0, 25, 50, 75, 100]) {
    const exp = await exportMasteringPipeline([sineL, sineR], fs, {
      version: MASTERING_EXPORT_SCHEMA_VERSION,
      pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
      slots: [
        {
          uid: 'mb-mix',
          effect: 'multiband',
          enabled: true,
          mix: mixPct,
          params: cfg as unknown as Record<string, unknown>,
        },
      ],
      post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
      bitDepth: 32,
      dither: false,
    });
    const direct = processMultibandMonster([sineL, sineR], fs, { ...cfg, globalMix: mixPct });

    let maxDiff = 0;
    let rmsIn = 0;
    let rmsOut = 0;
    for (let i = 2048; i < 2048 + 5120; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(exp.channels[0][i] - direct.channels[0][i]));
      rmsIn += sineL[i] * sineL[i];
      rmsOut += exp.channels[0][i] * exp.channels[0][i];
    }
    assert.ok(maxDiff < 1e-6, `Double Wet/Dry détecté à mix=${mixPct}% : maxDiff=${maxDiff}`);
    assert.ok(
      Math.abs(10 * Math.log10(rmsOut / rmsIn)) < 0.02,
      `Filtrage en peigne détecté à mix=${mixPct}% sur 150 Hz`
    );
  }
});

test('2B.3 : Mute et Bypass respectés à l’export, persistance 3/4/5 bandes après sauvegarde et rechargement', async () => {
  const fs = 48000;
  const N = 8192;
  const [lowL] = makeStereoSine(N, 60, fs, 0.4);
  const [hiL] = makeStereoSine(N, 8000, fs, 0.4);
  const sumSig = Float32Array.from({ length: N }, (_, i) => lowL[i] + hiL[i]);

  // Mute bande 0 respecté à l'export
  const cfgMute = createNeutralMultibandSettings(5);
  cfgMute.bands[0].mute = true;
  const expMute = await exportMasteringPipeline([sumSig, sumSig], fs, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [{ uid: 'mb-m', effect: 'multiband', enabled: true, mix: 100, params: cfgMute as unknown as Record<string, unknown> }],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
  });
  let rmsOut = 0;
  let rmsHi = 0;
  for (let i = 2048; i < 7600; i++) {
    rmsOut += expMute.channels[0][i] * expMute.channels[0][i];
    rmsHi += hiL[i] * hiL[i];
  }
  assert.ok(Math.abs(10 * Math.log10(rmsOut / rmsHi)) < 0.15, 'Mute bande 0 doit rester actif à l’export');

  // Bypass bande 4 respecté à l'export (signal non compressé)
  const cfgByp = createNeutralMultibandSettings(5);
  cfgByp.bands[4].curve = buildParametricTransferCurve(-24, 8, 2);
  cfgByp.bands[4].bypass = true;
  const expByp = await exportMasteringPipeline([hiL, hiL], fs, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [{ uid: 'mb-b', effect: 'multiband', enabled: true, mix: 100, params: cfgByp as unknown as Record<string, unknown> }],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
  });
  let rmsByp = 0;
  for (let i = 2048; i < 7600; i++) rmsByp += expByp.channels[0][i] * expByp.channels[0][i];
  assert.ok(Math.abs(10 * Math.log10(rmsByp / rmsHi)) < 0.05, 'Bypass bande 4 doit préserver le signal intact à l’export');

  // Persistance 3, 4 et 5 bandes après sauvegarde + rechargement sur une nouvelle instance de store
  const sharedStorage = new MemoryPresetStorage();
  const storeA = new MultibandPresetStore(sharedStorage);
  const p4 = storeA.createUserPreset('Studio 4 Bandes', createNeutralMultibandSettings(4), 'Test 4 bandes');
  const s5 = createNeutralMultibandSettings(5);
  s5.bands[2].preGainDb = 3.5;
  s5.bands[2].mix = 65;
  s5.bands[4].mute = true;
  const p5 = storeA.createUserPreset('Studio 5 Bandes', s5, 'Test 5 bandes');

  // Rechargement complet dans une seconde instance
  const storeB = new MultibandPresetStore(sharedStorage);
  const loaded4 = storeB.getById(p4.id);
  const loaded5 = storeB.getById(p5.id);
  assert.ok(loaded4 && loaded5);
  assert.equal(loaded4!.settings.bandCount, 4);
  assert.equal(loaded5!.settings.bandCount, 5);
  assert.equal(loaded5!.settings.bands[2].preGainDb, 3.5);
  assert.equal(loaded5!.settings.bands[2].mix, 65);
  assert.equal(loaded5!.settings.bands[4].mute, true);
});
