export interface ClockJoke {
  readonly id: string;
  readonly fr: string;
  readonly en: string;
}

export interface ClockJokeDeck {
  next(): ClockJoke | null;
  readonly size: number;
}

export declare const CLOCK_JOKES: readonly ClockJoke[];
export declare function createClockJokeDeck(
  rng?: () => number,
  items?: readonly ClockJoke[]
): ClockJokeDeck;
