import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  bandsDefault,
  compressorGainReductionDb,
  compressorTransferDb,
  dynamics,
  equalize,
  type Dynamics,
} from '../audio/advancedDsp';
import { DEFAULT_TRANSIENT_SETTINGS, renderTransientSlice } from '../audio/transientShaperDsp';
import { hydrateRackParams } from '../audio/rackManagedBinding';

const ADV_PATH = path.resolve(process.cwd(), 'src/components/AdvancedEffects.tsx');
const DYN_GRAPH_PATH = path.resolve(process.cwd(), 'src/components/DynamicsPeakGraph.tsx');
const TRANSIENT_PATH = path.resolve(process.cwd(), 'src/components/TransientModal.tsx');

const advSrc = fs.readFileSync(ADV_PATH, 'utf8');
const dynGraphSrc = fs.readFileSync(DYN_GRAPH_PATH, 'utf8');
const transientSrc = fs.readFileSync(TRANSIENT_PATH, 'utf8');

test('Étape 3.1 - Z-Égaliseur : potards de fréquence colorés sous faders, numéro de bande, barre Q et préservation rackManaged', () => {
  assert.ok(advSrc.includes('zonyx-band-freq-knob'));
  assert.ok(advSrc.includes('zonyx-band-num'));
  assert.ok(advSrc.includes('zonyx-eq-selected-bar'));
  assert.ok(advSrc.includes('zonyx-eq-q-inline'));
  assert.ok(advSrc.includes('logarithmic: true'));
  // Préservation des chemins autonome et rackManaged
  assert.ok(advSrc.includes('props.rackManaged'));
  assert.ok(advSrc.includes('syncRackManagedSlot('));

  // Vérification DSP réelle : déplacement horizontal de fréquence + gain + Q
  const sr = 48000;
  const bands = bandsDefault(sr);
  bands[2] = { ...bands[2], frequency: 800, gainDb: 6, q: 2.5 };
  const sig = new Float32Array(2048);
  for (let i = 0; i < sig.length; i++) sig[i] = 0.25 * Math.sin((2 * Math.PI * 800 * i) / sr);
  const out = equalize([sig], sr, bands);
  const rmsIn = Math.sqrt(sig.reduce((s, x) => s + x * x, 0) / sig.length);
  const rmsOut = Math.sqrt(out[0].reduce((s, x) => s + x * x, 0) / out[0].length);
  assert.ok(rmsOut > rmsIn * 1.4, 'Un boost +6 dB à 800 Hz doit amplifier significativement le sinus 800 Hz');
});

test('Étape 3.1 - Z-Limit/Comp : distinction Limiteur/Compresseur, HUD IN/OUT/GR réel et createVisualLoop', () => {
  assert.ok(advSrc.includes('zonyx-dyn-hud'));
  assert.ok(advSrc.includes('zonyx-dyn-mode-pill'));
  assert.ok(advSrc.includes('dynMeterRefs'));
  assert.ok(dynGraphSrc.includes('meterRefs'));
  assert.ok(dynGraphSrc.includes('createVisualLoop('));
  assert.ok(dynGraphSrc.includes('resolveVisualQualityBudget('));
  assert.equal(dynGraphSrc.includes('requestAnimationFrame('), false);

  // Vérification DSP réelle : Limiteur vs Compresseur et réduction de gain réelle > 0
  const sr = 48000;
  const sig = new Float32Array(4096);
  for (let i = 0; i < sig.length; i++) sig[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / sr);

  const limParams: Dynamics = { mode: 'limiter', input: 6, ceiling: -3, threshold: 0, ratio: 1, knee: 0, attack: 0, release: 80, makeup: 0 };
  const limRes = dynamics([sig], sr, limParams);
  const maxLimGr = Math.max(...limRes.trace.reduction);
  assert.ok(maxLimGr > 3.0, 'Le limiteur doit produire une réduction de gain réelle mesurée');

  const compParams: Dynamics = { mode: 'compressor', input: 0, ceiling: 0, threshold: -12, ratio: 4, knee: 6, attack: 5, release: 100, makeup: 0 };
  const compRes = dynamics([sig], sr, compParams);
  const maxCompGr = Math.max(...compRes.trace.reduction);
  assert.ok(maxCompGr > 2.0, 'Le compresseur doit produire une réduction de gain réelle mesurée');
});

test('Étape 3.1 - Z-Transient : ergonomie Attaque/Sustain/Relâch., visualQuality.ts et compatibilité des paramètres', () => {
  assert.ok(transientSrc.includes('createVisualLoop('));
  assert.ok(transientSrc.includes('resolveVisualQualityBudget('));
  assert.equal(transientSrc.includes('requestAnimationFrame('), false);
  assert.ok(
    transientSrc.includes('tx("Relâch.", "Release", lang)') ||
      transientSrc.includes("lang === 'fr' ? 'Relâch.' : 'Release'")
  );
  assert.ok(transientSrc.includes('attachRackTelemetryListener('));

  // Compatibilité stricte des paramètres existants (speed conservé)
  const hydrated = hydrateRackParams(
    DEFAULT_TRANSIENT_SETTINGS as unknown as Record<string, unknown>,
    { attack: 45, sustain: -30, speed: 140, mix: 80 }
  );
  assert.equal(hydrated.attack, 45);
  assert.equal(hydrated.sustain, -30);
  assert.equal(hydrated.speed, 140);
  assert.equal(hydrated.mix, 80);

  // Vérification DSP réelle inchangée
  const sr = 48000;
  const sig = new Float32Array(4096);
  for (let i = 200; i < 600; i++) sig[i] = 0.6 * Math.exp(-(i - 200) / 80);
  const out = renderTransientSlice([sig], sr, {
    ...DEFAULT_TRANSIENT_SETTINGS,
    attack: 60,
    sustain: -20,
    speed: 120,
  });
  assert.equal(out[0].length, sig.length);
  assert.ok(out[0].every(Number.isFinite));
});

test('Étape 3.1 - Fidélité numérique exacte de compressorTransferDb() vs dynamics() (Hard Knee, Soft Knee, Ratios 2:1 / 4:1 / 10:1, Makeup & Ceiling)', () => {
  const sr = 48000;
  // Helper: niveau DC constant pour vérifier le régime établi exact de dynamics() sans déviation d'enveloppe
  const measureSteadyOutDb = (inDb: number, p: Dynamics): number => {
    const amp = 10 ** (inDb / 20);
    const sig = new Float32Array(sr); // 1 s pour convergence totale de l'enveloppe
    sig.fill(amp);
    const res = dynamics([sig], sr, p);
    const tail = Math.abs(res.channels[0][sr - 1]);
    return 20 * Math.log10(Math.max(1e-12, tail));
  };

  // 1. Hard Knee (knee = 0 dB) à Ratios 2:1, 4:1, 10:1
  for (const ratio of [2, 4, 10]) {
    const p: Dynamics = {
      mode: 'compressor',
      input: 0,
      ceiling: 0,
      threshold: -18,
      ratio,
      knee: 0,
      attack: 0,
      release: 10,
      makeup: 0,
    };
    // Sous le seuil (-30 dB) -> 1:1 exact
    assert.ok(Math.abs(compressorTransferDb(-30, p) - -30) < 1e-6);
    assert.ok(Math.abs(measureSteadyOutDb(-30, p) - compressorTransferDb(-30, p)) < 0.01);
    // Au seuil exact (-18 dB) -> coude anguleux, GR = 0 dB
    assert.equal(compressorGainReductionDb(-18, p), 0);
    // Au-dessus du seuil (-6 dB, over = +12 dB) -> sortie = -18 + 12 / ratio
    const expectedAbove = -18 + 12 / ratio;
    assert.ok(Math.abs(compressorTransferDb(-6, p) - expectedAbove) < 1e-6);
    assert.ok(Math.abs(measureSteadyOutDb(-6, p) - expectedAbove) < 0.01);
  }

  // 2. Soft Knee (knee = 6 dB et 18 dB) : transition quadratique lisse au seuil exact
  for (const knee of [6, 18]) {
    const p: Dynamics = {
      mode: 'compressor',
      input: 0,
      ceiling: 0,
      threshold: -18,
      ratio: 4,
      knee,
      attack: 0,
      release: 10,
      makeup: 0,
    };
    const atThreshold = compressorTransferDb(-18, p);
    const steadyAtThreshold = measureSteadyOutDb(-18, p);
    // En Soft Knee au seuil exact : GR = (1/4 - 1) * (knee/2)^2 / (2*knee) = -0.75 * knee / 8 < 0
    assert.ok(atThreshold < -18, `Soft Knee ${knee} dB doit arrondir sous -18 dB au seuil`);
    assert.ok(Math.abs(steadyAtThreshold - atThreshold) < 0.01, `Parité exacte DSP/Courbe Soft Knee ${knee} dB`);
    // Aux bornes du knee (T - K/2 et T + K/2), raccordement C1 exact
    assert.ok(Math.abs(compressorGainReductionDb(-18 - knee / 2, p)) < 1e-9);
    assert.ok(Math.abs(compressorGainReductionDb(-18 + knee / 2, p) - (1 / 4 - 1) * (knee / 2)) < 1e-9);
  }

  // 3. Makeup Gain (+14 dB) et Safety Ceiling (-2 dBFS)
  const pMk: Dynamics = {
    mode: 'compressor',
    input: 0,
    ceiling: -2,
    threshold: -18,
    ratio: 4,
    knee: 6,
    attack: 0,
    release: 10,
    makeup: 14,
  };
  assert.ok(Math.abs(compressorTransferDb(-2, pMk) - -2) < 1e-6, 'Le plafond Ceiling -2 dBFS borne la courbe');
  assert.ok(Math.abs(measureSteadyOutDb(-2, pMk) - compressorTransferDb(-2, pMk)) < 0.01);
});

test('Étape 3.1 - Courbe de transfert superposée sur DynamicsPeakGraph (style Fruity Limiter) sans Worklet dupliqué', () => {
  assert.ok(dynGraphSrc.includes('compressorTransferDb('));
  assert.ok(dynGraphSrc.includes('createVisualLoop('));
  assert.ok(dynGraphSrc.includes('resolveVisualQualityBudget('));
  assert.equal(dynGraphSrc.includes('requestAnimationFrame('), false);
  assert.equal(dynGraphSrc.includes('createWorkletNode'), false, 'Ne doit pas créer de second Worklet');
  assert.ok(dynGraphSrc.includes('maxGrDb'));
});
