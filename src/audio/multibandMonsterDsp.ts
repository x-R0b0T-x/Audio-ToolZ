/**
 * Z-Multiband Monster — Rendu hors ligne / export, mesure True Peak 16x indépendante
 * et harnais de mesure par quantums de 128 échantillons (LOT 3 / Étape 1).
 *
 * Réutilise directement `MultibandMonsterProcessor` de `multibandMonsterCore.ts`
 * sans aucune duplication d'algorithme DSP.
 */

import {
  getMultibandMonsterLatencySamples,
  isMultibandMonsterNeutral,
  MultibandMonsterProcessor,
  sanitizeMultibandMonsterSettings,
  type MultibandMonsterSettings,
} from './multibandMonsterCore';

export interface MultibandRenderResult {
  channels: Float32Array[];
  latencySamples: number;
  maxSamplePeakDb: number;
}

export interface MultibandQuantumBenchmarkResult {
  sampleRate: number;
  quantumSize: number;
  numQuanta: number;
  quantumBudgetMs: number;
  meanMs: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  cpuLoadPctEstimate: number;
}

const CHUNK_SIZE = 4096;

/**
 * Traitement hors ligne / export de Z-Multiband Monster avec compensation exacte de latence.
 * Parité bit-à-bit avec le traitement par blocs de 128 échantillons du cœur DSP partagé.
 */
export function processMultibandMonster(
  channels: Float32Array[],
  sampleRate: number,
  rawSettings?: Partial<MultibandMonsterSettings>
): MultibandRenderResult {
  const n = channels[0]?.length ?? 0;
  if (!Number.isFinite(sampleRate) || sampleRate < 1 || channels.some((ch) => ch.length !== n)) {
    throw new Error('Paramètres audio invalides pour Z-Multiband Monster');
  }
  const s = sanitizeMultibandMonsterSettings(rawSettings);
  if (n === 0 || channels.length === 0) {
    return {
      channels: channels.map(() => new Float32Array(0)),
      latencySamples: 0,
      maxSamplePeakDb: -Infinity,
    };
  }
  if (isMultibandMonsterNeutral(s)) {
    let pk = 0;
    const copied = channels.map((ch) => {
      const dst = new Float32Array(ch);
      for (let i = 0; i < n; i++) {
        const a = Math.abs(dst[i]);
        if (a > pk) pk = a;
      }
      return dst;
    });
    return {
      channels: copied,
      latencySamples: 0,
      maxSamplePeakDb: pk > 0 ? 20 * Math.log10(pk) : -Infinity,
    };
  }

  const isMono = channels.length === 1;
  const srcL = channels[0];
  const srcR = isMono ? channels[0] : channels[1];

  const processor = new MultibandMonsterProcessor(sampleRate, s);
  const latency = getMultibandMonsterLatencySamples(sampleRate, s);
  const totalFrames = n + latency;

  const outL = new Float32Array(n);
  const outR = isMono ? null : new Float32Array(n);

  const tmpInL = new Float32Array(CHUNK_SIZE);
  const tmpInR = new Float32Array(CHUNK_SIZE);
  const tmpOutL = new Float32Array(CHUNK_SIZE);
  const tmpOutR = new Float32Array(CHUNK_SIZE);

  let maxAbs = 0;
  let processed = 0;

  while (processed < totalFrames) {
    const block = Math.min(CHUNK_SIZE, totalFrames - processed);
    for (let i = 0; i < block; i++) {
      const idx = processed + i;
      if (idx < n) {
        tmpInL[i] = srcL[idx];
        tmpInR[i] = srcR[idx];
      } else {
        tmpInL[i] = 0;
        tmpInR[i] = 0;
      }
    }

    processor.processBlock(tmpInL, tmpInR, tmpOutL, tmpOutR, block);

    for (let i = 0; i < block; i++) {
      const outIdx = processed + i - latency;
      if (outIdx >= 0 && outIdx < n) {
        const l = tmpOutL[i];
        outL[outIdx] = l;
        const al = l < 0 ? -l : l;
        if (al > maxAbs) maxAbs = al;
        if (outR) {
          const r = tmpOutR[i];
          outR[outIdx] = r;
          const ar = r < 0 ? -r : r;
          if (ar > maxAbs) maxAbs = ar;
        }
      }
    }

    processed += block;
  }

  const outChannels: Float32Array[] = isMono ? [outL] : [outL, outR!];
  // Canaux supplémentaires éventuels (> 2) : recopie intacte
  for (let c = 2; c < channels.length; c++) {
    outChannels.push(new Float32Array(channels[c]));
  }

  return {
    channels: outChannels,
    latencySamples: latency,
    maxSamplePeakDb: maxAbs > 0 ? 20 * Math.log10(maxAbs) : -Infinity,
  };
}

// ============================================================================
// RÉFÉRENCE INDÉPENDANTE TRUE PEAK 16x (KAISER 64 TAPS, BETA = 9.0)
// ============================================================================

function besselI0Ref(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 28; k++) {
    term *= (x * x) / (4 * k * k);
    sum += term;
    if (term < 1e-16 * sum) break;
  }
  return sum;
}

const TP16_TAPS = 64;
const TP16_BETA = 9.0;
let cachedTp16Phases: Float64Array[] | null = null;

function getTp16Phases(): Float64Array[] {
  if (cachedTp16Phases) return cachedTp16Phases;
  const half = TP16_TAPS / 2;
  const denom = besselI0Ref(TP16_BETA);
  const phases: Float64Array[] = [];
  for (let p = 1; p < 16; p++) {
    const frac = p / 16;
    const h = new Float64Array(TP16_TAPS);
    let sum = 0;
    for (let k = 0; k < TP16_TAPS; k++) {
      const t = k - (half - 1) - frac;
      const sinc = Math.abs(t) < 1e-12 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const r = (k - (TP16_TAPS - 1) / 2) / ((TP16_TAPS - 1) / 2);
      h[k] = sinc * (besselI0Ref(TP16_BETA * Math.sqrt(Math.max(0, 1 - r * r))) / denom);
      sum += h[k];
    }
    for (let k = 0; k < TP16_TAPS; k++) h[k] /= sum;
    phases.push(h);
  }
  cachedTp16Phases = phases;
  return phases;
}

/**
 * Mesure True Peak indépendante par suréchantillonnage 16x (FIR Kaiser 64 taps, beta = 9.0).
 * Utilisée exclusivement pour la vérification indépendante des crêtes inter-échantillons.
 */
export function measureIndependentTruePeak16xDb(channels: Float32Array[]): number {
  const phases = getTp16Phases();
  let maxAbs = 0;
  const ring = new Float64Array(TP16_TAPS);

  for (let c = 0; c < channels.length; c++) {
    const sig = channels[c];
    ring.fill(0);
    let idx = 0;
    for (let i = 0; i < sig.length; i++) {
      const v = sig[i];
      const av = v < 0 ? -v : v;
      if (av > maxAbs) maxAbs = av;
      ring[idx] = v;
      for (let p = 0; p < 15; p++) {
        const h = phases[p];
        let y = 0;
        let r = idx;
        for (let k = 0; k < TP16_TAPS; k++) {
          y += ring[r] * h[k];
          r = r === 0 ? TP16_TAPS - 1 : r - 1;
        }
        const ay = y < 0 ? -y : y;
        if (ay > maxAbs) maxAbs = ay;
      }
      idx = idx + 1 === TP16_TAPS ? 0 : idx + 1;
    }
  }
  return maxAbs > 0 ? 20 * Math.log10(maxAbs) : -Infinity;
}

/**
 * Harnais de mesure par quantums de 128 échantillons (prêt pour exécution sous WebView2 / Windows
 * à l'Étape 2 afin de mesurer la charge réelle avec les 4 étages actifs).
 */
export function benchmarkMultibandMonsterQuanta(
  sampleRate: number,
  rawSettings: Partial<MultibandMonsterSettings>,
  numQuanta = 512,
  quantumSize = 128
): MultibandQuantumBenchmarkResult {
  const proc = new MultibandMonsterProcessor(sampleRate, rawSettings);
  const inL = new Float32Array(quantumSize);
  const inR = new Float32Array(quantumSize);
  const outL = new Float32Array(quantumSize);
  const outR = new Float32Array(quantumSize);
  for (let i = 0; i < quantumSize; i++) {
    inL[i] = 0.5 * Math.sin((2 * Math.PI * 110 * i) / sampleRate) + 0.35 * Math.sin((2 * Math.PI * 3400 * i) / sampleRate);
    inR[i] = 0.5 * Math.sin((2 * Math.PI * 110 * i) / sampleRate + 0.3) + 0.35 * Math.sin((2 * Math.PI * 5200 * i) / sampleRate);
  }

  // Warmup
  for (let w = 0; w < 32; w++) proc.processBlock(inL, inR, outL, outR, quantumSize);

  const times = new Float64Array(numQuanta);
  let sum = 0;
  let maxMs = 0;
  for (let q = 0; q < numQuanta; q++) {
    const t0 = performance.now();
    proc.processBlock(inL, inR, outL, outR, quantumSize);
    const dt = performance.now() - t0;
    times[q] = dt;
    sum += dt;
    if (dt > maxMs) maxMs = dt;
  }

  const sorted = Array.from(times).sort((a, b) => a - b);
  const meanMs = sum / numQuanta;
  const p95Ms = sorted[Math.min(numQuanta - 1, Math.floor(numQuanta * 0.95))];
  const p99Ms = sorted[Math.min(numQuanta - 1, Math.floor(numQuanta * 0.99))];
  const quantumBudgetMs = (quantumSize / sampleRate) * 1000;

  return {
    sampleRate,
    quantumSize,
    numQuanta,
    quantumBudgetMs,
    meanMs,
    p95Ms,
    p99Ms,
    maxMs,
    cpuLoadPctEstimate: (meanMs / quantumBudgetMs) * 100,
  };
}
