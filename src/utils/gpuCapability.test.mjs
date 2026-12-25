import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessGpuCapability,
  assessWebGlRenderer,
  isCapableGpuEntry,
} from './gpuCapability.mjs';

test('detects capable dedicated GPUs and picks strongest adapter', () => {
  const info = assessGpuCapability([
    { Nom: 'Intel(R) UHD Graphics', MemoireDedieeGo: 0.13, MemoirePartageableGo: 15.9 },
    { Nom: 'NVIDIA GeForce RTX 4080', MemoireDedieeGo: 15.67, MemoirePartageableGo: 15.92 },
  ]);
  assert.equal(info.checked, true);
  assert.equal(info.capable, true);
  assert.equal(info.name, 'NVIDIA GeForce RTX 4080');
  assert.equal(info.dedicatedGb, 15.67);
});

test('rejects software renderers and weak adapters without enough memory', () => {
  assert.equal(
    isCapableGpuEntry({ name: 'Microsoft Basic Render Driver', dedicatedGb: 8, sharedGb: 8 }),
    false
  );
  const weak = assessGpuCapability([
    { Nom: 'Legacy Display Adapter', MemoireDedieeGo: 0.12, MemoirePartageableGo: 1.5 },
  ]);
  assert.equal(weak.capable, false);
  assert.equal(assessGpuCapability([]).capable, false);
});

test('supports capable modern integrated GPUs and WebGL fallback', () => {
  const igpu = assessGpuCapability({
    Nom: 'Intel(R) Iris(R) Xe Graphics',
    MemoireDedieeGo: 0.5,
    MemoirePartageableGo: 8,
  });
  assert.equal(igpu.capable, true);
  assert.equal(assessWebGlRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11)').capable, true);
  assert.equal(assessWebGlRenderer('Google SwiftShader').capable, false);
});
