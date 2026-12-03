/**
 * Tracks the hidden alternating Left-Right-Left-Right-Left-Right click sequence
 * on the ControlWindow oscilloscope/analyzer canvas.
 */

export const CONTROL_EASTER_SEQUENCE = ['L', 'R', 'L', 'R', 'L', 'R'];
export const CONTROL_EASTER_IDLE_MS = 3500;

export function createControlEasterState() {
  return { step: 0, lastClickAt: 0 };
}

export function stepControlEasterSequence(state, side, now = Date.now()) {
  const expired =
    state.step > 0 && now - state.lastClickAt > CONTROL_EASTER_IDLE_MS;
  const currentStep = expired ? 0 : state.step;
  const expected = CONTROL_EASTER_SEQUENCE[currentStep];

  if (side === expected) {
    const nextStep = currentStep + 1;
    if (nextStep >= CONTROL_EASTER_SEQUENCE.length) {
      return {
        triggered: true,
        state: { step: 0, lastClickAt: 0 },
      };
    }
    return {
      triggered: false,
      state: { step: nextStep, lastClickAt: now },
    };
  }

  // Smart prefix restart: if user clicks 'L' out of order, treat it as step 1
  if (side === CONTROL_EASTER_SEQUENCE[0]) {
    return {
      triggered: false,
      state: { step: 1, lastClickAt: now },
    };
  }

  return {
    triggered: false,
    state: { step: 0, lastClickAt: 0 },
  };
}
