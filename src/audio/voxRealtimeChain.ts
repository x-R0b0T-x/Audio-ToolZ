/**
 * Z-VoX — Orchestrateur temps réel (V2.1).
 *
 * Principe architectural : ZÉRO moteur DSP dupliqué.
 * Réutilise strictement les 6 AudioWorklets existants d'Audio ToolZ à l'intérieur
 * d'un `LiveAudioRack` interne dédié :
 * - `eq`         → `ADVANCED_WORKLET_NAME` (advancedWorklet.ts, kind: 'eq')
 * - `deesser`    → `DEESSER_WORKLET_NAME` (deesserWorklet.ts)
 * - `compressor` → `ADVANCED_WORKLET_NAME` (advancedWorklet.ts, kind: 'dynamics')
 * - `clipper`    → `SOFTCLIP_WORKLET_NAME` (softClipWorklet.ts)
 * - `delay`      → `DELAY_WORKLET_NAME` (delayWorklet.ts)
 * - `reverb`     → `REVERB_WORKLET_NAME` (reverbWorklet.ts)
 *
 * L'ordre de traitement audio suit exactement `chain = simple ? buildVoxChainFromMacros(macros) : modules`.
 */

import { ADVANCED_WORKLET_CODE, ADVANCED_WORKLET_NAME } from './advancedWorklet';
import { DEESSER_WORKLET_CODE, DEESSER_WORKLET_NAME } from './deesserWorklet';
import { DELAY_WORKLET_CODE, DELAY_WORKLET_NAME } from './delayWorklet';
import { sanitizeDelaySettings } from './delayDsp';
import { sections } from './effectsModel.mjs';
import type { AudioEngine } from './engine';
import { LiveAudioRack } from './liveRack';
import { MODULATION_WORKLET_CODE, MODULATION_WORKLET_NAME } from './modulationWorklet';
import { reverbSettings } from './reverb.mjs';
import { NEUTRAL_REVERB } from './reverbNeutral.mjs';
import { REVERB_WORKLET_CODE, REVERB_WORKLET_NAME } from './reverbWorklet';
import { sanitizeSoftClipSettings } from './softClipDsp';
import { SOFTCLIP_WORKLET_CODE, SOFTCLIP_WORKLET_NAME } from './softClipWorklet';
import { DEFAULT_STEREO_SETTINGS } from './stereoImagerDsp';
import { STEREO_WORKLET_CODE, STEREO_WORKLET_NAME } from './stereoWorklet';
import {
  buildVoxChainFromMacros,
  buildVoxEqBands,
  buildVoxSfxEqBands,
  isVoxNeutral,
  sanitizeVoxSettings,
  type VoxModuleId,
  type VoxModuleSlot,
  type VoxSettings,
  type VoxSfxType,
} from './voxDsp';

export type VoxAuxNodeId = 'sfxEq' | 'sfxMod' | 'sfxStereo';
type VoxAnyNodeId = VoxModuleId | VoxAuxNodeId;

function getSfxType(mod: VoxModuleSlot): VoxSfxType {
  const t = mod.params?.sfxType;
  if (t === 'mic' || t === 'radio' || t === 'telephone' || t === 'amp' || t === 'chorus' || t === 'phaser' || t === 'widen') {
    return t;
  }
  return 'sat';
}

function sfxUsesClipper(t: VoxSfxType): boolean {
  return t === 'sat' || t === 'mic' || t === 'radio' || t === 'telephone' || t === 'amp';
}

export interface VoxCompositeSlotHandle {
  input: AudioNode;
  output: AudioNode;
  updateParams: (params: Record<string, unknown>, options?: { immediate?: boolean; bypass?: boolean }) => void;
  getLatencySamples: () => number;
  getOutputPeakDb: () => number;
  dispose: () => void;
}

/** Calcule la latence algorithmique cumulée active de Z-VoX en échantillons. */
export function getVoxLatencySamples(
  _sampleRate: number,
  rawSettings?: Partial<VoxSettings> | Record<string, unknown>
): number {
  const s = sanitizeVoxSettings(rawSettings);
  if (isVoxNeutral(s)) return 0;
  const chain = s.mode === 'simple' ? buildVoxChainFromMacros(s.macros) : s.modules;
  let total = 0;
  for (const mod of chain) {
    if (!mod.enabled || mod.mix <= 0.001) continue;
    if (mod.id === 'clipper') {
      if (sfxUsesClipper(getSfxType(mod))) {
        const sc = sanitizeSoftClipSettings(mod.params);
        const factor = sc.oversamplingFactor ?? (sc.oversample ? 2 : 1);
        if (factor > 1) total += 12;
      }
    }
  }
  return total;
}

function dbToLin(db: number): number {
  return Math.pow(10, Math.max(-12, Math.min(12, db)) / 20);
}

function getModuleLatency(mod: VoxModuleSlot): number {
  if (mod.id === 'clipper' && sfxUsesClipper(getSfxType(mod))) {
    const sc = sanitizeSoftClipSettings(mod.params);
    const factor = sc.oversamplingFactor ?? (sc.oversample ? 2 : 1);
    return factor > 1 ? 12 : 0;
  }
  return 0;
}

function buildModuleMessage(
  mod: VoxModuleSlot,
  sampleRate: number,
  immediate: boolean
): Record<string, unknown> {
  const imm = immediate ? { immediate: true } : {};
  switch (mod.id) {
    case 'eq': {
      const bands = buildVoxEqBands(sampleRate, mod.params);
      const flat = bands.flatMap((b) => sections(b, sampleRate));
      return { kind: 'eq', sections: flat, bypass: false, ...imm };
    }
    case 'deesser': {
      return {
        band: typeof mod.params.band === 'string' ? mod.params.band : 'high',
        listenMode: 'normal',
        processing: Number(mod.params.processing ?? 0),
        intensity: Number(mod.params.intensity ?? 50),
        sharpness: Number(mod.params.sharpness ?? 50),
        mix: 100,
        bypass: false,
        ...imm,
      };
    }
    case 'compressor': {
      return {
        kind: 'dynamics',
        params: {
          mode: 'compressor',
          input: Number(mod.params.input ?? 0),
          ceiling: Number(mod.params.ceiling ?? 0),
          threshold: Number(mod.params.threshold ?? 0),
          ratio: Number(mod.params.ratio ?? 1),
          knee: Number(mod.params.knee ?? 0),
          attack: Number(mod.params.attack ?? 10),
          release: Number(mod.params.release ?? 120),
          makeup: Number(mod.params.makeup ?? 0),
        },
        bypass: false,
        ...imm,
      };
    }
    case 'clipper': {
      const s = sanitizeSoftClipSettings({ ...mod.params, mix: 100 });
      return {
        ...s,
        oversamplingFactor: s.oversamplingFactor ?? (s.oversample ? 2 : 1),
        mix: 100,
        bypass: false,
        ...imm,
      };
    }
    case 'delay': {
      const rawMode = mod.params.mode === 'pingpong' ? 'ping-pong' : mod.params.mode;
      const rawWet = Number(mod.params.wet ?? 0);
      const effWet = mod.enabled && mod.mix > 0.001 ? (Number.isFinite(rawWet) && rawWet > 0.001 ? rawWet : 75) : rawWet;
      const s = sanitizeDelaySettings({ ...mod.params, mode: rawMode, wet: effWet, globalMix: mod.mix });
      return { ...s, globalMix: mod.mix, bypass: false, ...imm };
    }
    case 'reverb': {
      const rawRev = Number(mod.params.reverb ?? 0);
      const rawRefl = Number(mod.params.reflections ?? 0);
      const hasWet = (Number.isFinite(rawRev) && rawRev > 0.001) || (Number.isFinite(rawRefl) && rawRefl > 0.001);
      const active = mod.enabled && mod.mix > 0.001;
      const s = reverbSettings({
        ...NEUTRAL_REVERB,
        ...mod.params,
        direct: Number.isFinite(Number(mod.params.direct)) ? Number(mod.params.direct) : 100,
        reverb: active && !hasWet ? 65 : rawRev,
        reflections: active && !hasWet ? 24 : rawRefl,
        globalMix: mod.mix,
      });
      return { ...s, globalMix: mod.mix, bypass: false, ...imm };
    }
  }
}

export class VoxRealtimeChain implements VoxCompositeSlotHandle {
  private readonly ctx: AudioContext;
  private readonly subRack: LiveAudioRack;
  private readonly nodes: Map<VoxAnyNodeId, AudioWorkletNode>;
  private readonly inputGain: GainNode;
  private readonly outputGain: GainNode;
  private readonly analyser: AnalyserNode | null;
  private readonly peakBuf: Float32Array<ArrayBuffer> | null;
  private disposed = false;

  readonly input: AudioNode;
  readonly output: AudioNode;

  constructor(
    ctx: AudioContext,
    nodes: Map<VoxAnyNodeId, AudioWorkletNode>,
    initialParams?: Partial<VoxSettings> | Record<string, unknown>
  ) {
    this.ctx = ctx;
    this.nodes = nodes;
    this.subRack = new LiveAudioRack(ctx);
    this.inputGain = ctx.createGain();
    this.inputGain.gain.setValueAtTime(1, ctx.currentTime);
    this.inputGain.connect(this.subRack.input);
    this.outputGain = ctx.createGain();
    this.outputGain.gain.setValueAtTime(1, ctx.currentTime);

    this.subRack.output.connect(this.outputGain);
    this.analyser = typeof ctx.createAnalyser === 'function' ? ctx.createAnalyser() : null;
    if (this.analyser) {
      this.analyser.fftSize = 256;
      this.outputGain.connect(this.analyser);
      this.peakBuf = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    } else {
      this.peakBuf = null;
    }

    this.input = this.inputGain;
    this.output = this.outputGain;

    const s = sanitizeVoxSettings(initialParams);
    const chain = s.mode === 'simple' ? buildVoxChainFromMacros(s.macros) : s.modules;
    for (const mod of chain) {
      const node = this.nodes.get(mod.id);
      if (!node) continue;
      const isInternal = mod.id === 'delay' || mod.id === 'reverb';
      this.subRack.addSlot(
        {
          uid: mod.id,
          node,
          enabled: mod.enabled && mod.mix > 0.001,
          mix: isInternal ? 100 : mod.mix,
          latencySamples: getModuleLatency(mod),
        },
        undefined,
        0
      );
      if (mod.id === 'clipper') {
        for (const auxId of ['sfxEq', 'sfxMod', 'sfxStereo'] as const) {
          const auxNode = this.nodes.get(auxId);
          if (!auxNode) continue;
          this.subRack.addSlot(
            { uid: auxId, node: auxNode, enabled: false, mix: 100, latencySamples: 0 },
            undefined,
            0
          );
        }
      }
    }
    this.applySettings(s, { immediate: true, bypass: false });
  }

  applySettings(
    raw: Partial<VoxSettings> | Record<string, unknown>,
    options?: { immediate?: boolean; bypass?: boolean }
  ): void {
    if (this.disposed) return;
    const s = sanitizeVoxSettings(raw);
    const immediate = Boolean(options?.immediate);
    const bypass = Boolean(options?.bypass);
    const chain = s.mode === 'simple' ? buildVoxChainFromMacros(s.macros) : s.modules;
    const sr = this.ctx.sampleRate || 48000;
    const rampMs = immediate ? 0 : 8;

    const orderIds: string[] = [];
    for (const m of chain) {
      orderIds.push(m.id);
      if (m.id === 'clipper') {
        for (const auxId of ['sfxEq', 'sfxMod', 'sfxStereo'] as const) {
          if (this.nodes.has(auxId)) orderIds.push(auxId);
        }
      }
    }
    this.subRack.reorder(orderIds, immediate ? 0 : 6);

    for (const mod of chain) {
      const node = this.nodes.get(mod.id);
      if (!node) continue;
      const active = !bypass && mod.enabled && mod.mix > 0.001;
      const isInternal = mod.id === 'delay' || mod.id === 'reverb';

      if (mod.id === 'clipper') {
        const sfxType = getSfxType(mod);
        const sfxDepth = Math.max(0, Math.min(100, Number(mod.params.sfxDepth ?? 60) || 0));
        const usesClip = sfxUsesClipper(sfxType);
        const usesEq = sfxType === 'mic' || sfxType === 'radio' || sfxType === 'telephone' || sfxType === 'amp';
        const usesMod = sfxType === 'chorus' || sfxType === 'phaser';
        const usesStereo = sfxType === 'widen';
        const imm = immediate ? { immediate: true } : {};

        try {
          node.port.postMessage(buildModuleMessage(mod, sr, immediate));
        } catch { /* ignore closed port */ }
        this.subRack.updateSlot(
          'clipper',
          {
            enabled: active && usesClip,
            mix: usesEq ? 100 : mod.mix,
            latencySamples: usesClip ? getModuleLatency(mod) : 0,
          },
          rampMs
        );

        const sfxEqNode = this.nodes.get('sfxEq');
        if (sfxEqNode) {
          if (active && usesEq) {
            const flat = buildVoxSfxEqBands(sr, sfxType).flatMap((b) => sections(b, sr));
            try { sfxEqNode.port.postMessage({ kind: 'eq', sections: flat, bypass: false, ...imm }); } catch { /* closed */ }
          } else {
            try { sfxEqNode.port.postMessage({ kind: 'eq', sections: [], bypass: true, ...imm }); } catch { /* closed */ }
          }
          this.subRack.updateSlot('sfxEq', { enabled: active && usesEq, mix: mod.mix, latencySamples: 0 }, rampMs);
        }

        const sfxModNode = this.nodes.get('sfxMod');
        if (sfxModNode) {
          if (active && usesMod) {
            const customRate = Number(mod.params.rateHz);
            const hasRate = Number.isFinite(customRate) && customRate >= 0.05;
            const rateHz = hasRate ? Math.max(0.05, Math.min(12, customRate)) : (sfxType === 'chorus' ? 0.65 : 0.45);
            const msg = sfxType === 'chorus'
              ? { kind: 'chorus', rateHz, depth: 0.2 + (sfxDepth / 100) * 0.65, delayMs: 14, feedback: 0, voices: 3, spread: 0.75, mix: 1, throughZero: false, bypass: false, ...imm }
              : { kind: 'flanger', rateHz, depth: 0.25 + (sfxDepth / 100) * 0.65, delayMs: 1.8, feedback: 0.62, voices: 1, spread: 0.5, mix: 1, throughZero: false, bypass: false, ...imm };
            try { sfxModNode.port.postMessage(msg); } catch { /* closed */ }
          } else {
            try { sfxModNode.port.postMessage({ bypass: true, ...imm }); } catch { /* closed */ }
          }
          this.subRack.updateSlot('sfxMod', { enabled: active && usesMod, mix: mod.mix, latencySamples: 0 }, rampMs);
        }

        const sfxStereoNode = this.nodes.get('sfxStereo');
        if (sfxStereoNode) {
          if (active && usesStereo) {
            try {
              sfxStereoNode.port.postMessage({
                crossovers: [...DEFAULT_STEREO_SETTINGS.crossovers],
                widths: [0, sfxDepth * 0.5, sfxDepth * 0.85, sfxDepth * 0.7],
                stereoize: true,
                stereoizeAmount: 35 + sfxDepth * 0.65,
                stereoizeMode: 'mode2',
                stereoizeDelayMs: 6,
                bypass: false,
              });
            } catch { /* closed */ }
          } else {
            try { sfxStereoNode.port.postMessage({ bypass: true }); } catch { /* closed */ }
          }
          this.subRack.updateSlot('sfxStereo', { enabled: active && usesStereo, mix: mod.mix, latencySamples: 0 }, rampMs);
        }
        continue;
      }

      try {
        node.port.postMessage(buildModuleMessage(mod, sr, immediate));
      } catch {
        /* ignore closed port */
      }
      this.subRack.updateSlot(
        mod.id,
        {
          enabled: active,
          mix: isInternal ? 100 : mod.mix,
          latencySamples: getModuleLatency(mod),
        },
        rampMs
      );
    }

    const inLin = bypass ? 1 : dbToLin(s.inputGainDb ?? 0);
    const outLin = bypass ? 1 : dbToLin(s.outputGainDb);
    const now = this.ctx.currentTime;
    for (const [gn, target] of [[this.inputGain, inLin], [this.outputGain, outLin]] as const) {
      if (typeof gn.gain.cancelScheduledValues === 'function') {
        try {
          gn.gain.cancelScheduledValues(now);
        } catch {
          /* ignore */
        }
      }
      if (immediate) {
        gn.gain.setValueAtTime(target, now);
      } else {
        gn.gain.setValueAtTime(gn.gain.value, now);
        gn.gain.linearRampToValueAtTime(target, now + 0.008);
      }
    }
  }

  updateParams(
    params: Record<string, unknown>,
    options?: { immediate?: boolean; bypass?: boolean }
  ): void {
    this.applySettings(params, options);
  }

  getLatencySamples(): number {
    return this.subRack.getTotalLatencySamples();
  }

  getOutputPeakDb(): number {
    if (!this.analyser || !this.peakBuf || typeof this.analyser.getFloatTimeDomainData !== 'function') {
      return -120;
    }
    this.analyser.getFloatTimeDomainData(this.peakBuf);
    let pk = 0;
    for (let i = 0; i < this.peakBuf.length; i++) {
      const a = Math.abs(this.peakBuf[i]);
      if (a > pk) pk = a;
    }
    return pk > 1e-6 ? 20 * Math.log10(pk) : -120;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const node of this.nodes.values()) {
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
    this.nodes.clear();
    this.subRack.dispose();
    try {
      this.inputGain.disconnect();
    } catch {
      /* ignore */
    }
    try {
      this.outputGain.disconnect();
    } catch {
      /* ignore */
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        /* ignore */
      }
    }
  }
}

export async function createVoxRealtimeChain(
  engine: AudioEngine,
  initialParams?: Partial<VoxSettings> | Record<string, unknown>
): Promise<VoxCompositeSlotHandle | null> {
  const ctx = engine.getAudioContext();
  if (!ctx) return null;

  const opts = { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] };
  const [eq, deesser, compressor, clipper, delay, reverb, sfxEq, sfxMod, sfxStereo] = await Promise.all([
    engine.createWorkletNode(ADVANCED_WORKLET_NAME, ADVANCED_WORKLET_CODE, opts),
    engine.createWorkletNode(DEESSER_WORKLET_NAME, DEESSER_WORKLET_CODE, opts),
    engine.createWorkletNode(ADVANCED_WORKLET_NAME, ADVANCED_WORKLET_CODE, opts),
    engine.createWorkletNode(SOFTCLIP_WORKLET_NAME, SOFTCLIP_WORKLET_CODE, opts),
    engine.createWorkletNode(DELAY_WORKLET_NAME, DELAY_WORKLET_CODE, opts),
    engine.createWorkletNode(REVERB_WORKLET_NAME, REVERB_WORKLET_CODE, opts),
    engine.createWorkletNode(ADVANCED_WORKLET_NAME, ADVANCED_WORKLET_CODE, opts),
    engine.createWorkletNode(MODULATION_WORKLET_NAME, MODULATION_WORKLET_CODE, opts),
    engine.createWorkletNode(STEREO_WORKLET_NAME, STEREO_WORKLET_CODE, opts),
  ]);

  const map = new Map<VoxAnyNodeId, AudioWorkletNode>();
  if (eq) map.set('eq', eq);
  if (deesser) map.set('deesser', deesser);
  if (compressor) map.set('compressor', compressor);
  if (clipper) map.set('clipper', clipper);
  if (delay) map.set('delay', delay);
  if (reverb) map.set('reverb', reverb);
  if (sfxEq) map.set('sfxEq', sfxEq);
  if (sfxMod) map.set('sfxMod', sfxMod);
  if (sfxStereo) map.set('sfxStereo', sfxStereo);

  if (map.size === 0) return null;
  return new VoxRealtimeChain(ctx, map, initialParams);
}
