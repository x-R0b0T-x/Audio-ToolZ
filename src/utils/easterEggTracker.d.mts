export type EasterEggId =
  | 'logo-party'
  | 'angry-soundcard'
  | 'oscillo-peek'
  | 'clock-jokes'
  | 'idle-sonic'
  | 'loud-ears'
  | 'konami-toasty'
  | 'self-destruct';

export interface EasterEggDefinition {
  readonly id: EasterEggId;
  readonly fr: string;
  readonly en: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface EasterEggProgress {
  readonly baseCount: number;
  readonly hasSixth: boolean;
  readonly readyForFinalScare: boolean;
  readonly shownCount: number;
  readonly shownTotal: number;
  readonly visibleCatalog: readonly EasterEggDefinition[];
}

export declare const EASTER_EGG_STORAGE_KEY: string;
export declare const EASTER_EGG_EVENT: string;
export declare const BASE_EASTER_EGG_CATALOG: readonly EasterEggDefinition[];
export declare const SECRET_SIXTH_EGG: EasterEggDefinition;
export declare const EASTER_EGG_CATALOG: readonly EasterEggDefinition[];

export declare function readDiscoveredEasterEggs(
  storage?: StorageLike
): EasterEggId[];

export declare function discoverEasterEgg(
  id: EasterEggId,
  storage?: StorageLike
): { discovered: EasterEggId[]; isNew: boolean };

export declare function resetEasterEggs(storage?: StorageLike): EasterEggId[];

export declare function getEasterEggProgress(
  discovered: readonly EasterEggId[]
): EasterEggProgress;
