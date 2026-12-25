/**
 * Z-Multiband Monster — AudioWorkletProcessor temps réel (LOT 3 / Étape 2A).
 *
 * Réutilise STRICTEMENT le cœur DSP partagé `MultibandMonsterProcessor`
 * importé directement depuis `./multibandMonsterCore` :
 * - Aucune duplication d'algorithme DSP.
 * - Zéro allocation mémoire dans `process()`.
 * - Bypass interne sans clic (rampe douce 8 ms) aligné en latence.
 * - Changements de presets/paramètres sans clic, sans coupure et sans reset DSP.
 * - Télémétrie temps réel (~30 Hz) et mode profilage des quantums de 128 échantillons.
 */

import {
  DEFAULT_MULTIBAND_MONSTER_SETTINGS,
  MultibandMonsterProcessor,
  sanitizeMultibandMonsterSettings,
  type MultibandMonsterSettings,
} from './multibandMonsterCore';

export const MULTIBAND_WORKLET_NAME = 'zonyx-multiband-monster-processor';

// Déclarations minimales pour l'environnement AudioWorkletGlobalScope
declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}
declare function registerProcessor(
  name: string,
  processorCtor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor
): void;

/** Ligne à retard stéréo pré-allouée (puissance de 2) pour le bypass aligné en latence. */
class BypassDelayLine {
  private readonly bufL: Float32Array;
  private readonly bufR: Float32Array;
  private readonly mask: number;
  private pos = 0;

  outL = 0;
  outR = 0;

  constructor(maxSamples: number) {
    let size = 32;
    while (size <= maxSamples + 8) size <<= 1;
    this.bufL = new Float32Array(size);
    this.bufR = new Float32Array(size);
    this.mask = size - 1;
  }

  reset(): void {
    this.bufL.fill(0);
    this.bufR.fill(0);
    this.pos = 0;
  }

  pushAndRead(l: number, r: number, delaySamples: number): void {
    this.bufL[this.pos] = l;
    this.bufR[this.pos] = r;
    const rIdx = (this.pos - delaySamples) & this.mask;
    this.outL = this.bufL[rIdx];
    this.outR = this.bufR[rIdx];
    this.pos = (this.pos + 1) & this.mask;
  }
}

export interface MultibandWorkletInboundMessage {
  dispose?: boolean;
  bypass?: boolean;
  reset?: boolean;
  profiling?: boolean;
  flushPerf?: boolean;
  settings?: Partial<MultibandMonsterSettings>;
}

const MAX_QUANTUM = 512;

const BaseAudioWorkletProcessor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor =
  typeof AudioWorkletProcessor !== 'undefined'
    ? AudioWorkletProcessor
    : (class FallbackAudioWorkletProcessor {
        readonly port = { onmessage: null, postMessage: () => {} } as unknown as MessagePort;
        process(): boolean {
          return true;
        }
      } as unknown as new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor);

export class ZonyxMultibandMonsterProcessor extends BaseAudioWorkletProcessor {
  private readonly sr: number;
  private readonly processor: MultibandMonsterProcessor;
  private readonly bypassDelay: BypassDelayLine;

  // Tampons pré-alloués (zéro allocation dans process())
  private readonly scratchInL = new Float32Array(MAX_QUANTUM);
  private readonly scratchInR = new Float32Array(MAX_QUANTUM);
  private readonly scratchOutL = new Float32Array(MAX_QUANTUM);
  private readonly scratchOutR = new Float32Array(MAX_QUANTUM);

  private disposed = false;
  private bypassTarget = false;
  private wetBypassGain = 1; // 1 = actif, 0 = bypassé
  private readonly bypassRampStep: number;

  // Télémétrie ~30 Hz
  private readonly telIntervalSamples: number;
  private telCounter = 0;

  // Profilage temps réel des quantums de 128 échantillons
  private profilingEnabled = false;
  private perfCount = 0;
  private perfSumMs = 0;
  private perfMaxMs = 0;
  private perfOverruns = 0;
  private readonly perfSamples = new Float64Array(512);

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    const sr =
      typeof sampleRate === 'number' && Number.isFinite(sampleRate) && sampleRate > 0
        ? sampleRate
        : 48000;
    this.sr = sr;

    const initOpts = (options?.processorOptions ?? {}) as {
      settings?: Partial<MultibandMonsterSettings>;
      bypass?: boolean;
      profiling?: boolean;
    };
    const initialSettings = sanitizeMultibandMonsterSettings(
      initOpts.settings ?? DEFAULT_MULTIBAND_MONSTER_SETTINGS
    );

    this.processor = new MultibandMonsterProcessor(sr, initialSettings);
    this.bypassDelay = new BypassDelayLine(Math.ceil(sr * 0.035) + 400);
    this.bypassTarget = Boolean(initOpts.bypass);
    this.profilingEnabled = Boolean(initOpts.profiling);
    this.wetBypassGain = this.bypassTarget ? 0 : 1;
    // Rampe linéaire douce de 8 ms pour un bypass garanti sans clic
    this.bypassRampStep = 1 / Math.max(1, Math.round(sr * 0.008));
    this.telIntervalSamples = Math.max(128, Math.round(sr / 30));

    this.port.onmessage = (event: MessageEvent<MultibandWorkletInboundMessage>) => {
      this.handleMessage(event.data);
    };
  }

  /** Point d'entrée de commande partagé (également testable directement en Node). */
  handleMessage(msg: MultibandWorkletInboundMessage | null | undefined): void {
    if (!msg) return;
    if (msg.dispose) {
      this.disposed = true;
      return;
    }
    if (typeof msg.bypass === 'boolean') {
      this.bypassTarget = msg.bypass;
    }
    if (msg.settings) {
      // Mise à jour continue SANS reset() pour éviter clics et interruptions audio
      this.processor.updateSettings(msg.settings);
    }
    if (msg.reset) {
      this.processor.reset();
      this.bypassDelay.reset();
    }
    if (typeof msg.profiling === 'boolean') {
      this.profilingEnabled = msg.profiling;
      this.perfCount = 0;
      this.perfSumMs = 0;
      this.perfMaxMs = 0;
      this.perfOverruns = 0;
    }
    if (msg.flushPerf) {
      this.emitPerfReport();
    }
  }

  private nowMs(): number {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  private emitPerfReport(): void {
    const count = this.perfCount;
    if (count === 0) {
      this.port.postMessage({
        type: 'perf',
        sampleRate: this.sr,
        count: 0,
        meanMs: 0,
        p95Ms: 0,
        p99Ms: 0,
        maxMs: 0,
        overruns: 0,
        budgetMs: (128 / this.sr) * 1000,
        cpuPct: 0,
        latencySamples: this.processor.getLatencySamples(),
      });
      return;
    }
    const n = Math.min(count, this.perfSamples.length);
    const copy = Array.from(this.perfSamples.subarray(0, n)).sort((a, b) => a - b);
    const p95Ms = copy[Math.min(n - 1, Math.floor(n * 0.95))];
    const p99Ms = copy[Math.min(n - 1, Math.floor(n * 0.99))];
    const budgetMs = (128 / this.sr) * 1000;
    this.port.postMessage({
      type: 'perf',
      sampleRate: this.sr,
      count,
      meanMs: this.perfSumMs / count,
      p95Ms,
      p99Ms,
      maxMs: this.perfMaxMs,
      overruns: this.perfOverruns,
      budgetMs,
      cpuPct: ((this.perfSumMs / count) / budgetMs) * 100,
      latencySamples: this.processor.getLatencySamples(),
    });
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (this.disposed) return false;

    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out.length > 1 ? out[1] : null;
    const numSamples = outL.length;
    if (numSamples === 0) return true;

    const inp = inputs[0];
    const inL = inp && inp.length > 0 ? inp[0] : null;
    const inR = inp && inp.length > 1 ? inp[1] : inL;

    const t0 = this.profilingEnabled ? this.nowMs() : 0;

    // Traitement par tranches <= MAX_QUANTUM sans jamais allouer
    const lat = this.processor.getLatencySamples();
    const targetWet = this.bypassTarget ? 0 : 1;
    const rampStep = this.bypassRampStep;

    let offset = 0;
    while (offset < numSamples) {
      const chunk = numSamples - offset < MAX_QUANTUM ? numSamples - offset : MAX_QUANTUM;
      const sInL = this.scratchInL;
      const sInR = this.scratchInR;
      const sOutL = this.scratchOutL;
      const sOutR = this.scratchOutR;

      if (inL) {
        for (let i = 0; i < chunk; i++) {
          sInL[i] = inL[offset + i];
          sInR[i] = inR ? inR[offset + i] : sInL[i];
        }
      } else {
        for (let i = 0; i < chunk; i++) {
          sInL[i] = 0;
          sInR[i] = 0;
        }
      }

      // Exécution continue du cœur DSP partagé (maintient l'état chaud pour un retour de bypass sans clic)
      this.processor.processBlock(sInL, sInR, sOutL, sOutR, chunk);

      for (let i = 0; i < chunk; i++) {
        // Rampe douce de bypass (8 ms) alignée en latence
        let g = this.wetBypassGain;
        if (g < targetWet) {
          g += rampStep;
          if (g > targetWet) g = targetWet;
          this.wetBypassGain = g;
        } else if (g > targetWet) {
          g -= rampStep;
          if (g < targetWet) g = targetWet;
          this.wetBypassGain = g;
        }

        this.bypassDelay.pushAndRead(sInL[i], sInR[i], lat);
        const dryG = 1 - g;
        const yL = this.bypassDelay.outL * dryG + sOutL[i] * g;
        const yR = this.bypassDelay.outR * dryG + sOutR[i] * g;

        outL[offset + i] = yL;
        if (outR) outR[offset + i] = yR;
      }

      offset += chunk;
    }

    if (this.profilingEnabled) {
      const dt = this.nowMs() - t0;
      const budgetMs = (numSamples / this.sr) * 1000;
      if (this.perfCount < this.perfSamples.length) {
        this.perfSamples[this.perfCount] = dt;
      }
      this.perfCount++;
      this.perfSumMs += dt;
      if (dt > this.perfMaxMs) this.perfMaxMs = dt;
      if (dt > budgetMs) this.perfOverruns++;
    }

    // Télémétrie ~30 Hz (hors boucle d'échantillons)
    this.telCounter += numSamples;
    if (this.telCounter >= this.telIntervalSamples) {
      this.telCounter = 0;
      const tel = this.processor.consumeTelemetry();
      this.port.postMessage({
        type: 'telemetry',
        seconds: typeof currentTime === 'number' ? currentTime : 0,
        telemetry: tel,
      });
    }

    return true;
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor(MULTIBAND_WORKLET_NAME, ZonyxMultibandMonsterProcessor);
}
