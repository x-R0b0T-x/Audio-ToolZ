export type ControlEasterSide = 'L' | 'R';

export interface ControlEasterState {
  step: number;
  lastClickAt: number;
}

export interface ControlEasterStepResult {
  triggered: boolean;
  state: ControlEasterState;
}

export declare const CONTROL_EASTER_SEQUENCE: readonly ControlEasterSide[];
export declare const CONTROL_EASTER_IDLE_MS: number;
export declare function createControlEasterState(): ControlEasterState;
export declare function stepControlEasterSequence(
  state: ControlEasterState,
  side: ControlEasterSide,
  now?: number
): ControlEasterStepResult;
