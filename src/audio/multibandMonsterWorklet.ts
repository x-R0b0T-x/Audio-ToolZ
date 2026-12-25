/**
 * Z-Multiband Monster — Enregistrement AudioWorklet et adaptateur préparé
 * pour Audio ToolZ autonome et Z-Mastering (LOT 3 / Étape 2A).
 *
 * Charge `multibandMonsterWorkletProcessor.ts` comme module ESM autonome via
 * `new URL('./multibandMonsterWorkletProcessor.ts', import.meta.url)` afin que
 * Vite bundle directement le cœur DSP partagé `multibandMonsterCore.ts` sans
 * aucune duplication de code.
 */

import {
  getMultibandMonsterLatencySamples,
  sanitizeMultibandMonsterSettings,
  type MultibandMonsterSettings,
  type MultibandTelemetry,
} from './multibandMonsterCore';
import type { MultibandWorkletInboundMessage } from './multibandMonsterWorkletProcessor';

export const MULTIBAND_WORKLET_NAME = 'zonyx-multiband-monster-processor' as const;
export type { MultibandWorkletInboundMessage };

export interface MultibandWorkletTelemetryPacket {
  type: 'telemetry';
  seconds: number;
  telemetry: MultibandTelemetry;
}

export interface MultibandWorkletPerfPacket {
  type: 'perf';
  sampleRate: number;
  count: number;
  meanMs: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  overruns: number;
  budgetMs: number;
  cpuPct: number;
  latencySamples: number;
}

export type MultibandWorkletOutboundMessage =
  | MultibandWorkletTelemetryPacket
  | MultibandWorkletPerfPacket;

export async function getMultibandWorkletModuleUrl(): Promise<string> {
  const mod = await import('./multibandMonsterWorkletProcessor?worker&url');
  return mod.default;
}

const registeredContexts = new WeakSet<BaseAudioContext>();
const pendingRegistrations = new WeakMap<BaseAudioContext, Promise<void>>();

/**
 * Enregistre de façon idempotente le module AudioWorklet Z-Multiband Monster
 * sur un `AudioContext` ou `OfflineAudioContext`.
 */
export async function registerMultibandMonsterWorklet(ctx: BaseAudioContext): Promise<void> {
  if (registeredContexts.has(ctx)) return;
  const inflight = pendingRegistrations.get(ctx);
  if (inflight) return inflight;

  if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') {
    throw new Error('AudioWorklet non pris en charge par ce contexte audio.');
  }

  const p = getMultibandWorkletModuleUrl()
    .then((url) => ctx.audioWorklet.addModule(url))
    .then(() => {
      registeredContexts.add(ctx);
      pendingRegistrations.delete(ctx);
    });
  pendingRegistrations.set(ctx, p);
  return p;
}

/**
 * Crée un `AudioWorkletNode` Z-Multiband Monster prêt à l'emploi (autonome ou Z-Mastering).
 */
export async function createMultibandMonsterWorkletNode(
  ctx: BaseAudioContext,
  initialSettings?: Partial<MultibandMonsterSettings>,
  bypass = false,
  profiling = false
): Promise<AudioWorkletNode> {
  await registerMultibandMonsterWorklet(ctx);
  const sanitized = sanitizeMultibandMonsterSettings(initialSettings);
  return new AudioWorkletNode(ctx, MULTIBAND_WORKLET_NAME, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
    processorOptions: {
      settings: sanitized,
      bypass,
      profiling,
    },
  });
}

/**
 * Spécification d'adaptateur préparée pour l'Étape 2B (compatible avec
 * `RealtimeEffectAdapter` de `MasteringRackController` et l'usage autonome).
 *
 * Note d'intégration Z-Mastering : `usesInternalGlobalMix = true` indique que le
 * potentiomètre Wet/Dry externe du slot doit être relayé vers `settings.globalMix`
 * (aligné en phase avec le crossover IIR) tandis que le mix externe de LiveAudioRack
 * reste à 100 %.
 */
export interface MultibandRealtimeAdapterSpec {
  readonly effect: 'multiband';
  readonly workletName: typeof MULTIBAND_WORKLET_NAME;
  readonly sharedCoreFile: 'multibandMonsterCore.ts';
  readonly sharedWorkletFile: 'multibandMonsterWorkletProcessor.ts';
  readonly usesInternalGlobalMix: true;
  getLatencySamples(sampleRate: number, params: Record<string, unknown>): number;
  toWorkletMessage(
    params: Record<string, unknown>,
    options?: { bypass?: boolean; externalSlotMix?: number }
  ): MultibandWorkletInboundMessage;
}

export const MULTIBAND_MONSTER_ADAPTER_SPEC: MultibandRealtimeAdapterSpec = {
  effect: 'multiband',
  workletName: MULTIBAND_WORKLET_NAME,
  sharedCoreFile: 'multibandMonsterCore.ts',
  sharedWorkletFile: 'multibandMonsterWorkletProcessor.ts',
  usesInternalGlobalMix: true,
  getLatencySamples: (sampleRate, params) => {
    const s = sanitizeMultibandMonsterSettings(params);
    return getMultibandMonsterLatencySamples(sampleRate, s);
  },
  toWorkletMessage: (params, options) => {
    const merged: Record<string, unknown> = { ...params };
    if (typeof options?.externalSlotMix === 'number' && Number.isFinite(options.externalSlotMix)) {
      merged.globalMix = Math.max(0, Math.min(100, options.externalSlotMix));
    }
    const sanitized = sanitizeMultibandMonsterSettings(merged);
    return {
      settings: sanitized,
      bypass: Boolean(options?.bypass),
    };
  },
};
