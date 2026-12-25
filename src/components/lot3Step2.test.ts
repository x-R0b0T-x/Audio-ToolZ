import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  isRealtimeMasteringEffect,
  REALTIME_MASTERING_ADAPTERS,
} from '../audio/masteringRackController';
import { DEFAULT_SOFTCLIP_SETTINGS } from '../audio/softClipDsp';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.resolve(ROOT, rel), 'utf8');

test('LOT 3 Étape 3.2 : Z-Compressor réutilise advancedDsp + advancedWorklet + CompressorTransferGraph sans duplication', () => {
  const src = readSrc('src/components/CompressorModal.tsx');
  assert.ok(src.includes("from '../audio/advancedDsp'"));
  assert.ok(src.includes("from '../audio/advancedWorklet'"));
  assert.ok(src.includes("from './CompressorTransferGraph'"));
  assert.ok(src.includes('<CompressorTransferGraph'));
  assert.ok(src.includes('hydrateRackParams('));
  assert.ok(src.includes('rackSyncReadyRef'));
  assert.ok(src.includes('syncRackManagedSlot('));
  assert.ok(src.includes('attachRackTelemetryListener('));
  // Aucun setLiveInsert en mode rackManaged
  assert.ok(src.includes('if (rack) {'));
  assert.ok(src.includes('if (!callbacks.current.rackManaged)'));
});

test('LOT 3 Étape 3.2 : Z-SoftClip utilise softClipDsp + softClipWorklet + visualQuality + rackManaged', () => {
  const src = readSrc('src/components/SoftClipModal.tsx');
  assert.ok(src.includes("from '../audio/softClipDsp'"));
  assert.ok(src.includes("from '../audio/softClipWorklet'"));
  assert.ok(src.includes('createVisualLoop('));
  assert.ok(src.includes('resolveVisualQualityBudget('));
  assert.ok(src.includes('hydrateRackParams('));
  assert.ok(src.includes('rackSyncReadyRef'));
  assert.ok(src.includes('syncRackManagedSlot('));
  assert.ok(src.includes('attachRackTelemetryListener('));
});

test('LOT 3 Étape 3.2 : EffectModal, TopMenuBar, ZMasteringModal et REALTIME_MASTERING_ADAPTERS raccordent compressor et softclip', () => {
  assert.equal(isRealtimeMasteringEffect('compressor'), true);
  assert.equal(isRealtimeMasteringEffect('softclip'), true);

  const scAdapter = REALTIME_MASTERING_ADAPTERS.softclip;
  assert.equal(scAdapter.sharedWorkletFile, 'softClipWorklet.ts');
  assert.equal(scAdapter.getLatencySamples(48000, { oversample: true }), 12);
  assert.equal(scAdapter.getLatencySamples(48000, { oversample: false }), 0);
  assert.equal(scAdapter.toWorkletMessage({ ...DEFAULT_SOFTCLIP_SETTINGS, mix: 40 }).mix, 100);

  const effectModal = readSrc('src/components/EffectModal.tsx');
  assert.ok(effectModal.includes("p.effect==='compressor'?<CompressorModal"));
  assert.ok(effectModal.includes("p.effect==='softclip'?<SoftClipModal"));

  const topMenu = readSrc('src/components/TopMenuBar.tsx');
  assert.ok(topMenu.includes("effect(t('effect.compressor'),'compressor')"));
  assert.ok(topMenu.includes("effect(t('effect.softclip'),'softclip')"));

  const zmModal = readSrc('src/components/ZMasteringModal.tsx');
  assert.ok(zmModal.includes("'softclip'"));
  assert.ok(zmModal.includes("case 'softclip':"));
});
