/**
 * Z-Multiband Monster — Cœur DSP pur partagé 3 / 4 / 5 bandes configurables (LOT 3 / Étape 2B.1).
 *
 * Source de vérité unique partagée entre :
 * - le rendu hors ligne / export (`multibandMonsterDsp.ts`),
 * - l'AudioWorklet temps réel (`multibandMonsterWorkletProcessor.ts`),
 * - l'effet autonome et le module Z-Mastering.
 *
 * Évolutions v2 (Sous-étape 2B.1) :
 * - Nombre de bandes configurable librement : 3, 4 ou 5 bandes (`bandCount: 3 | 4 | 5`).
 * - Crossover LR4 (24 dB/oct) + AP2 équilibré exact pour 3, 4 et 5 bandes (Float64, < 1e-10 dB).
 * - Bascule dynamique 3 <-> 4 <-> 5 bandes en lecture continue avec crossfade 10 ms sans clic
 *   et zéro allocation mémoire (5 étages pré-alloués).
 * - Paramètres indépendants complets par bande : Pre/Post Gain, Threshold/Ratio/Knee + courbe
 *   analytique multipoints, Attack, Sustain, Rel1, Rel2, Upward Floor, Saturation, Wet/Dry (`mix`),
 *   Stéréo M/S, `mute`, `solo`, `bypass` et télémétrie individuelle IN/OUT/GR.
 * - Courts-circuits CPU stricts pour machines modestes (bandes muettes, bypassées, sans saturation,
 *   courbe neutre, séparation stéréo nulle).
 * - Migration ascendante transparente des configurations et presets v1 (3 bandes) vers v2.
 */

export const MULTIBAND_MONSTER_SCHEMA_VERSION = 2 as const;
export const MAX_MULTIBAND_BANDS = 5 as const;

export type MultibandBandCount = 3 | 4 | 5;
export type MultibandQualityMode = 'standard' | 'hq';
export type MultibandSaturationMode = 'off' | 'soft' | 'hard';
export type MultibandDetectorMode = 'peak' | 'rms';
export type MultibandBandMode = 'on' | 'comp-off' | 'mute';

export const CURVE_MIN_DB = -72;
export const CURVE_MAX_DB = 12;
export const UPWARD_MAX_BOOST_DB = 24;
export const UPWARD_FLOOR_KNEE_DB = 12;

/** Constantes du protecteur True Peak 4x final (Kaiser 32 taps, beta = 7.5). */
export const MASTER_TP_TAPS = 32;
export const MASTER_TP_BETA = 7.5;
export const MASTER_TP_CAUSAL_DELAY = MASTER_TP_TAPS / 2 - 1; // 15 échantillons exacts
export const MASTER_TP_DEFAULT_MARGIN_DB = -0.5;
export const MASTER_TP_LOOKAHEAD_MS = 2.0;

export const DEFAULT_CROSSOVERS_BY_BAND_COUNT: Readonly<Record<MultibandBandCount, readonly number[]>> = Object.freeze({
  3: Object.freeze([150, 2500]),
  4: Object.freeze([120, 650, 3500]),
  5: Object.freeze([90, 350, 1800, 6500]),
});

export interface MultibandCurvePoint {
  /** Niveau d'entrée en dBFS : -72 .. +12 dB */
  x: number;
  /** Niveau de sortie cible en dBFS : -72 .. +12 dB */
  y: number;
  /** Tension du segment sortant vers le point suivant : -1 .. +1 (0 = linéaire) */
  tension: number;
}

export interface MultibandStageSettings {
  mode: MultibandBandMode;
  mute: boolean;
  solo: boolean;
  bypass: boolean;
  /** Gain pré-dynamique : -12 .. +12 dB */
  preGainDb: number;
  /** Gain post-dynamique : -12 .. +12 dB */
  postGainDb: number;
  /** Seuil paramétrique de référence (synchronisable avec la courbe) : -60 .. 0 dBFS */
  thresholdDb: number;
  /** Ratio paramétrique de référence : 1 .. 100 */
  ratio: number;
  /** Largeur de coude paramétrique : 0 .. 24 dB */
  kneeDb: number;
  detector: MultibandDetectorMode;
  /** Fenêtre RMS en ms (utilisée si detector === 'rms') : 1 .. 50 ms */
  rmsWindowMs: number;
  /** Temps d'attaque : 0.1 .. 200 ms */
  attackMs: number;
  /** Maintien (Hold / Sustain) avant relâchement : 0 .. 200 ms */
  sustainMs: number;
  /** Relâchement principal (rapide / transitoires) : 5 .. 2000 ms */
  release1Ms: number;
  /** Relâchement secondaire programme-dépendant (0 = désactivé) : 0 .. 4000 ms */
  release2Ms: number;
  /** Plancher de protection contre le boost du bruit en compression ascendante : -72 .. -36 dBFS */
  upwardFloorDb: number;
  saturationMode: MultibandSaturationMode;
  /** Seuil de saturation : -12 .. 0 dBFS */
  saturationThresholdDb: number;
  /** Mixage parallèle Wet/Dry propre à la bande (aligné phase + latence) : 0 .. 100 % */
  mix: number;
  /** Séparation stéréo M/S : -100 % (mono) .. 0 % (neutre) .. +100 % (élargi) */
  stereoSeparation: number;
  /** Points de la courbe de transfert dynamique (source de vérité DSP, triés par x croissant) */
  curve: MultibandCurvePoint[];
}

export interface MultibandMonsterSettings {
  schemaVersion: typeof MULTIBAND_MONSTER_SCHEMA_VERSION;
  /** Nombre de bandes actives : 3, 4 ou 5 */
  bandCount: MultibandBandCount;
  /** Fréquences de coupure croissantes (longueur = bandCount - 1) */
  crossoversHz: number[];
  /** Réglages indépendants de chaque bande (longueur = bandCount) */
  bands: MultibandStageSettings[];
  /** Look-Ahead commun des bandes : 0 .. 10 ms */
  bandLookaheadMs: number;
  /** Look-Ahead de l'étage dynamique MASTER : 0 .. 10 ms */
  masterLookaheadMs: number;
  /** Mixage parallèle multibande (AVANT MASTER, aligné phase + latence) : 0 .. 100 % */
  lmhMix: number;
  /** Mixage global Wet/Dry (aligné phase + latence, utilisé pour le slot Z-Mastering) : 0 .. 100 % */
  globalMix: number;
  /** Mode de qualité du suréchantillonnage 2x : 'standard' | 'hq' */
  quality: MultibandQualityMode;
  /** Suréchantillonnage 2x anti-aliasing sur les étages où la saturation est active */
  oversample: boolean;
  /** Protecteur True Peak 4x final après Post-Gain MASTER */
  truePeakProtection: boolean;
  /** Plafond True Peak final MASTER : -12 .. 0 dBTP */
  masterCeilingDb: number;
  /** Marge de sécurité interne du protecteur True Peak : -1.0 .. 0 dB (défaut -0.5 dB) */
  truePeakSafetyMarginDb: number;
  /** Étage MASTER indépendant intervenant après recombinaison des bandes */
  master: MultibandStageSettings;
}

export interface OversampleFilterSpec {
  taps: number;
  beta: number;
  nonZeroTaps: number;
  symmetricPairs: number;
  latencySamples1x: number;
  oddHalfCoeffs: Float64Array;
}

export interface MultibandStageTelemetry {
  inDb: number;
  outDb: number;
  grDb: number;
}

export interface MultibandTelemetry {
  bandCount: MultibandBandCount;
  bands: MultibandStageTelemetry[];
  master: MultibandStageTelemetry;
  /** Niveau True Peak 4x réel mesuré sur le signal de sortie final (dBTP, -120 si silence) */
  masterOutTruePeakDb: number;
  masterTpGrDb: number;
  latencySamples: number;
}

export const LINEAR_TRANSFER_CURVE: readonly MultibandCurvePoint[] = Object.freeze([
  { x: CURVE_MIN_DB, y: CURVE_MIN_DB, tension: 0 },
  { x: CURVE_MAX_DB, y: CURVE_MAX_DB, tension: 0 },
]);

/** Génère une courbe de compression descendante calibrée depuis (Threshold, Ratio, Knee). */
export function buildParametricTransferCurve(
  thresholdDb: number,
  ratio: number,
  kneeDb: number
): MultibandCurvePoint[] {
  const th = clamp(thresholdDb, -60, 0);
  const r = clamp(ratio, 1, 100);
  const k = clamp(kneeDb, 0, 24);
  if (r <= 1.001) {
    return LINEAR_TRANSFER_CURVE.map((p) => ({ ...p }));
  }
  const outAtMax = th + (CURVE_MAX_DB - th) / r;
  if (k <= 0.1) {
    return [
      { x: CURVE_MIN_DB, y: CURVE_MIN_DB, tension: 0 },
      { x: th, y: th, tension: 0 },
      { x: CURVE_MAX_DB, y: Math.min(CURVE_MAX_DB, outAtMax), tension: 0 },
    ];
  }
  const halfK = k * 0.5;
  const kStart = Math.max(CURVE_MIN_DB + 0.5, th - halfK);
  const kEnd = Math.min(CURVE_MAX_DB - 0.5, th + halfK);
  const outAtEnd = th + (kEnd - th) / r;
  return [
    { x: CURVE_MIN_DB, y: CURVE_MIN_DB, tension: 0 },
    { x: kStart, y: kStart, tension: 0.28 },
    { x: kEnd, y: outAtEnd, tension: 0 },
    { x: CURVE_MAX_DB, y: Math.min(CURVE_MAX_DB, outAtMax), tension: 0 },
  ];
}

export function createNeutralStageSettings(): MultibandStageSettings {
  return {
    mode: 'on',
    mute: false,
    solo: false,
    bypass: false,
    preGainDb: 0,
    postGainDb: 0,
    thresholdDb: 0,
    ratio: 1,
    kneeDb: 0,
    detector: 'peak',
    rmsWindowMs: 10,
    attackMs: 2,
    sustainMs: 0,
    release1Ms: 100,
    release2Ms: 0,
    upwardFloorDb: -54,
    saturationMode: 'off',
    saturationThresholdDb: 0,
    mix: 100,
    stereoSeparation: 0,
    curve: LINEAR_TRANSFER_CURVE.map((p) => ({ ...p })),
  };
}

export function createNeutralMultibandSettings(bandCount: MultibandBandCount = 3): MultibandMonsterSettings {
  const bands: MultibandStageSettings[] = [];
  for (let i = 0; i < bandCount; i++) bands.push(createNeutralStageSettings());
  return {
    schemaVersion: MULTIBAND_MONSTER_SCHEMA_VERSION,
    bandCount,
    crossoversHz: [...DEFAULT_CROSSOVERS_BY_BAND_COUNT[bandCount]],
    bands,
    bandLookaheadMs: 2,
    masterLookaheadMs: 2,
    lmhMix: 100,
    globalMix: 100,
    quality: 'standard',
    oversample: true,
    truePeakProtection: false,
    masterCeilingDb: 0,
    truePeakSafetyMarginDb: MASTER_TP_DEFAULT_MARGIN_DB,
    master: createNeutralStageSettings(),
  };
}

export const NEUTRAL_MULTIBAND_MONSTER_SETTINGS: MultibandMonsterSettings = createNeutralMultibandSettings(3);
export const DEFAULT_MULTIBAND_MONSTER_SETTINGS: MultibandMonsterSettings = createNeutralMultibandSettings(3);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function finiteOr(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function dbToLin(db: number): number {
  return Math.pow(10, db / 20);
}

export function linToDb(lin: number): number {
  return lin > 1e-6 ? 20 * Math.log10(lin) : -120;
}

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 28; k++) {
    term *= (x * x) / (4 * k * k);
    sum += term;
    if (term < 1e-16 * sum) break;
  }
  return sum;
}

export function buildHalfBandKaiserSpec(taps: number, beta: number): OversampleFilterSpec {
  const m = (taps - 1) >> 1;
  const denom = besselI0(beta);
  const full = new Float64Array(taps);
  let sum = 0;
  for (let n = 0; n < taps; n++) {
    const t = n - m;
    const sinc = Math.abs(t) < 1e-12 ? 0.5 : Math.sin(Math.PI * 0.5 * t) / (Math.PI * t);
    const r = (n - m) / m;
    const w = besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / denom;
    full[n] = sinc * w;
    sum += full[n];
  }
  for (let n = 0; n < taps; n++) full[n] /= sum;

  const symmetricPairs = (m + 1) >> 1;
  const oddHalfCoeffs = new Float64Array(symmetricPairs);
  for (let k = 0; k < symmetricPairs; k++) {
    oddHalfCoeffs[k] = full[m - (2 * k + 1)] * 2;
  }

  return {
    taps,
    beta,
    nonZeroTaps: 1 + symmetricPairs * 2,
    symmetricPairs,
    latencySamples1x: m,
    oddHalfCoeffs,
  };
}

const OS_SPEC_CACHE = new Map<string, OversampleFilterSpec>();

export function resolveOversampleSpec(
  sampleRate: number,
  quality: MultibandQualityMode
): OversampleFilterSpec {
  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
  let taps: number;
  let beta: number;
  if (quality === 'hq') {
    if (sr <= 50000) {
      taps = 159;
      beta = 9.5;
    } else {
      taps = 95;
      beta = 8.5;
    }
  } else {
    if (sr <= 45000) {
      taps = 127;
      beta = 9.0;
    } else if (sr <= 50000) {
      taps = 95;
      beta = 8.5;
    } else {
      taps = 47;
      beta = 8.5;
    }
  }
  const key = `${taps}_${beta}`;
  let spec = OS_SPEC_CACHE.get(key);
  if (!spec) {
    spec = buildHalfBandKaiserSpec(taps, beta);
    OS_SPEC_CACHE.set(key, spec);
  }
  return spec;
}

function buildMasterTruePeakPhases(): Float64Array[] {
  const half = MASTER_TP_TAPS / 2;
  const denom = besselI0(MASTER_TP_BETA);
  const phases: Float64Array[] = [];
  for (let p = 1; p <= 3; p++) {
    const frac = p / 4;
    const h = new Float64Array(MASTER_TP_TAPS);
    let sum = 0;
    for (let k = 0; k < MASTER_TP_TAPS; k++) {
      const t = k - (half - 1) - frac;
      const sinc = Math.abs(t) < 1e-12 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const r = (k - (MASTER_TP_TAPS - 1) / 2) / ((MASTER_TP_TAPS - 1) / 2);
      h[k] = sinc * (besselI0(MASTER_TP_BETA * Math.sqrt(Math.max(0, 1 - r * r))) / denom);
      sum += h[k];
    }
    for (let k = 0; k < MASTER_TP_TAPS; k++) h[k] /= sum;
    phases.push(h);
  }
  return phases;
}

export const MASTER_TRUE_PEAK_PHASES: readonly Float64Array[] = buildMasterTruePeakPhases();

export function sanitizeCurvePoints(raw?: unknown): MultibandCurvePoint[] {
  if (!Array.isArray(raw) || raw.length < 2) {
    return LINEAR_TRANSFER_CURVE.map((p) => ({ ...p }));
  }
  const cleaned: MultibandCurvePoint[] = [];
  for (let i = 0; i < raw.length && cleaned.length < 24; i++) {
    const item = raw[i] as Partial<MultibandCurvePoint> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    cleaned.push({
      x: clamp(finiteOr(item.x, CURVE_MIN_DB), CURVE_MIN_DB, CURVE_MAX_DB),
      y: clamp(finiteOr(item.y, CURVE_MIN_DB), CURVE_MIN_DB, CURVE_MAX_DB),
      tension: clamp(finiteOr(item.tension, 0), -1, 1),
    });
  }
  if (cleaned.length < 2) return LINEAR_TRANSFER_CURVE.map((p) => ({ ...p }));
  cleaned.sort((a, b) => a.x - b.x);
  const dedup: MultibandCurvePoint[] = [cleaned[0]];
  for (let i = 1; i < cleaned.length; i++) {
    const prev = dedup[dedup.length - 1];
    if (cleaned[i].x - prev.x < 0.01) dedup[dedup.length - 1] = cleaned[i];
    else dedup.push(cleaned[i]);
  }
  return dedup.length < 2 ? LINEAR_TRANSFER_CURVE.map((p) => ({ ...p })) : dedup;
}

export function sanitizeStageSettings(
  raw?: Partial<MultibandStageSettings> | Record<string, unknown>
): MultibandStageSettings {
  const r = (raw ?? {}) as Partial<MultibandStageSettings>;
  const def = createNeutralStageSettings();
  const rawMode: MultibandBandMode =
    r.mode === 'comp-off' || r.mode === 'mute' || r.mode === 'on' ? r.mode : def.mode;
  const mute = typeof r.mute === 'boolean' ? r.mute : rawMode === 'mute';
  const mode: MultibandBandMode = mute ? 'mute' : rawMode === 'mute' ? 'on' : rawMode;
  const detector: MultibandDetectorMode =
    r.detector === 'rms' || r.detector === 'peak' ? r.detector : def.detector;
  const saturationMode: MultibandSaturationMode =
    r.saturationMode === 'soft' || r.saturationMode === 'hard' || r.saturationMode === 'off'
      ? r.saturationMode
      : def.saturationMode;
  return {
    mode,
    mute,
    solo: Boolean(r.solo),
    bypass: Boolean(r.bypass),
    preGainDb: clamp(finiteOr(r.preGainDb, def.preGainDb), -12, 12),
    postGainDb: clamp(finiteOr(r.postGainDb, def.postGainDb), -12, 12),
    thresholdDb: clamp(finiteOr(r.thresholdDb, def.thresholdDb), -60, 0),
    ratio: clamp(finiteOr(r.ratio, def.ratio), 1, 100),
    kneeDb: clamp(finiteOr(r.kneeDb, def.kneeDb), 0, 24),
    detector,
    rmsWindowMs: clamp(finiteOr(r.rmsWindowMs, def.rmsWindowMs), 1, 50),
    attackMs: clamp(finiteOr(r.attackMs, def.attackMs), 0.1, 200),
    sustainMs: clamp(finiteOr(r.sustainMs, def.sustainMs), 0, 200),
    release1Ms: clamp(finiteOr(r.release1Ms, def.release1Ms), 5, 2000),
    release2Ms: clamp(finiteOr(r.release2Ms, def.release2Ms), 0, 4000),
    upwardFloorDb: clamp(finiteOr(r.upwardFloorDb, def.upwardFloorDb), -72, -36),
    saturationMode,
    saturationThresholdDb: clamp(finiteOr(r.saturationThresholdDb, def.saturationThresholdDb), -12, 0),
    mix: clamp(finiteOr(r.mix, def.mix), 0, 100),
    stereoSeparation: clamp(finiteOr(r.stereoSeparation, def.stereoSeparation), -100, 100),
    curve: sanitizeCurvePoints(r.curve),
  };
}

export function sanitizeCrossovers(
  bandCount: MultibandBandCount,
  raw?: unknown,
  legacyLowMid?: unknown,
  legacyMidHigh?: unknown
): number[] {
  const needed = bandCount - 1;
  const defaults = DEFAULT_CROSSOVERS_BY_BAND_COUNT[bandCount];
  let arr: number[];

  if (Array.isArray(raw) && raw.length >= needed) {
    arr = [];
    for (let i = 0; i < needed; i++) {
      arr.push(clamp(finiteOr(raw[i], defaults[i]), 30, 16000));
    }
  } else if (bandCount === 3 && (legacyLowMid !== undefined || legacyMidHigh !== undefined)) {
    arr = [
      clamp(finiteOr(legacyLowMid, defaults[0]), 30, 4000),
      clamp(finiteOr(legacyMidHigh, defaults[1]), 200, 16000),
    ];
  } else {
    arr = [...defaults];
  }

  arr.sort((a, b) => a - b);
  // Garantir un écart minimal strict (ratio >= 1.25) entre coupures adjacentes
  for (let i = 1; i < arr.length; i++) {
    const minNext = Math.min(16000, arr[i - 1] * 1.25);
    if (arr[i] < minNext) arr[i] = minNext;
  }
  return arr;
}

/**
 * Sanitise et migre automatiquement les configurations v1 (low/mid/high) vers v2 (3/4/5 bandes)
 * sans aucune altération sonore.
 */
export function sanitizeMultibandMonsterSettings(
  raw?: Partial<MultibandMonsterSettings> | Record<string, unknown>
): MultibandMonsterSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rawCount = Number(r.bandCount);
  const bandCount: MultibandBandCount = rawCount === 5 ? 5 : rawCount === 4 ? 4 : 3;

  const crossoversHz = sanitizeCrossovers(bandCount, r.crossoversHz, r.lowMidFreqHz, r.midHighFreqHz);

  const bands: MultibandStageSettings[] = [];
  if (Array.isArray(r.bands) && r.bands.length > 0) {
    for (let i = 0; i < bandCount; i++) {
      const srcBand = r.bands[i] ?? r.bands[r.bands.length - 1];
      bands.push(sanitizeStageSettings(srcBand as Record<string, unknown>));
    }
  } else if (r.low || r.mid || r.high) {
    // Migration transparente v1 (low / mid / high) -> v2
    const legacy = [r.low, r.mid, r.high];
    for (let i = 0; i < bandCount; i++) {
      bands.push(sanitizeStageSettings((legacy[Math.min(i, 2)] ?? {}) as Record<string, unknown>));
    }
  } else {
    for (let i = 0; i < bandCount; i++) {
      bands.push(createNeutralStageSettings());
    }
  }

  const quality: MultibandQualityMode = r.quality === 'hq' ? 'hq' : 'standard';

  return {
    schemaVersion: MULTIBAND_MONSTER_SCHEMA_VERSION,
    bandCount,
    crossoversHz,
    bands,
    bandLookaheadMs: clamp(finiteOr(r.bandLookaheadMs, 2), 0, 10),
    masterLookaheadMs: clamp(finiteOr(r.masterLookaheadMs, 2), 0, 10),
    lmhMix: clamp(finiteOr(r.lmhMix, 100), 0, 100),
    globalMix: clamp(finiteOr(r.globalMix, 100), 0, 100),
    quality,
    oversample: typeof r.oversample === 'boolean' ? r.oversample : true,
    truePeakProtection: typeof r.truePeakProtection === 'boolean' ? r.truePeakProtection : false,
    masterCeilingDb: clamp(finiteOr(r.masterCeilingDb, 0), -12, 0),
    truePeakSafetyMarginDb: clamp(finiteOr(r.truePeakSafetyMarginDb, MASTER_TP_DEFAULT_MARGIN_DB), -1.0, 0),
    master: sanitizeStageSettings(r.master as Record<string, unknown> | undefined),
  };
}

/** Redimensionne proprement le nombre de bandes (3, 4 ou 5) en préservant les réglages existants. */
export function resizeMultibandBandCount(
  current: MultibandMonsterSettings,
  nextCount: MultibandBandCount
): MultibandMonsterSettings {
  const s = sanitizeMultibandMonsterSettings(current);
  if (s.bandCount === nextCount) return s;
  const nextBands: MultibandStageSettings[] = [];
  for (let i = 0; i < nextCount; i++) {
    if (i < s.bands.length) {
      nextBands.push(sanitizeStageSettings(s.bands[i]));
    } else {
      nextBands.push(createNeutralStageSettings());
    }
  }
  return {
    ...s,
    bandCount: nextCount,
    crossoversHz: [...DEFAULT_CROSSOVERS_BY_BAND_COUNT[nextCount]],
    bands: nextBands,
  };
}

export function isCurveLinearNeutral(curve: readonly MultibandCurvePoint[]): boolean {
  for (let i = 0; i < curve.length; i++) {
    const p = curve[i];
    if (Math.abs(p.x - p.y) > 1e-4) return false;
    if (i < curve.length - 1 && Math.abs(p.tension) > 1e-4) return false;
  }
  return true;
}

export function isStageNeutral(stage: MultibandStageSettings): boolean {
  if (stage.mute || stage.mode === 'mute' || stage.solo) return false;
  if (stage.bypass || stage.mix <= 0.001) return true;
  if (Math.abs(stage.preGainDb) > 1e-4 || Math.abs(stage.postGainDb) > 1e-4) return false;
  if (stage.saturationMode !== 'off') return false;
  if (Math.abs(stage.stereoSeparation) > 1e-4) return false;
  if (stage.mode === 'on' && !isCurveLinearNeutral(stage.curve)) return false;
  return true;
}

export function isMultibandMonsterNeutral(
  raw: Partial<MultibandMonsterSettings> | Record<string, unknown>
): boolean {
  const s = sanitizeMultibandMonsterSettings(raw);
  if (s.globalMix <= 0.001) return true;
  if (s.truePeakProtection) return false;
  if (!isStageNeutral(s.master)) return false;
  for (let i = 0; i < s.bandCount; i++) {
    if (!isStageNeutral(s.bands[i])) return false;
  }
  return true;
}

export function getMultibandMonsterLatencySamples(
  sampleRate: number,
  raw: Partial<MultibandMonsterSettings> | Record<string, unknown>
): number {
  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
  const s = sanitizeMultibandMonsterSettings(raw);
  if (isMultibandMonsterNeutral(s)) return 0;

  const bandLa = Math.round((s.bandLookaheadMs * sr) / 1000);
  const masterLa = Math.round((s.masterLookaheadMs * sr) / 1000);
  const osSpec = resolveOversampleSpec(sr, s.quality);

  let anyBandSat = false;
  if (s.oversample) {
    for (let i = 0; i < s.bandCount; i++) {
      const b = s.bands[i];
      if (!b.mute && !b.bypass && b.mode !== 'mute' && b.saturationMode !== 'off') {
        anyBandSat = true;
        break;
      }
    }
  }
  const bandOsLat = anyBandSat ? osSpec.latencySamples1x : 0;
  const masterOsLat =
    s.oversample && !s.master.bypass && !s.master.mute && s.master.saturationMode !== 'off'
      ? osSpec.latencySamples1x
      : 0;
  const tpLat = s.truePeakProtection
    ? Math.round((MASTER_TP_LOOKAHEAD_MS * sr) / 1000) + MASTER_TP_CAUSAL_DELAY
    : 0;

  return bandLa + bandOsLat + masterOsLat + masterLa + tpLat;
}

// ============================================================================
// ÉVALUATION ANALYTIQUE PRÉCOMPILÉE DES COURBES DYNAMIQUES (0,000000 dB ERREUR)
// ============================================================================

export interface CompiledTransferCurve {
  n: number;
  xs: Float64Array;
  ys: Float64Array;
  invDx: Float64Array;
  dy: Float64Array;
  ks: Float64Array;
  isLin: Uint8Array;
  isIdentity: boolean;
}

export function compileTransferCurve(pts: readonly MultibandCurvePoint[]): CompiledTransferCurve {
  const clean = sanitizeCurvePoints(pts);
  const n = clean.length;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const invDx = new Float64Array(n);
  const dy = new Float64Array(n);
  const ks = new Float64Array(n);
  const isLin = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    xs[i] = clean[i].x;
    ys[i] = clean[i].y;
  }
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    invDx[i] = dx > 1e-9 ? 1 / dx : 0;
    dy[i] = ys[i + 1] - ys[i];
    const t = clean[i].tension;
    isLin[i] = Math.abs(t) < 1e-6 ? 1 : 0;
    ks[i] = Math.pow(10, -t * 1.5);
  }
  return { n, xs, ys, invDx, dy, ks, isLin, isIdentity: isCurveLinearNeutral(clean) };
}

export function evalCompiledCurve(inDb: number, c: CompiledTransferCurve): number {
  if (c.isIdentity) return inDb;
  const n = c.n;
  if (inDb <= c.xs[0]) return inDb + (c.ys[0] - c.xs[0]);
  if (inDb >= c.xs[n - 1]) return c.ys[n - 1];
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (inDb >= c.xs[mid]) lo = mid;
    else hi = mid - 1;
  }
  const inv = c.invDx[lo];
  if (inv === 0) return c.ys[lo + 1];
  const u = (inDb - c.xs[lo]) * inv;
  if (c.isLin[lo]) return c.ys[lo] + u * c.dy[lo];
  const k = c.ks[lo];
  return c.ys[lo] + (u / (u + (1 - u) * k)) * c.dy[lo];
}

export function evalDynamicGainDb(
  envDb: number,
  c: CompiledTransferCurve,
  upwardFloorDb: number
): number {
  if (c.isIdentity) return 0;
  const outDb = evalCompiledCurve(envDb, c);
  let gainDb = outDb - envDb;
  if (gainDb > 0) {
    const floorLo = upwardFloorDb - UPWARD_FLOOR_KNEE_DB;
    if (envDb <= floorLo) {
      gainDb = 0;
    } else if (envDb < upwardFloorDb) {
      const u = (envDb - floorLo) / UPWARD_FLOOR_KNEE_DB;
      gainDb *= 0.5 * (1 - Math.cos(Math.PI * u));
    }
    if (gainDb > UPWARD_MAX_BOOST_DB) gainDb = UPWARD_MAX_BOOST_DB;
  } else if (gainDb < -72) {
    gainDb = -72;
  }
  return gainDb;
}

// ============================================================================
// CROSSOVER ÉQUILIBRÉ LR4 24 dB/oct + AP2 POUR 3, 4 OU 5 BANDES (FLOAT64)
// ============================================================================

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

class BiquadF64 {
  b0 = 1;
  b1 = 0;
  b2 = 0;
  a1 = 0;
  a2 = 0;
  z1 = 0;
  z2 = 0;

  set(c: BiquadCoeffs): void {
    this.b0 = c.b0;
    this.b1 = c.b1;
    this.b2 = c.b2;
    this.a1 = c.a1;
    this.a2 = c.a2;
  }

  reset(): void {
    this.z1 = 0;
    this.z2 = 0;
  }

  tick(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

export function designButterworth2Coeffs(
  type: 'lp' | 'hp' | 'ap',
  freq: number,
  sampleRate: number
): BiquadCoeffs {
  const fc = clamp(freq, 15, sampleRate * 0.45);
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const alpha = s * Math.SQRT1_2;
  const a0 = 1 + alpha;
  const a1 = (-2 * c) / a0;
  const a2 = (1 - alpha) / a0;
  if (type === 'lp') {
    const b0 = ((1 - c) * 0.5) / a0;
    return { b0, b1: (1 - c) / a0, b2: b0, a1, a2 };
  }
  if (type === 'hp') {
    const b0 = ((1 + c) * 0.5) / a0;
    return { b0, b1: -(1 + c) / a0, b2: b0, a1, a2 };
  }
  return { b0: (1 - alpha) / a0, b1: (-2 * c) / a0, b2: 1, a1, a2 };
}

/**
 * Crossover N-bandes équilibré (N = 3, 4 ou 5) pré-alloué (20 biquads max/canal) :
 * - 3 bandes (f0, f1) : 10 biquads -> somme = AP2(f0)*AP2(f1)
 * - 4 bandes (f0, f1, f2) : 14 biquads -> somme = AP2(f0)*AP2(f1)*AP2(f2)
 * - 5 bandes (f0, f1, f2, f3) : 20 biquads -> somme = AP2(f0)*AP2(f1)*AP2(f2)*AP2(f3)
 */
class ChannelCrossoverNBand {
  private readonly lpA = [new BiquadF64(), new BiquadF64(), new BiquadF64(), new BiquadF64()];
  private readonly lpB = [new BiquadF64(), new BiquadF64(), new BiquadF64(), new BiquadF64()];
  private readonly hpA = [new BiquadF64(), new BiquadF64(), new BiquadF64(), new BiquadF64()];
  private readonly hpB = [new BiquadF64(), new BiquadF64(), new BiquadF64(), new BiquadF64()];
  private readonly apLow0 = new BiquadF64();
  private readonly apLow1 = new BiquadF64();
  private readonly apHi0 = new BiquadF64();
  private readonly apMid = new BiquadF64();

  bandCount: MultibandBandCount = 3;
  readonly out = new Float64Array(MAX_MULTIBAND_BANDS);

  update(bandCount: MultibandBandCount, freqs: ArrayLike<number>, sr: number): void {
    this.bandCount = bandCount;
    const splits = bandCount - 1;
    for (let k = 0; k < splits; k++) {
      const f = freqs[k];
      const lp = designButterworth2Coeffs('lp', f, sr);
      const hp = designButterworth2Coeffs('hp', f, sr);
      this.lpA[k].set(lp);
      this.lpB[k].set(lp);
      this.hpA[k].set(hp);
      this.hpB[k].set(hp);
    }
    if (bandCount === 3) {
      this.apLow0.set(designButterworth2Coeffs('ap', freqs[1], sr));
    } else if (bandCount === 4) {
      this.apLow0.set(designButterworth2Coeffs('ap', freqs[2], sr));
      this.apHi0.set(designButterworth2Coeffs('ap', freqs[0], sr));
    } else {
      // 5 bandes : loHalf = LP4(f1)*AP2(f2)*AP2(f3), hiHalf = HP4(f1)*AP2(f0), B2 = hiHalf*LP4(f2)*AP2(f3)
      this.apLow0.set(designButterworth2Coeffs('ap', freqs[2], sr));
      this.apLow1.set(designButterworth2Coeffs('ap', freqs[3], sr));
      this.apHi0.set(designButterworth2Coeffs('ap', freqs[0], sr));
      this.apMid.set(designButterworth2Coeffs('ap', freqs[3], sr));
    }
  }

  reset(): void {
    for (let k = 0; k < 4; k++) {
      this.lpA[k].reset();
      this.lpB[k].reset();
      this.hpA[k].reset();
      this.hpB[k].reset();
    }
    this.apLow0.reset();
    this.apLow1.reset();
    this.apHi0.reset();
    this.apMid.reset();
    this.out.fill(0);
  }

  tick(x: number): void {
    const out = this.out;
    if (this.bandCount === 3) {
      const b0Raw = this.lpB[0].tick(this.lpA[0].tick(x));
      const mh = this.hpB[0].tick(this.hpA[0].tick(x));
      out[0] = this.apLow0.tick(b0Raw);
      out[1] = this.lpB[1].tick(this.lpA[1].tick(mh));
      out[2] = this.hpB[1].tick(this.hpA[1].tick(mh));
      out[3] = 0;
      out[4] = 0;
      return;
    }
    if (this.bandCount === 4) {
      const loHalf = this.apLow0.tick(this.lpB[1].tick(this.lpA[1].tick(x)));
      const hiHalf = this.apHi0.tick(this.hpB[1].tick(this.hpA[1].tick(x)));
      out[0] = this.lpB[0].tick(this.lpA[0].tick(loHalf));
      out[1] = this.hpB[0].tick(this.hpA[0].tick(loHalf));
      out[2] = this.lpB[2].tick(this.lpA[2].tick(hiHalf));
      out[3] = this.hpB[2].tick(this.hpA[2].tick(hiHalf));
      out[4] = 0;
      return;
    }
    // 5 bandes équilibrées
    const loHalf = this.apLow1.tick(this.apLow0.tick(this.lpB[1].tick(this.lpA[1].tick(x))));
    const hiHalf = this.apHi0.tick(this.hpB[1].tick(this.hpA[1].tick(x)));
    out[0] = this.lpB[0].tick(this.lpA[0].tick(loHalf));
    out[1] = this.hpB[0].tick(this.hpA[0].tick(loHalf));
    out[2] = this.apMid.tick(this.lpB[2].tick(this.lpA[2].tick(hiHalf)));
    const r34 = this.hpB[2].tick(this.hpA[2].tick(hiHalf));
    out[3] = this.lpB[3].tick(this.lpA[3].tick(r34));
    out[4] = this.hpB[3].tick(this.hpA[3].tick(r34));
  }
}

// ============================================================================
// SURÉCHANTILLONNEUR 2x DEMI-BANDE KAISER POLYPHASE
// ============================================================================

function saturateSample(x: number, mode: MultibandSaturationMode, threshLin: number): number {
  const t = threshLin > 1e-6 ? threshLin : 1e-6;
  const u = x / t;
  if (mode === 'soft') return t * Math.tanh(u);
  if (mode === 'hard') {
    const au = u < 0 ? -u : u;
    const knee = 0.7;
    if (au <= knee) return x;
    const shaped = knee + (1 - knee) * Math.tanh((au - knee) / (1 - knee));
    return (u < 0 ? -shaped : shaped) * t;
  }
  return x;
}

class PolyphaseHalfBand2xChannel {
  private readonly ringUp: Float64Array;
  private readonly ringDnOdd: Float64Array;
  private readonly ringDnEven: Float64Array;
  private readonly mask: number;
  private pUp = 0;
  private pDn = 0;

  constructor(maxTaps = 159) {
    const maxHalf = ((maxTaps - 1) >> 2) + 1;
    let size = 64;
    while (size < maxHalf * 2 + 8) size <<= 1;
    this.ringUp = new Float64Array(size);
    this.ringDnOdd = new Float64Array(size);
    this.ringDnEven = new Float64Array(size);
    this.mask = size - 1;
  }

  reset(): void {
    this.ringUp.fill(0);
    this.ringDnOdd.fill(0);
    this.ringDnEven.fill(0);
    this.pUp = 0;
    this.pDn = 0;
  }

  tick(x: number, spec: OversampleFilterSpec, mode: MultibandSaturationMode, threshLin: number): number {
    const mask = this.mask;
    const coeffs = spec.oddHalfCoeffs;
    const P = spec.symmetricPairs;

    this.ringUp[this.pUp] = x;
    const xEven = this.ringUp[(this.pUp - (P - 1)) & mask];

    let xOdd = 0;
    for (let k = 0; k < P; k++) {
      xOdd +=
        coeffs[k] *
        (this.ringUp[(this.pUp - (P - 1 - k)) & mask] + this.ringUp[(this.pUp - (P + k)) & mask]);
    }
    this.pUp = (this.pUp + 1) & mask;

    const yEven = saturateSample(xEven, mode, threshLin);
    const yOdd = saturateSample(xOdd, mode, threshLin);

    this.ringDnEven[this.pDn] = yEven;
    this.ringDnOdd[this.pDn] = yOdd;

    const dEven = this.ringDnEven[(this.pDn - P) & mask];
    let dOdd = 0;
    for (let k = 0; k < P; k++) {
      dOdd +=
        coeffs[k] *
        (this.ringDnOdd[(this.pDn - (P - 1 - k)) & mask] + this.ringDnOdd[(this.pDn - (P + k)) & mask]);
    }
    this.pDn = (this.pDn + 1) & mask;
    return 0.5 * (dEven + dOdd);
  }
}

class DelayLineStereo {
  private readonly bufL: Float64Array;
  private readonly bufR: Float64Array;
  private readonly mask: number;
  private pos = 0;

  outL = 0;
  outR = 0;

  constructor(maxSamples: number) {
    let size = 16;
    while (size <= maxSamples + 4) size <<= 1;
    this.bufL = new Float64Array(size);
    this.bufR = new Float64Array(size);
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

// ============================================================================
// ÉTAGE DYNAMIQUE (BANDES 0..4 ET MASTER) AVEC COURTS-CIRCUITS CPU
// ============================================================================

class DynamicStageProcessor {
  private readonly sr: number;
  private readonly delay: DelayLineStereo;
  private readonly osDelay: DelayLineStereo;
  private readonly dryBandDelay: DelayLineStereo;
  private readonly osL: PolyphaseHalfBand2xChannel;
  private readonly osR: PolyphaseHalfBand2xChannel;
  private readonly dqIdx: Int32Array;
  private readonly dqVal: Float64Array;
  private readonly dqMask: number;

  private dqHead = 0;
  private dqTail = 0;
  private sampleIndex = 0;

  private rmsState = 0;
  private envFastDb = -120;
  private envSlowDb = -120;
  private holdRem = 0;

  private curPreLin = 1;
  private curPostLin = 1;
  private curSep = 0;
  private curMix = 1;
  private readonly smoothAlpha: number;

  private compiledCurve: CompiledTransferCurve;
  private settings: MultibandStageSettings;

  inPeak = 0;
  outPeak = 0;
  lastGrDb = 0;
  outL = 0;
  outR = 0;

  constructor(sampleRate: number, initial: MultibandStageSettings) {
    this.sr = sampleRate;
    this.settings = sanitizeStageSettings(initial);
    this.compiledCurve = compileTransferCurve(this.settings.curve);
    this.curPreLin = dbToLin(this.settings.preGainDb);
    this.curPostLin = dbToLin(this.settings.postGainDb);
    this.curSep = this.settings.stereoSeparation / 100;
    this.curMix = this.settings.mix / 100;
    this.smoothAlpha = 1 - Math.exp(-1 / Math.max(1, sampleRate * 0.005));

    const maxLa = Math.ceil(sampleRate * 0.012) + 8;
    this.delay = new DelayLineStereo(maxLa);
    this.osDelay = new DelayLineStereo(168);
    this.dryBandDelay = new DelayLineStereo(maxLa + 168);
    this.osL = new PolyphaseHalfBand2xChannel(159);
    this.osR = new PolyphaseHalfBand2xChannel(159);

    let dqSize = 16;
    while (dqSize < maxLa * 2) dqSize <<= 1;
    this.dqIdx = new Int32Array(dqSize);
    this.dqVal = new Float64Array(dqSize);
    this.dqMask = dqSize - 1;
  }

  updateSettings(next: MultibandStageSettings): void {
    this.settings = next;
    this.compiledCurve = compileTransferCurve(next.curve);
  }

  reset(): void {
    this.delay.reset();
    this.osDelay.reset();
    this.dryBandDelay.reset();
    this.osL.reset();
    this.osR.reset();
    this.dqHead = 0;
    this.dqTail = 0;
    this.sampleIndex = 0;
    this.rmsState = 0;
    this.envFastDb = -120;
    this.envSlowDb = -120;
    this.holdRem = 0;
    this.inPeak = 0;
    this.outPeak = 0;
    this.lastGrDb = 0;
    this.curPreLin = dbToLin(this.settings.preGainDb);
    this.curPostLin = dbToLin(this.settings.postGainDb);
    this.curSep = this.settings.stereoSeparation / 100;
    this.curMix = this.settings.mix / 100;
  }

  tickBand(
    inL: number,
    inR: number,
    laSamples: number,
    osEnabled: boolean,
    alignOsLatency: number,
    osSpec: OversampleFilterSpec
  ): void {
    const s = this.settings;
    const totalBandLat = laSamples + alignOsLatency;

    // Court-circuit strict si la bande est bypassée : alignement pur de latence, zéro calcul dynamique/OS
    if (s.bypass) {
      this.dryBandDelay.pushAndRead(inL, inR, totalBandLat);
      const yL = this.dryBandDelay.outL;
      const yR = this.dryBandDelay.outR;
      const pk = Math.max(Math.abs(yL), Math.abs(yR));
      if (pk > this.inPeak) this.inPeak = pk;
      if (pk > this.outPeak) this.outPeak = pk;
      this.lastGrDb = 0;
      this.outL = yL;
      this.outR = yR;
      return;
    }

    const targetMix = s.mix / 100;
    this.curMix += (targetMix - this.curMix) * this.smoothAlpha;
    const needBandDry = this.curMix < 0.9999;
    if (needBandDry) {
      this.dryBandDelay.pushAndRead(inL, inR, totalBandLat);
    }

    const targetPre = dbToLin(s.preGainDb);
    const targetPost = dbToLin(s.postGainDb);
    const targetSep = s.stereoSeparation / 100;
    this.curPreLin += (targetPre - this.curPreLin) * this.smoothAlpha;
    this.curPostLin += (targetPost - this.curPostLin) * this.smoothAlpha;
    this.curSep += (targetSep - this.curSep) * this.smoothAlpha;

    const preL = inL * this.curPreLin;
    const preR = inR * this.curPreLin;
    const pkIn = Math.max(Math.abs(preL), Math.abs(preR));
    if (pkIn > this.inPeak) this.inPeak = pkIn;

    // Court-circuit dynamique si courbe neutre ou mode comp-off
    const dynActive = s.mode === 'on' && !this.compiledCurve.isIdentity;
    const dynGainLin = dynActive ? this.computeDynamicGain(preL, preR, laSamples, true) : 1;
    if (!dynActive) this.lastGrDb = 0;

    this.delay.pushAndRead(preL, preR, laSamples);
    let yL = this.delay.outL * dynGainLin * this.curPostLin;
    let yR = this.delay.outR * dynGainLin * this.curPostLin;

    // Saturation 2x uniquement si active ; sinon simple retard d'alignement
    if (s.saturationMode !== 'off') {
      const threshLin = dbToLin(s.saturationThresholdDb);
      if (osEnabled) {
        yL = this.osL.tick(yL, osSpec, s.saturationMode, threshLin);
        yR = this.osR.tick(yR, osSpec, s.saturationMode, threshLin);
      } else {
        yL = saturateSample(yL, s.saturationMode, threshLin);
        yR = saturateSample(yR, s.saturationMode, threshLin);
      }
    } else if (alignOsLatency > 0) {
      this.osDelay.pushAndRead(yL, yR, alignOsLatency);
      yL = this.osDelay.outL;
      yR = this.osDelay.outR;
    }

    // Court-circuit M/S si neutre
    if (Math.abs(this.curSep) > 1e-5) {
      const mid = 0.5 * (yL + yR);
      const side = 0.5 * (yL - yR) * (1 + this.curSep);
      yL = mid + side;
      yR = mid - side;
    }

    // Mixage Wet/Dry individuel de la bande (aligné phase + latence)
    if (needBandDry) {
      const w = this.curMix;
      const d = 1 - w;
      yL = this.dryBandDelay.outL * d + yL * w;
      yR = this.dryBandDelay.outR * d + yR * w;
    }

    const pkOut = Math.max(Math.abs(yL), Math.abs(yR));
    if (pkOut > this.outPeak) this.outPeak = pkOut;
    this.outL = yL;
    this.outR = yR;
  }

  tickMaster(
    inL: number,
    inR: number,
    laSamples: number,
    osEnabled: boolean,
    osSpec: OversampleFilterSpec
  ): void {
    const s = this.settings;
    if (s.bypass) {
      this.delay.pushAndRead(inL, inR, laSamples);
      this.outL = this.delay.outL;
      this.outR = this.delay.outR;
      this.lastGrDb = 0;
      const pk = Math.max(Math.abs(this.outL), Math.abs(this.outR));
      if (pk > this.inPeak) this.inPeak = pk;
      if (pk > this.outPeak) this.outPeak = pk;
      return;
    }

    const targetPre = dbToLin(s.preGainDb);
    const targetPost = dbToLin(s.postGainDb);
    const targetSep = s.stereoSeparation / 100;
    this.curPreLin += (targetPre - this.curPreLin) * this.smoothAlpha;
    this.curPostLin += (targetPost - this.curPostLin) * this.smoothAlpha;
    this.curSep += (targetSep - this.curSep) * this.smoothAlpha;

    let xL = inL * this.curPreLin;
    let xR = inR * this.curPreLin;

    if (Math.abs(this.curSep) > 1e-5) {
      const mid = 0.5 * (xL + xR);
      const side = 0.5 * (xL - xR) * (1 + this.curSep);
      xL = mid + side;
      xR = mid - side;
    }

    if (s.saturationMode !== 'off') {
      const threshLin = dbToLin(s.saturationThresholdDb);
      if (osEnabled) {
        xL = this.osL.tick(xL, osSpec, s.saturationMode, threshLin);
        xR = this.osR.tick(xR, osSpec, s.saturationMode, threshLin);
      } else {
        xL = saturateSample(xL, s.saturationMode, threshLin);
        xR = saturateSample(xR, s.saturationMode, threshLin);
      }
    }

    const pkIn = Math.max(Math.abs(xL), Math.abs(xR));
    if (pkIn > this.inPeak) this.inPeak = pkIn;

    const dynActive = s.mode === 'on' && !this.compiledCurve.isIdentity;
    const dynGainLin = dynActive ? this.computeDynamicGain(xL, xR, laSamples, true) : 1;
    if (!dynActive) this.lastGrDb = 0;

    this.delay.pushAndRead(xL, xR, laSamples);
    const yL = this.delay.outL * dynGainLin * this.curPostLin;
    const yR = this.delay.outR * dynGainLin * this.curPostLin;

    const pkOut = Math.max(Math.abs(yL), Math.abs(yR));
    if (pkOut > this.outPeak) this.outPeak = pkOut;
    this.outL = yL;
    this.outR = yR;
  }

  private computeDynamicGain(l: number, r: number, laSamples: number, active: boolean): number {
    const s = this.settings;
    let detLin: number;
    if (s.detector === 'rms') {
      const sq = 0.5 * (l * l + r * r);
      const rmsAlpha = Math.exp(-1 / Math.max(1, (s.rmsWindowMs * this.sr) / 1000));
      this.rmsState = rmsAlpha * this.rmsState + (1 - rmsAlpha) * sq;
      detLin = Math.sqrt(this.rmsState);
    } else {
      const al = l < 0 ? -l : l;
      const ar = r < 0 ? -r : r;
      detLin = al > ar ? al : ar;
    }

    const idx = this.sampleIndex++;
    let winPeakLin = detLin;
    if (laSamples > 0) {
      const mask = this.dqMask;
      while (this.dqTail !== this.dqHead) {
        const last = (this.dqTail - 1) & mask;
        if (this.dqVal[last] <= detLin) this.dqTail = last;
        else break;
      }
      this.dqIdx[this.dqTail] = idx;
      this.dqVal[this.dqTail] = detLin;
      this.dqTail = (this.dqTail + 1) & mask;
      const minIdx = idx - laSamples;
      while (this.dqHead !== this.dqTail && this.dqIdx[this.dqHead] < minIdx) {
        this.dqHead = (this.dqHead + 1) & mask;
      }
      winPeakLin = this.dqVal[this.dqHead];
    }

    const detDb = linToDb(winPeakLin);
    const aAtt = s.attackMs <= 0.15 ? 0 : Math.exp(-1 / Math.max(1, (s.attackMs * this.sr) / 1000));
    const holdSamples = Math.round((s.sustainMs * this.sr) / 1000);
    const rel1RatePerSample = 20 / Math.max(1, (s.release1Ms * this.sr) / 1000);

    if (detDb >= this.envFastDb) {
      this.envFastDb = aAtt === 0 ? detDb : aAtt * this.envFastDb + (1 - aAtt) * detDb;
      this.holdRem = holdSamples;
    } else if (this.holdRem > 0) {
      this.holdRem--;
    } else {
      this.envFastDb = Math.max(detDb, this.envFastDb - rel1RatePerSample);
    }

    let envDb = this.envFastDb;
    if (s.release2Ms > 0) {
      const slowChargeMs = Math.max(s.attackMs, 60);
      const aSlowCharge = Math.exp(-1 / Math.max(1, (slowChargeMs * this.sr) / 1000));
      const rel2RatePerSample = 20 / Math.max(1, (s.release2Ms * this.sr) / 1000);
      if (detDb >= this.envSlowDb) {
        this.envSlowDb = aSlowCharge * this.envSlowDb + (1 - aSlowCharge) * detDb;
      } else if (this.holdRem === 0) {
        this.envSlowDb = Math.max(detDb, this.envSlowDb - rel2RatePerSample);
      }
      if (this.envSlowDb > envDb) envDb = this.envSlowDb;
    } else {
      this.envSlowDb = this.envFastDb;
    }

    if (!active || this.compiledCurve.isIdentity) {
      this.lastGrDb = 0;
      return 1;
    }
    const gainDb = evalDynamicGainDb(envDb, this.compiledCurve, s.upwardFloorDb);
    this.lastGrDb = gainDb;
    return dbToLin(gainDb);
  }
}

// ============================================================================
// PROTECTEUR TRUE PEAK 4x FINAL (KAISER 32 TAPS, MARGE -0,50 dB)
// ============================================================================

class MasterTruePeakProtector {
  private readonly laSamples: number;
  private readonly totalDelay: number;
  private readonly delay: DelayLineStereo;
  private readonly firL = new Float64Array(MASTER_TP_TAPS);
  private readonly firR = new Float64Array(MASTER_TP_TAPS);
  private firPos = 0;

  private readonly dqIdx: Int32Array;
  private readonly dqVal: Float64Array;
  private readonly dqMask: number;
  private dqHead = 0;
  private dqTail = 0;
  private sampleIndex = 0;
  private gain = 1;
  private readonly relCoeff: number;

  lastGrDb = 0;
  outL = 0;
  outR = 0;

  constructor(sampleRate: number) {
    this.laSamples = Math.max(1, Math.round((MASTER_TP_LOOKAHEAD_MS * sampleRate) / 1000));
    this.totalDelay = this.laSamples + MASTER_TP_CAUSAL_DELAY;
    this.delay = new DelayLineStereo(this.totalDelay + 8);
    this.relCoeff = Math.exp(-1 / Math.max(1, (50 * sampleRate) / 1000));

    let dqSize = 16;
    while (dqSize < this.laSamples * 2 + 16) dqSize <<= 1;
    this.dqIdx = new Int32Array(dqSize);
    this.dqVal = new Float64Array(dqSize);
    this.dqMask = dqSize - 1;
  }

  getLatencySamples(): number {
    return this.totalDelay;
  }

  reset(): void {
    this.delay.reset();
    this.firL.fill(0);
    this.firR.fill(0);
    this.firPos = 0;
    this.dqHead = 0;
    this.dqTail = 0;
    this.sampleIndex = 0;
    this.gain = 1;
    this.lastGrDb = 0;
  }

  tick(inL: number, inR: number, ceilingDb: number, safetyMarginDb: number): void {
    const p1 = MASTER_TRUE_PEAK_PHASES[0];
    const p2 = MASTER_TRUE_PEAK_PHASES[1];
    const p3 = MASTER_TRUE_PEAK_PHASES[2];

    this.firL[this.firPos] = inL;
    this.firR[this.firPos] = inR;

    const alignedPos = (this.firPos - MASTER_TP_CAUSAL_DELAY + MASTER_TP_TAPS) % MASTER_TP_TAPS;
    let tp = Math.max(Math.abs(this.firL[alignedPos]), Math.abs(this.firR[alignedPos]));

    let l1 = 0, l2 = 0, l3 = 0;
    let r1 = 0, r2 = 0, r3 = 0;
    let rIdx = this.firPos;
    for (let k = 0; k < MASTER_TP_TAPS; k++) {
      const sl = this.firL[rIdx];
      const sr = this.firR[rIdx];
      l1 += sl * p1[k];
      l2 += sl * p2[k];
      l3 += sl * p3[k];
      r1 += sr * p1[k];
      r2 += sr * p2[k];
      r3 += sr * p3[k];
      rIdx = rIdx === 0 ? MASTER_TP_TAPS - 1 : rIdx - 1;
    }
    const maxInter = Math.max(
      Math.abs(l1), Math.abs(l2), Math.abs(l3),
      Math.abs(r1), Math.abs(r2), Math.abs(r3)
    );
    if (maxInter > tp) tp = maxInter;
    this.firPos = this.firPos + 1 === MASTER_TP_TAPS ? 0 : this.firPos + 1;

    const idx = this.sampleIndex++;
    const mask = this.dqMask;
    while (this.dqTail !== this.dqHead) {
      const last = (this.dqTail - 1) & mask;
      if (this.dqVal[last] <= tp) this.dqTail = last;
      else break;
    }
    this.dqIdx[this.dqTail] = idx;
    this.dqVal[this.dqTail] = tp;
    this.dqTail = (this.dqTail + 1) & mask;
    const minIdx = idx - this.laSamples;
    while (this.dqHead !== this.dqTail && this.dqIdx[this.dqHead] < minIdx) {
      this.dqHead = (this.dqHead + 1) & mask;
    }

    const winPeak = this.dqVal[this.dqHead];
    const effCeil = dbToLin(ceilingDb + safetyMarginDb);
    const hardCeil = dbToLin(ceilingDb);
    const targetG = winPeak > effCeil ? effCeil / winPeak : 1;

    if (targetG < this.gain) this.gain = targetG;
    else this.gain = this.relCoeff * this.gain + (1 - this.relCoeff) * targetG;

    this.delay.pushAndRead(inL, inR, this.totalDelay);
    let yL = this.delay.outL * this.gain;
    let yR = this.delay.outR * this.gain;

    const knee = hardCeil * 0.96;
    const span = hardCeil - knee;
    if (span > 1e-6) {
      const al = Math.abs(yL);
      if (al > knee) yL = (yL < 0 ? -1 : 1) * (knee + span * Math.tanh((al - knee) / span));
      const ar = Math.abs(yR);
      if (ar > knee) yR = (yR < 0 ? -1 : 1) * (knee + span * Math.tanh((ar - knee) / span));
    }

    this.lastGrDb = this.gain < 0.9999 ? linToDb(this.gain) : 0;
    this.outL = yL;
    this.outR = yR;
  }
}

// ============================================================================
// PROCESSEUR COMPLET PARTAGÉ (3, 4 OU 5 BANDES, ZÉRO ALLOCATION)
// ============================================================================

export class MultibandMonsterProcessor {
  private readonly sr: number;
  private settings: MultibandMonsterSettings;
  private osSpec: OversampleFilterSpec;

  private xoverL = new ChannelCrossoverNBand();
  private xoverR = new ChannelCrossoverNBand();
  private prevXoverL = new ChannelCrossoverNBand();
  private prevXoverR = new ChannelCrossoverNBand();
  private readonly curFreqs = new Float64Array(4);
  private xoverSubCount = 0;

  // 5 étages de bande pré-alloués (zéro allocation lors du changement 3 <-> 4 <-> 5)
  private readonly bandStages: DynamicStageProcessor[];
  private readonly masterStage: DynamicStageProcessor;
  private readonly tpProtector: MasterTruePeakProtector;

  private readonly dryLmhDelay: DelayLineStereo;
  private readonly dryGlobalDelay: DelayLineStereo;

  // Mesureur True Peak 4x sur le signal de sortie final (pré-alloué, zéro allocation, réutilise MASTER_TRUE_PEAK_PHASES)
  private readonly outTpFirL = new Float64Array(MASTER_TP_TAPS);
  private readonly outTpFirR = new Float64Array(MASTER_TP_TAPS);
  private outTpFirPos = 0;
  private outTpPeak = 0;

  // Crossfade sans clic de 10 ms au niveau du crossover lors d'un changement dynamique de bandCount
  private readonly bandSwitchFadeLen: number;
  private bandSwitchFadeRem = 0;

  private curLmhMix: number;
  private curGlobalMix: number;
  private readonly mixSmoothAlpha: number;

  // Tableau pré-alloué d'audibilité par bande (évite allocation dans processBlock)
  private readonly bandAudible = new Uint8Array(MAX_MULTIBAND_BANDS);

  constructor(sampleRate: number, initialSettings?: Partial<MultibandMonsterSettings> | Record<string, unknown>) {
    this.sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
    this.settings = sanitizeMultibandMonsterSettings(initialSettings);
    this.osSpec = resolveOversampleSpec(this.sr, this.settings.quality);

    for (let k = 0; k < this.settings.crossoversHz.length; k++) {
      this.curFreqs[k] = this.settings.crossoversHz[k];
    }
    this.xoverL.update(this.settings.bandCount, this.settings.crossoversHz, this.sr);
    this.xoverR.update(this.settings.bandCount, this.settings.crossoversHz, this.sr);

    this.bandStages = [];
    for (let b = 0; b < MAX_MULTIBAND_BANDS; b++) {
      const initStage = this.settings.bands[b] ?? createNeutralStageSettings();
      this.bandStages.push(new DynamicStageProcessor(this.sr, initStage));
    }
    this.masterStage = new DynamicStageProcessor(this.sr, this.settings.master);
    this.tpProtector = new MasterTruePeakProtector(this.sr);

    const maxBandLat = Math.ceil(this.sr * 0.012) + 168;
    const maxTotalLat = Math.ceil(this.sr * 0.028) + 360;
    this.dryLmhDelay = new DelayLineStereo(maxBandLat);
    this.dryGlobalDelay = new DelayLineStereo(maxTotalLat);

    this.bandSwitchFadeLen = Math.max(32, Math.round(this.sr * 0.01)); // 10 ms
    this.curLmhMix = this.settings.lmhMix / 100;
    this.curGlobalMix = this.settings.globalMix / 100;
    this.mixSmoothAlpha = 1 - Math.exp(-1 / Math.max(1, this.sr * 0.005));
  }

  getSettings(): MultibandMonsterSettings {
    return this.settings;
  }

  getLatencySamples(): number {
    return getMultibandMonsterLatencySamples(this.sr, this.settings);
  }

  updateSettings(raw: Partial<MultibandMonsterSettings> | Record<string, unknown>): void {
    const prevCount = this.settings.bandCount;
    const next = sanitizeMultibandMonsterSettings(raw);
    this.settings = next;
    this.osSpec = resolveOversampleSpec(this.sr, next.quality);

    if (next.bandCount !== prevCount) {
      // Transition sécurisée 3 <-> 4 <-> 5 bandes : échange des deux crossovers pré-alloués
      // (prevXover continue sans coupure pendant 10 ms tandis que le nouveau crossover monte en fondu)
      const tmpL = this.prevXoverL;
      const tmpR = this.prevXoverR;
      this.prevXoverL = this.xoverL;
      this.prevXoverR = this.xoverR;
      this.xoverL = tmpL;
      this.xoverR = tmpR;

      this.bandSwitchFadeRem = this.bandSwitchFadeLen;
      for (let k = 0; k < next.crossoversHz.length; k++) {
        this.curFreqs[k] = next.crossoversHz[k];
      }
      this.xoverL.reset();
      this.xoverR.reset();
      this.xoverL.update(next.bandCount, next.crossoversHz, this.sr);
      this.xoverR.update(next.bandCount, next.crossoversHz, this.sr);
      for (let b = prevCount; b < next.bandCount; b++) {
        this.bandStages[b].reset();
      }
    }

    for (let b = 0; b < next.bandCount; b++) {
      this.bandStages[b].updateSettings(next.bands[b]);
    }
    this.masterStage.updateSettings(next.master);
  }

  reset(): void {
    for (let k = 0; k < this.settings.crossoversHz.length; k++) {
      this.curFreqs[k] = this.settings.crossoversHz[k];
    }
    this.xoverL.update(this.settings.bandCount, this.settings.crossoversHz, this.sr);
    this.xoverR.update(this.settings.bandCount, this.settings.crossoversHz, this.sr);
    this.xoverL.reset();
    this.xoverR.reset();
    this.prevXoverL.reset();
    this.prevXoverR.reset();
    for (let b = 0; b < MAX_MULTIBAND_BANDS; b++) this.bandStages[b].reset();
    this.masterStage.reset();
    this.tpProtector.reset();
    this.dryLmhDelay.reset();
    this.dryGlobalDelay.reset();
    this.outTpFirL.fill(0);
    this.outTpFirR.fill(0);
    this.outTpFirPos = 0;
    this.outTpPeak = 0;
    this.bandSwitchFadeRem = 0;
    this.curLmhMix = this.settings.lmhMix / 100;
    this.curGlobalMix = this.settings.globalMix / 100;
    this.xoverSubCount = 0;
  }

  private measureFinalTruePeak(yL: number, yR: number): void {
    const p1 = MASTER_TRUE_PEAK_PHASES[0];
    const p2 = MASTER_TRUE_PEAK_PHASES[1];
    const p3 = MASTER_TRUE_PEAK_PHASES[2];
    const pos = this.outTpFirPos;
    this.outTpFirL[pos] = yL;
    this.outTpFirR[pos] = yR;

    const alignedPos = (pos - MASTER_TP_CAUSAL_DELAY + MASTER_TP_TAPS) % MASTER_TP_TAPS;
    let tp = Math.max(Math.abs(this.outTpFirL[alignedPos]), Math.abs(this.outTpFirR[alignedPos]));

    let l1 = 0, l2 = 0, l3 = 0;
    let r1 = 0, r2 = 0, r3 = 0;
    let rIdx = pos;
    for (let k = 0; k < MASTER_TP_TAPS; k++) {
      const sl = this.outTpFirL[rIdx];
      const sr = this.outTpFirR[rIdx];
      l1 += sl * p1[k];
      l2 += sl * p2[k];
      l3 += sl * p3[k];
      r1 += sr * p1[k];
      r2 += sr * p2[k];
      r3 += sr * p3[k];
      rIdx = rIdx === 0 ? MASTER_TP_TAPS - 1 : rIdx - 1;
    }
    const maxInter = Math.max(
      Math.abs(l1), Math.abs(l2), Math.abs(l3),
      Math.abs(r1), Math.abs(r2), Math.abs(r3)
    );
    if (maxInter > tp) tp = maxInter;
    if (tp > this.outTpPeak) this.outTpPeak = tp;
    this.outTpFirPos = pos + 1 === MASTER_TP_TAPS ? 0 : pos + 1;
  }

  processBlock(
    inL: Float32Array,
    inR: Float32Array,
    outL: Float32Array,
    outR: Float32Array,
    numSamples: number
  ): void {
    const s = this.settings;
    if (isMultibandMonsterNeutral(s)) {
      for (let i = 0; i < numSamples; i++) {
        const yL = inL[i];
        const yR = inR[i];
        outL[i] = yL;
        outR[i] = yR;
        const pk = Math.max(Math.abs(yL), Math.abs(yR));
        if (pk > this.masterStage.inPeak) this.masterStage.inPeak = pk;
        if (pk > this.masterStage.outPeak) this.masterStage.outPeak = pk;
        this.measureFinalTruePeak(yL, yR);
      }
      return;
    }

    const bandCount = s.bandCount;
    const splits = bandCount - 1;
    const bandLa = Math.round((s.bandLookaheadMs * this.sr) / 1000);
    const masterLa = Math.round((s.masterLookaheadMs * this.sr) / 1000);
    const osSpec = this.osSpec;

    let anySolo = false;
    for (let b = 0; b < bandCount; b++) {
      if (s.bands[b].solo) {
        anySolo = true;
        break;
      }
    }

    let anyBandSat = false;
    for (let b = 0; b < bandCount; b++) {
      const bs = s.bands[b];
      const audible = !bs.mute && bs.mode !== 'mute' && (!anySolo || bs.solo);
      this.bandAudible[b] = audible ? 1 : 0;
      if (audible && !bs.bypass && s.oversample && bs.saturationMode !== 'off') {
        anyBandSat = true;
      }
    }

    const bandOsLat = anyBandSat ? osSpec.latencySamples1x : 0;
    const bandTotalLat = bandLa + bandOsLat;
    const masterOsLat =
      s.oversample && !s.master.bypass && !s.master.mute && s.master.saturationMode !== 'off'
        ? osSpec.latencySamples1x
        : 0;
    const tpLat = s.truePeakProtection ? this.tpProtector.getLatencySamples() : 0;
    const totalLat = bandTotalLat + masterOsLat + masterLa + tpLat;

    const targetLmh = s.lmhMix / 100;
    const targetGlobal = s.globalMix / 100;
    const targetFreqs = s.crossoversHz;

    for (let i = 0; i < numSamples; i++) {
      // Lissage doux des fréquences de coupure par sous-bloc de 16 échantillons
      if ((this.xoverSubCount++ & 15) === 0) {
        let changed = false;
        for (let k = 0; k < splits; k++) {
          if (Math.abs(targetFreqs[k] - this.curFreqs[k]) > 0.05) {
            this.curFreqs[k] += (targetFreqs[k] - this.curFreqs[k]) * 0.15;
            changed = true;
          }
        }
        if (changed) {
          this.xoverL.update(bandCount, this.curFreqs, this.sr);
          this.xoverR.update(bandCount, this.curFreqs, this.sr);
        }
      }

      const xL = inL[i];
      const xR = inR[i];

      // 1. Crossover N-bandes équilibré LR4 + AP2 (avec fondu enchaîné 10 ms si changement de bandCount)
      this.xoverL.tick(xL);
      this.xoverR.tick(xR);

      let fadeNew = 1;
      let fadeOld = 0;
      if (this.bandSwitchFadeRem > 0) {
        this.prevXoverL.tick(xL);
        this.prevXoverR.tick(xR);
        fadeNew = 1 - this.bandSwitchFadeRem / this.bandSwitchFadeLen;
        fadeOld = 1 - fadeNew;
        this.bandSwitchFadeRem--;
      }

      let dryPhaseL = 0;
      let dryPhaseR = 0;
      for (let b = 0; b < bandCount; b++) {
        dryPhaseL += this.xoverL.out[b] * fadeNew;
        dryPhaseR += this.xoverR.out[b] * fadeNew;
      }
      if (fadeOld > 0) {
        const prevCount = this.prevXoverL.bandCount;
        for (let b = 0; b < prevCount; b++) {
          dryPhaseL += this.prevXoverL.out[b] * fadeOld;
          dryPhaseR += this.prevXoverR.out[b] * fadeOld;
        }
      }

      this.dryLmhDelay.pushAndRead(dryPhaseL, dryPhaseR, bandTotalLat);
      this.dryGlobalDelay.pushAndRead(dryPhaseL, dryPhaseR, totalLat);

      // 2. Traitement indépendant des N bandes (bandes muettes court-circuitées)
      let sumL = 0;
      let sumR = 0;
      for (let b = 0; b < bandCount; b++) {
        if (this.bandAudible[b] === 0) continue;
        const st = this.bandStages[b];
        const bInL = fadeOld > 0
          ? this.xoverL.out[b] * fadeNew + (b < this.prevXoverL.bandCount ? this.prevXoverL.out[b] * fadeOld : 0)
          : this.xoverL.out[b];
        const bInR = fadeOld > 0
          ? this.xoverR.out[b] * fadeNew + (b < this.prevXoverR.bandCount ? this.prevXoverR.out[b] * fadeOld : 0)
          : this.xoverR.out[b];
        st.tickBand(bInL, bInR, bandLa, s.oversample, bandOsLat, osSpec);
        sumL += st.outL;
        sumR += st.outR;
      }

      // 3. LMH Mix (AVANT MASTER, aligné phase + latence)
      this.curLmhMix += (targetLmh - this.curLmhMix) * this.mixSmoothAlpha;
      const lmhWet = this.curLmhMix;
      const lmhDry = 1 - lmhWet;
      const recombL = this.dryLmhDelay.outL * lmhDry + sumL * lmhWet;
      const recombR = this.dryLmhDelay.outR * lmhDry + sumR * lmhWet;

      // 4. Étage MASTER indépendant
      let mL = recombL;
      let mR = recombR;
      if (!s.master.mute && s.master.mode !== 'mute') {
        this.masterStage.tickMaster(recombL, recombR, masterLa, s.oversample, osSpec);
        mL = this.masterStage.outL;
        mR = this.masterStage.outR;
      } else {
        mL = 0;
        mR = 0;
      }

      // 5. Protecteur final True Peak 4x après Post-Gain MASTER
      if (s.truePeakProtection) {
        this.tpProtector.tick(mL, mR, s.masterCeilingDb, s.truePeakSafetyMarginDb);
        mL = this.tpProtector.outL;
        mR = this.tpProtector.outR;
      }

      // 6. Global Mix (aligné phase + latence pour Wet/Dry externe Z-Mastering)
      this.curGlobalMix += (targetGlobal - this.curGlobalMix) * this.mixSmoothAlpha;
      const gWet = this.curGlobalMix;
      const gDry = 1 - gWet;
      const finalL = this.dryGlobalDelay.outL * gDry + mL * gWet;
      const finalR = this.dryGlobalDelay.outR * gDry + mR * gWet;
      outL[i] = finalL;
      outR[i] = finalR;
      this.measureFinalTruePeak(finalL, finalR);
    }
  }

  consumeTelemetry(): MultibandTelemetry {
    const bandCount = this.settings.bandCount;
    const bands: MultibandStageTelemetry[] = [];
    for (let b = 0; b < bandCount; b++) {
      const st = this.bandStages[b];
      bands.push({
        inDb: linToDb(st.inPeak),
        outDb: linToDb(st.outPeak),
        grDb: st.lastGrDb,
      });
      st.inPeak = 0;
      st.outPeak = 0;
    }
    const tel: MultibandTelemetry = {
      bandCount,
      bands,
      master: {
        inDb: linToDb(this.masterStage.inPeak),
        outDb: linToDb(this.masterStage.outPeak),
        grDb: this.masterStage.lastGrDb,
      },
      masterOutTruePeakDb: this.outTpPeak > 1e-12 ? linToDb(this.outTpPeak) : -120,
      masterTpGrDb: this.settings.truePeakProtection ? this.tpProtector.lastGrDb : 0,
      latencySamples: this.getLatencySamples(),
    };
    this.masterStage.inPeak = 0;
    this.masterStage.outPeak = 0;
    this.outTpPeak = 0;
    return tel;
  }
}
