import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IDLE_MONOLOGUE,
  IDLE_TRIGGER_MS,
  SPEECH_BUBBLE_DELAY_MS,
  SPEECH_BUBBLE_GAP_MS,
  SPEECH_BUBBLE_SHOW_MS,
  WALL_ANKLE_PIVOT,
} from './sonicChoreography.mjs';

test('idle timeout defaults to 60 seconds and ankle pivot stays within sprite bounds', () => {
  assert.equal(IDLE_TRIGGER_MS, 60_000);
  assert.ok(SPEECH_BUBBLE_DELAY_MS >= 300 && SPEECH_BUBBLE_DELAY_MS <= 2000);
  assert.ok(SPEECH_BUBBLE_SHOW_MS >= 5000 && SPEECH_BUBBLE_SHOW_MS <= 10000);
  assert.ok(SPEECH_BUBBLE_GAP_MS >= 1000 && SPEECH_BUBBLE_GAP_MS <= 4000);
  assert.ok(WALL_ANKLE_PIVOT.xPct > 35 && WALL_ANKLE_PIVOT.xPct < 55);
  assert.ok(WALL_ANKLE_PIVOT.yPct > 85 && WALL_ANKLE_PIVOT.yPct < 96);
});

test('idle monologue defines all 19 bilingual lines ordered from anyone-there to dev-secret', () => {
  assert.equal(IDLE_MONOLOGUE.length, 19);
  assert.equal(IDLE_MONOLOGUE[0].id, 'anyone-there');
  assert.equal(IDLE_MONOLOGUE[IDLE_MONOLOGUE.length - 1].id, 'dev-secret');

  const admireIdx = IDLE_MONOLOGUE.findIndex((l) => l.id === 'admiring-me');
  assert.equal(IDLE_MONOLOGUE[admireIdx + 1]?.id, 'handsome');

  const ids = new Set();
  for (const line of IDLE_MONOLOGUE) {
    assert.ok(line.id && !ids.has(line.id), `duplicate id: ${line.id}`);
    ids.add(line.id);
    assert.ok(line.fr.trim().length > 0);
    assert.ok(line.en.trim().length > 0);
    assert.ok(!line.fr.includes('\u2014'));
    assert.ok(!line.en.includes('\u2014'));
  }
});
