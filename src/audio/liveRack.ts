/**
 * Contrôleur de rack audio temps réel modulaire (Web Audio API).
 * Gère une chaîne ordonnée de modules (AudioWorkletNode ou AudioNode) avec :
 * - Bypass individuel sans clic (rampe linéaire douce 5-10 ms) ;
 * - Mixage parallèle Wet / Dry aligné en latence (DelayNode sur la branche Dry) ;
 * - Mode Solo d'un module ;
 * - Réordonnancement dynamique sans recréer les processeurs ;
 * - Calcul de la latence cumulée active de la chaîne.
 */

export interface LiveRackSlotConfig {
  uid: string;
  node: AudioNode;
  /** Nœud de sortie distinct pour les modules composites (ex. sous-rack Z-VoX). */
  outputNode?: AudioNode;
  enabled: boolean;
  /** Pourcentage Wet entre 0 et 100 (100 = 100 % traité, 0 = 100 % sec). */
  mix: number;
  /** Latence propre du module en échantillons (0 si zéro-latence). */
  latencySamples?: number;
}

interface InternalSlot {
  uid: string;
  processor: AudioNode;
  processorOutput: AudioNode;
  input: GainNode;
  output: GainNode;
  wetGain: GainNode;
  dryGain: GainNode;
  dryDelay: DelayNode | null;
  enabled: boolean;
  mix: number;
  latencySamples: number;
}

const DEFAULT_RAMP_MS = 8;
const MAX_SLOT_DELAY_SECONDS = 1.0;

function clampMix(mix: number): number {
  if (!Number.isFinite(mix)) return 100;
  return Math.max(0, Math.min(100, mix));
}

function clampLatency(samples: number | undefined): number {
  if (!Number.isFinite(samples)) return 0;
  return Math.max(0, Math.round(samples as number));
}

function rampParam(ctx: AudioContext, param: AudioParam, target: number, rampSeconds: number): void {
  const now = ctx.currentTime;
  if (typeof param.cancelScheduledValues === 'function') {
    try {
      param.cancelScheduledValues(now);
    } catch {
      /* ignore */
    }
  }
  if (rampSeconds <= 0) {
    param.setValueAtTime(target, now);
    return;
  }
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(target, now + rampSeconds);
}

export class LiveAudioRack {
  private readonly ctx: AudioContext;
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly wetBus: GainNode;
  private readonly dryBypassBus: GainNode;
  private readonly dryBypassDelay: DelayNode | null;
  private slots: InternalSlot[] = [];
  private soloUid: string | null = null;
  private deltaUid: string | null = null;
  private globalBypass = false;
  private reorderGen = 0;
  private disposed = false;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.wetBus = ctx.createGain();
    this.dryBypassBus = ctx.createGain();
    this.dryBypassDelay = typeof ctx.createDelay === 'function' ? ctx.createDelay(MAX_SLOT_DELAY_SECONDS) : null;

    this.wetBus.gain.setValueAtTime(1, ctx.currentTime);
    this.dryBypassBus.gain.setValueAtTime(0, ctx.currentTime);

    if (this.dryBypassDelay) {
      this.dryBypassDelay.delayTime.setValueAtTime(0, ctx.currentTime);
      this.input.connect(this.dryBypassDelay);
      this.dryBypassDelay.connect(this.dryBypassBus);
    } else {
      this.input.connect(this.dryBypassBus);
    }
    this.dryBypassBus.connect(this.output);
    this.wetBus.connect(this.output);
    this.rewireChain();
  }

  addSlot(config: LiveRackSlotConfig, index?: number, rampMs = DEFAULT_RAMP_MS): void {
    if (this.disposed) return;
    if (this.slots.some((s) => s.uid === config.uid)) {
      this.updateSlot(config.uid, config, rampMs);
      return;
    }

    const input = this.ctx.createGain();
    const output = this.ctx.createGain();
    const wetGain = this.ctx.createGain();
    const dryGain = this.ctx.createGain();
    const latencySamples = clampLatency(config.latencySamples);
    const dryDelay =
      typeof this.ctx.createDelay === 'function' ? this.ctx.createDelay(MAX_SLOT_DELAY_SECONDS) : null;

    const procOut = config.outputNode ?? config.node;
    input.connect(config.node);
    procOut.connect(wetGain);
    wetGain.connect(output);

    if (dryDelay) {
      dryDelay.delayTime.setValueAtTime(
        Math.min(MAX_SLOT_DELAY_SECONDS, latencySamples / Math.max(1, this.ctx.sampleRate)),
        this.ctx.currentTime
      );
      input.connect(dryDelay);
      dryDelay.connect(dryGain);
    } else {
      input.connect(dryGain);
    }
    dryGain.connect(output);

    const slot: InternalSlot = {
      uid: config.uid,
      processor: config.node,
      processorOutput: procOut,
      input,
      output,
      wetGain,
      dryGain,
      dryDelay,
      enabled: Boolean(config.enabled),
      mix: clampMix(config.mix),
      latencySamples,
    };

    const insertAt =
      index === undefined ? this.slots.length : Math.max(0, Math.min(this.slots.length, index));
    this.slots.splice(insertAt, 0, slot);

    this.rewireChain();
    this.applySlotGains(slot, rampMs);
    this.syncGlobalBypassDelay();
  }

  removeSlot(uid: string): boolean {
    const idx = this.slots.findIndex((s) => s.uid === uid);
    if (idx < 0) return false;
    const [removed] = this.slots.splice(idx, 1);
    if (this.soloUid === uid) this.soloUid = null;
    if (this.deltaUid === uid) this.deltaUid = null;
    this.disconnectSlotInternal(removed);
    this.rewireChain();
    this.refreshAllGains(DEFAULT_RAMP_MS);
    this.syncGlobalBypassDelay();
    return true;
  }

  updateSlot(
    uid: string,
    patch: Partial<Pick<LiveRackSlotConfig, 'enabled' | 'mix' | 'latencySamples'>>,
    rampMs = DEFAULT_RAMP_MS
  ): boolean {
    const slot = this.slots.find((s) => s.uid === uid);
    if (!slot) return false;
    const prevEffective = this.isSlotEffective(slot);
    const prevDry = prevEffective ? 1 - slot.mix / 100 : 1;
    let latencyChanged = false;
    if (patch.enabled !== undefined) {
      slot.enabled = Boolean(patch.enabled);
      latencyChanged = true;
    }
    if (patch.mix !== undefined) slot.mix = clampMix(patch.mix);
    const nextEffective = this.isSlotEffective(slot);
    const nextDry = nextEffective ? 1 - slot.mix / 100 : 1;
    if (patch.latencySamples !== undefined) {
      const prevLatency = slot.latencySamples;
      slot.latencySamples = clampLatency(patch.latencySamples);
      if (slot.dryDelay && slot.latencySamples !== prevLatency) {
        const delaySec = Math.min(
          MAX_SLOT_DELAY_SECONDS,
          slot.latencySamples / Math.max(1, this.ctx.sampleRate)
        );
        const rampSec = Math.max(0, Math.min(0.05, rampMs / 1000));
        // Lors d'un passage vers un routage 100 % Wet interne (ex. Flanger Standard -> Through-Zero),
        // différer le changement de délai à la fin de la rampe dryGain -> 0 pour éviter tout saut/chirp.
        const deferToRampEnd =
          this.deltaUid === null && prevDry > 1e-6 && nextDry <= 1e-6 && rampSec > 0;
        slot.dryDelay.delayTime.setValueAtTime(
          delaySec,
          deferToRampEnd ? this.ctx.currentTime + rampSec : this.ctx.currentTime
        );
      }
      latencyChanged = true;
    }
    if (latencyChanged) {
      this.syncGlobalBypassDelay();
    }
    this.applySlotGains(slot, rampMs);
    return true;
  }

  reorder(orderedUids: string[], crossfadeMs = 0): void {
    if (this.disposed || this.slots.length <= 1) return;
    const map = new Map(this.slots.map((s) => [s.uid, s]));
    const next: InternalSlot[] = [];
    for (const uid of orderedUids) {
      const found = map.get(uid);
      if (found) {
        next.push(found);
        map.delete(uid);
      }
    }
    for (const leftover of map.values()) next.push(leftover);
    const changed = next.some((s, i) => s !== this.slots[i]);
    if (!changed) return;
    this.slots = next;

    const fadeMs = Math.max(0, Math.min(30, crossfadeMs));
    if (fadeMs > 0 && !this.globalBypass && typeof setTimeout === 'function') {
      const gen = ++this.reorderGen;
      const fadeSec = fadeMs / 1000;
      this.syncGlobalBypassDelay();
      rampParam(this.ctx, this.wetBus.gain, 0, fadeSec);
      rampParam(this.ctx, this.dryBypassBus.gain, 1, fadeSec);
      setTimeout(() => {
        if (this.disposed || this.reorderGen !== gen) return;
        this.rewireChain();
        if (!this.globalBypass) {
          rampParam(this.ctx, this.wetBus.gain, 1, fadeSec);
          rampParam(this.ctx, this.dryBypassBus.gain, 0, fadeSec);
        }
      }, Math.ceil(fadeMs) + 2);
      return;
    }
    this.rewireChain();
  }

  setSoloSlot(uid: string | null, rampMs = DEFAULT_RAMP_MS): void {
    const next = uid && this.slots.some((s) => s.uid === uid) ? uid : null;
    if (this.soloUid === next) return;
    this.soloUid = next;
    this.refreshAllGains(rampMs);
    this.syncGlobalBypassDelay();
  }

  /**
   * Mode Delta (Wet - Dry phase-aligné par dryDelay) sur un slot unique.
   * Pour le slot ciblé : sortie = (mix/100) * (wet - dry_delayed).
   * Les autres slots sont neutralisés (dry = 1, wet = 0) pendant l'écoute Delta.
   */
  setDeltaSlot(uid: string | null, rampMs = DEFAULT_RAMP_MS): void {
    const next = uid && this.slots.some((s) => s.uid === uid) ? uid : null;
    if (this.deltaUid === next) return;
    this.deltaUid = next;
    this.refreshAllGains(rampMs);
    this.syncGlobalBypassDelay();
  }

  getDeltaSlot(): string | null {
    return this.deltaUid;
  }

  setGlobalBypass(bypassed: boolean, rampMs = DEFAULT_RAMP_MS): void {
    this.globalBypass = Boolean(bypassed);
    const rampSec = Math.max(0, Math.min(0.05, rampMs / 1000));
    rampParam(this.ctx, this.wetBus.gain, this.globalBypass ? 0 : 1, rampSec);
    rampParam(this.ctx, this.dryBypassBus.gain, this.globalBypass ? 1 : 0, rampSec);
  }

  isGlobalBypassed(): boolean {
    return this.globalBypass;
  }

  getSlotOrder(): string[] {
    return this.slots.map((s) => s.uid);
  }

  getTotalLatencySamples(): number {
    if (this.globalBypass) return 0;
    let total = 0;
    for (const slot of this.slots) {
      if (this.isSlotEffective(slot)) {
        total += slot.latencySamples;
      }
    }
    return total;
  }

  getDryBypassDelaySeconds(): number {
    return this.dryBypassDelay ? this.dryBypassDelay.delayTime.value : 0;
  }

  getSlotProcessor(uid: string): AudioNode | null {
    return this.slots.find((s) => s.uid === uid)?.processor ?? null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const slot of this.slots) {
      this.disconnectSlotInternal(slot);
    }
    this.slots = [];
    for (const n of [this.input, this.wetBus, this.dryBypassBus, this.dryBypassDelay, this.output]) {
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
  }

  private isSlotEffective(slot: InternalSlot): boolean {
    if (this.deltaUid !== null) return slot.uid === this.deltaUid;
    if (this.soloUid !== null) return slot.uid === this.soloUid && slot.enabled;
    return slot.enabled;
  }

  private applySlotGains(slot: InternalSlot, rampMs: number): void {
    const rampSec = Math.max(0, Math.min(0.05, rampMs / 1000));
    if (this.deltaUid !== null) {
      if (slot.uid === this.deltaUid) {
        const m = slot.mix / 100;
        rampParam(this.ctx, slot.wetGain.gain, m, rampSec);
        rampParam(this.ctx, slot.dryGain.gain, -m, rampSec);
      } else {
        rampParam(this.ctx, slot.wetGain.gain, 0, rampSec);
        rampParam(this.ctx, slot.dryGain.gain, 1, rampSec);
      }
      return;
    }
    const effective = this.isSlotEffective(slot);
    const wet = effective ? slot.mix / 100 : 0;
    const dry = 1 - wet;
    rampParam(this.ctx, slot.wetGain.gain, wet, rampSec);
    rampParam(this.ctx, slot.dryGain.gain, dry, rampSec);
  }

  private refreshAllGains(rampMs: number): void {
    for (const slot of this.slots) {
      this.applySlotGains(slot, rampMs);
    }
  }

  private syncGlobalBypassDelay(): void {
    if (!this.dryBypassDelay) return;
    let total = 0;
    for (const slot of this.slots) {
      if (this.isSlotEffective(slot)) total += slot.latencySamples;
    }
    const delaySec = Math.min(MAX_SLOT_DELAY_SECONDS, total / Math.max(1, this.ctx.sampleRate));
    this.dryBypassDelay.delayTime.setValueAtTime(delaySec, this.ctx.currentTime);
  }

  private disconnectSlotInternal(slot: InternalSlot): void {
    const nodes = [slot.input, slot.processor, slot.processorOutput !== slot.processor ? slot.processorOutput : null, slot.wetGain, slot.dryGain, slot.dryDelay, slot.output];
    for (const n of nodes) {
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
  }

  private rewireChain(): void {
    try {
      this.input.disconnect(this.wetBus);
    } catch {
      /* not connected */
    }
    for (const slot of this.slots) {
      try {
        this.input.disconnect(slot.input);
      } catch {
        /* not connected */
      }
      try {
        slot.output.disconnect();
      } catch {
        /* not connected */
      }
    }

    if (this.slots.length === 0) {
      this.input.connect(this.wetBus);
      return;
    }

    this.input.connect(this.slots[0].input);
    for (let i = 0; i < this.slots.length - 1; i++) {
      this.slots[i].output.connect(this.slots[i + 1].input);
    }
    this.slots[this.slots.length - 1].output.connect(this.wetBus);
  }
}
