import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createControlEasterState,
  stepControlEasterSequence,
  CONTROL_EASTER_IDLE_MS,
} from './controlEasterSequence.mjs';

test('triggers on exact L-R-L-R-L-R sequence within idle window', () => {
  let state = createControlEasterState();
  const clicks = ['L', 'R', 'L', 'R', 'L', 'R'];
  let t = 1000;
  clicks.forEach((side, index) => {
    t += 220;
    const res = stepControlEasterSequence(state, side, t);
    state = res.state;
    assert.equal(res.triggered, index === clicks.length - 1);
  });
  assert.equal(state.step, 0);
});

test('recovers cleanly when starting with extra L clicks (L-L-R-L-R-L-R)', () => {
  let state = createControlEasterState();
  const clicks = ['L', 'L', 'R', 'L', 'R', 'L', 'R'];
  let triggered = false;
  let t = 5000;
  for (const side of clicks) {
    t += 150;
    const res = stepControlEasterSequence(state, side, t);
    state = res.state;
    triggered = res.triggered;
  }
  assert.equal(triggered, true);
});

test('resets sequence when idle timeout expires or wrong R click breaks order', () => {
  let state = createControlEasterState();
  state = stepControlEasterSequence(state, 'L', 1000).state;
  state = stepControlEasterSequence(state, 'R', 1200).state;
  state = stepControlEasterSequence(state, 'L', 1400).state;
  assert.equal(state.step, 3);

  // Timeout exceeded before next click
  const expiredRes = stepControlEasterSequence(
    state,
    'R',
    1400 + CONTROL_EASTER_IDLE_MS + 100
  );
  assert.equal(expiredRes.triggered, false);
  assert.equal(expiredRes.state.step, 0);
});
