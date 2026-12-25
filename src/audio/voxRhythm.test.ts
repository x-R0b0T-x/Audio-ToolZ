import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveVoxDelayMs,
  VOX_DIVISIONS,
  voxDivisionToLfoHz,
  voxDivisionToMs,
} from './voxRhythm';

test('voxRhythm — contient exactement les 22 subdivisions demandées (9 normales, 7 D, 6 T)', () => {
  const normal = VOX_DIVISIONS.filter((d) => d.group === 'normal').map((d) => d.id);
  const dotted = VOX_DIVISIONS.filter((d) => d.group === 'dotted').map((d) => d.id);
  const triplet = VOX_DIVISIONS.filter((d) => d.group === 'triplet').map((d) => d.id);
  assert.deepEqual(normal, ['4/1', '2/1', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64']);
  assert.deepEqual(dotted, ['1/1D', '1/2D', '1/4D', '1/8D', '1/16D', '1/32D', '1/64D']);
  assert.deepEqual(triplet, ['1/1T', '1/2T', '1/4T', '1/8T', '1/16T', '1/32T']);
  assert.equal(VOX_DIVISIONS.length, 22);
});

test('voxRhythm — conversions exactes en ms à 120 BPM (4/4), pointées ×1,5 et triolets ×2/3', () => {
  const close = (a: number, b: number, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
  close(voxDivisionToMs('4/1', 120, '4/4'), 8000);
  close(voxDivisionToMs('2/1', 120, '4/4'), 4000);
  close(voxDivisionToMs('1/1', 120, '4/4'), 2000);
  close(voxDivisionToMs('1/2', 120, '4/4'), 1000);
  close(voxDivisionToMs('1/4', 120, '4/4'), 500);
  close(voxDivisionToMs('1/8', 120, '4/4'), 250);
  close(voxDivisionToMs('1/16', 120, '4/4'), 125);
  close(voxDivisionToMs('1/32', 120, '4/4'), 62.5);
  close(voxDivisionToMs('1/64', 120, '4/4'), 31.25);

  close(voxDivisionToMs('1/4D', 120, '4/4'), 500 * 1.5);
  close(voxDivisionToMs('1/8D', 120, '4/4'), 250 * 1.5);
  close(voxDivisionToMs('1/64D', 120, '4/4'), 31.25 * 1.5);

  close(voxDivisionToMs('1/4T', 120, '4/4'), (500 * 2) / 3);
  close(voxDivisionToMs('1/8T', 120, '4/4'), (250 * 2) / 3);
  close(voxDivisionToMs('1/32T', 120, '4/4'), (62.5 * 2) / 3);
});

test('voxRhythm — respecte la signature rythmique sur les multi-mesures et réagit au BPM', () => {
  assert.ok(Math.abs(voxDivisionToMs('2/1', 120, '3/4') - 3000) < 1e-4);
  assert.ok(Math.abs(voxDivisionToMs('4/1', 120, '3/4') - 6000) < 1e-4);
  assert.ok(Math.abs(voxDivisionToMs('2/1', 120, '6/8') - 3000) < 1e-4);
  assert.ok(Math.abs(voxDivisionToMs('2/1', 120, '2/4') - 2000) < 1e-4);
  // Changement BPM immédiat : 1/4 à 90 BPM = 666.67 ms ; 140 BPM = 428.57 ms
  assert.ok(Math.abs(voxDivisionToMs('1/4', 90, '4/4') - 666.6667) < 0.01);
  assert.ok(Math.abs(voxDivisionToMs('1/4', 140, '4/4') - 428.5714) < 0.01);
});

test('voxRhythm — clamping honnête du Delay à 2000 ms et conversion LFO Hz', () => {
  const clamped = resolveVoxDelayMs({ sync: true, divisionId: '2/1' }, 120, '4/4');
  assert.equal(clamped.rawMs, 4000);
  assert.equal(clamped.effectiveMs, 2000);
  assert.equal(clamped.clamped, true);

  const ok = resolveVoxDelayMs({ sync: true, divisionId: '1/8D' }, 120, '4/4');
  assert.equal(ok.rawMs, 375);
  assert.equal(ok.effectiveMs, 375);
  assert.equal(ok.clamped, false);

  // 1/4 à 120 BPM = 500 ms -> 2 Hz LFO
  assert.ok(Math.abs(voxDivisionToLfoHz('1/4', 120, '4/4') - 2.0) < 1e-4);
  assert.ok(voxDivisionToLfoHz('4/1', 120, '4/4') >= 0.05);
  assert.ok(voxDivisionToLfoHz('1/64', 240, '4/4') <= 12);
});
