/**
 * Contrôleur principal du graphe audio temps réel de Z-Mastering (Étape 2.1).
 *
 * Propriétaire unique du graphe audio pendant une session Z-Mastering :
 *   AudioEngine.preSplitGain
 *     -> MasterPreNode (masterBusWorklet, stage:'pre')
 *     -> LiveAudioRack (slots AudioWorklet réutilisés, Bypass/Wet-Dry/Solo/Delta/DelayNode)
 *     -> MasterPostNode (masterBusWorklet, stage:'post')
 *     -> LoudnessMeterNode (loudnessWorklet, pass-through + télémétrie LUFS/True Peak @ 20 Hz)
 *     -> AudioEngine.insertWetGain (via setLiveInsertEndpoints)
 *
 * Réutilise directement les 6 fichiers *Worklet.ts existants sans dupliquer aucun DSP.
 */

import { AudioEngine } from './engine';
import { LiveAudioRack } from './liveRack';
import { ADVANCED_WORKLET_CODE, ADVANCED_WORKLET_NAME } from './advancedWorklet';
import { STEREO_WORKLET_CODE, STEREO_WORKLET_NAME } from './stereoWorklet';
import { DEESSER_WORKLET_CODE, DEESSER_WORKLET_NAME } from './deesserWorklet';
import { TRANSIENT_WORKLET_CODE, TRANSIENT_WORKLET_NAME } from './transientWorklet';
import { REVIVER_WORKLET_CODE, REVIVER_WORKLET_NAME } from './reviverWorklet';
import { MODULATION_WORKLET_CODE, MODULATION_WORKLET_NAME } from './modulationWorklet';
import { OZONE_WORKLET_CODE, OZONE_WORKLET_NAME } from './ozoneWorklet';
import { SOFTCLIP_WORKLET_CODE, SOFTCLIP_WORKLET_NAME } from './softClipWorklet';
import { getSoftClipLatencySamples, sanitizeSoftClipSettings } from './softClipDsp';
import {
  createMultibandMonsterWorkletNode,
  MULTIBAND_MONSTER_ADAPTER_SPEC,
  MULTIBAND_WORKLET_NAME,
} from './multibandMonsterWorklet';
import {
  getMultibandMonsterLatencySamples,
  sanitizeMultibandMonsterSettings,
} from './multibandMonsterCore';
import { LIMITER_WORKLET_CODE, LIMITER_WORKLET_NAME } from './limiterWorklet';
import { getLimiterLatencySamples, NEUTRAL_LIMITER_SETTINGS, sanitizeLimiterSettings } from './limiterDsp';
import { DELAY_WORKLET_CODE, DELAY_WORKLET_NAME } from './delayWorklet';
import { sanitizeDelaySettings } from './delayDsp';
import { REVERB_WORKLET_CODE, REVERB_WORKLET_NAME } from './reverbWorklet';
import { reverbSettings } from './reverb.mjs';
import { NEUTRAL_REVERB } from './reverbNeutral.mjs';
import { createVoxRealtimeChain, getVoxLatencySamples, type VoxCompositeSlotHandle } from './voxRealtimeChain';
import {
  LOUDNESS_WORKLET_CODE,
  LOUDNESS_WORKLET_NAME,
  type LiveLoudnessTelemetry,
} from './loudnessWorklet';
import {
  DEFAULT_MASTER_POST_PARAMS,
  DEFAULT_MASTER_PRE_PARAMS,
  MASTER_BUS_WORKLET_CODE,
  MASTER_BUS_WORKLET_NAME,
  type MasterPostBusParams,
  type MasterPreBusParams,
} from './masterBusWorklet';

export type RealtimeMasteringEffectId =
  | 'eq'
  | 'limiter'
  | 'filter'
  | 'compressor'
  | 'softclip'
  | 'multiband'
  | 'stereo'
  | 'deesser'
  | 'transient'
  | 'reviver'
  | 'vox'
  | 'chorus'
  | 'flanger'
  | 'echo'
  | 'reverb'
  | 'maximizer'
  | 'bass-control'
  | 'unlimiter';

export interface RealtimeEffectAdapter {
  readonly effect: RealtimeMasteringEffectId;
  readonly workletName: string;
  readonly workletCode: string;
  readonly sharedWorkletFile: string;
  readonly processorOptions?: Record<string, unknown>;
  /** Fabrique optionnelle pour les Worklets ESM partagés sans duplication de code DSP. */
  readonly createNode?: (ctx: AudioContext) => Promise<AudioWorkletNode>;
  /** Fabrique optionnelle pour les modules composites réutilisant plusieurs Worklets (ex. Z-VoX). */
  readonly createCompositeSlot?: (
    engine: AudioEngine,
    params: Record<string, unknown>
  ) => Promise<VoxCompositeSlotHandle | null>;
  /** Lorsque vrai, le Wet/Dry du slot est relayé en interne (ex. crossover IIR, Delay, Reverb, Flanger TZ). */
  readonly usesInternalGlobalMix?: boolean | ((params: Record<string, unknown>) => boolean);
  /** Latence algorithmique fixe (en échantillons) déclarée au rack selon les paramètres. */
  getLatencySamples(sampleRate: number, params: Record<string, unknown>): number;
  /** Convertit les paramètres normalisés du slot en message `port.postMessage` pour le Worklet. */
  toWorkletMessage(params: Record<string, unknown>): Record<string, unknown>;
}

/** Résout dynamiquement si un adaptateur gère lui-même le Wet/Dry global du slot. */
export function resolveUsesInternalGlobalMix(
  adapter: RealtimeEffectAdapter,
  params: Record<string, unknown>
): boolean {
  return typeof adapter.usesInternalGlobalMix === 'function'
    ? adapter.usesInternalGlobalMix(params)
    : Boolean(adapter.usesInternalGlobalMix);
}

/**
 * Registre déclaratif des 9 identifiants d'effets temps réel reposant sur les 6 Worklets existants.
 * - `eq`, `filter`, `compressor` partagent `advancedWorklet.ts`.
 * - `chorus`, `flanger` partagent `modulationWorklet.ts`.
 * - `stereo`, `deesser`, `transient`, `reviver` ont chacun leur Worklet dédié.
 */
export const REALTIME_MASTERING_ADAPTERS: Readonly<Record<RealtimeMasteringEffectId, RealtimeEffectAdapter>> = {
  eq: {
    effect: 'eq',
    workletName: ADVANCED_WORKLET_NAME,
    workletCode: ADVANCED_WORKLET_CODE,
    sharedWorkletFile: 'advancedWorklet.ts',
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      kind: 'eq',
      sections: Array.isArray(params.sections) ? params.sections : [],
      bypass: false,
    }),
  },
  limiter: {
    effect: 'limiter',
    workletName: LIMITER_WORKLET_NAME,
    workletCode: LIMITER_WORKLET_CODE,
    sharedWorkletFile: 'limiterWorklet.ts',
    getLatencySamples: (sampleRate, params) => {
      const s = sanitizeLimiterSettings({ ...NEUTRAL_LIMITER_SETTINGS, ...params });
      return getLimiterLatencySamples(sampleRate, s);
    },
    toWorkletMessage: (params) => {
      const s = sanitizeLimiterSettings({ ...NEUTRAL_LIMITER_SETTINGS, ...params });
      return {
        inputGainDb: s.inputGainDb,
        ceilingDb: s.ceilingDb,
        lookaheadMs: s.lookaheadMs,
        releaseMs: s.releaseMs,
        autoRelease: s.autoRelease,
        truePeak: s.truePeak,
        bypass: false,
      };
    },
  },
  filter: {
    effect: 'filter',
    workletName: ADVANCED_WORKLET_NAME,
    workletCode: ADVANCED_WORKLET_CODE,
    sharedWorkletFile: 'advancedWorklet.ts',
    getLatencySamples: (sampleRate, params) => {
      const mode = params.mode === 'compressor' ? 'compressor' : 'limiter';
      return mode === 'limiter' ? Math.max(1, Math.ceil(sampleRate * 0.005)) : 0;
    },
    toWorkletMessage: (params) => ({
      kind: 'dynamics',
      params: {
        mode: params.mode === 'compressor' ? 'compressor' : 'limiter',
        input: Number(params.input ?? 0),
        ceiling: Number(params.ceiling ?? 0),
        threshold: Number(params.threshold ?? 0),
        ratio: Number(params.ratio ?? 1),
        knee: Number(params.knee ?? 0),
        attack: Number(params.attack ?? 0),
        release: Number(params.release ?? 100),
        makeup: Number(params.makeup ?? 0),
      },
      bypass: false,
    }),
  },
  compressor: {
    effect: 'compressor',
    workletName: ADVANCED_WORKLET_NAME,
    workletCode: ADVANCED_WORKLET_CODE,
    sharedWorkletFile: 'advancedWorklet.ts',
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      kind: 'dynamics',
      params: {
        mode: 'compressor',
        input: Number(params.input ?? 0),
        ceiling: Number(params.ceiling ?? 0),
        threshold: Number(params.threshold ?? 0),
        ratio: Number(params.ratio ?? 1),
        knee: Number(params.knee ?? 0),
        attack: Number(params.attack ?? 10),
        release: Number(params.release ?? 120),
        makeup: Number(params.makeup ?? 0),
      },
      bypass: false,
    }),
  },
  stereo: {
    effect: 'stereo',
    workletName: STEREO_WORKLET_NAME,
    workletCode: STEREO_WORKLET_CODE,
    sharedWorkletFile: 'stereoWorklet.ts',
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      crossovers: Array.isArray(params.crossovers) ? params.crossovers : [150, 1000, 5000],
      widths: Array.isArray(params.widths) ? params.widths : [0, 0, 0, 0],
      stereoize: Boolean(params.stereoize ?? false),
      stereoizeAmount: Number(params.stereoizeAmount ?? 0),
      stereoizeMode: params.stereoizeMode === 'mode2' ? 'mode2' : 'mode1',
      stereoizeDelayMs: Number(params.stereoizeDelayMs ?? 6),
      bypass: false,
    }),
  },
  deesser: {
    effect: 'deesser',
    workletName: DEESSER_WORKLET_NAME,
    workletCode: DEESSER_WORKLET_CODE,
    sharedWorkletFile: 'deesserWorklet.ts',
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      band: typeof params.band === 'string' ? params.band : 'high',
      listenMode: typeof params.listenMode === 'string' ? params.listenMode : 'normal',
      processing: Number(params.processing ?? 0),
      intensity: Number(params.intensity ?? 50),
      sharpness: Number(params.sharpness ?? 50),
      mix: 100, // Wet/Dry géré au niveau du slot LiveAudioRack
      bypass: false,
    }),
  },
  transient: {
    effect: 'transient',
    workletName: TRANSIENT_WORKLET_NAME,
    workletCode: TRANSIENT_WORKLET_CODE,
    sharedWorkletFile: 'transientWorklet.ts',
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      attack: Number(params.attack ?? 0),
      pump: Number(params.pump ?? 0),
      sustain: Number(params.sustain ?? 0),
      speed: Number(params.speed ?? 100),
      clip: Boolean(params.clip ?? false),
      outputGain: Number(params.outputGain ?? 0),
      mix: 100, // Wet/Dry géré au niveau du slot LiveAudioRack
      bypass: false,
    }),
  },
  reviver: {
    effect: 'reviver',
    workletName: REVIVER_WORKLET_NAME,
    workletCode: REVIVER_WORKLET_CODE,
    sharedWorkletFile: 'reviverWorklet.ts',
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      input: Number(params.input ?? 0),
      shape: Number(params.shape ?? 0),
      life: Number(params.life ?? 0),
      output: Number(params.output ?? 0),
      oversample: Boolean(params.oversample ?? false),
      mix: 100, // Wet/Dry géré au niveau du slot LiveAudioRack
      bypass: false,
    }),
  },
  chorus: {
    effect: 'chorus',
    workletName: MODULATION_WORKLET_NAME,
    workletCode: MODULATION_WORKLET_CODE,
    sharedWorkletFile: 'modulationWorklet.ts',
    usesInternalGlobalMix: false,
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => {
      const depth = Math.max(0, Math.min(1, Number(params.depth ?? 0)));
      const feedback = Math.max(-0.95, Math.min(0.95, Number(params.feedback ?? 0)));
      const isNeutral = depth <= 0.001 && Math.abs(feedback) <= 0.001;
      return {
        kind: 'chorus',
        rateHz: Number(params.rateHz ?? 0.05),
        depth,
        delayMs: Number(params.delayMs ?? 5),
        feedback,
        voices: Number(params.voices ?? 1),
        spread: Number(params.spread ?? 0),
        throughZero: false,
        // Régime 1 : 100 % Wet interne lorsque actif (le slot gère le Mix), 0 à l'état neutre (zéro retard)
        mix: isNeutral ? 0 : 1,
        bypass: false,
      };
    },
  },
  flanger: {
    effect: 'flanger',
    workletName: MODULATION_WORKLET_NAME,
    workletCode: MODULATION_WORKLET_CODE,
    sharedWorkletFile: 'modulationWorklet.ts',
    usesInternalGlobalMix: (params) => Boolean(params.throughZero),
    getLatencySamples: (sampleRate, params) => {
      if (!params.throughZero) return 0;
      const delayMs = Math.max(0.1, Math.min(45, Number(params.delayMs ?? 0.1)));
      return Math.max(0, Math.round((delayMs * sampleRate) / 1000));
    },
    toWorkletMessage: (params) => {
      const tz = Boolean(params.throughZero ?? false);
      const depth = Math.max(0, Math.min(1, Number(params.depth ?? 0)));
      const feedback = Math.max(-0.95, Math.min(0.95, Number(params.feedback ?? 0)));
      const isNeutral = depth <= 0.001 && Math.abs(feedback) <= 0.001;
      const rawMix = Number(params.mix ?? 0);
      const normMix = rawMix > 1 ? Math.max(0, Math.min(1, rawMix / 100)) : Math.max(0, Math.min(1, rawMix));
      const normTzMix =
        params.globalMix !== undefined && Number.isFinite(Number(params.globalMix))
          ? Math.max(0, Math.min(1, Number(params.globalMix) / 100))
          : normMix;
      return {
        kind: 'flanger',
        rateHz: Number(params.rateHz ?? 0.05),
        depth,
        delayMs: Number(params.delayMs ?? 0.1),
        feedback,
        voices: Number(params.voices ?? 1),
        spread: Number(params.spread ?? 0),
        throughZero: tz,
        // Régime 2 (Through-Zero) : Mix du slot relayé en interne pour préserver l'annulation de phase.
        // Régime 1 (Standard) : 100 % Wet interne lorsque actif, 0 à l'état neutre (zéro retard).
        mix: tz ? normTzMix : isNeutral ? 0 : 1,
        bypass: false,
      };
    },
  },
  maximizer: {
    effect: 'maximizer',
    workletName: OZONE_WORKLET_NAME,
    workletCode: OZONE_WORKLET_CODE,
    sharedWorkletFile: 'ozoneWorklet.ts',
    processorOptions: { kind: 'maximizer' },
    // Option A : algorithme fidèle à processMaximizer (0 lookahead -> 0 sample de latence fixe)
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      kind: 'maximizer',
      params,
      bypass: false,
    }),
  },
  'bass-control': {
    effect: 'bass-control',
    workletName: OZONE_WORKLET_NAME,
    workletCode: OZONE_WORKLET_CODE,
    sharedWorkletFile: 'ozoneWorklet.ts',
    processorOptions: { kind: 'bass-control' },
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      kind: 'bass-control',
      params,
      bypass: false,
    }),
  },
  unlimiter: {
    effect: 'unlimiter',
    workletName: OZONE_WORKLET_NAME,
    workletCode: OZONE_WORKLET_CODE,
    sharedWorkletFile: 'ozoneWorklet.ts',
    processorOptions: { kind: 'unlimiter' },
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => ({
      kind: 'unlimiter',
      params,
      bypass: false,
    }),
  },
  softclip: {
    effect: 'softclip',
    workletName: SOFTCLIP_WORKLET_NAME,
    workletCode: SOFTCLIP_WORKLET_CODE,
    sharedWorkletFile: 'softClipWorklet.ts',
    getLatencySamples: (_sampleRate, params) => {
      const s = sanitizeSoftClipSettings(params);
      return getSoftClipLatencySamples(s);
    },
    toWorkletMessage: (params) => {
      const s = sanitizeSoftClipSettings(params);
      return {
        driveDb: s.driveDb,
        thresholdDb: s.thresholdDb,
        outputGainDb: s.outputGainDb,
        mode: s.mode,
        curve: s.curve,
        oversample: s.oversample,
        oversamplingFactor: s.oversamplingFactor,
        mix: 100, // Wet/Dry géré au niveau du slot LiveAudioRack
      };
    },
  },
  multiband: {
    effect: 'multiband',
    workletName: MULTIBAND_WORKLET_NAME,
    workletCode: '',
    sharedWorkletFile: MULTIBAND_MONSTER_ADAPTER_SPEC.sharedWorkletFile,
    usesInternalGlobalMix: true,
    createNode: (ctx) => createMultibandMonsterWorkletNode(ctx),
    getLatencySamples: (sampleRate, params) => {
      const s = sanitizeMultibandMonsterSettings(params);
      return getMultibandMonsterLatencySamples(sampleRate, s);
    },
    toWorkletMessage: (params) =>
      MULTIBAND_MONSTER_ADAPTER_SPEC.toWorkletMessage(params, {
        bypass: false,
      }) as Record<string, unknown>,
  },
  echo: {
    effect: 'echo',
    workletName: DELAY_WORKLET_NAME,
    workletCode: DELAY_WORKLET_CODE,
    sharedWorkletFile: 'delayWorklet.ts',
    usesInternalGlobalMix: true,
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => {
      const s = sanitizeDelaySettings(params);
      return {
        ...s,
        bypass: false,
      };
    },
  },
  reverb: {
    effect: 'reverb',
    workletName: REVERB_WORKLET_NAME,
    workletCode: REVERB_WORKLET_CODE,
    sharedWorkletFile: 'reverbWorklet.ts',
    usesInternalGlobalMix: true,
    getLatencySamples: () => 0,
    toWorkletMessage: (params) => {
      const s = reverbSettings({ ...NEUTRAL_REVERB, ...params });
      return {
        ...s,
        bypass: false,
      };
    },
  },
  vox: {
    effect: 'vox',
    workletName: 'zonyx-vox-composite',
    workletCode: '',
    sharedWorkletFile: 'voxRealtimeChain.ts',
    createCompositeSlot: (engine, params) => createVoxRealtimeChain(engine, params),
    getLatencySamples: (sampleRate, params) => getVoxLatencySamples(sampleRate, params),
    toWorkletMessage: (params) => ({ ...params }),
  },
};

export function isRealtimeMasteringEffect(effect: string | null | undefined): effect is RealtimeMasteringEffectId {
  return typeof effect === 'string' && effect in REALTIME_MASTERING_ADAPTERS;
}

export interface MasteringRackSlotInput {
  uid: string;
  effect: RealtimeMasteringEffectId;
  enabled: boolean;
  mix: number;
  params: Record<string, unknown>;
}

interface ManagedSlot {
  uid: string;
  effect: RealtimeMasteringEffectId;
  adapter: RealtimeEffectAdapter;
  node: AudioWorkletNode | null;
  composite?: VoxCompositeSlotHandle;
  params: Record<string, unknown>;
  mix: number;
}

export class MasteringRackController {
  private readonly engine: AudioEngine;
  private rack: LiveAudioRack | null = null;
  private preNode: AudioWorkletNode | null = null;
  private postNode: AudioWorkletNode | null = null;
  private loudnessNode: AudioWorkletNode | null = null;
  private slots = new Map<string, ManagedSlot>();
  private preParams: MasterPreBusParams = { ...DEFAULT_MASTER_PRE_PARAMS };
  private postParams: MasterPostBusParams = { ...DEFAULT_MASTER_POST_PARAMS };
  private loudnessListeners = new Set<(telemetry: LiveLoudnessTelemetry) => void>();
  private slotReadyListeners = new Map<string, Set<(node: AudioWorkletNode) => void>>();
  private lastTelemetry: LiveLoudnessTelemetry | null = null;
  private mounted = false;
  private disposed = false;

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  async mount(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.mounted) return true;

    const ctx = this.engine.getAudioContext();
    const [preNode, postNode, loudnessNode] = await Promise.all([
      this.engine.createWorkletNode(MASTER_BUS_WORKLET_NAME, MASTER_BUS_WORKLET_CODE, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { stage: 'pre' },
      }),
      this.engine.createWorkletNode(MASTER_BUS_WORKLET_NAME, MASTER_BUS_WORKLET_CODE, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { stage: 'post' },
      }),
      this.engine.createWorkletNode(LOUDNESS_WORKLET_NAME, LOUDNESS_WORKLET_CODE, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      }),
    ]);

    if (this.disposed || !preNode || !postNode || !loudnessNode) {
      this.disposeWorkletNode(preNode);
      this.disposeWorkletNode(postNode);
      this.disposeWorkletNode(loudnessNode);
      return false;
    }

    const rack = new LiveAudioRack(ctx);
    preNode.connect(rack.input);
    rack.output.connect(postNode);
    postNode.connect(loudnessNode);

    loudnessNode.port.onmessage = (ev: MessageEvent) => {
      const data = ev.data as LiveLoudnessTelemetry | undefined;
      if (!data || typeof data.momentaryLufs !== 'number') return;
      this.lastTelemetry = data;
      this.loudnessListeners.forEach((fn) => fn(data));
    };

    this.preNode = preNode;
    this.rack = rack;
    this.postNode = postNode;
    this.loudnessNode = loudnessNode;
    this.mounted = true;

    this.preNode.port.postMessage({ stage: 'pre', ...this.preParams, immediate: true });
    this.postNode.port.postMessage({ stage: 'post', ...this.postParams, immediate: true });

    this.engine.setLiveInsertEndpoints(preNode, loudnessNode, {
      latencySamples: rack.getTotalLatencySamples(),
      bypassed: false,
      rampMs: 8,
    });
    return true;
  }

  isMounted(): boolean {
    return this.mounted && !this.disposed;
  }

  async addSlot(input: MasteringRackSlotInput, index?: number): Promise<boolean> {
    if (!this.mounted || !this.rack || this.disposed) return false;
    const existing = this.slots.get(input.uid);
    if (existing && existing.effect === input.effect) {
      this.updateSlotParams(input.uid, input.params);
      this.setSlotEnabled(input.uid, input.enabled);
      this.setSlotMix(input.uid, input.mix);
      return true;
    }
    if (existing) {
      this.removeSlot(input.uid);
    }

    const adapter = REALTIME_MASTERING_ADAPTERS[input.effect];
    if (!adapter) return false;

    const slotMix = Number.isFinite(input.mix) ? Math.max(0, Math.min(100, input.mix)) : 100;
    const isInternalMix = resolveUsesInternalGlobalMix(adapter, input.params);
    const paramsCopy: Record<string, unknown> = isInternalMix
      ? { ...input.params, globalMix: slotMix }
      : { ...input.params };

    if (adapter.createCompositeSlot) {
      const composite = await adapter.createCompositeSlot(this.engine, paramsCopy);
      if (!composite || this.disposed || !this.rack) {
        composite?.dispose();
        return false;
      }
      const latencySamples = composite.getLatencySamples();
      this.slots.set(input.uid, {
        uid: input.uid,
        effect: input.effect,
        adapter,
        node: null,
        composite,
        params: paramsCopy,
        mix: slotMix,
      });
      this.rack.addSlot(
        {
          uid: input.uid,
          node: composite.input,
          outputNode: composite.output,
          enabled: input.enabled,
          mix: isInternalMix ? 100 : slotMix,
          latencySamples,
        },
        index
      );
      this.syncLatencyToEngine();
      return true;
    }

    const node = adapter.createNode
      ? await adapter.createNode(this.engine.getAudioContext())
      : await this.engine.createWorkletNode(adapter.workletName, adapter.workletCode, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          ...(adapter.processorOptions ? { processorOptions: adapter.processorOptions } : {}),
        });
    if (!node || this.disposed || !this.rack) {
      this.disposeWorkletNode(node);
      return false;
    }

    const initMsg = adapter.toWorkletMessage(paramsCopy);
    node.port.postMessage(
      input.effect === 'echo' || input.effect === 'reverb'
        ? { ...initMsg, immediate: true }
        : initMsg
    );
    const latencySamples = adapter.getLatencySamples(this.engine.getContextSampleRate(), paramsCopy);

    this.slots.set(input.uid, {
      uid: input.uid,
      effect: input.effect,
      adapter,
      node,
      params: paramsCopy,
      mix: slotMix,
    });

    const waiters = this.slotReadyListeners.get(input.uid);
    if (waiters) {
      this.slotReadyListeners.delete(input.uid);
      waiters.forEach((fn) => fn(node));
    }

    this.rack.addSlot(
      {
        uid: input.uid,
        node,
        enabled: input.enabled,
        mix: isInternalMix ? 100 : slotMix,
        latencySamples,
      },
      index
    );
    this.syncLatencyToEngine();
    return true;
  }

  removeSlot(uid: string): boolean {
    const managed = this.slots.get(uid);
    if (!managed) return false;
    this.slots.delete(uid);
    this.rack?.removeSlot(uid);
    if (managed.composite) managed.composite.dispose();
    else this.disposeWorkletNode(managed.node);
    this.syncLatencyToEngine();
    return true;
  }

  updateSlotParams(uid: string, params: Record<string, unknown>): boolean {
    const managed = this.slots.get(uid);
    if (!managed || !this.rack) return false;
    const wasInternal = resolveUsesInternalGlobalMix(managed.adapter, managed.params);
    const merged: Record<string, unknown> = { ...managed.params, ...params };
    const isInternal = resolveUsesInternalGlobalMix(managed.adapter, merged);
    managed.params = isInternal ? { ...merged, globalMix: managed.mix } : merged;
    if (managed.composite) {
      managed.composite.updateParams(managed.params);
    } else if (managed.node) {
      managed.node.port.postMessage(managed.adapter.toWorkletMessage(managed.params));
    }
    const nextLatency = managed.composite
      ? managed.composite.getLatencySamples()
      : managed.adapter.getLatencySamples(this.engine.getContextSampleRate(), managed.params);
    if (isInternal !== wasInternal) {
      this.rack.updateSlot(
        uid,
        { latencySamples: nextLatency, mix: isInternal ? 100 : managed.mix },
        10
      );
    } else {
      this.rack.updateSlot(uid, { latencySamples: nextLatency });
    }
    this.syncLatencyToEngine();
    return true;
  }

  setSlotEnabled(uid: string, enabled: boolean, rampMs = 8): boolean {
    if (!this.rack || !this.slots.has(uid)) return false;
    const ok = this.rack.updateSlot(uid, { enabled }, rampMs);
    this.syncLatencyToEngine();
    return ok;
  }

  setSlotMix(uid: string, mix: number, rampMs = 8): boolean {
    const managed = this.slots.get(uid);
    if (!this.rack || !managed) return false;
    const clampedMix = Number.isFinite(mix) ? Math.max(0, Math.min(100, mix)) : 100;
    managed.mix = clampedMix;
    if (resolveUsesInternalGlobalMix(managed.adapter, managed.params)) {
      // Relais Wet/Dry en interne (aligné en phase) ; LiveAudioRack reste à 100 % Wet (zéro double mix, zéro peigne)
      managed.params = { ...managed.params, globalMix: clampedMix };
      if (managed.composite) managed.composite.updateParams(managed.params);
      else if (managed.node) managed.node.port.postMessage(managed.adapter.toWorkletMessage(managed.params));
      const nextLatency = managed.adapter.getLatencySamples(
        this.engine.getContextSampleRate(),
        managed.params
      );
      this.rack.updateSlot(uid, { mix: 100, latencySamples: nextLatency }, rampMs);
      this.syncLatencyToEngine();
      return true;
    }
    return this.rack.updateSlot(uid, { mix: clampedMix }, rampMs);
  }

  reorderSlots(orderedUids: string[], crossfadeMs = 6): void {
    if (!this.rack) return;
    this.rack.reorder(orderedUids, this.engine.isPlaying ? crossfadeMs : 0);
  }

  getSlotOrder(): string[] {
    return this.rack ? this.rack.getSlotOrder() : [];
  }

  getSlotNode(uid: string): AudioWorkletNode | null {
    return this.slots.get(uid)?.node ?? null;
  }

  onSlotNodeReady(uid: string, listener: (node: AudioWorkletNode) => void): () => void {
    const existing = this.slots.get(uid)?.node;
    if (existing) {
      listener(existing);
      return () => {};
    }
    let set = this.slotReadyListeners.get(uid);
    if (!set) {
      set = new Set();
      this.slotReadyListeners.set(uid, set);
    }
    set.add(listener);
    return () => {
      const current = this.slotReadyListeners.get(uid);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.slotReadyListeners.delete(uid);
    };
  }

  setGlobalBypass(bypassed: boolean, rampMs = 8): void {
    this.engine.setLiveInsertBypass(bypassed, rampMs);
    this.rack?.setGlobalBypass(bypassed, rampMs);
    this.syncLatencyToEngine();
  }

  setSoloSlot(uid: string | null, rampMs = 8): void {
    this.rack?.setSoloSlot(uid, rampMs);
    this.syncLatencyToEngine();
  }

  setDeltaSlot(uid: string | null, rampMs = 8): void {
    this.rack?.setDeltaSlot(uid, rampMs);
    this.syncLatencyToEngine();
  }

  setPreParams(patch: Partial<MasterPreBusParams>): void {
    this.preParams = { ...this.preParams, ...patch };
    this.preNode?.port.postMessage({ stage: 'pre', ...this.preParams });
  }

  setPostParams(patch: Partial<MasterPostBusParams>): void {
    this.postParams = { ...this.postParams, ...patch };
    this.postNode?.port.postMessage({ stage: 'post', ...this.postParams });
  }

  onLoudnessTelemetry(listener: (telemetry: LiveLoudnessTelemetry) => void): () => void {
    this.loudnessListeners.add(listener);
    return () => {
      this.loudnessListeners.delete(listener);
    };
  }

  getLastLoudnessTelemetry(): LiveLoudnessTelemetry | null {
    return this.lastTelemetry;
  }

  resetLoudnessMeter(): void {
    this.lastTelemetry = null;
    this.loudnessNode?.port.postMessage({ type: 'reset' });
  }

  getTotalLatencySamples(): number {
    return this.rack ? this.rack.getTotalLatencySamples() : 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mounted = false;

    this.engine.clearLiveInsertChain(8);
    for (const managed of this.slots.values()) {
      if (managed.composite) managed.composite.dispose();
      else this.disposeWorkletNode(managed.node);
    }
    this.slots.clear();
    this.rack?.dispose();
    this.rack = null;
    this.disposeWorkletNode(this.preNode);
    this.disposeWorkletNode(this.postNode);
    this.disposeWorkletNode(this.loudnessNode);
    this.preNode = null;
    this.postNode = null;
    this.loudnessNode = null;
    this.loudnessListeners.clear();
    this.slotReadyListeners.clear();
  }

  private syncLatencyToEngine(): void {
    const latency = this.rack ? this.rack.getTotalLatencySamples() : 0;
    this.engine.setLiveInsertLatencySamples(latency);
  }

  private disposeWorkletNode(node: AudioWorkletNode | null): void {
    if (!node) return;
    try {
      node.port.postMessage({ dispose: true });
    } catch {
      /* ignore */
    }
    try {
      node.disconnect();
    } catch {
      /* ignore */
    }
  }
}
