import { useSyncExternalStore } from 'react';
import { audioEngine } from '../audio/engine';

type Replace = typeof audioEngine.replacePreviewAudio;
interface Source {
  channels: Float32Array[];
  rate: number;
}

const real: Replace = audioEngine.replacePreviewAudio.bind(audioEngine);
let on = true;
let source: Source | null = null;
let pending: Parameters<Replace> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

// Tant que l'effet est desactive, tout remplacement de l'apercu rejoue l'audio d'origine.
(audioEngine as unknown as { replacePreviewAudio: Replace }).replacePreviewAudio = (...args) => {
  if (on) return real(...args);
  pending = args;
  return source ? real(source.channels, source.rate) : true;
};

export const isEffectPowerOn = (): boolean => on;

export function setEffectPower(next: boolean): void {
  if (on === next) return;
  on = next;
  try {
    if (!next) {
      pending = null;
      if (source) real(source.channels, source.rate);
    } else if (pending) {
      const [channels, rate, options] = pending;
      pending = null;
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
  pending = null;
  emit();
}

export function clearEffectSource(): void {
  source = null;
  on = true;
  pending = null;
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
