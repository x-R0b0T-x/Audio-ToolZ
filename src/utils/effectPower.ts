import { useSyncExternalStore } from 'react';
import { audioEngine } from '../audio/engine';

type Replace = typeof audioEngine.replacePreviewAudio;
type PowerHandler = (nextOn: boolean, replaceDirect: Replace) => void;
interface Source {
  channels: Float32Array[];
  rate: number;
}

const protoReplace = (Object.getPrototypeOf(audioEngine) as { replacePreviewAudio?: Replace })?.replacePreviewAudio;
const real: Replace = (protoReplace ?? audioEngine.replacePreviewAudio).bind(audioEngine);
let on = true;
let source: Source | null = null;
let lastWet: Parameters<Replace> | null = null;
let customHandler: PowerHandler | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

// Tant que l'effet est desactive, tout remplacement de l'apercu rejoue l'audio d'origine
// (sauf si l'effet gere lui-meme sa synchronisation temps reel, comme Z-Pitcher).
(audioEngine as unknown as { replacePreviewAudio: Replace }).replacePreviewAudio = (...args) => {
  if (customHandler) {
    return on ? real(...args) : false;
  }
  lastWet = args;
  if (on) return real(...args);
  return source ? real(source.channels, source.rate) : true;
};

export const isEffectPowerOn = (): boolean => on;

export function registerEffectPowerHandler(handler: PowerHandler): () => void {
  customHandler = handler;
  return () => {
    if (customHandler === handler) customHandler = null;
  };
}

export function setEffectPower(next: boolean): void {
  if (on === next) return;
  on = next;
  try {
    if (customHandler) {
      customHandler(next, real);
    } else if (!next) {
      if (source) real(source.channels, source.rate);
    } else if (lastWet) {
      const [channels, rate, options] = lastWet;
      real(channels, rate, options ? { ...options, position: undefined } : undefined);
    }
  } catch {
    /* aucune lecture en cours */
  }
  emit();
}

export function registerEffectSource(channels: Float32Array[], rate: number): void {
  source = { channels, rate };
  on = true;
  lastWet = null;
  emit();
}

export function clearEffectSource(): void {
  source = null;
  on = true;
  lastWet = null;
  customHandler = null;
  emit();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useEffectPower() {
  const isOn = useSyncExternalStore(subscribe, isEffectPowerOn);
  return { on: isOn, toggle: () => setEffectPower(!isOn) };
}
