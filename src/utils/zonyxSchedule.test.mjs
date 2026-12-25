import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveMascotMoodId,
  getMsUntilNextMascotMoodChange,
} from './zonyxSchedule.mjs';

const at = (h, m = 0, s = 0) => new Date(2026, 5, 15, h, m, s, 0);

test('ZØNYX 24h schedule resolves every corrected time slot continuously without gaps', () => {
  const cases = [
    [0, 0, 'midnight-awake'],
    [0, 59, 'midnight-awake'],
    [1, 0, 'night-candle'],
    [3, 30, 'night-candle'],
    [5, 59, 'night-candle'],
    [6, 0, 'morning-stretch'],
    [6, 59, 'morning-stretch'],
    [7, 0, 'morning-coffee'],
    [7, 59, 'morning-coffee'],
    [8, 0, 'normal'],
    [11, 59, 'normal'],
    [12, 0, 'lunch-sandwich'],
    [12, 29, 'lunch-sandwich'],
    [12, 30, 'normal'],
    [18, 59, 'normal'],
    [19, 0, 'dinner-plate'],
    [19, 59, 'dinner-plate'],
    [20, 0, 'normal'],
    [22, 59, 'normal'],
    [23, 0, 'late-yawn'],
    [23, 59, 'late-yawn'],
  ];

  for (const [h, m, expected] of cases) {
    assert.equal(resolveMascotMoodId(at(h, m)), expected, `Expected ${expected} at ${h}:${String(m).padStart(2, '0')}`);
  }
});

test('every single minute of the 24-hour day maps to a valid mood', () => {
  const valid = new Set([
    'normal',
    'midnight-awake',
    'night-candle',
    'morning-stretch',
    'morning-coffee',
    'lunch-sandwich',
    'dinner-plate',
    'late-yawn',
  ]);
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m++) {
      assert.ok(valid.has(resolveMascotMoodId(at(h, m))));
    }
  }
});

test('next mood change timer lands cleanly on the next boundary including across midnight', () => {
  // 06:59:00 -> 07:00:00 (~60s)
  const toCoffee = getMsUntilNextMascotMoodChange(at(6, 59, 0));
  assert.ok(toCoffee >= 60_000 && toCoffee <= 61_000);

  // 12:29:00 -> 12:30:00 (~60s)
  const toAfternoon = getMsUntilNextMascotMoodChange(at(12, 29, 0));
  assert.ok(toAfternoon >= 60_000 && toAfternoon <= 61_000);

  // 23:30:00 -> 00:00:00 (late-yawn -> midnight-awake: ~30 minutes)
  const toMidnight = getMsUntilNextMascotMoodChange(at(23, 30, 0));
  assert.ok(toMidnight >= 30 * 60_000 && toMidnight <= 30 * 60_000 + 1000);
});
