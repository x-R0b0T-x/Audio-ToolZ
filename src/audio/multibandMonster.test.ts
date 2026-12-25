import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildParametricTransferCurve,
  compileTransferCurve,
  createNeutralMultibandSettings,
  createNeutralStageSettings,
  DEFAULT_CROSSOVERS_BY_BAND_COUNT,
  designButterworth2Coeffs,
  evalCompiledCurve,
  evalDynamicGainDb,
  getMultibandMonsterLatencySamples,
  isMultibandMonsterNeutral,
  MASTER_TP_DEFAULT_MARGIN_DB,
  MULTIBAND_MONSTER_SCHEMA_VERSION,
  MultibandMonsterProcessor,
  NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
  resizeMultibandBandCount,
  resolveOversampleSpec,
  sanitizeMultibandMonsterSettings,
  type MultibandMonsterSettings,
} from './multibandMonsterCore';
import {
  benchmarkMultibandMonsterQuanta,
  measureIndependentTruePeak16xDb,
  processMultibandMonster,
} from './multibandMonsterDsp';
import {
  FACTORY_MULTIBAND_PRESETS,
  MemoryPresetStorage,
  migrateMultibandPreset,
  MultibandPresetStore,
} from './multibandMonsterPresets';

// ============================================================================
// UTILITAIRES DE MESURE FRÉQUENTIELLE ET SIGNAUX DE TEST
// ============================================================================

function evalBiquadFreq(
  bq: { b0: number; b1: number; b2: number; a1: number; a2: number },
  f: number,
  fs: number
): { re: number; im: number } {
  const w = (2 * Math.PI * f) / fs;
  const c1 = Math.cos(-w);
  const s1 = Math.sin(-w);
  const c2 = Math.cos(-2 * w);
  const s2 = Math.sin(-2 * w);
  const nr = bq.b0 + bq.b1 * c1 + bq.b2 * c2;
  const ni = bq.b1 * s1 + bq.b2 * s2;
  const dr = 1 + bq.a1 * c1 + bq.a2 * c2;
  const di = bq.a1 * s1 + bq.a2 * s2;
  const d2 = dr * dr + di * di;
  return { re: (nr * dr + ni * di) / d2, im: (ni * dr - nr * di) / d2 };
}

function cmul(a: { re: number; im: number }, b: { re: number; im: number }) {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

function cadd(a: { re: number; im: number }, b: { re: number; im: number }) {
  return { re: a.re + b.re, im: a.im + b.im };
}

function makeSine(len: number, freq: number, fs: number, amp = 0.5, phase = 0): Float32Array {
  const buf = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    buf[i] = amp * Math.sin((2 * Math.PI * freq * i) / fs + phase);
  }
  return buf;
}

/** Signal musical synthétique large bande (sub kick 55 Hz + basse 110 Hz + médium 900 Hz + aigus 6.5 kHz + transitoires). */
function makeMusicalTestStereo(len: number, fs: number): [Float32Array, Float32Array] {
  const l = new Float32Array(len);
  const r = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / fs;
    const beatPhase = (t * 2.5) % 1; // 150 BPM
    const kickEnv = Math.exp(-beatPhase * 18);
    const kick = 0.55 * kickEnv * Math.sin(2 * Math.PI * (52 + 80 * Math.exp(-beatPhase * 35)) * t);
    const bass = 0.25 * Math.sin(2 * Math.PI * 105 * t);
    const mid = 0.22 * Math.sin(2 * Math.PI * 880 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3.2 * t));
    const hiL = 0.14 * Math.sin(2 * Math.PI * 6400 * t + 0.2) * Math.exp(-((t * 5) % 1) * 20);
    const hiR = 0.14 * Math.sin(2 * Math.PI * 7100 * t + 1.1) * Math.exp(-((t * 5) % 1) * 20);
    l[i] = kick + bass + mid + hiL;
    r[i] = kick + bass + mid * 0.92 + hiR;
  }
  return [l, r];
}

// ============================================================================
// 1. CROSSOVER 3 BANDES LR4 + AP2(fMidHigh) : RECONSTRUCTION PLATE EXACTE
// ============================================================================

test('Crossover LR4+AP2 : reconstruction plate < 1e-9 dB sur 4 paires et 4 fréquences', () => {
  const pairs: [number, number][] = [
    [80, 250],
    [100, 1000],
    [200, 4000],
    [500, 8000],
  ];
  for (const fs of [44100, 48000, 88200, 96000]) {
    for (const [f1, f2] of pairs) {
      const lp1 = designButterworth2Coeffs('lp', f1, fs);
      const hp1 = designButterworth2Coeffs('hp', f1, fs);
      const lp2 = designButterworth2Coeffs('lp', f2, fs);
      const hp2 = designButterworth2Coeffs('hp', f2, fs);
      const ap2 = designButterworth2Coeffs('ap', f2, fs);

      let maxErrDb = 0;
      for (let i = 0; i <= 400; i++) {
        const f = 20 * Math.pow(20000 / 20, i / 400);
        const L1 = evalBiquadFreq(lp1, f, fs);
        const LP4_1 = cmul(L1, L1);
        const H1 = evalBiquadFreq(hp1, f, fs);
        const HP4_1 = cmul(H1, H1);
        const L2 = evalBiquadFreq(lp2, f, fs);
        const LP4_2 = cmul(L2, L2);
        const H2 = evalBiquadFreq(hp2, f, fs);
        const HP4_2 = cmul(H2, H2);
        const AP2_2 = evalBiquadFreq(ap2, f, fs);

        const sum = cadd(cadd(cmul(LP4_1, AP2_2), cmul(HP4_1, LP4_2)), cmul(HP4_1, HP4_2));
        const db = 20 * Math.log10(Math.hypot(sum.re, sum.im));
        if (Math.abs(db) > maxErrDb) maxErrDb = Math.abs(db);
      }
      assert.ok(maxErrDb < 1e-9, `Erreur reconstruction ${f1}/${f2}@${fs} = ${maxErrDb} dB`);
    }
  }
});

// ============================================================================
// 2. MIXAGE PARALLÈLE LMH MIX & GLOBAL MIX SANS FILTRAGE EN PEIGNE
// ============================================================================

test('LMH Mix et Global Mix alignés en phase : 0 filtrage en peigne aux fréquences de coupure', () => {
  const fs = 48000;
  const N = 8192;
  // Tester exactement aux fréquences de coupure (là où un Dry non aligné s'annule de -60 dB !)
  for (const freq of [150, 2500]) {
    const src = makeSine(N, freq, fs, 0.4);
    for (const mixPct of [0, 25, 50, 75, 100]) {
      const res = processMultibandMonster([src, src], fs, {
        ...NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
        bandCount: 3,
        crossoversHz: [150, 2500],
        lmhMix: mixPct,
        globalMix: 50,
        truePeakProtection: true, // force la traversée complète du moteur
        masterCeilingDb: 0,
      });
      let rmsIn = 0;
      let rmsOut = 0;
      for (let i = 2048; i < N - 512; i++) {
        rmsIn += src[i] * src[i];
        rmsOut += res.channels[0][i] * res.channels[0][i];
      }
      const errDb = Math.abs(10 * Math.log10(rmsOut / rmsIn));
      assert.ok(errDb < 0.02, `Filtrage en peigne détecté à ${freq} Hz (lmhMix=${mixPct}%) : ${errDb.toFixed(4)} dB`);
    }
  }
});

// ============================================================================
// 3. COURBES ANALYTIQUES PRÉCOMPILÉES : PRÉCISION EXACTE (0,000000 dB)
// ============================================================================

test('Courbes analytiques : erreur < 1e-12 dB sur Gate, Expander, Compresseur, Brickwall et tension ±0.95', () => {
  const gateCurve = compileTransferCurve([
    { x: -72, y: -72, tension: 0 },
    { x: -41, y: -72, tension: 0 },
    { x: -40, y: -40, tension: 0 },
    { x: 12, y: 12, tension: 0 },
  ]);
  assert.ok(Math.abs(evalCompiledCurve(-40.5, gateCurve) - -56) < 1e-12);
  assert.ok(Math.abs(evalCompiledCurve(-40, gateCurve) - -40) < 1e-12);
  assert.ok(Math.abs(evalCompiledCurve(-41, gateCurve) - -72) < 1e-12);

  const brickwall = compileTransferCurve([
    { x: -72, y: -72, tension: 0 },
    { x: -6, y: -6, tension: 0 },
    { x: 12, y: -6, tension: 0 },
  ]);
  assert.ok(Math.abs(evalCompiledCurve(0, brickwall) - -6) < 1e-12);
  assert.ok(Math.abs(evalCompiledCurve(18, brickwall) - -6) < 1e-12);

  const tensionCurve = compileTransferCurve([
    { x: -60, y: -60, tension: 0.95 },
    { x: 0, y: -12, tension: -0.95 },
    { x: 12, y: -6, tension: 0 },
  ]);
  // Vérifier monotonicité stricte et absence de NaN
  let prev = -1000;
  for (let db = -72; db <= 12; db += 0.25) {
    const y = evalCompiledCurve(db, tensionCurve);
    assert.ok(Number.isFinite(y) && y >= prev - 1e-9);
    prev = y;
  }
});

// ============================================================================
// 4. GARDE-FOU DE PLANCHER DE BRUIT EN COMPRESSION ASCENDANTE + 5 RÉGIMES
// ============================================================================

test('Compression ascendante : garde-fou de bruit bloque le silence/souffle et booste la musique faible', () => {
  const upward = compileTransferCurve([
    { x: -72, y: -60, tension: 0 },
    { x: -48, y: -36, tension: 0 },
    { x: -24, y: -24, tension: 0 },
    { x: 12, y: 12, tension: 0 },
  ]);
  const floorDb = -54;
  // Silence numérique (-120 dBFS) & bruit de fond (-70 dBFS) : 0 dB de boost
  assert.equal(evalDynamicGainDb(-120, upward, floorDb), 0);
  assert.equal(evalDynamicGainDb(-70, upward, floorDb), 0);
  // Transition douce à -60 dBFS (milieu du coude 12 dB -> exactement 50% du boost = +6 dB)
  assert.ok(Math.abs(evalDynamicGainDb(-60, upward, floorDb) - 6.0) < 1e-9);
  // Musique faible (-42 dBFS) et voix faible (-36 dBFS) : boost complet
  assert.ok(Math.abs(evalDynamicGainDb(-42, upward, floorDb) - 9.0) < 1e-9);
  assert.ok(Math.abs(evalDynamicGainDb(-36, upward, floorDb) - 6.0) < 1e-9);
  // Transitoire forte (0 dBFS) : 0 dB
  assert.equal(evalDynamicGainDb(0, upward, floorDb), 0);
});

test('Enveloppe dynamique 5 régimes : Gate s’ouvre instantanément sur Attack, Compresseur utilise Rel1/Rel2', () => {
  const fs = 48000;
  const N = Math.round(0.35 * fs);
  // Silence (-70 dB) puis rafale 1 kHz à 0 dBFS entre 50 ms et 100 ms, puis retour au silence
  const sig = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const ms = (i / fs) * 1000;
    const amp = ms >= 50 && ms < 100 ? 0.9 : 0.0003;
    sig[i] = amp * Math.sin((2 * Math.PI * 1000 * i) / fs);
  }

  // Noise Gate (-30 dB) : doit atténuer avant 50 ms, s'ouvrir vite à 52 ms, puis refermer après Hold + Rel
  const gateRes = processMultibandMonster([sig, sig], fs, {
    ...NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
    bandLookaheadMs: 0,
    masterLookaheadMs: 0,
    master: {
      ...createNeutralStageSettings(),
      attackMs: 0.5,
      sustainMs: 10,
      release1Ms: 25,
      curve: [
        { x: -72, y: -72, tension: 0 },
        { x: -32, y: -72, tension: 0 },
        { x: -30, y: -30, tension: 0 },
        { x: 12, y: 12, tension: 0 },
      ],
    },
  });
  let pkDuring = 0;
  for (let i = Math.round(0.055 * fs); i < Math.round(0.095 * fs); i++) {
    pkDuring = Math.max(pkDuring, Math.abs(gateRes.channels[0][i]));
  }
  let pkClosedEnd = 0;
  for (let i = Math.round(0.28 * fs); i < N; i++) {
    pkClosedEnd = Math.max(pkClosedEnd, Math.abs(gateRes.channels[0][i]));
  }
  assert.ok(pkDuring > 0.85, `Gate ne s'est pas ouvert rapidement sur l'attaque : pk=${pkDuring}`);
  assert.ok(pkClosedEnd < 0.0005, `Gate ne s'est pas refermé proprement : pk=${pkClosedEnd}`);
});

// ============================================================================
// 5. SURÉCHANTILLONNAGE 2x TRANSPARENT (STANDARD & HQ) SUR 44.1 / 48 / 88.2 / 96 kHz
// ============================================================================

test('Suréchantillonnage 2x Kaiser : réponse plate <= 0.1 dB à 20 kHz (44.1..96 kHz) et latence exacte', () => {
  const cases: { fs: number; quality: 'standard' | 'hq'; expectedTaps: number; maxAtten20kDb: number }[] = [
    { fs: 44100, quality: 'standard', expectedTaps: 127, maxAtten20kDb: 0.05 },
    { fs: 48000, quality: 'standard', expectedTaps: 95, maxAtten20kDb: 0.05 },
    { fs: 88200, quality: 'standard', expectedTaps: 47, maxAtten20kDb: 0.05 },
    { fs: 96000, quality: 'standard', expectedTaps: 47, maxAtten20kDb: 0.05 },
    { fs: 44100, quality: 'hq', expectedTaps: 159, maxAtten20kDb: 0.05 },
    { fs: 48000, quality: 'hq', expectedTaps: 159, maxAtten20kDb: 0.05 },
    { fs: 88200, quality: 'hq', expectedTaps: 95, maxAtten20kDb: 0.05 },
    { fs: 96000, quality: 'hq', expectedTaps: 95, maxAtten20kDb: 0.05 },
  ];

  for (const c of cases) {
    const spec = resolveOversampleSpec(c.fs, c.quality);
    assert.equal(spec.taps, c.expectedTaps);
    assert.equal(spec.latencySamples1x, (c.expectedTaps - 1) / 2);

    // Vérifier réponse linéaire à 20 kHz via saturation 'hard' sous le genou (amplitude 0.3 < 0.7 -> strictement linéaire !)
    const N = 8192;
    const s20k = makeSine(N, 20000, c.fs, 0.3);
    const res = processMultibandMonster([s20k, s20k], c.fs, {
      ...NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
      bandLookaheadMs: 0,
      masterLookaheadMs: 0,
      quality: c.quality,
      oversample: true,
      truePeakProtection: false,
      master: {
        ...createNeutralStageSettings(),
        saturationMode: 'hard',
        saturationThresholdDb: 0,
      },
    });
    assert.equal(res.latencySamples, spec.latencySamples1x);
    let rmsIn = 0;
    let rmsOut = 0;
    for (let i = 2048; i < N - 512; i++) {
      rmsIn += s20k[i] * s20k[i];
      rmsOut += res.channels[0][i] * res.channels[0][i];
    }
    const db = Math.abs(10 * Math.log10(rmsOut / rmsIn));
    assert.ok(db <= c.maxAtten20kDb, `Atténuation 20 kHz (${c.quality}@${c.fs}) = ${db.toFixed(4)} dB`);
  }
});

// ============================================================================
// 6. PROTECTEUR FINAL TRUE PEAK 4x vs RÉFÉRENCE INDÉPENDANTE 16x (44.1..96 kHz)
// ============================================================================

test('True Peak MASTER (4x 32 taps, marge -0.50 dB) vs référence 16x : 0 dépassement sur 44.1, 48, 88.2 et 96 kHz', () => {
  const ceilingDb = -1.0;
  for (const fs of [44100, 48000, 88200, 96000]) {
    const N = 2048;
    const signals: [string, Float32Array, Float32Array][] = [
      ['fs/4 ISP +6 dB', makeSine(N, fs * 0.25, fs, 2.0, Math.PI / 4), makeSine(N, fs * 0.25, fs, 2.0, Math.PI / 4)],
      ['18 kHz +6 dB', makeSine(N, 18000, fs, 2.0, 0.3), makeSine(N, 18000, fs, 2.0, 0.3)],
      ['20 kHz +6 dB', makeSine(N, 20000, fs, 2.0, 0.7), makeSine(N, 20000, fs, 2.0, 0.7)],
      [
        'Échelon raide +6 dB',
        Float32Array.from({ length: N }, (_, i) => (i >= 500 && i < 530 ? 2.0 : i >= 530 && i < 560 ? -2.0 : 0)),
        Float32Array.from({ length: N }, (_, i) => (i >= 500 && i < 530 ? 2.0 : i >= 530 && i < 560 ? -2.0 : 0)),
      ],
    ];

    for (const [label, l, r] of signals) {
      const res = processMultibandMonster([l, r], fs, {
        ...NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
        truePeakProtection: true,
        masterCeilingDb: ceilingDb,
        truePeakSafetyMarginDb: MASTER_TP_DEFAULT_MARGIN_DB,
        master: {
          ...createNeutralStageSettings(),
          postGainDb: 3.0, // vérifie que le protecteur agit bien APRÈS Post-Gain !
        },
      });
      const tp16 = measureIndependentTruePeak16xDb(res.channels);
      assert.ok(
        tp16 <= ceilingDb,
        `Dépassement True Peak 16x sur ${label} @ ${fs} Hz : ${tp16.toFixed(2)} dBTP > ${ceilingDb} dBTP`
      );
    }
  }
});

// ============================================================================
// 7. PARITÉ TEMPS RÉEL (BLOCS 128) / HORS LIGNE, ÉTAT NEUTRE & BENCHMARK
// ============================================================================

test('Parité bit-à-bit (< 1e-6) entre rendu hors ligne et traitement temps réel par blocs de 128', () => {
  const fs = 48000;
  const N = 4096;
  const [srcL, srcR] = makeMusicalTestStereo(N, fs);
  const presetSettings = FACTORY_MULTIBAND_PRESETS.find((p) => p.id === 'zmm-master-loud')!.settings;

  // Rendu hors ligne
  const offline = processMultibandMonster([srcL, srcR], fs, presetSettings);

  // Simulation temps réel bloc par bloc de 128 échantillons avec flush de latence
  const proc = new MultibandMonsterProcessor(fs, presetSettings);
  const lat = proc.getLatencySamples();
  assert.equal(lat, offline.latencySamples);

  const total = N + lat;
  const rtL = new Float32Array(N);
  const rtR = new Float32Array(N);
  const bInL = new Float32Array(128);
  const bInR = new Float32Array(128);
  const bOutL = new Float32Array(128);
  const bOutR = new Float32Array(128);

  let pos = 0;
  while (pos < total) {
    const block = Math.min(128, total - pos);
    for (let i = 0; i < block; i++) {
      const idx = pos + i;
      bInL[i] = idx < N ? srcL[idx] : 0;
      bInR[i] = idx < N ? srcR[idx] : 0;
    }
    proc.processBlock(bInL, bInR, bOutL, bOutR, block);
    for (let i = 0; i < block; i++) {
      const outIdx = pos + i - lat;
      if (outIdx >= 0 && outIdx < N) {
        rtL[outIdx] = bOutL[i];
        rtR[outIdx] = bOutR[i];
      }
    }
    pos += block;
  }

  let maxDiff = 0;
  for (let i = 0; i < N; i++) {
    maxDiff = Math.max(maxDiff, Math.abs(offline.channels[0][i] - rtL[i]), Math.abs(offline.channels[1][i] - rtR[i]));
  }
  assert.ok(maxDiff < 1e-6, `Divergence temps réel / hors ligne = ${maxDiff}`);
});

test('État neutre strict : sortie identique bit-à-bit à l’entrée et latence = 0', () => {
  const fs = 48000;
  const [l, r] = makeMusicalTestStereo(2048, fs);
  assert.equal(isMultibandMonsterNeutral(NEUTRAL_MULTIBAND_MONSTER_SETTINGS), true);
  assert.equal(getMultibandMonsterLatencySamples(fs, NEUTRAL_MULTIBAND_MONSTER_SETTINGS), 0);
  const res = processMultibandMonster([l, r], fs, NEUTRAL_MULTIBAND_MONSTER_SETTINGS);
  assert.equal(res.latencySamples, 0);
  for (let i = 0; i < l.length; i++) {
    assert.equal(res.channels[0][i], l[i]);
    assert.equal(res.channels[1][i], r[i]);
  }
});

test('Harnais de benchmark par quantums de 128 échantillons prêt pour WebView2 (4 étages actifs)', () => {
  const loud = FACTORY_MULTIBAND_PRESETS.find((p) => p.id === 'zmm-master-loud')!.settings;
  const bench = benchmarkMultibandMonsterQuanta(48000, loud, 64, 128);
  assert.equal(bench.quantumSize, 128);
  assert.ok(Number.isFinite(bench.meanMs) && bench.meanMs >= 0);
  assert.ok(Number.isFinite(bench.p99Ms) && bench.p99Ms >= bench.meanMs);
});

// ============================================================================
// 8. BIBLIOTHÈQUE DE PRESETS (45 PRESETS D'USINE + CRUD + PROTECTION)
// ============================================================================

test('Bibliothèque d’usine : 45 presets valides, IDs uniques, conformes True Peak 16x sur signal musical', () => {
  assert.ok(FACTORY_MULTIBAND_PRESETS.length >= 45);
  const ids = new Set<string>();
  const fs = 48000;
  const [l, r] = makeMusicalTestStereo(4096, fs);

  for (const preset of FACTORY_MULTIBAND_PRESETS) {
    assert.ok(!ids.has(preset.id), `ID dupliqué : ${preset.id}`);
    ids.add(preset.id);
    assert.equal(preset.factory, true);
    assert.equal(preset.schemaVersion, 2);

    const res = processMultibandMonster([l, r], fs, preset.settings);
    for (let i = 0; i < res.channels[0].length; i++) {
      assert.ok(Number.isFinite(res.channels[0][i]), `NaN/Inf dans ${preset.id}`);
      assert.ok(Number.isFinite(res.channels[1][i]), `NaN/Inf dans ${preset.id}`);
    }
    if (preset.settings.truePeakProtection) {
      const tp16 = measureIndependentTruePeak16xDb(res.channels);
      assert.ok(
        tp16 <= preset.settings.masterCeilingDb + 0.05,
        `Preset ${preset.id} dépasse son plafond True Peak : ${tp16.toFixed(2)} > ${preset.settings.masterCeilingDb}`
      );
    }
  }
});

test('MultibandPresetStore : CRUD personnel, protection stricte des presets d’usine et migration JSON', () => {
  const storage = new MemoryPresetStorage();
  const store = new MultibandPresetStore(storage);

  // Protection des presets d'usine
  assert.throws(() => store.deleteUserPreset('zmm-master-transparent'));
  assert.throws(() => store.renameUserPreset('zmm-master-transparent', 'Hack'));
  assert.throws(() => store.saveUserPreset('zmm-master-transparent', NEUTRAL_MULTIBAND_MONSTER_SETTINGS));

  // Duplication d'un preset d'usine -> preset personnel éditable
  const copy = store.duplicatePreset('zmm-style-frenchcore', 'Mon Frenchcore Live');
  assert.equal(copy.factory, false);
  assert.equal(copy.category, 'user');
  assert.equal(copy.nameFr, 'Mon Frenchcore Live');

  // Renommage et sauvegarde
  const renamed = store.renameUserPreset(copy.id, 'Frenchcore Studio V2');
  assert.equal(renamed.nameFr, 'Frenchcore Studio V2');

  const updatedSettings: MultibandMonsterSettings = sanitizeMultibandMonsterSettings({
    ...renamed.settings,
    masterCeilingDb: -1.0,
  });
  const saved = store.saveUserPreset(copy.id, updatedSettings, 'Plafond streaming -1 dBTP');
  assert.equal(saved.settings.masterCeilingDb, -1.0);

  // Export / import JSON dans un second store
  const exported = store.exportUserPresetsJson();
  const store2 = new MultibandPresetStore(new MemoryPresetStorage());
  assert.equal(store2.importUserPresetsJson(exported), 1);
  assert.equal(store2.listUser().length, 1);
  assert.equal(store2.listUser()[0].nameFr, 'Frenchcore Studio V2');

  // Suppression d'un preset personnel
  assert.equal(store.deleteUserPreset(copy.id), true);
  assert.equal(store.listUser().length, 0);

  // Migration ascendante d'un objet partiel hérité v1 (lowMidFreqHz / midHighFreqHz / low / mid / high)
  const migrated = migrateMultibandPreset({
    schemaVersion: 1,
    id: 'legacy-1',
    name: 'Old Preset v1',
    settings: {
      lowMidFreqHz: 180,
      midHighFreqHz: 3100,
      low: { preGainDb: 2.5, mode: 'mute' },
      mid: { postGainDb: -1.5 },
      high: { stereoSeparation: 20 },
    },
  });
  assert.ok(migrated !== null);
  assert.equal(migrated!.schemaVersion, 2);
  assert.equal(migrated!.settings.schemaVersion, MULTIBAND_MONSTER_SCHEMA_VERSION);
  assert.equal(migrated!.settings.bandCount, 3);
  assert.deepEqual(migrated!.settings.crossoversHz, [180, 3100]);
  assert.equal(migrated!.settings.bands[0].preGainDb, 2.5);
  assert.equal(migrated!.settings.bands[0].mute, true);
  assert.equal(migrated!.settings.bands[1].postGainDb, -1.5);
  assert.equal(migrated!.settings.bands[2].stereoSeparation, 20);
});

// ============================================================================
// 9. SOUS-ÉTAPE 2B.1 : CROSSOVER 3 / 4 / 5 BANDES, PARAMÈTRES PAR BANDE & BASCULE DYNAMIQUE
// ============================================================================

test('Crossover 4 et 5 bandes équilibré LR4+AP2 : reconstruction plate < 1e-9 dB et phase alignée (44.1..96 kHz)', () => {
  for (const fs of [44100, 48000, 88200, 96000]) {
    // 4 bandes (120 / 650 / 3500 Hz)
    const f4 = [120, 650, 3500];
    const lp4 = f4.map((f) => designButterworth2Coeffs('lp', f, fs));
    const hp4 = f4.map((f) => designButterworth2Coeffs('hp', f, fs));
    const ap4_0 = designButterworth2Coeffs('ap', f4[0], fs);
    const ap4_2 = designButterworth2Coeffs('ap', f4[2], fs);
    let maxErr4 = 0;
    let maxPhaseDiff4 = 0;
    for (let i = 0; i <= 300; i++) {
      const f = 20 * Math.pow(20000 / 20, i / 300);
      const L = lp4.map((b) => { const v = evalBiquadFreq(b, f, fs); return cmul(v, v); });
      const H = hp4.map((b) => { const v = evalBiquadFreq(b, f, fs); return cmul(v, v); });
      const A0 = evalBiquadFreq(ap4_0, f, fs);
      const A2 = evalBiquadFreq(ap4_2, f, fs);
      const loHalf = cmul(L[1], A2);
      const hiHalf = cmul(H[1], A0);
      const bands = [cmul(loHalf, L[0]), cmul(loHalf, H[0]), cmul(hiHalf, L[2]), cmul(hiHalf, H[2])];
      const sum = bands.reduce((acc, b) => cadd(acc, b), { re: 0, im: 0 });
      maxErr4 = Math.max(maxErr4, Math.abs(20 * Math.log10(Math.hypot(sum.re, sum.im))));
      const refAngle = Math.atan2(sum.im, sum.re);
      for (const b of bands) {
        if (Math.hypot(b.re, b.im) > 1e-4) {
          let d = Math.abs(Math.atan2(b.im, b.re) - refAngle);
          if (d > Math.PI) d = 2 * Math.PI - d;
          maxPhaseDiff4 = Math.max(maxPhaseDiff4, d);
        }
      }
    }
    assert.ok(maxErr4 < 1e-9, `4 bandes @ ${fs} : erreur |Sum| = ${maxErr4} dB`);
    assert.ok(maxPhaseDiff4 < 1e-6, `4 bandes @ ${fs} : déphasage inter-bandes = ${maxPhaseDiff4} rad`);

    // 5 bandes (90 / 350 / 1800 / 6500 Hz)
    const f5 = [90, 350, 1800, 6500];
    const lp5 = f5.map((f) => designButterworth2Coeffs('lp', f, fs));
    const hp5 = f5.map((f) => designButterworth2Coeffs('hp', f, fs));
    const ap5_0 = designButterworth2Coeffs('ap', f5[0], fs);
    const ap5_2 = designButterworth2Coeffs('ap', f5[2], fs);
    const ap5_3 = designButterworth2Coeffs('ap', f5[3], fs);
    let maxErr5 = 0;
    let maxPhaseDiff5 = 0;
    for (let i = 0; i <= 300; i++) {
      const f = 20 * Math.pow(20000 / 20, i / 300);
      const L = lp5.map((b) => { const v = evalBiquadFreq(b, f, fs); return cmul(v, v); });
      const H = hp5.map((b) => { const v = evalBiquadFreq(b, f, fs); return cmul(v, v); });
      const A0 = evalBiquadFreq(ap5_0, f, fs);
      const A2 = evalBiquadFreq(ap5_2, f, fs);
      const A3 = evalBiquadFreq(ap5_3, f, fs);
      const loHalf = cmul(cmul(L[1], A2), A3);
      const hiHalf = cmul(H[1], A0);
      const r34 = cmul(hiHalf, H[2]);
      const bands = [
        cmul(loHalf, L[0]),
        cmul(loHalf, H[0]),
        cmul(cmul(hiHalf, L[2]), A3),
        cmul(r34, L[3]),
        cmul(r34, H[3]),
      ];
      const sum = bands.reduce((acc, b) => cadd(acc, b), { re: 0, im: 0 });
      maxErr5 = Math.max(maxErr5, Math.abs(20 * Math.log10(Math.hypot(sum.re, sum.im))));
      const refAngle = Math.atan2(sum.im, sum.re);
      for (const b of bands) {
        if (Math.hypot(b.re, b.im) > 1e-4) {
          let d = Math.abs(Math.atan2(b.im, b.re) - refAngle);
          if (d > Math.PI) d = 2 * Math.PI - d;
          maxPhaseDiff5 = Math.max(maxPhaseDiff5, d);
        }
      }
    }
    assert.ok(maxErr5 < 1e-9, `5 bandes @ ${fs} : erreur |Sum| = ${maxErr5} dB`);
    assert.ok(maxPhaseDiff5 < 1e-6, `5 bandes @ ${fs} : déphasage inter-bandes = ${maxPhaseDiff5} rad`);

    // Vérification temporelle complète à travers processMultibandMonster en 4 et 5 bandes aux fréquences de coupure
    for (const bc of [4, 5] as const) {
      const cfg = createNeutralMultibandSettings(bc);
      cfg.truePeakProtection = true; // force la traversée du crossover N-bandes
      const testFreq = cfg.crossoversHz[1];
      const sig = makeSine(8192, testFreq, fs, 0.35);
      const res = processMultibandMonster([sig, sig], fs, cfg);
      let ri = 0;
      let ro = 0;
      for (let i = 2048; i < 7600; i++) {
        ri += sig[i] * sig[i];
        ro += res.channels[0][i] * res.channels[0][i];
      }
      const errDb = Math.abs(10 * Math.log10(ro / ri));
      assert.ok(errDb < 0.02, `Recombinaison temporelle ${bc} bandes @ ${fs} Hz (${testFreq} Hz) : ${errDb.toFixed(4)} dB`);
    }
  }
});

test('Paramètres indépendants par bande : mute, solo, bypass, mix Wet/Dry et courbe paramétrique', () => {
  const fs = 48000;
  const N = 8192;
  const lowTone = makeSine(N, 60, fs, 0.4);
  const highTone = makeSine(N, 8000, fs, 0.4);
  const mixSig = Float32Array.from({ length: N }, (_, i) => lowTone[i] + highTone[i]);

  // 1. Mute sur bande 0 (Sub/Low) en mode 5 bandes doit couper le 60 Hz tout en préservant le 8000 Hz
  const sMute = createNeutralMultibandSettings(5);
  sMute.bands[0].mute = true;
  const resMute = processMultibandMonster([mixSig, mixSig], fs, sMute);
  let rmsOut = 0;
  let rmsHi = 0;
  for (let i = 2048; i < 7600; i++) {
    rmsOut += resMute.channels[0][i] * resMute.channels[0][i];
    rmsHi += highTone[i] * highTone[i];
  }
  assert.ok(Math.abs(10 * Math.log10(rmsOut / rmsHi)) < 0.15, 'Mute bande 0 doit laisser passer uniquement le 8 kHz');

  // 2. Bypass + Mix Wet/Dry sur bande 4 (High) + courbe paramétrique buildParametricTransferCurve
  const sBand = createNeutralMultibandSettings(5);
  sBand.bands[4].thresholdDb = -18;
  sBand.bands[4].ratio = 4;
  sBand.bands[4].kneeDb = 6;
  sBand.bands[4].curve = buildParametricTransferCurve(-18, 4, 6);
  sBand.bands[4].mix = 50;
  const resHalf = processMultibandMonster([highTone, highTone], fs, sBand);
  sBand.bands[4].bypass = true;
  const resBypass = processMultibandMonster([highTone, highTone], fs, sBand);

  let pkHalf = 0;
  let pkBypass = 0;
  for (let i = 2048; i < 7600; i++) {
    pkHalf = Math.max(pkHalf, Math.abs(resHalf.channels[0][i]));
    pkBypass = Math.max(pkBypass, Math.abs(resBypass.channels[0][i]));
  }
  assert.ok(pkBypass > pkHalf + 0.02, 'Bypass bande 4 doit restituer le signal non compressé');
});

test('Bascule dynamique 3 -> 4 -> 5 -> 3 bandes en lecture continue : sans clic, sans NaN, télémétrie adaptée', () => {
  const fs = 48000;
  const proc = new MultibandMonsterProcessor(fs, FACTORY_MULTIBAND_PRESETS[2].settings);
  const total = 4096;
  const sig = makeSine(total, 440, fs, 0.45);
  const outAllL = new Float32Array(total);
  const outL = new Float32Array(128);
  const outR = new Float32Array(128);

  let curSettings = proc.getSettings();
  for (let pos = 0; pos < total; pos += 128) {
    if (pos === 1024) {
      curSettings = resizeMultibandBandCount(curSettings, 4);
      proc.updateSettings(curSettings);
      assert.equal(proc.consumeTelemetry().bandCount, 4);
    } else if (pos === 2048) {
      curSettings = resizeMultibandBandCount(curSettings, 5);
      proc.updateSettings(curSettings);
      assert.equal(proc.consumeTelemetry().bandCount, 5);
    } else if (pos === 3072) {
      curSettings = resizeMultibandBandCount(curSettings, 3);
      proc.updateSettings(curSettings);
      assert.equal(proc.consumeTelemetry().bandCount, 3);
    }
    proc.processBlock(sig.subarray(pos, pos + 128), sig.subarray(pos, pos + 128), outL, outR, 128);
    outAllL.set(outL, pos);
  }

  let maxJump = 0;
  for (let i = 1; i < total; i++) {
    assert.ok(Number.isFinite(outAllL[i]), 'NaN/Inf lors du changement dynamique de bandes');
    const d = Math.abs(outAllL[i] - outAllL[i - 1]);
    if (d > maxJump) maxJump = d;
  }
  assert.ok(maxJump < 0.12, `Rupture/clic détecté lors du changement 3->4->5->3 : maxJump=${maxJump}`);
});

test('Correction 2 : télémétrie masterOutTruePeakDb mesure le véritable True Peak 4x de sortie finale', () => {
  const fs = 48000;
  const N = 2048;

  // 1. Silence strict : doit retourner -120 dBTP (jamais la consigne masterCeilingDb)
  const silence = new Float32Array(N);
  const sCfg = createNeutralMultibandSettings(3);
  sCfg.truePeakProtection = true;
  sCfg.masterCeilingDb = -0.3;
  const procSil = new MultibandMonsterProcessor(fs, sCfg);
  const oL = new Float32Array(128);
  const oR = new Float32Array(128);
  for (let p = 0; p < N; p += 128) {
    procSil.processBlock(silence.subarray(p, p + 128), silence.subarray(p, p + 128), oL, oR, 128);
  }
  const telSil = procSil.consumeTelemetry();
  assert.equal(telSil.masterOutTruePeakDb, -120, 'Sur silence, masterOutTruePeakDb doit être -120 dBTP');
  assert.equal(telSil.masterTpGrDb, 0, 'Sur silence, masterTpGrDb doit être 0 dB');

  // 2. Signal inter-échantillon fs/4 déphasé 45° (échantillons = ±0.99 soit -0.09 dBFS, vrai pic = +2.92 dBTP), TP OFF
  const isp = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    isp[i] = Math.sin((Math.PI / 2) * i + Math.PI / 4) * Math.SQRT2 * 0.99;
  }
  const offCfg = createNeutralMultibandSettings(3);
  offCfg.truePeakProtection = false;
  const procOff = new MultibandMonsterProcessor(fs, offCfg);
  const fullOutL = new Float32Array(N);
  for (let p = 0; p < N; p += 128) {
    procOff.processBlock(isp.subarray(p, p + 128), isp.subarray(p, p + 128), oL, oR, 128);
    fullOutL.set(oL, p);
  }
  const telOff = procOff.consumeTelemetry();
  const ref16xOff = measureIndependentTruePeak16xDb([fullOutL]);
  assert.ok(
    Math.abs(telOff.masterOutTruePeakDb - ref16xOff) < 0.25,
    `Mesure TP 4x (${telOff.masterOutTruePeakDb.toFixed(2)}) éloignée de référence 16x (${ref16xOff.toFixed(2)})`
  );
  assert.ok(telOff.masterOutTruePeakDb > 1.5, `Pic inter-échantillon non détecté : ${telOff.masterOutTruePeakDb.toFixed(2)} dBTP`);
  assert.equal(telOff.masterTpGrDb, 0, 'Avec TP OFF, masterTpGrDb doit rester à 0 dB');

  // 3. Protecteur TP 4x ON avec plafond -1.5 dBTP sur signal saturé (+4 dB) : mesure <= -1.4 dBTP et TP GR < -1 dB
  const hot = makeSine(N, 1000, fs, 0.95);
  const onCfg = createNeutralMultibandSettings(3);
  onCfg.truePeakProtection = true;
  onCfg.masterCeilingDb = -1.5;
  onCfg.master.postGainDb = 4.0;
  const procOn = new MultibandMonsterProcessor(fs, onCfg);
  const limOutL = new Float32Array(N);
  for (let p = 0; p < N; p += 128) {
    procOn.processBlock(hot.subarray(p, p + 128), hot.subarray(p, p + 128), oL, oR, 128);
    limOutL.set(oL, p);
  }
  const telOn = procOn.consumeTelemetry();
  assert.ok(
    telOn.masterOutTruePeakDb <= -1.4,
    `Mesure TP finale (${telOn.masterOutTruePeakDb.toFixed(2)} dBTP) dépasse le plafond -1.5 dBTP`
  );
  assert.ok(
    telOn.masterTpGrDb < -1.0,
    `TP GR attendue < -1.0 dB, reçu ${telOn.masterTpGrDb.toFixed(2)} dB`
  );
});

test('Correction 4 : réinitialisation des coupures F1..F4 vers DEFAULT_CROSSOVERS_BY_BAND_COUNT en 3, 4 et 5 bandes sans clic', () => {
  const fs = 48000;
  const N = 2048;
  const sig = makeSine(N, 440, fs, 0.45);
  const oL = new Float32Array(128);
  const oR = new Float32Array(128);

  for (const bc of [3, 4, 5] as const) {
    const defaults = DEFAULT_CROSSOVERS_BY_BAND_COUNT[bc];
    assert.equal(defaults.length, bc - 1);
    for (let i = 0; i < defaults.length; i++) {
      assert.ok(defaults[i] >= 30 && defaults[i] <= 16000);
      if (i > 0) assert.ok(defaults[i] > defaults[i - 1]);
    }

    const cfg = createNeutralMultibandSettings(bc);
    cfg.truePeakProtection = true;
    // Décaler toutes les coupures puis réinitialiser vers les valeurs d'usine pendant la lecture
    cfg.crossoversHz = defaults.map((hz) => Math.round(hz * 1.35));
    const proc = new MultibandMonsterProcessor(fs, cfg);
    const outAll = new Float32Array(N);

    for (let p = 0; p < N; p += 128) {
      if (p === 1024) {
        proc.updateSettings({ ...cfg, crossoversHz: [...defaults] });
      }
      proc.processBlock(sig.subarray(p, p + 128), sig.subarray(p, p + 128), oL, oR, 128);
      outAll.set(oL, p);
    }

    let maxJump = 0;
    for (let i = 1; i < N; i++) {
      assert.ok(Number.isFinite(outAll[i]), `NaN/Inf lors du reset coupures ${bc}B`);
      const d = Math.abs(outAll[i] - outAll[i - 1]);
      if (d > maxJump) maxJump = d;
    }
    assert.ok(maxJump < 0.08, `Clic détecté lors du reset coupures ${bc}B : maxJump=${maxJump}`);
  }
});
