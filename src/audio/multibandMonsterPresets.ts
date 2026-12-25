/**
 * Z-Multiband Monster — Architecture et bibliothèque de presets versionnée (LOT 3 / Étape 1).
 *
 * Conçue pour être partagée à l'identique entre :
 * - l'effet autonome Z-Multiband Monster,
 * - le module Z-Multiband Monster intégré à Z-Mastering.
 *
 * Contient :
 * - Format versionné (`MULTIBAND_PRESET_SCHEMA_VERSION = 1`) + fonction de migration ascendante.
 * - 45 presets d'usine protégés contre la suppression/modification accidentelle :
 *     1 Neutre + 7 Mastering + 25 Styles musicaux + 12 Besoins techniques.
 * - Gestionnaire CRUD complet (`MultibandPresetStore`) pour créer, sauvegarder, renommer,
 *   dupliquer, supprimer (presets personnels uniquement) et exporter/importer en JSON.
 */

import {
  createNeutralStageSettings,
  CURVE_MAX_DB,
  CURVE_MIN_DB,
  MASTER_TP_DEFAULT_MARGIN_DB,
  MULTIBAND_MONSTER_SCHEMA_VERSION,
  NEUTRAL_MULTIBAND_MONSTER_SETTINGS,
  sanitizeMultibandMonsterSettings,
  sanitizeStageSettings,
  type MultibandCurvePoint,
  type MultibandMonsterSettings,
  type MultibandStageSettings,
} from './multibandMonsterCore';

export const MULTIBAND_PRESET_SCHEMA_VERSION = 2 as const;
export const MULTIBAND_USER_PRESETS_STORAGE_KEY = 'audiotoolz.zmultiband.userPresets.v1';

export type MultibandPresetCategory = 'neutral' | 'mastering' | 'styles' | 'technical' | 'user';

export interface MultibandMonsterPreset {
  schemaVersion: typeof MULTIBAND_PRESET_SCHEMA_VERSION;
  id: string;
  nameFr: string;
  nameEn: string;
  category: MultibandPresetCategory;
  descriptionFr: string;
  descriptionEn: string;
  factory: boolean;
  tags: string[];
  settings: MultibandMonsterSettings;
  createdAt?: string;
  updatedAt?: string;
}

// ============================================================================
// CONSTRUCTEURS DE COURBES MUSICALES CALIBRÉES
// ============================================================================

/** Courbe de compression descendante calibrée (seuil, ratio, tension de coude). */
function compCurve(threshDb: number, ratio: number, kneeTension = 0.25): MultibandCurvePoint[] {
  const r = Math.max(1, ratio);
  const outAtMax = threshDb + (CURVE_MAX_DB - threshDb) / r;
  return [
    { x: CURVE_MIN_DB, y: CURVE_MIN_DB, tension: 0 },
    { x: threshDb, y: threshDb, tension: kneeTension },
    { x: CURVE_MAX_DB, y: Math.min(CURVE_MAX_DB, outAtMax), tension: 0 },
  ];
}

/** Courbe combinant compression ascendante douce (sous upThresh) et descendante (au-dessus downThresh). */
function ottCurve(
  upThreshDb: number,
  upBoostDb: number,
  downThreshDb: number,
  downRatio: number,
  tension = 0.2
): MultibandCurvePoint[] {
  const outAtMax = downThreshDb + (CURVE_MAX_DB - downThreshDb) / Math.max(1, downRatio);
  return [
    { x: CURVE_MIN_DB, y: Math.min(upThreshDb, CURVE_MIN_DB + upBoostDb), tension: 0 },
    { x: upThreshDb - 14, y: Math.min(upThreshDb, upThreshDb - 14 + upBoostDb), tension: -0.15 },
    { x: upThreshDb, y: upThreshDb, tension: 0 },
    { x: downThreshDb, y: downThreshDb, tension },
    { x: CURVE_MAX_DB, y: Math.min(CURVE_MAX_DB, outAtMax), tension: 0 },
  ];
}

/** Courbe limiteur de mastering propre (ratio infini au plafond, coude doux optionnel). */
function limitCurve(ceilingDb: number, softStartDb?: number, tension = 0.25): MultibandCurvePoint[] {
  if (softStartDb !== undefined && softStartDb < ceilingDb - 1) {
    return [
      { x: CURVE_MIN_DB, y: CURVE_MIN_DB, tension: 0 },
      { x: softStartDb, y: softStartDb, tension },
      { x: ceilingDb, y: ceilingDb, tension: 0 },
      { x: CURVE_MAX_DB, y: ceilingDb, tension: 0 },
    ];
  }
  return [
    { x: CURVE_MIN_DB, y: CURVE_MIN_DB, tension: 0 },
    { x: ceilingDb, y: ceilingDb, tension: 0 },
    { x: CURVE_MAX_DB, y: ceilingDb, tension: 0 },
  ];
}

function stage(partial: Partial<MultibandStageSettings>): MultibandStageSettings {
  return sanitizeStageSettings({ ...createNeutralStageSettings(), ...partial });
}

interface PresetBlueprint {
  id: string;
  nameFr: string;
  nameEn: string;
  category: Exclude<MultibandPresetCategory, 'user'>;
  descriptionFr: string;
  descriptionEn: string;
  tags: string[];
  lowMidFreqHz: number;
  midHighFreqHz: number;
  bandLookaheadMs?: number;
  masterLookaheadMs?: number;
  lmhMix?: number;
  truePeakProtection?: boolean;
  masterCeilingDb?: number;
  low: Partial<MultibandStageSettings>;
  mid: Partial<MultibandStageSettings>;
  high: Partial<MultibandStageSettings>;
  master: Partial<MultibandStageSettings>;
}

function buildFactoryPreset(b: PresetBlueprint): MultibandMonsterPreset {
  return {
    schemaVersion: MULTIBAND_PRESET_SCHEMA_VERSION,
    id: b.id,
    nameFr: b.nameFr,
    nameEn: b.nameEn,
    category: b.category,
    descriptionFr: b.descriptionFr,
    descriptionEn: b.descriptionEn,
    factory: true,
    tags: b.tags,
    settings: sanitizeMultibandMonsterSettings({
      schemaVersion: MULTIBAND_MONSTER_SCHEMA_VERSION,
      bandCount: 3,
      crossoversHz: [b.lowMidFreqHz, b.midHighFreqHz],
      bands: [stage(b.low), stage(b.mid), stage(b.high)],
      bandLookaheadMs: b.bandLookaheadMs ?? 2,
      masterLookaheadMs: b.masterLookaheadMs ?? 2,
      lmhMix: b.lmhMix ?? 100,
      globalMix: 100,
      quality: 'standard',
      oversample: true,
      truePeakProtection: b.truePeakProtection ?? true,
      masterCeilingDb: b.masterCeilingDb ?? -0.5,
      truePeakSafetyMarginDb: MASTER_TP_DEFAULT_MARGIN_DB,
      master: stage(b.master),
    }),
  };
}

// ============================================================================
// BIBLIOTHÈQUE D'USINE CALIBRÉE (45 PRESETS PROTÉGÉS)
// ============================================================================

export const FACTORY_MULTIBAND_PRESETS: readonly MultibandMonsterPreset[] = Object.freeze([
  // --- NEUTRE ---
  {
    schemaVersion: MULTIBAND_PRESET_SCHEMA_VERSION,
    id: 'zmm-neutral',
    nameFr: 'État neutre',
    nameEn: 'Neutral State',
    category: 'neutral',
    descriptionFr: 'Courbes 1:1, gains à 0 dB, aucune saturation ni coloration.',
    descriptionEn: '1:1 curves, 0 dB gains, no saturation or coloration.',
    factory: true,
    tags: ['neutral', 'init', 'clean'],
    settings: sanitizeMultibandMonsterSettings(NEUTRAL_MULTIBAND_MONSTER_SETTINGS),
  },

  // --- 7 PRESETS DE MASTERING ---
  buildFactoryPreset({
    id: 'zmm-master-transparent',
    nameFr: 'Transparent Master',
    nameEn: 'Transparent Master',
    category: 'mastering',
    descriptionFr: 'Contrôle multibande très léger préservant la dynamique naturelle et l’image stéréo.',
    descriptionEn: 'Very gentle multiband control preserving natural dynamics and stereo image.',
    tags: ['mastering', 'transparent', 'clean'],
    lowMidFreqHz: 140,
    midHighFreqHz: 3200,
    masterCeilingDb: -0.5,
    low: { detector: 'rms', attackMs: 18, sustainMs: 8, release1Ms: 140, release2Ms: 420, curve: compCurve(-16, 1.8, 0.3), stereoSeparation: -15 },
    mid: { detector: 'rms', attackMs: 14, release1Ms: 120, release2Ms: 360, curve: compCurve(-18, 1.6, 0.3) },
    high: { detector: 'peak', attackMs: 8, release1Ms: 90, release2Ms: 260, curve: compCurve(-20, 1.8, 0.25) },
    master: { attackMs: 2, release1Ms: 90, release2Ms: 300, preGainDb: 1.0, curve: limitCurve(-0.8, -4.0, 0.3) },
  }),
  buildFactoryPreset({
    id: 'zmm-master-warm',
    nameFr: 'Warm Master',
    nameEn: 'Warm Master',
    category: 'mastering',
    descriptionFr: 'Chaleur analogique douce sur le bas et le médium, aigus soyeux sans dureté.',
    descriptionEn: 'Gentle analog warmth in lows and mids, silky highs without harshness.',
    tags: ['mastering', 'warm', 'analog'],
    lowMidFreqHz: 170,
    midHighFreqHz: 3800,
    masterCeilingDb: -0.5,
    low: { detector: 'rms', attackMs: 20, sustainMs: 12, release1Ms: 160, release2Ms: 500, postGainDb: 0.8, saturationMode: 'soft', saturationThresholdDb: -2.5, curve: compCurve(-15, 2.2, 0.35), stereoSeparation: -20 },
    mid: { detector: 'rms', attackMs: 15, release1Ms: 130, release2Ms: 400, postGainDb: 0.4, saturationMode: 'soft', saturationThresholdDb: -3.0, curve: compCurve(-17, 2.0, 0.35) },
    high: { detector: 'peak', attackMs: 6, release1Ms: 85, postGainDb: -0.4, curve: compCurve(-19, 2.4, 0.3), stereoSeparation: 8 },
    master: { attackMs: 2, release1Ms: 100, release2Ms: 340, preGainDb: 1.5, saturationMode: 'soft', saturationThresholdDb: -1.5, curve: limitCurve(-0.8, -4.5, 0.3) },
  }),
  buildFactoryPreset({
    id: 'zmm-master-punchy',
    nameFr: 'Punchy Master',
    nameEn: 'Punchy Master',
    category: 'mastering',
    descriptionFr: 'Attaques lentes sur les bandes pour laisser passer l’impact tout en densifiant le corps.',
    descriptionEn: 'Slower band attacks letting transient punch through while tightening the body.',
    tags: ['mastering', 'punch', 'impact'],
    lowMidFreqHz: 150,
    midHighFreqHz: 3000,
    masterCeilingDb: -0.3,
    low: { attackMs: 24, sustainMs: 10, release1Ms: 110, release2Ms: 320, postGainDb: 1.0, curve: compCurve(-14, 2.6, 0.25), stereoSeparation: -30 },
    mid: { attackMs: 20, release1Ms: 95, release2Ms: 280, postGainDb: 0.6, curve: compCurve(-16, 2.4, 0.25) },
    high: { attackMs: 12, release1Ms: 75, postGainDb: 0.5, curve: compCurve(-18, 2.2, 0.25), stereoSeparation: 14 },
    master: { attackMs: 1.5, release1Ms: 70, release2Ms: 240, preGainDb: 2.2, curve: limitCurve(-0.5, -3.5, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-master-loud',
    nameFr: 'Loud Master',
    nameEn: 'Loud Master',
    category: 'mastering',
    descriptionFr: 'Maximisation haute densité avec contrôle strict des graves et protection True Peak.',
    descriptionEn: 'High-density maximization with tight low-end control and True Peak protection.',
    tags: ['mastering', 'loud', 'maximizer'],
    lowMidFreqHz: 130,
    midHighFreqHz: 2800,
    masterCeilingDb: -0.3,
    low: { attackMs: 10, sustainMs: 10, release1Ms: 95, release2Ms: 280, preGainDb: 1.5, postGainDb: 1.0, saturationMode: 'soft', saturationThresholdDb: -2.0, curve: compCurve(-15, 3.8, 0.2), stereoSeparation: -45 },
    mid: { attackMs: 8, release1Ms: 85, release2Ms: 260, preGainDb: 1.2, postGainDb: 1.0, curve: ottCurve(-36, 3.0, -16, 3.2, 0.2) },
    high: { attackMs: 5, release1Ms: 70, preGainDb: 1.0, postGainDb: 0.8, curve: compCurve(-17, 3.4, 0.2), stereoSeparation: 16 },
    master: { attackMs: 0.8, release1Ms: 60, release2Ms: 220, preGainDb: 3.5, saturationMode: 'soft', saturationThresholdDb: -1.0, curve: limitCurve(-0.4, -3.0, 0.15) },
  }),
  buildFactoryPreset({
    id: 'zmm-master-smooth',
    nameFr: 'Smooth Master',
    nameEn: 'Smooth Master',
    category: 'mastering',
    descriptionFr: 'Détection RMS et relâchements longs pour un lissage musical homogène sans pompage.',
    descriptionEn: 'RMS detection and long dual releases for cohesive musical smoothing without pumping.',
    tags: ['mastering', 'smooth', 'glue'],
    lowMidFreqHz: 160,
    midHighFreqHz: 3500,
    masterCeilingDb: -0.6,
    low: { detector: 'rms', rmsWindowMs: 18, attackMs: 22, sustainMs: 14, release1Ms: 180, release2Ms: 600, curve: compCurve(-17, 2.0, 0.4), stereoSeparation: -15 },
    mid: { detector: 'rms', rmsWindowMs: 16, attackMs: 18, release1Ms: 160, release2Ms: 520, curve: compCurve(-19, 1.9, 0.4) },
    high: { detector: 'rms', rmsWindowMs: 12, attackMs: 10, release1Ms: 120, release2Ms: 380, curve: compCurve(-21, 2.2, 0.35), stereoSeparation: 10 },
    master: { detector: 'peak', attackMs: 2.5, release1Ms: 110, release2Ms: 420, preGainDb: 1.4, curve: limitCurve(-0.8, -4.5, 0.35) },
  }),
  buildFactoryPreset({
    id: 'zmm-master-dynamic',
    nameFr: 'Dynamic Master',
    nameEn: 'Dynamic Master',
    category: 'mastering',
    descriptionFr: 'Mixage parallèle multibande à 65 % préservant intégralement la micro-dynamique.',
    descriptionEn: '65% parallel multiband blend preserving full micro-dynamics.',
    tags: ['mastering', 'dynamic', 'parallel'],
    lowMidFreqHz: 145,
    midHighFreqHz: 3400,
    lmhMix: 65,
    masterCeilingDb: -1.0,
    low: { attackMs: 25, release1Ms: 130, release2Ms: 400, postGainDb: 0.6, curve: compCurve(-15, 2.5, 0.3), stereoSeparation: -15 },
    mid: { attackMs: 22, release1Ms: 115, release2Ms: 360, postGainDb: 0.5, curve: compCurve(-17, 2.2, 0.3) },
    high: { attackMs: 14, release1Ms: 95, postGainDb: 0.4, curve: compCurve(-19, 2.0, 0.25), stereoSeparation: 8 },
    master: { attackMs: 3, release1Ms: 110, release2Ms: 350, preGainDb: 0.8, curve: limitCurve(-1.0, -3.5, 0.3) },
  }),
  buildFactoryPreset({
    id: 'zmm-master-streaming',
    nameFr: 'Streaming Master',
    nameEn: 'Streaming Master',
    category: 'mastering',
    descriptionFr: 'Plafond -1,0 dBTP conforme Spotify / Apple Music / YouTube, équilibre spectral propre.',
    descriptionEn: '-1.0 dBTP ceiling ready for Spotify / Apple Music / YouTube with balanced spectrum.',
    tags: ['mastering', 'streaming', 'lufs', 'truepeak'],
    lowMidFreqHz: 140,
    midHighFreqHz: 3200,
    masterCeilingDb: -1.0,
    low: { detector: 'rms', attackMs: 16, sustainMs: 10, release1Ms: 130, release2Ms: 380, postGainDb: 0.5, curve: compCurve(-15, 2.4, 0.3), stereoSeparation: -25 },
    mid: { detector: 'rms', attackMs: 14, release1Ms: 115, release2Ms: 340, postGainDb: 0.5, curve: compCurve(-17, 2.1, 0.3) },
    high: { detector: 'peak', attackMs: 7, release1Ms: 85, postGainDb: 0.3, curve: compCurve(-18, 2.5, 0.25), stereoSeparation: 10 },
    master: { attackMs: 1.5, release1Ms: 85, release2Ms: 280, preGainDb: 1.8, curve: limitCurve(-1.1, -4.0, 0.25) },
  }),

  // --- 25 PRESETS PAR STYLES MUSICAUX ---
  buildFactoryPreset({
    id: 'zmm-style-pop',
    nameFr: 'Pop',
    nameEn: 'Pop',
    category: 'styles',
    descriptionFr: 'Médiums vocaux présents, graves fermes et aigus brillants et polis.',
    descriptionEn: 'Present vocal mids, tight lows, and polished bright highs.',
    tags: ['style', 'pop', 'radio'],
    lowMidFreqHz: 140,
    midHighFreqHz: 3400,
    masterCeilingDb: -0.5,
    low: { attackMs: 14, sustainMs: 8, release1Ms: 110, release2Ms: 300, postGainDb: 0.8, curve: compCurve(-15, 2.8, 0.25), stereoSeparation: -30 },
    mid: { attackMs: 12, release1Ms: 100, release2Ms: 280, postGainDb: 1.0, curve: ottCurve(-38, 2.5, -16, 2.4, 0.25) },
    high: { attackMs: 6, release1Ms: 80, postGainDb: 0.9, curve: compCurve(-18, 2.6, 0.25), stereoSeparation: 18 },
    master: { attackMs: 1.5, release1Ms: 80, release2Ms: 260, preGainDb: 2.0, curve: limitCurve(-0.6, -3.5, 0.25) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-rock',
    nameFr: 'Rock',
    nameEn: 'Rock',
    category: 'styles',
    descriptionFr: 'Impact de batterie et morsure des guitares dans le haut-médium avec chaleur analogique.',
    descriptionEn: 'Drum punch and guitar bite in upper mids with analog warmth.',
    tags: ['style', 'rock', 'guitars'],
    lowMidFreqHz: 165,
    midHighFreqHz: 3200,
    masterCeilingDb: -0.5,
    low: { attackMs: 20, sustainMs: 10, release1Ms: 120, release2Ms: 350, postGainDb: 0.8, saturationMode: 'soft', saturationThresholdDb: -2.0, curve: compCurve(-15, 2.6, 0.25), stereoSeparation: -25 },
    mid: { attackMs: 16, release1Ms: 105, release2Ms: 320, postGainDb: 1.0, saturationMode: 'soft', saturationThresholdDb: -2.5, curve: compCurve(-16, 2.5, 0.25) },
    high: { attackMs: 8, release1Ms: 90, postGainDb: 0.4, curve: compCurve(-18, 2.8, 0.25), stereoSeparation: 12 },
    master: { attackMs: 2.0, release1Ms: 85, release2Ms: 290, preGainDb: 2.0, saturationMode: 'soft', saturationThresholdDb: -1.5, curve: limitCurve(-0.6, -4.0, 0.25) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-metal',
    nameFr: 'Metal',
    nameEn: 'Metal',
    category: 'styles',
    descriptionFr: 'Contrôle rapide des palm-mutes graves, clarté des guitares saturées et cymbales maîtrisées.',
    descriptionEn: 'Fast low-end palm-mute control, clear distorted guitars, and tamed cymbals.',
    tags: ['style', 'metal', 'heavy'],
    lowMidFreqHz: 180,
    midHighFreqHz: 3600,
    masterCeilingDb: -0.3,
    low: { attackMs: 10, sustainMs: 6, release1Ms: 85, release2Ms: 240, postGainDb: 0.7, curve: compCurve(-14, 3.6, 0.2), stereoSeparation: -35 },
    mid: { attackMs: 12, release1Ms: 90, release2Ms: 260, postGainDb: 1.1, saturationMode: 'soft', saturationThresholdDb: -2.0, curve: compCurve(-15, 3.0, 0.2) },
    high: { attackMs: 4, release1Ms: 70, postGainDb: 0.2, curve: compCurve(-17, 3.8, 0.2), stereoSeparation: 14 },
    master: { attackMs: 1.0, release1Ms: 65, release2Ms: 220, preGainDb: 2.8, curve: limitCurve(-0.4, -3.0, 0.15) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-rap',
    nameFr: 'Rap',
    nameEn: 'Rap',
    category: 'styles',
    descriptionFr: 'Assise basse solide et centrée, voix frontale intelligible et hi-hats précis.',
    descriptionEn: 'Solid centered bass foundation, upfront intelligible vocals, and crisp hi-hats.',
    tags: ['style', 'rap', 'hiphop'],
    lowMidFreqHz: 130,
    midHighFreqHz: 3200,
    masterCeilingDb: -0.4,
    low: { attackMs: 14, sustainMs: 10, release1Ms: 115, release2Ms: 320, postGainDb: 1.4, saturationMode: 'soft', saturationThresholdDb: -2.0, curve: compCurve(-14, 3.2, 0.2), stereoSeparation: -50 },
    mid: { attackMs: 12, release1Ms: 95, release2Ms: 280, postGainDb: 1.0, curve: compCurve(-16, 2.5, 0.25) },
    high: { attackMs: 5, release1Ms: 75, postGainDb: 0.7, curve: compCurve(-18, 2.8, 0.2), stereoSeparation: 16 },
    master: { attackMs: 1.2, release1Ms: 75, release2Ms: 240, preGainDb: 2.4, curve: limitCurve(-0.5, -3.2, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-drill',
    nameFr: 'Drill',
    nameEn: 'Drill',
    category: 'styles',
    descriptionFr: 'Slides 808 ultra-tenus en mono, snares secs et aigus ciselés.',
    descriptionEn: 'Ultra-tight mono 808 slides, snappy snares, and razor-sharp highs.',
    tags: ['style', 'drill', '808'],
    lowMidFreqHz: 120,
    midHighFreqHz: 3400,
    masterCeilingDb: -0.3,
    low: { attackMs: 8, sustainMs: 12, release1Ms: 100, release2Ms: 300, postGainDb: 1.6, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: compCurve(-14, 4.0, 0.15), stereoSeparation: -70 },
    mid: { attackMs: 15, release1Ms: 85, release2Ms: 240, postGainDb: 0.8, curve: compCurve(-16, 2.8, 0.2) },
    high: { attackMs: 4, release1Ms: 65, postGainDb: 1.0, curve: compCurve(-17, 3.0, 0.2), stereoSeparation: 20 },
    master: { attackMs: 1.0, release1Ms: 65, release2Ms: 210, preGainDb: 2.8, saturationMode: 'soft', saturationThresholdDb: -1.2, curve: limitCurve(-0.4, -2.8, 0.15) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-trap',
    nameFr: 'Trap',
    nameEn: 'Trap',
    category: 'styles',
    descriptionFr: 'Sub-808 profond et saturé avec finesse, espace vocal dégagé et brillance moderne.',
    descriptionEn: 'Deep gently saturated 808 sub, open vocal pocket, and modern sparkle.',
    tags: ['style', 'trap', '808'],
    lowMidFreqHz: 125,
    midHighFreqHz: 3500,
    masterCeilingDb: -0.3,
    low: { attackMs: 10, sustainMs: 14, release1Ms: 110, release2Ms: 320, postGainDb: 1.8, saturationMode: 'soft', saturationThresholdDb: -2.0, curve: compCurve(-14, 3.6, 0.2), stereoSeparation: -65 },
    mid: { attackMs: 14, release1Ms: 95, release2Ms: 280, postGainDb: 0.6, curve: compCurve(-17, 2.4, 0.25) },
    high: { attackMs: 5, release1Ms: 70, postGainDb: 1.1, curve: compCurve(-18, 2.8, 0.2), stereoSeparation: 22 },
    master: { attackMs: 1.0, release1Ms: 70, release2Ms: 220, preGainDb: 2.6, curve: limitCurve(-0.4, -3.0, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-rnb',
    nameFr: 'R&B',
    nameEn: 'R&B',
    category: 'styles',
    descriptionFr: 'Bas rond et velouté, voix soyeuse et air doux sans agressivité.',
    descriptionEn: 'Round velvety lows, silky vocals, and gentle air without harshness.',
    tags: ['style', 'rnb', 'smooth'],
    lowMidFreqHz: 145,
    midHighFreqHz: 3600,
    masterCeilingDb: -0.6,
    low: { detector: 'rms', attackMs: 18, sustainMs: 12, release1Ms: 150, release2Ms: 450, postGainDb: 1.2, saturationMode: 'soft', saturationThresholdDb: -2.8, curve: compCurve(-15, 2.5, 0.35), stereoSeparation: -35 },
    mid: { detector: 'rms', attackMs: 14, release1Ms: 130, release2Ms: 380, postGainDb: 0.8, curve: ottCurve(-40, 2.2, -17, 2.1, 0.3) },
    high: { detector: 'peak', attackMs: 7, release1Ms: 95, postGainDb: 0.5, curve: compCurve(-19, 2.4, 0.3), stereoSeparation: 16 },
    master: { attackMs: 2.0, release1Ms: 100, release2Ms: 340, preGainDb: 1.6, curve: limitCurve(-0.8, -4.0, 0.3) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-reggae',
    nameFr: 'Reggae',
    nameEn: 'Reggae',
    category: 'styles',
    descriptionFr: 'Basse ronde et généreuse, skank organique et aigus chaleureux.',
    descriptionEn: 'Warm generous bass, organic skank mids, and smooth highs.',
    tags: ['style', 'reggae', 'dub'],
    lowMidFreqHz: 160,
    midHighFreqHz: 3200,
    masterCeilingDb: -0.8,
    low: { detector: 'rms', attackMs: 22, sustainMs: 16, release1Ms: 170, release2Ms: 520, postGainDb: 1.8, saturationMode: 'soft', saturationThresholdDb: -2.5, curve: compCurve(-14, 2.6, 0.35), stereoSeparation: -45 },
    mid: { detector: 'rms', attackMs: 18, release1Ms: 130, release2Ms: 380, postGainDb: 0.3, curve: compCurve(-17, 2.0, 0.3) },
    high: { detector: 'peak', attackMs: 9, release1Ms: 100, postGainDb: -0.3, curve: compCurve(-19, 2.3, 0.3), stereoSeparation: 10 },
    master: { attackMs: 2.5, release1Ms: 110, release2Ms: 360, preGainDb: 1.4, curve: limitCurve(-0.9, -4.2, 0.3) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-dancehall',
    nameFr: 'Dancehall',
    nameEn: 'Dancehall',
    category: 'styles',
    descriptionFr: 'Kick/basse percutants et fermes, voix rythmique mise en avant et éclat club.',
    descriptionEn: 'Punchy firm kick/bass, upfront rhythmic vocals, and club sparkle.',
    tags: ['style', 'dancehall', 'club'],
    lowMidFreqHz: 135,
    midHighFreqHz: 3100,
    masterCeilingDb: -0.4,
    low: { attackMs: 14, sustainMs: 10, release1Ms: 105, release2Ms: 300, postGainDb: 1.5, saturationMode: 'soft', saturationThresholdDb: -2.0, curve: compCurve(-14, 3.2, 0.25), stereoSeparation: -50 },
    mid: { attackMs: 12, release1Ms: 90, release2Ms: 260, postGainDb: 1.1, curve: compCurve(-16, 2.6, 0.25) },
    high: { attackMs: 5, release1Ms: 75, postGainDb: 0.8, curve: compCurve(-18, 2.8, 0.2), stereoSeparation: 18 },
    master: { attackMs: 1.2, release1Ms: 75, release2Ms: 240, preGainDb: 2.4, curve: limitCurve(-0.5, -3.2, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-jazz',
    nameFr: 'Jazz',
    nameEn: 'Jazz',
    category: 'styles',
    descriptionFr: 'Préservation maximale de la dynamique, contrebasse naturelle et cymbales aériennes.',
    descriptionEn: 'Maximum dynamic preservation, natural upright bass, and airy cymbals.',
    tags: ['style', 'jazz', 'acoustic'],
    lowMidFreqHz: 170,
    midHighFreqHz: 4200,
    lmhMix: 55,
    masterCeilingDb: -1.0,
    low: { detector: 'rms', rmsWindowMs: 20, attackMs: 28, release1Ms: 200, release2Ms: 650, postGainDb: 0.4, curve: compCurve(-18, 1.5, 0.4), stereoSeparation: -10 },
    mid: { detector: 'rms', rmsWindowMs: 18, attackMs: 24, release1Ms: 180, release2Ms: 550, curve: compCurve(-20, 1.4, 0.4) },
    high: { detector: 'rms', rmsWindowMs: 14, attackMs: 14, release1Ms: 140, release2Ms: 420, postGainDb: 0.3, curve: compCurve(-22, 1.5, 0.35), stereoSeparation: 6 },
    master: { attackMs: 3.5, release1Ms: 140, release2Ms: 450, preGainDb: 0.6, curve: limitCurve(-1.2, -4.5, 0.35) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-soul',
    nameFr: 'Soul',
    nameEn: 'Soul',
    category: 'styles',
    descriptionFr: 'Grain vintage chaleureux, voix riche dans le médium et rondeur organique.',
    descriptionEn: 'Warm vintage grain, rich vocal midrange, and organic roundness.',
    tags: ['style', 'soul', 'vintage'],
    lowMidFreqHz: 165,
    midHighFreqHz: 3600,
    masterCeilingDb: -0.7,
    low: { detector: 'rms', attackMs: 22, sustainMs: 12, release1Ms: 160, release2Ms: 480, postGainDb: 0.9, saturationMode: 'soft', saturationThresholdDb: -2.8, curve: compCurve(-16, 2.2, 0.35), stereoSeparation: -20 },
    mid: { detector: 'rms', attackMs: 16, release1Ms: 135, release2Ms: 400, postGainDb: 0.8, saturationMode: 'soft', saturationThresholdDb: -3.0, curve: compCurve(-17, 2.0, 0.35) },
    high: { detector: 'peak', attackMs: 9, release1Ms: 105, postGainDb: 0.2, curve: compCurve(-19, 2.1, 0.3), stereoSeparation: 10 },
    master: { attackMs: 2.5, release1Ms: 115, release2Ms: 380, preGainDb: 1.3, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: limitCurve(-0.9, -4.5, 0.3) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-funk',
    nameFr: 'Funk',
    nameEn: 'Funk',
    category: 'styles',
    descriptionFr: 'Groove nerveux : basse slappée et caisse claire claquantes avec attaques libérées.',
    descriptionEn: 'Snappy groove: punchy slap bass and crisp snare with open attacks.',
    tags: ['style', 'funk', 'groove'],
    lowMidFreqHz: 155,
    midHighFreqHz: 3300,
    masterCeilingDb: -0.6,
    low: { attackMs: 24, sustainMs: 8, release1Ms: 95, release2Ms: 280, postGainDb: 1.0, curve: compCurve(-15, 2.8, 0.25), stereoSeparation: -25 },
    mid: { attackMs: 20, release1Ms: 85, release2Ms: 250, postGainDb: 0.9, curve: compCurve(-16, 2.5, 0.25) },
    high: { attackMs: 10, release1Ms: 75, postGainDb: 0.7, curve: compCurve(-18, 2.4, 0.25), stereoSeparation: 14 },
    master: { attackMs: 2.0, release1Ms: 80, release2Ms: 260, preGainDb: 1.8, curve: limitCurve(-0.7, -3.8, 0.25) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-house',
    nameFr: 'House',
    nameEn: 'House',
    category: 'styles',
    descriptionFr: 'Kick 4-on-the-floor rond et centré, groove fluide et ouverture stéréo dans les aigus.',
    descriptionEn: 'Round centered four-on-the-floor kick, fluid groove, and wide airy highs.',
    tags: ['style', 'house', 'club'],
    lowMidFreqHz: 135,
    midHighFreqHz: 3200,
    masterCeilingDb: -0.3,
    low: { attackMs: 14, sustainMs: 10, release1Ms: 100, release2Ms: 290, postGainDb: 1.3, saturationMode: 'soft', saturationThresholdDb: -2.2, curve: compCurve(-14, 3.0, 0.25), stereoSeparation: -55 },
    mid: { attackMs: 12, release1Ms: 95, release2Ms: 270, postGainDb: 0.7, curve: ottCurve(-38, 2.5, -16, 2.5, 0.25) },
    high: { attackMs: 6, release1Ms: 75, postGainDb: 0.9, curve: compCurve(-18, 2.6, 0.25), stereoSeparation: 24 },
    master: { attackMs: 1.2, release1Ms: 70, release2Ms: 230, preGainDb: 2.4, curve: limitCurve(-0.4, -3.2, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-techno',
    nameFr: 'Techno',
    nameEn: 'Techno',
    category: 'styles',
    descriptionFr: 'Sub-rumble tendu en mono, percussions industrielles incisives et densité soutenue.',
    descriptionEn: 'Tight mono sub-rumble, incisive industrial percussion, and sustained density.',
    tags: ['style', 'techno', 'club'],
    lowMidFreqHz: 130,
    midHighFreqHz: 2900,
    masterCeilingDb: -0.3,
    low: { attackMs: 10, sustainMs: 10, release1Ms: 90, release2Ms: 260, postGainDb: 1.5, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: compCurve(-14, 3.8, 0.2), stereoSeparation: -70 },
    mid: { attackMs: 10, release1Ms: 80, release2Ms: 230, postGainDb: 1.0, saturationMode: 'soft', saturationThresholdDb: -2.2, curve: ottCurve(-36, 3.0, -15, 3.0, 0.2) },
    high: { attackMs: 5, release1Ms: 65, postGainDb: 0.8, curve: compCurve(-17, 3.0, 0.2), stereoSeparation: 20 },
    master: { attackMs: 0.9, release1Ms: 60, release2Ms: 200, preGainDb: 2.9, saturationMode: 'soft', saturationThresholdDb: -1.2, curve: limitCurve(-0.4, -2.8, 0.15) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-trance',
    nameFr: 'Trance',
    nameEn: 'Trance',
    category: 'styles',
    descriptionFr: 'Basse roulante contrôlée, leads larges et nappes aériennes cristallines.',
    descriptionEn: 'Controlled rolling bass, wide leads, and crystalline airy pads.',
    tags: ['style', 'trance', 'electronic'],
    lowMidFreqHz: 140,
    midHighFreqHz: 3500,
    masterCeilingDb: -0.3,
    low: { attackMs: 12, sustainMs: 8, release1Ms: 95, release2Ms: 260, postGainDb: 1.2, curve: compCurve(-14, 3.2, 0.25), stereoSeparation: -60 },
    mid: { attackMs: 12, release1Ms: 90, release2Ms: 270, postGainDb: 0.8, curve: ottCurve(-38, 3.2, -16, 2.6, 0.25), stereoSeparation: 14 },
    high: { attackMs: 6, release1Ms: 75, postGainDb: 1.2, curve: compCurve(-18, 2.5, 0.25), stereoSeparation: 28 },
    master: { attackMs: 1.0, release1Ms: 70, release2Ms: 230, preGainDb: 2.5, curve: limitCurve(-0.4, -3.2, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-edm',
    nameFr: 'EDM',
    nameEn: 'EDM',
    category: 'styles',
    descriptionFr: 'Énergie festival OTT équilibrée : drops massifs, médiums denses et aigus brillants.',
    descriptionEn: 'Balanced festival OTT energy: massive drops, dense mids, and bright highs.',
    tags: ['style', 'edm', 'festival', 'ott'],
    lowMidFreqHz: 130,
    midHighFreqHz: 3000,
    masterCeilingDb: -0.3,
    low: { attackMs: 10, sustainMs: 8, release1Ms: 85, release2Ms: 240, postGainDb: 1.5, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: compCurve(-14, 3.8, 0.2), stereoSeparation: -60 },
    mid: { attackMs: 10, release1Ms: 80, release2Ms: 230, postGainDb: 1.1, curve: ottCurve(-34, 4.0, -15, 3.2, 0.2), stereoSeparation: 12 },
    high: { attackMs: 5, release1Ms: 65, postGainDb: 1.2, curve: ottCurve(-38, 3.0, -17, 3.0, 0.2), stereoSeparation: 26 },
    master: { attackMs: 0.8, release1Ms: 60, release2Ms: 200, preGainDb: 3.2, saturationMode: 'soft', saturationThresholdDb: -1.0, curve: limitCurve(-0.3, -2.8, 0.15) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-hardstyle',
    nameFr: 'Hardstyle',
    nameEn: 'Hardstyle',
    category: 'styles',
    descriptionFr: 'Kick distordu sculpté avec tenue sub mono, crunch haut-médium et leads tranchants.',
    descriptionEn: 'Sculpted distorted kick with tight mono sub, upper-mid crunch, and cutting leads.',
    tags: ['style', 'hardstyle', 'hard'],
    lowMidFreqHz: 145,
    midHighFreqHz: 3100,
    masterCeilingDb: -0.3,
    low: { attackMs: 8, sustainMs: 8, release1Ms: 80, release2Ms: 220, postGainDb: 1.4, saturationMode: 'soft', saturationThresholdDb: -1.5, curve: compCurve(-13, 4.2, 0.15), stereoSeparation: -75 },
    mid: { attackMs: 9, release1Ms: 75, release2Ms: 210, postGainDb: 1.3, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: ottCurve(-34, 3.8, -14, 3.5, 0.2) },
    high: { attackMs: 4, release1Ms: 60, postGainDb: 1.0, curve: compCurve(-16, 3.5, 0.2), stereoSeparation: 24 },
    master: { attackMs: 0.6, release1Ms: 55, release2Ms: 180, preGainDb: 3.4, saturationMode: 'hard', saturationThresholdDb: -1.2, curve: limitCurve(-0.3, -2.5, 0.15) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-hardcore',
    nameFr: 'Hardcore',
    nameEn: 'Hardcore',
    category: 'styles',
    descriptionFr: 'Impact extrême et tenue de crêtes rapide pour kicks saturés à haut tempo.',
    descriptionEn: 'Extreme impact and fast peak containment for high-tempo distorted kicks.',
    tags: ['style', 'hardcore', 'hard'],
    lowMidFreqHz: 150,
    midHighFreqHz: 3000,
    masterCeilingDb: -0.3,
    low: { attackMs: 6, sustainMs: 6, release1Ms: 65, release2Ms: 180, postGainDb: 1.5, saturationMode: 'hard', saturationThresholdDb: -1.8, curve: compCurve(-13, 4.8, 0.15), stereoSeparation: -80 },
    mid: { attackMs: 8, release1Ms: 65, release2Ms: 190, postGainDb: 1.3, saturationMode: 'soft', saturationThresholdDb: -1.6, curve: ottCurve(-34, 3.5, -14, 3.8, 0.15) },
    high: { attackMs: 4, release1Ms: 55, postGainDb: 0.9, curve: compCurve(-16, 4.0, 0.15), stereoSeparation: 18 },
    master: { attackMs: 0.5, release1Ms: 50, release2Ms: 160, preGainDb: 3.6, saturationMode: 'hard', saturationThresholdDb: -1.0, curve: limitCurve(-0.3, -2.4, 0.1) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-frenchcore',
    nameFr: 'Frenchcore',
    nameEn: 'Frenchcore',
    category: 'styles',
    descriptionFr: 'Calibré pour tempos 160-200 BPM : relâchements très rapides, basse mono ultra-propre et claque médium.',
    descriptionEn: 'Calibrated for 160-200 BPM: very fast releases, ultra-clean mono bass, and snappy mid punch.',
    tags: ['style', 'frenchcore', 'hard'],
    lowMidFreqHz: 145,
    midHighFreqHz: 3200,
    bandLookaheadMs: 1.5,
    masterLookaheadMs: 1.5,
    masterCeilingDb: -0.3,
    low: { attackMs: 5, sustainMs: 5, release1Ms: 50, release2Ms: 140, postGainDb: 1.4, saturationMode: 'soft', saturationThresholdDb: -1.6, curve: compCurve(-13, 4.5, 0.15), stereoSeparation: -85 },
    mid: { attackMs: 7, release1Ms: 55, release2Ms: 150, postGainDb: 1.4, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: ottCurve(-34, 3.5, -14, 3.6, 0.15) },
    high: { attackMs: 3.5, release1Ms: 48, postGainDb: 1.0, curve: compCurve(-16, 3.8, 0.15), stereoSeparation: 20 },
    master: { attackMs: 0.5, release1Ms: 45, release2Ms: 140, preGainDb: 3.5, saturationMode: 'hard', saturationThresholdDb: -1.0, curve: limitCurve(-0.3, -2.4, 0.1) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-dnb',
    nameFr: 'Drum & Bass',
    nameEn: 'Drum & Bass',
    category: 'styles',
    descriptionFr: 'Sub-bass chirurgical, breaks ultra-nerveux et brillance aérienne à 174 BPM.',
    descriptionEn: 'Surgical sub-bass, ultra-snappy breaks, and airy brilliance at 174 BPM.',
    tags: ['style', 'dnb', 'breaks'],
    lowMidFreqHz: 120,
    midHighFreqHz: 3400,
    masterCeilingDb: -0.3,
    low: { attackMs: 8, sustainMs: 6, release1Ms: 65, release2Ms: 180, postGainDb: 1.5, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: compCurve(-14, 4.0, 0.2), stereoSeparation: -75 },
    mid: { attackMs: 14, release1Ms: 60, release2Ms: 170, postGainDb: 1.0, curve: ottCurve(-36, 3.2, -15, 3.0, 0.2) },
    high: { attackMs: 5, release1Ms: 55, postGainDb: 1.1, curve: compCurve(-17, 2.8, 0.2), stereoSeparation: 22 },
    master: { attackMs: 0.7, release1Ms: 55, release2Ms: 170, preGainDb: 3.0, curve: limitCurve(-0.3, -2.6, 0.15) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-dubstep',
    nameFr: 'Dubstep',
    nameEn: 'Dubstep',
    category: 'styles',
    descriptionFr: 'Sub massif et stable, growls médiums agressifs en OTT et impact de caisse claire.',
    descriptionEn: 'Massive stable sub, aggressive OTT mid growls, and heavy snare impact.',
    tags: ['style', 'dubstep', 'bass'],
    lowMidFreqHz: 115,
    midHighFreqHz: 3000,
    masterCeilingDb: -0.3,
    low: { attackMs: 8, sustainMs: 10, release1Ms: 85, release2Ms: 240, postGainDb: 1.6, saturationMode: 'soft', saturationThresholdDb: -1.5, curve: compCurve(-13, 4.2, 0.15), stereoSeparation: -80 },
    mid: { attackMs: 9, release1Ms: 75, release2Ms: 210, postGainDb: 1.4, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: ottCurve(-32, 4.8, -14, 3.6, 0.2), stereoSeparation: 14 },
    high: { attackMs: 4, release1Ms: 65, postGainDb: 1.1, curve: ottCurve(-36, 3.5, -16, 3.2, 0.2), stereoSeparation: 24 },
    master: { attackMs: 0.7, release1Ms: 60, release2Ms: 190, preGainDb: 3.3, saturationMode: 'soft', saturationThresholdDb: -1.0, curve: limitCurve(-0.3, -2.6, 0.15) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-classical',
    nameFr: 'Classique',
    nameEn: 'Classical',
    category: 'styles',
    descriptionFr: 'Intervention quasi invisible : préservation intégrale des pianissimi et fortissimi.',
    descriptionEn: 'Near-invisible touch preserving full pianissimo-to-fortissimo dynamic range.',
    tags: ['style', 'classical', 'dynamic'],
    lowMidFreqHz: 180,
    midHighFreqHz: 4500,
    lmhMix: 45,
    masterCeilingDb: -1.0,
    low: { detector: 'rms', rmsWindowMs: 25, attackMs: 35, release1Ms: 260, release2Ms: 800, curve: compCurve(-20, 1.3, 0.4) },
    mid: { detector: 'rms', rmsWindowMs: 22, attackMs: 30, release1Ms: 240, release2Ms: 750, curve: compCurve(-22, 1.3, 0.4) },
    high: { detector: 'rms', rmsWindowMs: 18, attackMs: 20, release1Ms: 180, release2Ms: 550, curve: compCurve(-24, 1.4, 0.35) },
    master: { attackMs: 4.0, release1Ms: 180, release2Ms: 600, preGainDb: 0.3, curve: limitCurve(-1.2, -4.0, 0.35) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-acoustic',
    nameFr: 'Acoustique',
    nameEn: 'Acoustic',
    category: 'styles',
    descriptionFr: 'Clarté des cordes et voix naturelles, contrôle doux de la résonance grave.',
    descriptionEn: 'Clear strings and natural vocals with gentle low-end resonance control.',
    tags: ['style', 'acoustic', 'folk'],
    lowMidFreqHz: 185,
    midHighFreqHz: 3800,
    lmhMix: 70,
    masterCeilingDb: -1.0,
    low: { detector: 'rms', attackMs: 22, release1Ms: 160, release2Ms: 480, curve: compCurve(-18, 2.0, 0.35), stereoSeparation: -10 },
    mid: { detector: 'rms', attackMs: 18, release1Ms: 140, release2Ms: 420, postGainDb: 0.5, curve: compCurve(-20, 1.7, 0.35) },
    high: { detector: 'peak', attackMs: 10, release1Ms: 110, release2Ms: 320, postGainDb: 0.5, curve: compCurve(-21, 1.8, 0.3), stereoSeparation: 10 },
    master: { attackMs: 3.0, release1Ms: 120, release2Ms: 400, preGainDb: 0.9, curve: limitCurve(-1.0, -4.0, 0.3) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-orchestra',
    nameFr: 'Orchestre',
    nameEn: 'Orchestra',
    category: 'styles',
    descriptionFr: 'Tenue des cuivres et timbales sans écraser la profondeur de la scène sonore.',
    descriptionEn: 'Tames brass and timpani without flattening soundstage depth.',
    tags: ['style', 'orchestra', 'symphonic'],
    lowMidFreqHz: 160,
    midHighFreqHz: 4000,
    lmhMix: 60,
    masterCeilingDb: -1.0,
    low: { detector: 'rms', rmsWindowMs: 24, attackMs: 30, release1Ms: 220, release2Ms: 700, postGainDb: 0.4, curve: compCurve(-18, 1.7, 0.4) },
    mid: { detector: 'rms', rmsWindowMs: 20, attackMs: 25, release1Ms: 200, release2Ms: 650, curve: compCurve(-20, 1.6, 0.4) },
    high: { detector: 'rms', rmsWindowMs: 16, attackMs: 15, release1Ms: 150, release2Ms: 480, postGainDb: 0.3, curve: compCurve(-22, 1.7, 0.35), stereoSeparation: 8 },
    master: { attackMs: 3.5, release1Ms: 150, release2Ms: 500, preGainDb: 0.6, curve: limitCurve(-1.1, -4.5, 0.35) },
  }),
  buildFactoryPreset({
    id: 'zmm-style-cinematic',
    nameFr: 'Musique de film',
    nameEn: 'Film Score',
    category: 'styles',
    descriptionFr: 'Ampleur cinématographique : sub profond, détails faibles relevés en douceur et crêtes épiques.',
    descriptionEn: 'Cinematic scale: deep sub, gently lifted quiet details, and epic peaks.',
    tags: ['style', 'cinematic', 'film', 'soundtrack'],
    lowMidFreqHz: 135,
    midHighFreqHz: 3800,
    lmhMix: 75,
    masterCeilingDb: -1.0,
    low: { detector: 'rms', attackMs: 24, sustainMs: 12, release1Ms: 180, release2Ms: 580, postGainDb: 1.0, curve: compCurve(-16, 2.2, 0.35), stereoSeparation: -15 },
    mid: { detector: 'rms', attackMs: 20, release1Ms: 160, release2Ms: 500, upwardFloorDb: -54, curve: ottCurve(-42, 2.5, -18, 1.9, 0.35) },
    high: { detector: 'peak', attackMs: 10, release1Ms: 120, release2Ms: 380, postGainDb: 0.6, curve: compCurve(-20, 2.0, 0.3), stereoSeparation: 20 },
    master: { attackMs: 2.5, release1Ms: 130, release2Ms: 440, preGainDb: 1.1, curve: limitCurve(-1.0, -4.2, 0.3) },
  }),

  // --- 12 PRESETS PAR BESOIN TECHNIQUE ---
  buildFactoryPreset({
    id: 'zmm-tech-bass-control',
    nameFr: 'Basses puissantes et contrôlées',
    nameEn: 'Tight & Powerful Bass',
    category: 'technical',
    descriptionFr: 'Stabilise la bande LOW en mono avec tenue de crêtes ferme tout en laissant MID/HIGH intacts.',
    descriptionEn: 'Tightens LOW band in mono with firm peak control while leaving MID/HIGH transparent.',
    tags: ['technical', 'bass', 'low'],
    lowMidFreqHz: 140,
    midHighFreqHz: 3000,
    masterCeilingDb: -0.5,
    low: { attackMs: 10, sustainMs: 12, release1Ms: 100, release2Ms: 300, postGainDb: 2.0, saturationMode: 'soft', saturationThresholdDb: -2.0, curve: compCurve(-16, 4.0, 0.2), stereoSeparation: -65 },
    mid: { mode: 'comp-off' },
    high: { mode: 'comp-off' },
    master: { attackMs: 2.0, release1Ms: 90, curve: limitCurve(-0.6, -3.0, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-vocal-forward',
    nameFr: 'Voix mises en avant',
    nameEn: 'Forward Vocals',
    category: 'technical',
    descriptionFr: 'Met en valeur la zone vocale (220 Hz - 4,2 kHz) par légère compression ascendante et présence.',
    descriptionEn: 'Brings vocal range (220 Hz - 4.2 kHz) forward via gentle upward lift and presence.',
    tags: ['technical', 'vocals', 'mid'],
    lowMidFreqHz: 220,
    midHighFreqHz: 4200,
    masterCeilingDb: -0.6,
    low: { attackMs: 18, release1Ms: 130, curve: compCurve(-16, 2.2, 0.3), stereoSeparation: -20 },
    mid: { detector: 'rms', attackMs: 12, release1Ms: 110, release2Ms: 320, postGainDb: 1.6, upwardFloorDb: -52, curve: ottCurve(-38, 3.0, -16, 2.4, 0.25) },
    high: { attackMs: 5, release1Ms: 75, postGainDb: 0.4, curve: compCurve(-18, 3.2, 0.25) },
    master: { attackMs: 2.0, release1Ms: 90, curve: limitCurve(-0.7, -3.5, 0.25) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-soft-highs',
    nameFr: 'Aigus doux',
    nameEn: 'Smooth Highs',
    category: 'technical',
    descriptionFr: 'Calme les sibilances et la dureté au-dessus de 3,8 kHz sans assombrir le mix.',
    descriptionEn: 'Tames harshness and sibilance above 3.8 kHz without dulling the mix.',
    tags: ['technical', 'highs', 'deess', 'smooth'],
    lowMidFreqHz: 150,
    midHighFreqHz: 3800,
    masterCeilingDb: -0.6,
    low: { mode: 'comp-off' },
    mid: { mode: 'comp-off' },
    high: { detector: 'peak', attackMs: 3.0, release1Ms: 65, release2Ms: 180, postGainDb: -0.5, saturationMode: 'soft', saturationThresholdDb: -3.0, curve: compCurve(-22, 3.6, 0.3) },
    master: { mode: 'comp-off' },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-present-mids',
    nameFr: 'Médiums plus présents',
    nameEn: 'Present Mids',
    category: 'technical',
    descriptionFr: 'Renforce la lisibilité et le corps du registre médium (200 Hz - 3,2 kHz).',
    descriptionEn: 'Enhances midrange body and intelligibility (200 Hz - 3.2 kHz).',
    tags: ['technical', 'mids', 'presence'],
    lowMidFreqHz: 200,
    midHighFreqHz: 3200,
    masterCeilingDb: -0.6,
    low: { attackMs: 18, release1Ms: 130, curve: compCurve(-16, 2.0, 0.3) },
    mid: { detector: 'rms', attackMs: 14, release1Ms: 115, release2Ms: 340, postGainDb: 1.8, curve: compCurve(-17, 2.4, 0.25) },
    high: { attackMs: 8, release1Ms: 90, curve: compCurve(-19, 2.0, 0.25) },
    master: { attackMs: 2.0, release1Ms: 95, curve: limitCurve(-0.7, -3.5, 0.25) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-punchy-drums',
    nameFr: 'Batterie punchy',
    nameEn: 'Punchy Drums',
    category: 'technical',
    descriptionFr: 'Attaques de 25-30 ms et relâchements vifs pour accentuer le claquant kick/snare/overhead.',
    descriptionEn: '25-30 ms attacks and snappy releases accentuating kick, snare, and overhead snap.',
    tags: ['technical', 'drums', 'punch'],
    lowMidFreqHz: 140,
    midHighFreqHz: 3400,
    masterCeilingDb: -0.5,
    low: { attackMs: 28, sustainMs: 6, release1Ms: 85, postGainDb: 1.2, curve: compCurve(-15, 3.4, 0.2), stereoSeparation: -30 },
    mid: { attackMs: 25, release1Ms: 75, postGainDb: 1.1, curve: compCurve(-16, 3.0, 0.2) },
    high: { attackMs: 18, release1Ms: 65, postGainDb: 0.8, curve: compCurve(-18, 2.6, 0.2), stereoSeparation: 14 },
    master: { attackMs: 2.0, release1Ms: 70, preGainDb: 1.5, curve: limitCurve(-0.6, -3.5, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-preserve-transients',
    nameFr: 'Transitoires préservés',
    nameEn: 'Transients Preserved',
    category: 'technical',
    descriptionFr: 'Détection RMS et mix parallèle 60 % : épaissit le sustain sans écraser les attaques.',
    descriptionEn: 'RMS detection and 60% parallel mix: thickens sustain without crushing attacks.',
    tags: ['technical', 'transients', 'parallel'],
    lowMidFreqHz: 150,
    midHighFreqHz: 3200,
    lmhMix: 60,
    masterCeilingDb: -0.8,
    low: { detector: 'rms', rmsWindowMs: 20, attackMs: 32, release1Ms: 140, release2Ms: 400, postGainDb: 0.7, curve: compCurve(-16, 2.4, 0.3) },
    mid: { detector: 'rms', rmsWindowMs: 18, attackMs: 28, release1Ms: 125, release2Ms: 360, postGainDb: 0.6, curve: compCurve(-18, 2.2, 0.3) },
    high: { detector: 'rms', rmsWindowMs: 14, attackMs: 20, release1Ms: 100, postGainDb: 0.4, curve: compCurve(-20, 2.0, 0.3) },
    master: { attackMs: 3.0, release1Ms: 110, curve: limitCurve(-0.9, -3.5, 0.3) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-upward-light',
    nameFr: 'Compression ascendante légère',
    nameEn: 'Light Upward Compression',
    category: 'technical',
    descriptionFr: 'Relève les micro-détails faibles (+4 dB max) avec plancher de bruit protégé à -52 dBFS.',
    descriptionEn: 'Lifts quiet micro-details (+4 dB max) with noise-floor guard at -52 dBFS.',
    tags: ['technical', 'upward', 'detail'],
    lowMidFreqHz: 150,
    midHighFreqHz: 3200,
    masterCeilingDb: -0.6,
    low: { detector: 'rms', attackMs: 16, release1Ms: 140, release2Ms: 420, upwardFloorDb: -52, curve: ottCurve(-38, 3.0, -14, 1.5, 0.25) },
    mid: { detector: 'rms', attackMs: 14, release1Ms: 125, release2Ms: 380, upwardFloorDb: -52, curve: ottCurve(-38, 4.0, -14, 1.5, 0.25) },
    high: { detector: 'rms', attackMs: 10, release1Ms: 100, release2Ms: 300, upwardFloorDb: -52, curve: ottCurve(-40, 3.5, -16, 1.5, 0.25) },
    master: { attackMs: 2.0, release1Ms: 100, curve: limitCurve(-0.7, -3.5, 0.25) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-downward',
    nameFr: 'Compression descendante',
    nameEn: 'Downward Compression',
    category: 'technical',
    descriptionFr: 'Compression descendante classique 3:1 propre et équilibrée sur les trois bandes.',
    descriptionEn: 'Classic clean 3:1 downward compression balanced across all three bands.',
    tags: ['technical', 'downward', 'compressor'],
    lowMidFreqHz: 150,
    midHighFreqHz: 3000,
    masterCeilingDb: -0.5,
    low: { attackMs: 15, sustainMs: 8, release1Ms: 120, release2Ms: 350, postGainDb: 1.2, curve: compCurve(-18, 3.0, 0.25) },
    mid: { attackMs: 12, release1Ms: 105, release2Ms: 300, postGainDb: 1.2, curve: compCurve(-18, 3.0, 0.25) },
    high: { attackMs: 7, release1Ms: 85, release2Ms: 240, postGainDb: 1.0, curve: compCurve(-18, 3.0, 0.25) },
    master: { attackMs: 2.0, release1Ms: 90, curve: limitCurve(-0.6, -3.5, 0.25) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-dynamic-reduction',
    nameFr: 'Réduction de la dynamique',
    nameEn: 'Dynamic Range Reduction',
    category: 'technical',
    descriptionFr: 'Uniformise fortement les écarts de niveau (broadcast, podcast, écoute nomade).',
    descriptionEn: 'Strongly evens out level variations (broadcast, podcast, mobile playback).',
    tags: ['technical', 'broadcast', 'consistent'],
    lowMidFreqHz: 160,
    midHighFreqHz: 3200,
    masterCeilingDb: -1.0,
    low: { detector: 'rms', attackMs: 10, sustainMs: 10, release1Ms: 110, release2Ms: 340, postGainDb: 1.5, upwardFloorDb: -50, curve: ottCurve(-36, 4.0, -18, 4.0, 0.2) },
    mid: { detector: 'rms', attackMs: 8, release1Ms: 100, release2Ms: 300, postGainDb: 1.8, upwardFloorDb: -50, curve: ottCurve(-36, 4.5, -18, 4.0, 0.2) },
    high: { detector: 'peak', attackMs: 5, release1Ms: 80, release2Ms: 240, postGainDb: 1.2, upwardFloorDb: -50, curve: ottCurve(-38, 3.5, -18, 4.0, 0.2) },
    master: { attackMs: 1.5, release1Ms: 85, release2Ms: 280, preGainDb: 1.8, curve: limitCurve(-1.1, -4.0, 0.2) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-width-spectral',
    nameFr: 'Élargissement et contrôle spectral',
    nameEn: 'Stereo Width & Spectral Control',
    category: 'technical',
    descriptionFr: 'Recentralise le grave (-55 %), stabilise le médium et ouvre l’image stéréo des aigus (+32 %).',
    descriptionEn: 'Centers lows (-55%), stabilizes mids, and opens high-frequency stereo width (+32%).',
    tags: ['technical', 'stereo', 'width'],
    lowMidFreqHz: 145,
    midHighFreqHz: 2800,
    masterCeilingDb: -0.6,
    low: { attackMs: 16, release1Ms: 120, curve: compCurve(-16, 2.4, 0.25), stereoSeparation: -55 },
    mid: { attackMs: 14, release1Ms: 110, curve: compCurve(-18, 2.0, 0.25), stereoSeparation: 8 },
    high: { attackMs: 7, release1Ms: 85, postGainDb: 0.5, curve: compCurve(-19, 2.2, 0.25), stereoSeparation: 32 },
    master: { attackMs: 2.0, release1Ms: 95, preGainDb: 0.8, curve: limitCurve(-0.7, -3.8, 0.25) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-soft-natural',
    nameFr: 'Mastering doux et naturel',
    nameEn: 'Gentle Natural Mastering',
    category: 'technical',
    descriptionFr: 'Cohésion subtile à faible ratio et coude très progressif, idéal pour mixes déjà équilibrés.',
    descriptionEn: 'Subtle low-ratio cohesion with very smooth knee, ideal for already balanced mixes.',
    tags: ['technical', 'mastering', 'natural'],
    lowMidFreqHz: 150,
    midHighFreqHz: 3400,
    lmhMix: 80,
    masterCeilingDb: -0.8,
    low: { detector: 'rms', attackMs: 22, release1Ms: 165, release2Ms: 500, curve: compCurve(-18, 1.7, 0.4), stereoSeparation: -15 },
    mid: { detector: 'rms', attackMs: 18, release1Ms: 145, release2Ms: 440, curve: compCurve(-20, 1.6, 0.4) },
    high: { detector: 'rms', attackMs: 11, release1Ms: 115, release2Ms: 360, curve: compCurve(-21, 1.7, 0.35), stereoSeparation: 8 },
    master: { attackMs: 2.5, release1Ms: 115, release2Ms: 380, preGainDb: 1.0, curve: limitCurve(-0.9, -4.5, 0.35) },
  }),
  buildFactoryPreset({
    id: 'zmm-tech-powerful-dense',
    nameFr: 'Mastering puissant et dense',
    nameEn: 'Powerful Dense Mastering',
    category: 'technical',
    descriptionFr: 'Densité maximale combinant OTT maîtrisé, saturation douce et limitation True Peak.',
    descriptionEn: 'Maximum density combining controlled OTT, soft saturation, and True Peak limiting.',
    tags: ['technical', 'mastering', 'dense', 'loud'],
    lowMidFreqHz: 135,
    midHighFreqHz: 2900,
    masterCeilingDb: -0.3,
    low: { attackMs: 9, sustainMs: 10, release1Ms: 90, release2Ms: 260, preGainDb: 1.4, postGainDb: 1.1, saturationMode: 'soft', saturationThresholdDb: -1.8, curve: compCurve(-14, 3.8, 0.2), stereoSeparation: -50 },
    mid: { attackMs: 9, release1Ms: 85, release2Ms: 240, preGainDb: 1.2, postGainDb: 1.1, saturationMode: 'soft', saturationThresholdDb: -2.2, curve: ottCurve(-35, 3.6, -15, 3.2, 0.2) },
    high: { attackMs: 5, release1Ms: 70, preGainDb: 1.0, postGainDb: 0.9, curve: ottCurve(-38, 2.5, -17, 3.2, 0.2), stereoSeparation: 18 },
    master: { attackMs: 0.8, release1Ms: 60, release2Ms: 200, preGainDb: 3.2, saturationMode: 'soft', saturationThresholdDb: -1.0, curve: limitCurve(-0.4, -2.8, 0.15) },
  }),
]);

// ============================================================================
// MIGRATION ASCENDANTE & STOCKAGE CRUD DES PRESETS PERSONNELS
// ============================================================================

export function migrateMultibandPreset(raw: unknown): MultibandMonsterPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim().length > 0 ? r.id.trim() : null;
  const nameFr = typeof r.nameFr === 'string' && r.nameFr.trim().length > 0
    ? r.nameFr.trim()
    : typeof r.name === 'string' && r.name.trim().length > 0
      ? r.name.trim()
      : null;
  if (!id || !nameFr) return null;
  const nameEn = typeof r.nameEn === 'string' && r.nameEn.trim().length > 0 ? r.nameEn.trim() : nameFr;
  const catRaw = r.category;
  const category: MultibandPresetCategory =
    catRaw === 'neutral' || catRaw === 'mastering' || catRaw === 'styles' || catRaw === 'technical' || catRaw === 'user'
      ? catRaw
      : 'user';

  return {
    schemaVersion: MULTIBAND_PRESET_SCHEMA_VERSION,
    id,
    nameFr,
    nameEn,
    category,
    descriptionFr: typeof r.descriptionFr === 'string' ? r.descriptionFr : '',
    descriptionEn: typeof r.descriptionEn === 'string' ? r.descriptionEn : '',
    factory: Boolean(r.factory),
    tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string') : [],
    settings: sanitizeMultibandMonsterSettings(r.settings as Record<string, unknown> | undefined),
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : undefined,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
  };
}

export interface PresetStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class MemoryPresetStorage implements PresetStorageAdapter {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

export class MultibandPresetStore {
  private readonly storage: PresetStorageAdapter;
  private readonly storageKey: string;
  private userPresets: MultibandMonsterPreset[] = [];

  constructor(storage?: PresetStorageAdapter, storageKey = MULTIBAND_USER_PRESETS_STORAGE_KEY) {
    this.storage =
      storage ??
      (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage
        ? globalThis.localStorage
        : new MemoryPresetStorage());
    this.storageKey = storageKey;
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) {
        this.userPresets = [];
        return;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        this.userPresets = [];
        return;
      }
      const loaded: MultibandMonsterPreset[] = [];
      const seen = new Set<string>(FACTORY_MULTIBAND_PRESETS.map((p) => p.id));
      for (const item of parsed) {
        const migrated = migrateMultibandPreset(item);
        if (!migrated || migrated.factory || seen.has(migrated.id)) continue;
        migrated.factory = false;
        migrated.category = 'user';
        seen.add(migrated.id);
        loaded.push(migrated);
      }
      this.userPresets = loaded;
    } catch {
      this.userPresets = [];
    }
  }

  private persist(): void {
    this.storage.setItem(this.storageKey, JSON.stringify(this.userPresets));
  }

  listFactory(): readonly MultibandMonsterPreset[] {
    return FACTORY_MULTIBAND_PRESETS;
  }

  listUser(): readonly MultibandMonsterPreset[] {
    return this.userPresets;
  }

  listAll(): MultibandMonsterPreset[] {
    return [...FACTORY_MULTIBAND_PRESETS, ...this.userPresets];
  }

  listByCategory(category: MultibandPresetCategory): MultibandMonsterPreset[] {
    return this.listAll().filter((p) => p.category === category);
  }

  getById(id: string): MultibandMonsterPreset | undefined {
    return FACTORY_MULTIBAND_PRESETS.find((p) => p.id === id) ?? this.userPresets.find((p) => p.id === id);
  }

  createUserPreset(
    name: string,
    settings: Partial<MultibandMonsterSettings>,
    description = ''
  ): MultibandMonsterPreset {
    const cleanName = name.trim();
    if (!cleanName) throw new Error('Le nom du preset ne peut pas être vide.');
    const now = new Date().toISOString();
    const id = `zmm-user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const preset: MultibandMonsterPreset = {
      schemaVersion: MULTIBAND_PRESET_SCHEMA_VERSION,
      id,
      nameFr: cleanName,
      nameEn: cleanName,
      category: 'user',
      descriptionFr: description.trim(),
      descriptionEn: description.trim(),
      factory: false,
      tags: ['user'],
      settings: sanitizeMultibandMonsterSettings(settings),
      createdAt: now,
      updatedAt: now,
    };
    this.userPresets.push(preset);
    this.persist();
    return preset;
  }

  saveUserPreset(
    id: string,
    settings: Partial<MultibandMonsterSettings>,
    description?: string
  ): MultibandMonsterPreset {
    if (FACTORY_MULTIBAND_PRESETS.some((p) => p.id === id)) {
      throw new Error('Impossible de modifier un preset d’usine protégé. Dupliquez-le d’abord.');
    }
    const idx = this.userPresets.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error(`Preset personnel introuvable : ${id}`);
    const prev = this.userPresets[idx];
    const updated: MultibandMonsterPreset = {
      ...prev,
      descriptionFr: description !== undefined ? description.trim() : prev.descriptionFr,
      descriptionEn: description !== undefined ? description.trim() : prev.descriptionEn,
      settings: sanitizeMultibandMonsterSettings(settings),
      updatedAt: new Date().toISOString(),
    };
    this.userPresets[idx] = updated;
    this.persist();
    return updated;
  }

  renameUserPreset(id: string, newName: string): MultibandMonsterPreset {
    if (FACTORY_MULTIBAND_PRESETS.some((p) => p.id === id)) {
      throw new Error('Impossible de renommer un preset d’usine protégé.');
    }
    const cleanName = newName.trim();
    if (!cleanName) throw new Error('Le nouveau nom du preset ne peut pas être vide.');
    const idx = this.userPresets.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error(`Preset personnel introuvable : ${id}`);
    const updated: MultibandMonsterPreset = {
      ...this.userPresets[idx],
      nameFr: cleanName,
      nameEn: cleanName,
      updatedAt: new Date().toISOString(),
    };
    this.userPresets[idx] = updated;
    this.persist();
    return updated;
  }

  duplicatePreset(sourceId: string, newName?: string): MultibandMonsterPreset {
    const src = this.getById(sourceId);
    if (!src) throw new Error(`Preset source introuvable : ${sourceId}`);
    const copyName = (newName && newName.trim()) || `${src.nameFr} (Copie)`;
    return this.createUserPreset(copyName, src.settings, src.descriptionFr);
  }

  deleteUserPreset(id: string): boolean {
    if (FACTORY_MULTIBAND_PRESETS.some((p) => p.id === id)) {
      throw new Error('Impossible de supprimer un preset d’usine protégé.');
    }
    const before = this.userPresets.length;
    this.userPresets = this.userPresets.filter((p) => p.id !== id);
    if (this.userPresets.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  exportUserPresetsJson(): string {
    return JSON.stringify(
      {
        schemaVersion: MULTIBAND_PRESET_SCHEMA_VERSION,
        presets: this.userPresets,
      },
      null,
      2
    );
  }

  importUserPresetsJson(json: string): number {
    const parsed = JSON.parse(json) as { presets?: unknown[] } | unknown[];
    const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.presets) ? parsed.presets : [];
    const seen = new Set<string>(this.listAll().map((p) => p.id));
    let imported = 0;
    for (const item of arr) {
      const m = migrateMultibandPreset(item);
      if (!m) continue;
      const uniqueId = seen.has(m.id)
        ? `zmm-user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
        : m.id;
      seen.add(uniqueId);
      this.userPresets.push({
        ...m,
        id: uniqueId,
        factory: false,
        category: 'user',
        updatedAt: new Date().toISOString(),
      });
      imported++;
    }
    if (imported > 0) this.persist();
    return imported;
  }
}
