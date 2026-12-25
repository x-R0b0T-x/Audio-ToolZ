/**
 * Z-Limiter — Cœur DSP partagé de limitation de mastering True Peak 4x & Lookahead (LOT 3).
 *
 * Vérification mathématique du délai causal du filtre polyphase 4x (`TRUE_PEAK_PHASES` dans loudness.ts) :
 * - `TP_TAPS = 12`, `TP_HALF = 6`, `t = k - (TP_HALF - 1) - frac = k - 5 - frac` pour `frac in {0.25, 0.50, 0.75}`.
 * - En convolution causale `y_p[n] = sum_{k=0}^{11} x[n - k] * h_p[k]`, le centre de chaque phase
 *   se situe à `n - 5.25`, `n - 5.50`, `n - 5.75`, et l'échantillon entier aligné est `x[n - 5]` (`TP_CAUSAL_DELAY = 5`).
 * - Pour préserver intégralement un lookahead de `L` échantillons devant l'échantillon de sortie,
 *   la latence totale exacte du limiteur est :
 *     - Mode Sample Peak (`truePeak = false`) : `L` échantillons (`lookaheadSamples`)
 *     - Mode True Peak 4x (`truePeak = true`) : `L + 5` échantillons (`lookaheadSamples + TP_CAUSAL_DELAY`)
 *
 * Marge de sécurité True Peak documentée (`TP_SAFETY_MARGIN_DB = -0.10 dB`) :
 * - Compense la différence résiduelle entre reconstruction 4x 12-taps et suréchantillonnage 16x continu
 *   ainsi que les micro-bandes latérales générées par la modulation rapide de l'enveloppe de gain.
 * - Associée à un garde-fou doux (coude hyperbolique) post-gain, évite tout écrêtage brutal systématique.
 */

import { TRUE_PEAK_PHASES } from './loudness';
import type { MasteringSlotEffect } from './types';

export const TP_CAUSAL_DELAY = 5;
export const TP_TAPS = 12;
/** Marge interne documentée en mode True Peak 4x pour couvrir l'atténuation passband du FIR 12 taps et les résidus inter-échantillons 16x (dB). */
export const TP_SAFETY_MARGIN_DB = -0.25;

export const LIMITER_CEILING_RANGE = { min: -18, max: 0 } as const;
export const LIMITER_LOOKAHEAD_RANGE = { min: 0.5, max: 10 } as const;
export const LIMITER_RELEASE_RANGE = { min: 10, max: 2000 } as const;

export interface LimiterSettings {
  /** Gain d'entrée avant limitation : -24 .. +24 dB */
  inputGainDb: number;
  /** Plafond maximal de sortie : -18 .. 0 dBTP (plage mastering) */
  ceilingDb: number;
  /** Fenêtre de lookahead prédictif : 0.5 .. 10 ms */
  lookaheadMs: number;
  /** Temps de relâchement manuel : 10 .. 2000 ms */
  releaseMs: number;
  /** Relâchement adaptatif au programme (rapide sur transitoires, doux sur crêtes soutenues) */
  autoRelease: boolean;
  /** Détection et protection True Peak 4x (sinon Sample Peak) */
  truePeak: boolean;
}

export const DEFAULT_LIMITER_SETTINGS: LimiterSettings = {
  inputGainDb: 0,
  ceilingDb: -0.3,
  lookaheadMs: 5,
  releaseMs: 120,
  autoRelease: true,
  truePeak: true,
};

export const NEUTRAL_LIMITER_SETTINGS: LimiterSettings = {
  inputGainDb: 0,
  ceilingDb: 0,
  lookaheadMs: 5,
  releaseMs: 120,
  autoRelease: false,
  truePeak: false,
};

export interface LimiterRenderResult {
  channels: Float32Array[];
  maxGrDb: number;
  maxInTruePeakDb: number;
  maxOutTruePeakDb: number;
  latencySamples: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function sanitizeLimiterSettings(raw?: Partial<LimiterSettings> | Record<string, unknown>): LimiterSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  // Compatibilité avec les noms de clés hérités (`input`, `ceiling`, `release`)
  const rawInput = r.inputGainDb ?? r.input;
  const rawCeiling = r.ceilingDb ?? r.ceiling;
  const rawLookahead = r.lookaheadMs;
  const rawRelease = r.releaseMs ?? r.release;

  return {
    inputGainDb: Number.isFinite(Number(rawInput))
      ? clamp(Number(rawInput), -24, 24)
      : DEFAULT_LIMITER_SETTINGS.inputGainDb,
    ceilingDb: Number.isFinite(Number(rawCeiling))
      ? clamp(Number(rawCeiling), LIMITER_CEILING_RANGE.min, LIMITER_CEILING_RANGE.max)
      : DEFAULT_LIMITER_SETTINGS.ceilingDb,
    lookaheadMs: Number.isFinite(Number(rawLookahead))
      ? clamp(Number(rawLookahead), LIMITER_LOOKAHEAD_RANGE.min, LIMITER_LOOKAHEAD_RANGE.max)
      : DEFAULT_LIMITER_SETTINGS.lookaheadMs,
    releaseMs: Number.isFinite(Number(rawRelease))
      ? clamp(Number(rawRelease), LIMITER_RELEASE_RANGE.min, LIMITER_RELEASE_RANGE.max)
      : DEFAULT_LIMITER_SETTINGS.releaseMs,
    autoRelease: typeof r.autoRelease === 'boolean' ? r.autoRelease : DEFAULT_LIMITER_SETTINGS.autoRelease,
    truePeak: typeof r.truePeak === 'boolean' ? r.truePeak : DEFAULT_LIMITER_SETTINGS.truePeak,
  };
}

/**
 * Calcule la latence algorithmique fixe exacte (en échantillons) du limiteur.
 * - Sample Peak : `lookaheadSamples`
 * - True Peak 4x : `lookaheadSamples + TP_CAUSAL_DELAY` (5 échantillons)
 */
export function getLimiterLatencySamples(
  sampleRate: number,
  settings: Pick<LimiterSettings, 'lookaheadMs' | 'truePeak'>
): number {
  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
  const laMs = clamp(Number(settings.lookaheadMs ?? 5), LIMITER_LOOKAHEAD_RANGE.min, LIMITER_LOOKAHEAD_RANGE.max);
  const laSamples = Math.max(1, Math.round((laMs * sr) / 1000));
  return settings.truePeak ? laSamples + TP_CAUSAL_DELAY : laSamples;
}

/**
 * Migration contrôlée sans perte des anciens slots `'filter'` (ex-Z-Limit/Comp)
 * vers `'limiter'` ou `'compressor'`.
 * Ne touche jamais aux effets fréquentiels `kind: 'filter'` de presets.ts / batchProcessor.ts.
 */
export function normalizeLegacyMasteringSlot(
  effect: MasteringSlotEffect | null | undefined,
  params?: Record<string, unknown> | null
): {
  effect: MasteringSlotEffect | null;
  params: Record<string, unknown>;
  migratedFromFilter: boolean;
  legacyCeilingClamped: boolean;
} {
  const rawParams = params && typeof params === 'object' ? { ...params } : {};
  if (effect !== 'filter') {
    return {
      effect: effect ?? null,
      params: rawParams,
      migratedFromFilter: false,
      legacyCeilingClamped: false,
    };
  }

  // Ancien slot Z-Limit/Comp en mode COMP -> redirigé proprement vers Z-Compressor
  if (rawParams.mode === 'compressor') {
    return {
      effect: 'compressor',
      params: { ...rawParams, mode: 'compressor' },
      migratedFromFilter: true,
      legacyCeilingClamped: false,
    };
  }

  // Ancien slot Z-Limit/Comp en mode LIMIT (ou non spécifié) -> migré vers Z-Limiter
  const rawCeiling = Number(rawParams.ceilingDb ?? rawParams.ceiling ?? 0);
  const legacyCeilingClamped = Number.isFinite(rawCeiling) && rawCeiling > 0;
  const migrated = sanitizeLimiterSettings({
    inputGainDb: Number.isFinite(Number(rawParams.inputGainDb ?? rawParams.input))
      ? Number(rawParams.inputGainDb ?? rawParams.input)
      : 0,
    ceilingDb: Number.isFinite(rawCeiling) ? clamp(rawCeiling, LIMITER_CEILING_RANGE.min, LIMITER_CEILING_RANGE.max) : 0,
    lookaheadMs: Number.isFinite(Number(rawParams.lookaheadMs)) ? Number(rawParams.lookaheadMs) : 5,
    releaseMs: Number.isFinite(Number(rawParams.releaseMs ?? rawParams.release))
      ? Number(rawParams.releaseMs ?? rawParams.release)
      : 120,
    autoRelease: typeof rawParams.autoRelease === 'boolean' ? rawParams.autoRelease : false,
    truePeak: typeof rawParams.truePeak === 'boolean' ? rawParams.truePeak : true,
  });

  return {
    effect: 'limiter',
    params: { ...migrated },
    migratedFromFilter: true,
    legacyCeilingClamped,
  };
}

/**
 * Garde-fou doux (coude hyperbolique à partir de 96 % du plafond) utilisé uniquement
 * sur un éventuel résidu post-gain afin d'éviter un écrêtage dur brutal.
 */
function softSafetyClamp(sample: number, ceilingLin: number): number {
  const absV = sample < 0 ? -sample : sample;
  const kneeStart = ceilingLin * 0.96;
  if (absV <= kneeStart) return sample;
  const span = ceilingLin - kneeStart;
  if (span <= 1e-9) return sample < 0 ? -ceilingLin : ceilingLin;
  const shaped = kneeStart + span * Math.tanh((absV - kneeStart) / span);
  return sample < 0 ? -shaped : shaped;
}

/**
 * Traitement hors ligne (export & application sur document).
 * Parité algorithmique exacte avec `limiterWorklet.ts`.
 * Note : sur le rendu hors ligne d'un tampon complet de longueur `n`, on compense
 * la latence interne (`totalDelay`) en flushant `totalDelay` zéros en fin de flux
 * afin que le fichier exporté reste exactement aligné temporellement avec l'original.
 */
export function processLimiter(
  channels: Float32Array[],
  sampleRate: number,
  rawSettings: Partial<LimiterSettings> | Record<string, unknown>,
  options?: { compensateOfflineLatency?: boolean }
): LimiterRenderResult {
  const n = channels[0]?.length ?? 0;
  if (!Number.isFinite(sampleRate) || sampleRate < 1 || channels.some((ch) => ch.length !== n)) {
    throw new Error('Paramètres audio invalides pour Z-Limiter');
  }
  const s = sanitizeLimiterSettings(rawSettings);
  const laSamples = Math.max(1, Math.round((s.lookaheadMs * sampleRate) / 1000));
  const tpDelay = s.truePeak ? TP_CAUSAL_DELAY : 0;
  const totalDelay = laSamples + tpDelay;

  if (n === 0) {
    return {
      channels: channels.map(() => new Float32Array(0)),
      maxGrDb: 0,
      maxInTruePeakDb: -Infinity,
      maxOutTruePeakDb: -Infinity,
      latencySamples: totalDelay,
    };
  }

  const compensate = options?.compensateOfflineLatency !== false;
  const chCount = channels.length;
  const out = channels.map(() => new Float32Array(n));

  const inLin = Math.pow(10, s.inputGainDb / 20);
  const ceilingLin = Math.pow(10, s.ceilingDb / 20);
  const effCeilingLin = s.truePeak
    ? Math.pow(10, (s.ceilingDb + TP_SAFETY_MARGIN_DB) / 20)
    : ceilingLin;

  // Tampon circulaire audio (taille puissance de 2)
  let ringSize = 16;
  while (ringSize < totalDelay + 8) ringSize <<= 1;
  const ringMask = ringSize - 1;
  const audioRing = Array.from({ length: chCount }, () => new Float32Array(ringSize));

  // Monotonic deque O(1) pour le minimum de gain requis sur la fenêtre de lookahead
  const dequeIdx = new Int32Array(ringSize);
  const dequeVal = new Float64Array(ringSize);
  let dqHead = 0;
  let dqTail = 0;

  // Historique FIR 12 taps pour le détecteur True Peak 4x (entrée et sortie)
  const p1 = TRUE_PEAK_PHASES[0];
  const p2 = TRUE_PEAK_PHASES[1];
  const p3 = TRUE_PEAK_PHASES[2];
  const inFir = Array.from({ length: chCount }, () => new Float64Array(TP_TAPS));
  const outFir = Array.from({ length: chCount }, () => new Float64Array(TP_TAPS));
  let firPos = 0;

  // Enveloppe attaque (lissée sur la fenêtre lookahead : e^-6 = 99.75% à l'arrivée de la crête) + relâchement (manuel ou Auto-Release)
  const atkCoeff = Math.exp(-6.0 / Math.max(1, laSamples));
  const relManualCoeff = Math.exp(-1 / Math.max(1, (s.releaseMs * sampleRate) / 1000));
  const relFastCoeff = Math.exp(-1 / Math.max(1, (0.025 * sampleRate)));
  const relSlowCoeff = Math.exp(-1 / Math.max(1, (0.350 * sampleRate)));

  let gainFast = 1;
  let gainSlow = 1;
  let writePos = 0;
  let maxGrDb = 0;
  let maxInPeak = 0;
  let maxOutPeak = 0;

  const totalSteps = compensate ? n + totalDelay : n;

  for (let i = 0; i < totalSteps; i++) {
    // 1. Lecture entrée (0 pendant le flush de compensation de latence hors ligne)
    let linkedPeak = 0;
    for (let c = 0; c < chCount; c++) {
      const driven = i < n ? channels[c][i] * inLin : 0;
      audioRing[c][writePos] = driven;
      inFir[c][firPos] = driven;

      if (s.truePeak) {
        // Échantillon entier aligné au centre causal (`firPos - 5`) + 3 phases fractionnaires
        const centerIdx = (firPos - TP_CAUSAL_DELAY + TP_TAPS) % TP_TAPS;
        const centerAbs = Math.abs(inFir[c][centerIdx]);
        if (centerAbs > linkedPeak) linkedPeak = centerAbs;

        let y1 = 0;
        let y2 = 0;
        let y3 = 0;
        let r = firPos;
        for (let k = 0; k < TP_TAPS; k++) {
          const v = inFir[c][r];
          y1 += v * p1[k];
          y2 += v * p2[k];
          y3 += v * p3[k];
          r = r === 0 ? TP_TAPS - 1 : r - 1;
        }
        const a1 = y1 < 0 ? -y1 : y1;
        const a2 = y2 < 0 ? -y2 : y2;
        const a3 = y3 < 0 ? -y3 : y3;
        if (a1 > linkedPeak) linkedPeak = a1;
        if (a2 > linkedPeak) linkedPeak = a2;
        if (a3 > linkedPeak) linkedPeak = a3;
      } else {
        const av = driven < 0 ? -driven : driven;
        if (av > linkedPeak) linkedPeak = av;
      }
    }

    if (linkedPeak > maxInPeak) maxInPeak = linkedPeak;

    // 2. Gain instantané requis et mise à jour de la fenêtre glissante lookahead (O(1))
    const reqGain = linkedPeak > effCeilingLin ? effCeilingLin / linkedPeak : 1;
    while (dqHead !== dqTail && dequeIdx[dqHead] < i - laSamples) {
      dqHead = (dqHead + 1) & ringMask;
    }
    while (dqHead !== dqTail && dequeVal[(dqTail - 1) & ringMask] >= reqGain) {
      dqTail = (dqTail - 1) & ringMask;
    }
    dequeIdx[dqTail] = i;
    dequeVal[dqTail] = reqGain;
    dqTail = (dqTail + 1) & ringMask;

    const targetGain = dequeVal[dqHead];

    // 3. Lissage prédictif de l'enveloppe (attaque douce sur lookahead + relâchement manuel/auto)
    if (targetGain < gainFast) {
      gainFast = atkCoeff * gainFast + (1 - atkCoeff) * targetGain;
    } else {
      const rc = s.autoRelease ? relFastCoeff : relManualCoeff;
      gainFast = rc * gainFast + (1 - rc) * targetGain;
    }

    let appliedGain = gainFast;
    if (s.autoRelease) {
      if (targetGain < gainSlow) {
        gainSlow = atkCoeff * gainSlow + (1 - atkCoeff) * targetGain;
      } else {
        gainSlow = relSlowCoeff * gainSlow + (1 - relSlowCoeff) * targetGain;
      }
      // Enveloppe combinée : rapide après un transitoire bref, douce sur niveau soutenu
      appliedGain = gainFast < gainSlow ? gainFast : gainSlow;
    }

    // 4. Lecture de l'échantillon audio aligné temporellement (`totalDelay` derrière l'entrée)
    const readPos = (writePos - totalDelay) & ringMask;

    // Garde-fou lié stéréo doux sur l'échantillon retardé
    let delayedPeak = 0;
    for (let c = 0; c < chCount; c++) {
      const av = Math.abs(audioRing[c][readPos]);
      if (av > delayedPeak) delayedPeak = av;
    }
    if (delayedPeak * appliedGain > effCeilingLin && delayedPeak > 1e-12) {
      const capGain = effCeilingLin / delayedPeak;
      if (capGain < appliedGain) appliedGain = capGain;
    }

    const grDb = appliedGain < 1 ? -20 * Math.log10(Math.max(1e-6, appliedGain)) : 0;
    if (grDb > maxGrDb) maxGrDb = grDb;

    const outIndex = compensate ? i - totalDelay : i;
    for (let c = 0; c < chCount; c++) {
      const rawOut = audioRing[c][readPos] * appliedGain;
      const safeOut = Number.isFinite(rawOut) ? softSafetyClamp(rawOut, ceilingLin) : 0;
      if (outIndex >= 0 && outIndex < n) {
        out[c][outIndex] = safeOut;
      }

      // Mesure True Peak 4x réelle de la sortie
      outFir[c][firPos] = safeOut;
      let op = Math.abs(safeOut);
      if (s.truePeak) {
        let oy1 = 0;
        let oy2 = 0;
        let oy3 = 0;
        let r = firPos;
        for (let k = 0; k < TP_TAPS; k++) {
          const v = outFir[c][r];
          oy1 += v * p1[k];
          oy2 += v * p2[k];
          oy3 += v * p3[k];
          r = r === 0 ? TP_TAPS - 1 : r - 1;
        }
        const oa1 = oy1 < 0 ? -oy1 : oy1;
        const oa2 = oy2 < 0 ? -oy2 : oy2;
        const oa3 = oy3 < 0 ? -oy3 : oy3;
        if (oa1 > op) op = oa1;
        if (oa2 > op) op = oa2;
        if (oa3 > op) op = oa3;
      }
      if (op > maxOutPeak) maxOutPeak = op;
    }

    writePos = (writePos + 1) & ringMask;
    firPos = firPos + 1 === TP_TAPS ? 0 : firPos + 1;
  }

  return {
    channels: out,
    maxGrDb,
    maxInTruePeakDb: maxInPeak > 1e-6 ? 20 * Math.log10(maxInPeak) : -Infinity,
    maxOutTruePeakDb: maxOutPeak > 1e-6 ? 20 * Math.log10(maxOutPeak) : -Infinity,
    latencySamples: totalDelay,
  };
}
