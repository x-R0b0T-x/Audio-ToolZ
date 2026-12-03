export interface IdleMonologueLine {
  readonly id: string;
  readonly fr: string;
  readonly en: string;
}

export declare const IDLE_TRIGGER_MS: number;
export declare const WALK_ENTER_MS: number;
export declare const WALK_LEAVE_MS: number;
export declare const WALK_STEP_ENTER_MS: number;
export declare const WALK_STEP_LEAVE_MS: number;
export declare const SPEECH_BUBBLE_DELAY_MS: number;
export declare const SPEECH_BUBBLE_SHOW_MS: number;
export declare const SPEECH_BUBBLE_GAP_MS: number;
export declare const SPEECH_BUBBLE_LOOP_GAP_MS: number;
export declare const IDLE_MONOLOGUE: readonly IdleMonologueLine[];
export declare const WALL_ANKLE_PIVOT: {
  readonly xPct: number;
  readonly yPct: number;
};
