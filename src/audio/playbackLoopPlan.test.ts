import test from 'node:test';
import assert from 'node:assert/strict';
import { computePlaybackSamplePosition } from './dsp';
import { resolveCursorSeekPlan, resolvePlaybackLoopPlan } from './playbackLoopPlan';

test('Boucle Cas 1 : désactivée -> lecture normale jusqu’à la fin puis arrêt', () => {
  const total = 48_000 * 3;
  const plan = resolvePlaybackLoopPlan({
    totalSamples: total,
    selectionStart: 0,
    selectionEnd: 0,
    loopRequested: false,
    isPaused: false,
    isResumingFromFast: false,
    currentSample: 0,
    playMode: 'idle',
  });
  assert.equal(plan.loop, false);
  assert.equal(plan.playStart, 0);
  assert.equal(plan.playEnd, total);
  assert.equal(plan.wholeFileLoop, false);
  // Fin atteinte : ne reboucle pas
  assert.equal(
    computePlaybackSamplePosition({ isReverse: false, isLooping: plan.loop, startSample: plan.playStart, endSample: plan.playEnd, playedSamples: total + 500 }),
    total
  );
});

test('Boucle Cas 2 : activée sans sélection -> boucle sur la totalité du fichier (multi-cycles)', () => {
  for (const [sr, secs] of [[44_100, 0.5], [48_000, 2.0], [96_000, 600]] as const) {
    const total = Math.round(sr * secs);
    const plan = resolvePlaybackLoopPlan({
      totalSamples: total,
      selectionStart: 0,
      selectionEnd: 0,
      loopRequested: true,
      isPaused: false,
      isResumingFromFast: false,
      currentSample: 0,
      playMode: 'idle',
    });
    assert.equal(plan.loop, true);
    assert.equal(plan.wholeFileLoop, true);
    assert.equal(plan.playStart, 0);
    assert.equal(plan.playEnd, total);
    assert.equal(plan.offsetSamples, 0);

    // Vérifie le retour à 0 sur 3 cycles successifs
    for (const cycle of [1, 2, 3]) {
      const pos = computePlaybackSamplePosition({
        isReverse: false,
        isLooping: plan.loop,
        startSample: plan.playStart,
        endSample: plan.playEnd,
        playedSamples: total * cycle + 123,
      });
      assert.equal(pos, 123, `sr=${sr} cycle=${cycle}`);
    }
  }
});

test('Boucle Cas 2b : curseur placé en milieu de fichier sans sélection -> démarre au curseur puis reboucle à 0', () => {
  const total = 48_000 * 4;
  const cursor = 48_000 * 2;
  const plan = resolvePlaybackLoopPlan({
    totalSamples: total,
    selectionStart: cursor,
    selectionEnd: cursor,
    loopRequested: true,
    isPaused: false,
    isResumingFromFast: false,
    currentSample: cursor,
    playMode: 'idle',
  });
  assert.equal(plan.loop, true);
  assert.equal(plan.playStart, 0);
  assert.equal(plan.playEnd, total);
  assert.equal(plan.offsetSamples, cursor);
});

test('Boucle Cas 3 : activée avec sélection -> répète strictement la zone sélectionnée', () => {
  const total = 48_000 * 10;
  const start = 48_000 * 2;
  const end = 48_000 * 5;
  const plan = resolvePlaybackLoopPlan({
    totalSamples: total,
    selectionStart: start,
    selectionEnd: end,
    loopRequested: true,
    isPaused: false,
    isResumingFromFast: false,
    currentSample: 0,
    playMode: 'idle',
  });
  assert.equal(plan.loop, true);
  assert.equal(plan.wholeFileLoop, false);
  assert.equal(plan.playStart, start);
  assert.equal(plan.playEnd, end);
  assert.equal(plan.offsetSamples, 0);

  const wrapped = computePlaybackSamplePosition({
    isReverse: false,
    isLooping: plan.loop,
    startSample: plan.playStart,
    endSample: plan.playEnd,
    playedSamples: (end - start) * 2 + 250,
  });
  assert.equal(wrapped, start + 250);
});

test('Déplacement du curseur en mode boucle -> conserve la boucle générale active', () => {
  const total = 44_100 * 8;
  const seekLoop = resolveCursorSeekPlan({ totalSamples: total, cursorSample: 44_100 * 3, isLooping: true });
  assert.equal(seekLoop.loop, true);
  assert.equal(seekLoop.playStart, 0);
  assert.equal(seekLoop.playEnd, total);
  assert.equal(seekLoop.offsetSamples, 44_100 * 3);

  const seekNoLoop = resolveCursorSeekPlan({ totalSamples: total, cursorSample: 44_100 * 3, isLooping: false });
  assert.equal(seekNoLoop.loop, false);
  assert.equal(seekNoLoop.playStart, 44_100 * 3);
  assert.equal(seekNoLoop.playEnd, total);
});
