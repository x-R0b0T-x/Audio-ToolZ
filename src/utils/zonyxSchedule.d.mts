export type MascotMoodId =
  | 'normal'
  | 'midnight-awake'
  | 'night-candle'
  | 'morning-stretch'
  | 'morning-coffee'
  | 'lunch-sandwich'
  | 'dinner-plate'
  | 'late-yawn';

export interface MascotScheduleSlot {
  startMinute: number;
  mood: MascotMoodId;
}

export declare const MASCOT_SCHEDULE_BOUNDARIES: readonly MascotScheduleSlot[];
export declare function resolveMascotMoodId(date?: Date): MascotMoodId;
export declare function getMsUntilNextMascotMoodChange(date?: Date): number;
