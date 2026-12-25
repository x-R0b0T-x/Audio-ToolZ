/**
 * Analyse de niveau pour Z-Mastering : crête, RMS et loudness (ITU-R BS.1770 / EBU R128).
 * Tout est pré-calculé par pas de 100 ms, puis lu à la position de lecture.
 */

export interface AudioAnalysis {
  /** Durée d'un pas d'analyse, en secondes. */
  stepSeconds: number;
  /** Nombre d'échantillons par pas. */
  stepLength: number;
  /** Énergie moyenne pondérée K (BS.1770) par pas et par canal. */
  kEnergy: Float64Array[];
  /** Énergie moyenne brute (RMS au carré) par pas et par canal. */
  rawEnergy: Float64Array[];
  /** Crête absolue par pas et par canal. */
  rawPeak: Float64Array[];
  /** Loudness intégré (LUFS), -Infinity si le signal est silencieux. */
  integratedLufs: number;
  /** Loudness momentané maximal (400 ms, LUFS), -Infinity si silencieux. */
  momentaryMaxLufs: number;
  /** Loudness court terme maximal (3 s, LUFS), -Infinity si silencieux. */
  shortTermMaxLufs: number;
  /** Plage dynamique EBU R128 (LRA, en LU), 0 si insuffisant. */
  lra: number;
  /** Crête d'échantillon maximale (dBFS), -Infinity si silence. */
  peakDb: number;
  /** Crête vraie suréchantillonnée 4x (ITU-R BS.1770-4, dBTP), -Infinity si silence. */
  truePeakDb: number;
}

const STEP_SECONDS = 0.1;

/**
 * Filtre polyphase FIR 4x (3 phases fractionnaires de 12 taps, fenêtre Blackman-Harris)
 * pour la mesure True Peak (dBTP) conforme à l'esprit ITU-R BS.1770-4.
 * Phase 0 = échantillon exact (garantit truePeak >= samplePeak).
 */
const TP_TAPS = 12;
const TP_HALF = TP_TAPS / 2; // 6

function buildPolyphaseTruePeakPhases(): Float64Array[] {
  const phases: Float64Array[] = [];
  for (let p = 1; p <= 3; p++) {
    const frac = p / 4;
    const h = new Float64Array(TP_TAPS);
    let sum = 0;
    for (let k = 0; k < TP_TAPS; k++) {
      const t = k - (TP_HALF - 1) - frac;
      const sinc = Math.abs(t) < 1e-12 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const u = (k + 0.5) / TP_TAPS;
      const w =
        0.35875 -
        0.48829 * Math.cos(2 * Math.PI * u) +
        0.14128 * Math.cos(4 * Math.PI * u) -
        0.01168 * Math.cos(6 * Math.PI * u);
      h[k] = sinc * w;
      sum += h[k];
    }
    for (let k = 0; k < TP_TAPS; k++) h[k] /= sum;
    phases.push(h);
  }
  return phases;
}

export const TRUE_PEAK_PHASES = buildPolyphaseTruePeakPhases();

/** Mesure la crête vraie linéaire (suréchantillonnage 4x) d'un tableau d'échantillons. */
export function computeTruePeakLinear(samples: Float32Array): number {
  const len = samples.length;
  if (len === 0) return 0;
  const p1 = TRUE_PEAK_PHASES[0];
  const p2 = TRUE_PEAK_PHASES[1];
  const p3 = TRUE_PEAK_PHASES[2];
  let maxAbs = 0;
  const ring = new Float64Array(TP_TAPS);
  let idx = 0;

  for (let i = 0; i < len; i++) {
    const v = samples[i];
    const av = v < 0 ? -v : v;
    if (av > maxAbs) maxAbs = av;

    ring[idx] = v;
    let y1 = 0;
    let y2 = 0;
    let y3 = 0;
    let r = idx;
    for (let k = 0; k < TP_TAPS; k++) {
      const s = ring[r];
      y1 += s * p1[k];
      y2 += s * p2[k];
      y3 += s * p3[k];
      r = r === 0 ? TP_TAPS - 1 : r - 1;
    }
    const a1 = y1 < 0 ? -y1 : y1;
    const a2 = y2 < 0 ? -y2 : y2;
    const a3 = y3 < 0 ? -y3 : y3;
    if (a1 > maxAbs) maxAbs = a1;
    if (a2 > maxAbs) maxAbs = a2;
    if (a3 > maxAbs) maxAbs = a3;

    idx++;
    if (idx === TP_TAPS) idx = 0;
  }
  return maxAbs;
}

/** Mesure la crête vraie maximale en dBTP sur l'ensemble des canaux. */
export function computeTruePeakDb(channels: Float32Array[]): number {
  let peak = 0;
  for (const ch of channels) {
    const p = computeTruePeakLinear(ch);
    if (p > peak) peak = p;
  }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

function kWeighting(fs: number): { shelf: Biquad; highpass: Biquad } {
  // Étage 1 : plateau aigu. Étage 2 : passe-haut (coefficients de libebur128).
  const f0 = 1681.974450955533;
  const gain = 3.999843853973347;
  const q = 0.7071752369554196;
  let k = Math.tan((Math.PI * f0) / fs);
  const vh = 10 ** (gain / 20);
  const vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf: Biquad = {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };

  const f1 = 38.13547087602444;
  const q1 = 0.5003270373238773;
  k = Math.tan((Math.PI * f1) / fs);
  a0 = 1 + k / q1 + k * k;
  const highpass: Biquad = {
    b0: 1,
    b1: -2,
    b2: 1,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q1 + k * k) / a0,
  };
  return { shelf, highpass };
}

/**
 * Analyse un morceau complet sans bloquer l'interface (rend la main régulièrement).
 * Renvoie null si l'analyse est annulée via `token.cancelled`.
 */
export async function analyzeAudio(
  channels: Float32Array[],
  sampleRate: number,
  token: { cancelled: boolean }
): Promise<AudioAnalysis | null> {
  const n = channels[0]?.length ?? 0;
  if (!n || sampleRate <= 0) return null;

  const stepLength = Math.max(1, Math.round(sampleRate * STEP_SECONDS));
  const steps = Math.ceil(n / stepLength);
  const { shelf, highpass } = kWeighting(sampleRate);

  const kEnergy: Float64Array[] = [];
  const rawEnergy: Float64Array[] = [];
  const rawPeak: Float64Array[] = [];
  let peak = 0;
  let truePeak = 0;
  let sinceYield = 0;
  const tp1 = TRUE_PEAK_PHASES[0];
  const tp2 = TRUE_PEAK_PHASES[1];
  const tp3 = TRUE_PEAK_PHASES[2];

  for (const x of channels) {
    const len = Math.min(n, x.length);
    const kArr = new Float64Array(steps);
    const rArr = new Float64Array(steps);
    const pArr = new Float64Array(steps);
    const tpRing = new Float64Array(TP_TAPS);
    let tpIdx = 0;
    let s1a = 0;
    let s2a = 0;
    let s1b = 0;
    let s2b = 0;

    for (let step = 0; step < steps; step++) {
      const from = step * stepLength;
      const to = Math.min(len, from + stepLength);
      if (to <= from) continue;
      let accK = 0;
      let accR = 0;
      let pk = 0;

      for (let i = from; i < to; i++) {
        const v = x[i];
        const a = v < 0 ? -v : v;
        if (a > pk) pk = a;
        if (a > truePeak) truePeak = a;
        accR += v * v;

        tpRing[tpIdx] = v;
        let yTp1 = 0;
        let yTp2 = 0;
        let yTp3 = 0;
        let r = tpIdx;
        for (let k = 0; k < TP_TAPS; k++) {
          const s = tpRing[r];
          yTp1 += s * tp1[k];
          yTp2 += s * tp2[k];
          yTp3 += s * tp3[k];
          r = r === 0 ? TP_TAPS - 1 : r - 1;
        }
        const a1 = yTp1 < 0 ? -yTp1 : yTp1;
        const a2 = yTp2 < 0 ? -yTp2 : yTp2;
        const a3 = yTp3 < 0 ? -yTp3 : yTp3;
        if (a1 > truePeak) truePeak = a1;
        if (a2 > truePeak) truePeak = a2;
        if (a3 > truePeak) truePeak = a3;
        tpIdx++;
        if (tpIdx === TP_TAPS) tpIdx = 0;

        const y1 = shelf.b0 * v + s1a;
        s1a = shelf.b1 * v - shelf.a1 * y1 + s2a;
        s2a = shelf.b2 * v - shelf.a2 * y1;

        const y2 = highpass.b0 * y1 + s1b;
        s1b = highpass.b1 * y1 - highpass.a1 * y2 + s2b;
        s2b = highpass.b2 * y1 - highpass.a2 * y2;

        accK += y2 * y2;
      }

      const count = to - from;
      kArr[step] = accK / count;
      rArr[step] = accR / count;
      pArr[step] = pk;
      if (pk > peak) peak = pk;

      sinceYield += count;
      if (sinceYield >= 1 << 20) {
        sinceYield = 0;
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (token.cancelled) return null;
      }
    }

    kEnergy.push(kArr);
    rawEnergy.push(rArr);
    rawPeak.push(pArr);
  }

  // Loudness intégré : blocs de 400 ms (4 pas), double porte à -70 LUFS puis -10 LU.
  const fullSteps = Math.floor(n / stepLength);
  const blockCount = fullSteps - 3;
  let integrated = -Infinity;
  let momentaryMaxLufs = -Infinity;

  if (blockCount > 0) {
    const energies = new Float64Array(blockCount);
    for (let j = 0; j < blockCount; j++) {
      let z = 0;
      for (const c of kEnergy) z += (c[j] + c[j + 1] + c[j + 2] + c[j + 3]) / 4;
      energies[j] = z;
      if (z > 0) {
        const mLufs = -0.691 + 10 * Math.log10(z);
        if (mLufs > momentaryMaxLufs) momentaryMaxLufs = mLufs;
      }
    }

    const absoluteGate = 10 ** ((-70 + 0.691) / 10);
    let sum = 0;
    let count = 0;
    for (const e of energies) {
      if (e > absoluteGate) {
        sum += e;
        count++;
      }
    }

    if (count > 0) {
      const relativeGate = (sum / count) * 0.1;
      let gatedSum = 0;
      let gatedCount = 0;
      for (const e of energies) {
        if (e > absoluteGate && e > relativeGate) {
          gatedSum += e;
          gatedCount++;
        }
      }
      if (gatedCount > 0) integrated = -0.691 + 10 * Math.log10(gatedSum / gatedCount);
    }
  }

  // Loudness court terme (3 s = 30 pas) + LRA (EBU R128 : 95e - 10e percentile, porte -70 LUFS et -20 LU)
  const stCount = fullSteps - 29;
  let shortTermMaxLufs = -Infinity;
  let lra = 0;

  if (stCount > 0) {
    const stEnergies = new Float64Array(stCount);
    const absGate = 10 ** ((-70 + 0.691) / 10);
    let absSum = 0;
    let absCount = 0;
    for (let j = 0; j < stCount; j++) {
      let z = 0;
      for (const c of kEnergy) {
        let s = 0;
        for (let t = 0; t < 30; t++) s += c[j + t];
        z += s / 30;
      }
      stEnergies[j] = z;
      if (z > 0) {
        const lufs = -0.691 + 10 * Math.log10(z);
        if (lufs > shortTermMaxLufs) shortTermMaxLufs = lufs;
      }
      if (z > absGate) {
        absSum += z;
        absCount++;
      }
    }

    if (absCount > 1) {
      const relGate = (absSum / absCount) * 0.01; // -20 LU relative gate
      const gatedLufs: number[] = [];
      for (let j = 0; j < stCount; j++) {
        const e = stEnergies[j];
        if (e > absGate && e > relGate) {
          gatedLufs.push(-0.691 + 10 * Math.log10(e));
        }
      }
      if (gatedLufs.length >= 2) {
        gatedLufs.sort((a, b) => a - b);
        const lowIdx = Math.floor((gatedLufs.length - 1) * 0.1);
        const highIdx = Math.floor((gatedLufs.length - 1) * 0.95);
        lra = Math.max(0, gatedLufs[highIdx] - gatedLufs[lowIdx]);
      }
    }
  }

  return {
    stepSeconds: STEP_SECONDS,
    stepLength,
    kEnergy,
    rawEnergy,
    rawPeak,
    integratedLufs: integrated,
    momentaryMaxLufs,
    shortTermMaxLufs,
    lra,
    peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
    truePeakDb: truePeak > 0 ? 20 * Math.log10(truePeak) : -Infinity,
  };
}

/** Indice du pas d'analyse correspondant à une position en échantillons. */
export function stepIndexAt(analysis: AudioAnalysis, sample: number): number {
  const last = (analysis.kEnergy[0]?.length ?? 1) - 1;
  return Math.max(0, Math.min(last, Math.floor(sample / analysis.stepLength)));
}

/**
 * Loudness d'un canal sur une fenêtre glissante qui se termine au pas `step`.
 * windowSteps = 4 : momentané (400 ms) ; 30 : court terme (3 s).
 */
export function lufsAt(
  analysis: AudioAnalysis,
  channel: number,
  step: number,
  windowSteps: number
): number {
  const arr = analysis.kEnergy[Math.min(channel, analysis.kEnergy.length - 1)];
  if (!arr) return -Infinity;
  let sum = 0;
  let count = 0;
  for (let j = Math.max(0, step - windowSteps + 1); j <= step && j < arr.length; j++) {
    sum += arr[j];
    count++;
  }
  return count > 0 ? -0.691 + 10 * Math.log10(Math.max(1e-12, sum / count)) : -Infinity;
}
