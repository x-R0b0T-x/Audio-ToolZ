import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  findModulePreset,
  getModulePresets,
  MODULE_PRESET_LIBRARY,
  resolveRackSlotMixForPreset,
} from './modulePresetLibrary';
import {
  MASTERING_CHAIN_FAMILIES,
  MASTERING_PRESETS,
} from './masteringPresets';
import {
  REALTIME_MASTERING_ADAPTERS,
  type RealtimeMasteringEffectId,
} from './masteringRackController';
import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
} from './masteringExportPipeline';

const SAMPLE_RATE = 44100;

const ALL_15_MODULES: RealtimeMasteringEffectId[] = [
  'maximizer',
  'bass-control',
  'unlimiter',
  'eq',
  'compressor',
  'limiter',
  'softclip',
  'stereo',
  'transient',
  'deesser',
  'reviver',
  'chorus',
  'flanger',
  'echo',
  'reverb',
];

function makeTestAudio(length = 4096): Float32Array[] {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    // Percussive envelope + multi-band content (sub, mids, sibilance highs)
    const beatEnv = 0.25 + 0.75 * Math.exp(-((i % 1024) / 260));
    left[i] =
      beatEnv *
      (0.35 * Math.sin(2 * Math.PI * 75 * t) +
        0.22 * Math.sin(2 * Math.PI * 440 * t) +
        0.18 * Math.sin(2 * Math.PI * 6200 * t));
    right[i] =
      beatEnv *
      (0.35 * Math.sin(2 * Math.PI * 75 * t + 0.2) +
        0.24 * Math.sin(2 * Math.PI * 520 * t + 0.15) +
        0.16 * Math.sin(2 * Math.PI * 6800 * t + 0.4));
  }
  return [left, right];
}

function maxAbsDiff(a: Float32Array[], b: Float32Array[]): number {
  let m = 0;
  for (let c = 0; c < a.length; c++) {
    for (let i = 0; i < a[c].length; i++) {
      const d = Math.abs(a[c][i] - b[c][i]);
      if (d > m) m = d;
    }
  }
  return m;
}

test('LOT 6.5 — Every one of the 15 Z-Mastering modules has Neutral + at least 15 categorized presets with FR/EN descriptions', () => {
  for (const eff of ALL_15_MODULES) {
    const list = getModulePresets(eff);
    assert.ok(list.length >= 16, `[${eff}] expected >= 16 entries (neutral + 15 presets), got ${list.length}`);
    assert.equal(list[0].id, 'neutral', `[${eff}] first entry must be neutral`);
    assert.equal(list[0].isNeutral, true);

    const seenIds = new Set<string>();
    const nonNeutral = list.filter((p) => !p.isNeutral);
    assert.ok(nonNeutral.length >= 15, `[${eff}] expected >= 15 calibrated presets`);
    for (const preset of nonNeutral) {
      assert.ok(!seenIds.has(preset.id), `[${eff}] duplicate preset id: ${preset.id}`);
      seenIds.add(preset.id);
      assert.ok(preset.labelFr.length >= 3, `[${eff}/${preset.id}] missing labelFr`);
      assert.ok(preset.labelEn.length >= 3, `[${eff}/${preset.id}] missing labelEn`);
      assert.ok((preset.categoryFr ?? '').length >= 3, `[${eff}/${preset.id}] missing categoryFr`);
      assert.ok((preset.categoryEn ?? '').length >= 3, `[${eff}/${preset.id}] missing categoryEn`);
      assert.ok((preset.descriptionFr ?? '').length >= 10, `[${eff}/${preset.id}] missing descriptionFr`);
      assert.ok((preset.descriptionEn ?? '').length >= 10, `[${eff}/${preset.id}] missing descriptionEn`);
      assert.equal(findModulePreset(eff, preset.id)?.id, preset.id);
    }
  }
  // Legacy alias 'filter' maps cleanly to limiter presets
  assert.equal(MODULE_PRESET_LIBRARY.filter.length, MODULE_PRESET_LIBRARY.limiter.length);
});

test('LOT 6.5 — Real DSP verification: presets produce finite, audible processing distinct from Neutral across all 15 modules', async () => {
  const audio = makeTestAudio(32768);

  for (const eff of ALL_15_MODULES) {
    const presets = getModulePresets(eff).filter((p) => !p.isNeutral);
    // Test 3 representative presets per module (first, middle, last) through real exportMasteringPipeline + Worklet adapter
    const samplesToTest = [presets[0], presets[Math.floor(presets.length / 2)], presets[presets.length - 1]];

    for (const preset of samplesToTest) {
      // 1. Worklet adapter message must be well-formed
      const msg = REALTIME_MASTERING_ADAPTERS[eff].toWorkletMessage(preset.params);
      assert.ok(msg && typeof msg === 'object', `[${eff}/${preset.id}] invalid worklet message`);

      // 2. Real DSP processing must yield finite samples AND audible change vs neutral
      const res = await exportMasteringPipeline(audio, SAMPLE_RATE, {
        version: MASTERING_EXPORT_SCHEMA_VERSION,
        pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
        slots: [{ uid: `t-${eff}`, effect: eff, enabled: true, mix: 100, params: preset.params }],
        post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
        bitDepth: 32,
        dither: false,
      });

      for (let c = 0; c < 2; c++) {
        for (let i = 0; i < res.channels[c].length; i++) {
          assert.ok(
            Number.isFinite(res.channels[c][i]),
            `[${eff}/${preset.id}] non-finite sample at ch=${c} i=${i}`
          );
        }
      }

      const diff = maxAbsDiff(audio, res.channels);
      assert.ok(
        diff > 1e-4,
        `[${eff}/${preset.id}] preset produced no audible difference vs input (diff=${diff.toExponential(3)})`
      );
    }
  }
});

test('LOT 6.4 / 6.5 — Reordering modules in the chain genuinely changes the rendered audio signal (A -> B !== B -> A)', async () => {
  const audio = makeTestAudio(4096);
  const eqPreset = findModulePreset('eq', 'eq-lofi-radio')!;
  const clipPreset = findModulePreset('softclip', 'sc-frenchcore-drive')!;

  const resAB = await exportMasteringPipeline(audio, SAMPLE_RATE, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [
      { uid: 's1', effect: 'eq', enabled: true, mix: 100, params: eqPreset.params },
      { uid: 's2', effect: 'softclip', enabled: true, mix: 100, params: clipPreset.params },
    ],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
  });

  const resBA = await exportMasteringPipeline(audio, SAMPLE_RATE, {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [
      { uid: 's2', effect: 'softclip', enabled: true, mix: 100, params: clipPreset.params },
      { uid: 's1', effect: 'eq', enabled: true, mix: 100, params: eqPreset.params },
    ],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 32,
    dither: false,
  });

  const orderDiff = maxAbsDiff(resAB.channels, resBA.channels);
  assert.ok(
    orderDiff > 1e-2,
    `Expected EQ->SoftClip vs SoftClip->EQ to produce clearly different audio (diff=${orderDiff.toExponential(3)})`
  );
});

test('Universal Mastering Chains — All 6 families & 69+ musical styles resolve to valid calibrated module presets', () => {
  assert.ok(MASTERING_PRESETS.length >= 65, `Expected >= 65 universal chains, got ${MASTERING_PRESETS.length}`);
  for (const fam of MASTERING_CHAIN_FAMILIES) {
    const count = MASTERING_PRESETS.filter((p) => p.group === fam.id).length;
    assert.ok(count >= 5, `Family ${fam.id} has only ${count} chains`);
  }
  const seenIds = new Set<string>();
  for (const chainDef of MASTERING_PRESETS) {
    assert.ok(!seenIds.has(chainDef.id), `Duplicate chain id: ${chainDef.id}`);
    seenIds.add(chainDef.id);
    assert.ok(chainDef.effects.length >= 2, `Chain ${chainDef.id} should have >= 2 modules`);
    for (const slot of chainDef.effects) {
      if (slot.presetId) {
        const hit = findModulePreset(slot.effect as RealtimeMasteringEffectId, slot.presetId);
        assert.ok(
          hit,
          `Chain "${chainDef.id}" references missing preset "${slot.presetId}" for effect "${slot.effect}"`
        );
      }
    }
  }
});

test('P3A Option A — Chorus & Flanger presets transfer internal mix to slot.mix in Rack without affecting neutral or other effects', () => {
  // 1. Tous les presets Chorus non neutres transfèrent round(mix * 100)
  for (const preset of getModulePresets('chorus')) {
    const out = resolveRackSlotMixForPreset('chorus', preset, 77);
    if (preset.isNeutral) {
      assert.equal(out, 77, 'Chorus neutral doit préserver currentSlotMix');
    } else {
      const expected = Math.round(Number(preset.params.mix) * 100);
      assert.equal(out, expected, `Chorus preset ${preset.id}: attendu ${expected}, obtenu ${out}`);
    }
  }

  // 2. Tous les presets Flanger non neutres transfèrent round(mix * 100)
  for (const preset of getModulePresets('flanger')) {
    const out = resolveRackSlotMixForPreset('flanger', preset, 83);
    if (preset.isNeutral) {
      assert.equal(out, 83, 'Flanger neutral doit préserver currentSlotMix');
    } else {
      const expected = Math.round(Number(preset.params.mix) * 100);
      assert.equal(out, expected, `Flanger preset ${preset.id}: attendu ${expected}, obtenu ${out}`);
    }
  }

  // 3. Changement successif de preset -> met bien à jour le Mix du slot
  const p1 = findModulePreset('flanger', 'fl-tape-tz')!;
  const p2 = findModulePreset('flanger', 'fl-jet-sweep')!;
  assert.equal(resolveRackSlotMixForPreset('flanger', p1, 100), 34);
  assert.equal(resolveRackSlotMixForPreset('flanger', p2, 34), 55);

  // 4. Aucun autre effet ne voit son slot.mix modifié automatiquement
  for (const eff of ['echo', 'reverb', 'reviver', 'compressor', 'limiter', 'softclip', 'deesser', 'transient'] as const) {
    const sample = getModulePresets(eff)[1];
    assert.equal(resolveRackSlotMixForPreset(eff, sample, 42), 42, `${eff} ne doit pas modifier slot.mix`);
  }

  // 5. Câblage isolé par slotUid dans ZMasteringModal.tsx
  const zm = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ZMasteringModal.tsx'), 'utf8');
  assert.ok(zm.includes('resolveRackSlotMixForPreset(effect, preset, targetSlot.mix)'));
  assert.ok(zm.includes('controllerRef.current?.setSlotMix(slotUid, nextMix)'));
});
