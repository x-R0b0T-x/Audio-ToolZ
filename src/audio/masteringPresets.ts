import type { MasteringSlotEffect } from './types';

export type MasteringChainFamilyId =
  | 'electronic'
  | 'urban'
  | 'pop'
  | 'jazz-roots'
  | 'rock-acoustic'
  | 'studio';

export interface MasteringChainFamily {
  readonly id: MasteringChainFamilyId;
  readonly labelFr: string;
  readonly labelEn: string;
}

export const MASTERING_CHAIN_FAMILIES: readonly MasteringChainFamily[] = [
  { id: 'electronic', labelFr: 'Musiques électroniques', labelEn: 'Electronic Music' },
  { id: 'urban', labelFr: 'Rap & Musiques urbaines', labelEn: 'Rap & Urban' },
  { id: 'pop', labelFr: 'Pop & Musiques actuelles', labelEn: 'Pop & Contemporary' },
  { id: 'jazz-roots', labelFr: 'Jazz, Blues, Soul & Reggae', labelEn: 'Jazz, Blues, Soul & Reggae' },
  { id: 'rock-acoustic', labelFr: 'Rock, Metal, Acoustique & Classique', labelEn: 'Rock, Metal, Acoustic & Classical' },
  { id: 'studio', labelFr: 'Mastering & Studio', labelEn: 'Mastering & Studio' },
];

export interface MasteringPresetSlotSpec {
  effect: MasteringSlotEffect;
  mix: number;
  /** Identifiant optionnel d'un preset calibré dans `modulePresetLibrary.ts`. */
  presetId?: string;
  /** Surcharges DSP optionnelles appliquées au-dessus du preset du module. */
  params?: Record<string, unknown>;
}

export interface MasteringPresetDef {
  id: string;
  group: MasteringChainFamilyId;
  labelFr: string;
  labelEn: string;
  descriptionFr: string;
  descriptionEn: string;
  targetLufs: string;
  inputGainDb: number;
  pan: number;
  effects: MasteringPresetSlotSpec[];
}

function chain(
  id: string,
  group: MasteringChainFamilyId,
  labelFr: string,
  labelEn: string,
  descriptionFr: string,
  descriptionEn: string,
  targetLufs: string,
  inputGainDb: number,
  effects: MasteringPresetSlotSpec[]
): MasteringPresetDef {
  return {
    id,
    group,
    labelFr,
    labelEn,
    descriptionFr,
    descriptionEn,
    targetLufs,
    inputGainDb,
    pan: 0,
    effects,
  };
}

/**
 * Bibliothèque universelle extensible de chaînes Z-Mastering :
 * chaque genre dispose d'une chaîne dédiée et de paramètres réellement calibrés
 * via `modulePresetLibrary.ts` (aucune chaîne neutre déguisée).
 */
export const MASTERING_PRESETS: MasteringPresetDef[] = [
  // =========================================================================
  // 1. MUSIQUES ÉLECTRONIQUES (20 styles)
  // =========================================================================
  chain('house', 'electronic', 'House', 'House',
    'Groove rond, basses tendues et brillance club équilibrée.',
    'Round groove, tight bass and balanced club sheen.', '-8 LUFS', 0.6, [
      { effect: 'eq', mix: 100, presetId: 'eq-club-sub' },
      { effect: 'bass-control', mix: 85, presetId: 'bc-house-groove' },
      { effect: 'compressor', mix: 75, presetId: 'cmp-house-pump' },
      { effect: 'stereo', mix: 80, presetId: 'st-house-air' },
      { effect: 'maximizer', mix: 100, presetId: 'max-club-house' },
    ]),
  chain('deep-house', 'electronic', 'Deep House', 'Deep House',
    'Assise sub veloutée, chaleur analogique et largeur feutrée.',
    'Velvety sub foundation, analog warmth and lush width.', '-9 LUFS', 0.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-warm-analog' },
      { effect: 'bass-control', mix: 80, presetId: 'bc-warm-foundation' },
      { effect: 'reviver', mix: 60, presetId: 'rv-analog-warmth' },
      { effect: 'stereo', mix: 85, presetId: 'st-master-gentle' },
      { effect: 'limiter', mix: 100, presetId: 'lim-house-clean' },
    ]),
  chain('tech-house', 'electronic', 'Tech House', 'Tech House',
    'Kick sec et précis, groove tendu et hauts-médiums incisifs.',
    'Dry punchy kick, tight groove and incisive upper-mids.', '-7.5 LUFS', 0.8, [
      { effect: 'eq', mix: 100, presetId: 'eq-club-sub' },
      { effect: 'transient', mix: 70, presetId: 'tr-house-kick' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-techno-tight' },
      { effect: 'stereo', mix: 85, presetId: 'st-club-safe' },
      { effect: 'maximizer', mix: 100, presetId: 'max-club-house' },
    ]),
  chain('afro-house', 'electronic', 'Afro House', 'Afro House',
    'Percussions organiques vivantes, graves profonds et espace aéré.',
    'Lively organic percussion, deep bass and airy stereo space.', '-8.5 LUFS', 0.5, [
      { effect: 'eq', mix: 100, presetId: 'eq-master-smile' },
      { effect: 'transient', mix: 65, presetId: 'tr-master-snap' },
      { effect: 'bass-control', mix: 80, presetId: 'bc-house-groove' },
      { effect: 'stereo', mix: 80, presetId: 'st-house-air' },
      { effect: 'maximizer', mix: 100, presetId: 'max-club-house' },
    ]),
  chain('progressive-house', 'electronic', 'Progressive House', 'Progressive House',
    'Nappes amples, dynamique progressive et éclat mélodique.',
    'Wide evolving pads, smooth dynamics and melodic sheen.', '-8 LUFS', 0.6, [
      { effect: 'eq', mix: 100, presetId: 'eq-air-sheen' },
      { effect: 'reviver', mix: 65, presetId: 'rv-house-shine' },
      { effect: 'compressor', mix: 70, presetId: 'cmp-master-glue' },
      { effect: 'stereo', mix: 90, presetId: 'st-house-air' },
      { effect: 'maximizer', mix: 100, presetId: 'max-club-house' },
    ]),
  chain('electro-house', 'electronic', 'Electro House', 'Electro House',
    'Basses incisives, saturation contrôlée et impact massif.',
    'Incisive bass, controlled saturation and massive impact.', '-7 LUFS', 1.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-edm-bright' },
      { effect: 'softclip', mix: 75, presetId: 'sc-house-warmth' },
      { effect: 'compressor', mix: 85, presetId: 'cmp-edm-punch' },
      { effect: 'stereo', mix: 85, presetId: 'st-club-safe' },
      { effect: 'maximizer', mix: 100, presetId: 'max-edm-festival' },
    ]),
  chain('club', 'electronic', 'EDM / Club Festival', 'EDM / Club Festival',
    'Impact maximal sur les drops, largeur festival et contrôle True Peak.',
    'Maximum drop impact, festival width and True Peak control.', '-6.5 LUFS', 1.2, [
      { effect: 'eq', mix: 100, presetId: 'eq-edm-bright' },
      { effect: 'transient', mix: 70, presetId: 'tr-edm-impact' },
      { effect: 'softclip', mix: 80, presetId: 'sc-edm-loudness' },
      { effect: 'stereo', mix: 85, presetId: 'st-edm-superwide' },
      { effect: 'maximizer', mix: 100, presetId: 'max-edm-festival' },
    ]),
  chain('trance', 'electronic', 'Trance', 'Trance',
    'Leads brillants, basse roulante précise et grande ouverture stéréo.',
    'Sparkling leads, rolling bass precision and wide stereo stage.', '-7.5 LUFS', 0.8, [
      { effect: 'eq', mix: 100, presetId: 'eq-air-sheen' },
      { effect: 'reviver', mix: 70, presetId: 'rv-edm-hyper' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-edm-punch' },
      { effect: 'stereo', mix: 90, presetId: 'st-edm-superwide' },
      { effect: 'limiter', mix: 100, presetId: 'lim-club-loud' },
    ]),
  chain('techno', 'electronic', 'Techno', 'Techno',
    'Rumble profond, densité industrielle et transitoires tendus.',
    'Deep rumble, industrial density and tight transients.', '-6.5 LUFS', 1.2, [
      { effect: 'eq', mix: 100, presetId: 'eq-techno-dark' },
      { effect: 'bass-control', mix: 90, presetId: 'bc-techno-rumble' },
      { effect: 'compressor', mix: 85, presetId: 'cmp-techno-tight' },
      { effect: 'stereo', mix: 80, presetId: 'st-club-safe' },
      { effect: 'maximizer', mix: 100, presetId: 'max-techno-drive' },
    ]),
  chain('hard-techno', 'electronic', 'Hard Techno', 'Hard Techno',
    'Frappe sèche, saturation industrielle et pression soutenue.',
    'Dry hard hit, industrial grit and sustained pressure.', '-6 LUFS', 1.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-techno-dark' },
      { effect: 'transient', mix: 80, presetId: 'tr-techno-tight' },
      { effect: 'softclip', mix: 85, presetId: 'sc-techno-grit' },
      { effect: 'stereo', mix: 80, presetId: 'st-hard-space' },
      { effect: 'maximizer', mix: 100, presetId: 'max-techno-drive' },
    ]),
  chain('hardcore', 'electronic', 'Hardcore', 'Hardcore',
    'Kicks saturés verrouillés au centre et mur de puissance maîtrisé.',
    'Center-locked distorted kicks and controlled power wall.', '-5.5 LUFS', 1.5, [
      { effect: 'eq', mix: 100, presetId: 'eq-hardstyle-bite' },
      { effect: 'bass-control', mix: 90, presetId: 'bc-hardstyle-sub' },
      { effect: 'softclip', mix: 90, presetId: 'sc-hardtek-crunch' },
      { effect: 'stereo', mix: 90, presetId: 'st-frenchcore-lock' },
      { effect: 'maximizer', mix: 100, presetId: 'max-frenchcore-wall' },
    ]),
  chain('frenchcore', 'electronic', 'Frenchcore', 'Frenchcore',
    'Attaque tok chirurgicale, contrôle sub et pression maximale.',
    'Surgical tok attack, tight sub control and maximum loudness.', '-5.5 LUFS', 1.5, [
      { effect: 'eq', mix: 100, presetId: 'eq-frenchcore-sculpt' },
      { effect: 'bass-control', mix: 90, presetId: 'bc-frenchcore-punch' },
      { effect: 'compressor', mix: 85, presetId: 'cmp-frenchcore-glue' },
      { effect: 'stereo', mix: 90, presetId: 'st-frenchcore-lock' },
      { effect: 'maximizer', mix: 100, presetId: 'max-frenchcore-wall' },
    ]),
  chain('uptempo', 'electronic', 'Uptempo', 'Uptempo',
    'Limitation brickwall ultra-rapide et contrôle des aigus saturés.',
    'Ultra-fast brickwall limiting and harsh distortion taming.', '-5 LUFS', 1.6, [
      { effect: 'eq', mix: 100, presetId: 'eq-frenchcore-sculpt' },
      { effect: 'deesser', mix: 70, presetId: 'ds-frenchcore-hi' },
      { effect: 'softclip', mix: 95, presetId: 'sc-frenchcore-drive' },
      { effect: 'stereo', mix: 95, presetId: 'st-frenchcore-lock' },
      { effect: 'limiter', mix: 100, presetId: 'lim-frenchcore-brick' },
    ]),
  chain('hardstyle', 'electronic', 'Hardstyle', 'Hardstyle',
    'Kicks puissants, leads épiques larges et punch de drop.',
    'Powerful kicks, wide epic leads and drop punch.', '-6 LUFS', 1.3, [
      { effect: 'eq', mix: 100, presetId: 'eq-hardstyle-bite' },
      { effect: 'bass-control', mix: 85, presetId: 'bc-hardstyle-sub' },
      { effect: 'reviver', mix: 70, presetId: 'rv-hardtek-punch' },
      { effect: 'stereo', mix: 90, presetId: 'st-frenchcore-lock' },
      { effect: 'maximizer', mix: 100, presetId: 'max-hardtek-kick' },
    ]),
  chain('dnb', 'electronic', 'Drum & Bass', 'Drum & Bass',
    'Snare et kick ultra-rapides, sub tendu et clarté dans les aigus.',
    'Lightning-fast kick/snare snap, tight sub and crisp highs.', '-6.5 LUFS', 1.1, [
      { effect: 'eq', mix: 100, presetId: 'eq-club-sub' },
      { effect: 'transient', mix: 80, presetId: 'tr-edm-impact' },
      { effect: 'bass-control', mix: 85, presetId: 'bc-sub-clean' },
      { effect: 'stereo', mix: 80, presetId: 'st-club-safe' },
      { effect: 'limiter', mix: 100, presetId: 'lim-club-loud' },
    ]),
  chain('dubstep', 'electronic', 'Dubstep', 'Dubstep',
    'Wobbles agressifs, sub massif et clipper de crêtes incisif.',
    'Aggressive wobbles, massive sub and sharp peak clipping.', '-6 LUFS', 1.2, [
      { effect: 'eq', mix: 100, presetId: 'eq-edm-bright' },
      { effect: 'bass-control', mix: 90, presetId: 'bc-edm-impact' },
      { effect: 'softclip', mix: 85, presetId: 'sc-edm-loudness' },
      { effect: 'stereo', mix: 85, presetId: 'st-edm-superwide' },
      { effect: 'maximizer', mix: 100, presetId: 'max-edm-festival' },
    ]),
  chain('uk-garage', 'electronic', 'UK Garage', 'UK Garage',
    'Shuffle percussif net, basses 2-step rebondies et clarté vocale.',
    'Crisp percussive shuffle, bouncy 2-step bass and vocal clarity.', '-8 LUFS', 0.7, [
      { effect: 'eq', mix: 100, presetId: 'eq-club-sub' },
      { effect: 'transient', mix: 65, presetId: 'tr-house-kick' },
      { effect: 'compressor', mix: 75, presetId: 'cmp-house-pump' },
      { effect: 'stereo', mix: 80, presetId: 'st-club-safe' },
      { effect: 'limiter', mix: 100, presetId: 'lim-house-clean' },
    ]),
  chain('breakbeat', 'electronic', 'Breakbeat', 'Breakbeat',
    'Batteries samplées dynamiques, groove solide et punch médium.',
    'Dynamic sampled breaks, solid groove and mid punch.', '-8 LUFS', 0.8, [
      { effect: 'eq', mix: 100, presetId: 'eq-master-smile' },
      { effect: 'transient', mix: 75, presetId: 'tr-hiphop-boom' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-hiphop-boom' },
      { effect: 'stereo', mix: 75, presetId: 'st-mono-bass-wide' },
      { effect: 'maximizer', mix: 100, presetId: 'max-club-house' },
    ]),
  chain('ambient-electro', 'electronic', 'Ambient électronique', 'Electronic Ambient',
    'Grande dynamique préservée, espace stéréo immersif et douceur.',
    'Wide preserved dynamics, immersive stereo field and softness.', '-14 LUFS', 0.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-air-sheen' },
      { effect: 'stereo', mix: 85, presetId: 'st-haas-creative' },
      { effect: 'reverb', mix: 45, presetId: 'rvb-concert-hall' },
      { effect: 'limiter', mix: 100, presetId: 'lim-acoustic-soft' },
    ]),
  chain('synthwave', 'electronic', 'Synthwave', 'Synthwave',
    'Couleur analogique 80s, caisse claire ample et chaleur bande.',
    '80s analog color, wide snare and warm tape saturation.', '-8.5 LUFS', 0.7, [
      { effect: 'eq', mix: 100, presetId: 'eq-warm-analog' },
      { effect: 'softclip', mix: 65, presetId: 'sc-warm-tape' },
      { effect: 'reviver', mix: 65, presetId: 'rv-analog-warmth' },
      { effect: 'stereo', mix: 85, presetId: 'st-pop-chorus' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),

  // =========================================================================
  // 2. RAP & MUSIQUES URBAINES (14 styles)
  // =========================================================================
  chain('rap', 'urban', 'Rap', 'Rap',
    'Présence vocale franche, assise grave maîtrisée et clarté moderne.',
    'Forward vocal presence, controlled low end and modern clarity.', '-8 LUFS', 0.8, [
      { effect: 'eq', mix: 100, presetId: 'eq-rap-808' },
      { effect: 'deesser', mix: 75, presetId: 'ds-rap-vocal' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-rap-tight' },
      { effect: 'stereo', mix: 75, presetId: 'st-trap-wide' },
      { effect: 'maximizer', mix: 100, presetId: 'max-rap-808' },
    ]),
  chain('trap', 'urban', 'Trap', 'Trap',
    '808 profondes et harmoniques, hi-hats nets et voix en avant.',
    'Deep harmonic 808s, crisp hi-hats and upfront vocals.', '-7.5 LUFS', 1.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-rap-808' },
      { effect: 'bass-control', mix: 85, presetId: 'bc-trap-808' },
      { effect: 'softclip', mix: 80, presetId: 'sc-trap-808-clip' },
      { effect: 'stereo', mix: 80, presetId: 'st-trap-wide' },
      { effect: 'maximizer', mix: 100, presetId: 'max-rap-808' },
    ]),
  chain('drill', 'urban', 'Drill', 'Drill',
    'Slides 808 puissants et tendus, voix sombre et incisive.',
    'Tight powerful 808 slides with dark incisive vocal presence.', '-7.5 LUFS', 1.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-rap-808' },
      { effect: 'bass-control', mix: 90, presetId: 'bc-drill-808' },
      { effect: 'deesser', mix: 70, presetId: 'ds-rap-vocal' },
      { effect: 'softclip', mix: 85, presetId: 'sc-trap-808-clip' },
      { effect: 'limiter', mix: 100, presetId: 'lim-rap-heavy' },
    ]),
  chain('uk-drill', 'urban', 'UK Drill', 'UK Drill',
    'Contrôle chirurgical des glissandos sub et claquant des snares.',
    'Surgical sub glide control and snappy UK Drill snares.', '-7.5 LUFS', 1.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-rap-808' },
      { effect: 'transient', mix: 70, presetId: 'tr-trap-snare' },
      { effect: 'bass-control', mix: 90, presetId: 'bc-drill-808' },
      { effect: 'stereo', mix: 80, presetId: 'st-trap-wide' },
      { effect: 'limiter', mix: 100, presetId: 'lim-rap-heavy' },
    ]),
  chain('boom-bap', 'urban', 'Boom Bap', 'Boom Bap',
    'Chaleur vinyle, frappe de batterie samplée et grave organique.',
    'Vinyl warmth, punchy sampled drums and organic low end.', '-9 LUFS', 0.6, [
      { effect: 'eq', mix: 100, presetId: 'eq-hiphop-warm' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-hiphop-boom' },
      { effect: 'softclip', mix: 65, presetId: 'sc-hiphop-console' },
      { effect: 'stereo', mix: 70, presetId: 'st-hiphop-vintage' },
      { effect: 'maximizer', mix: 100, presetId: 'max-hiphop-boom' },
    ]),
  chain('old-school-hiphop', 'urban', 'Old School Hip-Hop', 'Old School Hip-Hop',
    'Grain console analogique, swing respecté et médiums chauds.',
    'Analog console grit, preserved swing and warm midrange.', '-9.5 LUFS', 0.5, [
      { effect: 'eq', mix: 100, presetId: 'eq-hiphop-warm' },
      { effect: 'reviver', mix: 65, presetId: 'rv-hiphop-tape' },
      { effect: 'compressor', mix: 75, presetId: 'cmp-hiphop-boom' },
      { effect: 'limiter', mix: 100, presetId: 'lim-hiphop-smooth' },
    ]),
  chain('new-school-hiphop', 'urban', 'New School Hip-Hop', 'New School Hip-Hop',
    'Rendu large, brillant et moderne avec 808 propres.',
    'Wide bright modern finish with clean 808 translation.', '-7.5 LUFS', 0.9, [
      { effect: 'eq', mix: 100, presetId: 'eq-rap-808' },
      { effect: 'reviver', mix: 70, presetId: 'rv-rap-presence' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-rap-tight' },
      { effect: 'stereo', mix: 85, presetId: 'st-trap-wide' },
      { effect: 'maximizer', mix: 100, presetId: 'max-rap-808' },
    ]),
  chain('cloud-rap', 'urban', 'Cloud Rap', 'Cloud Rap',
    'Atmosphère aérienne, basses douces et voix flottante maîtrisée.',
    'Airy atmosphere, smooth bass and controlled floating vocals.', '-9 LUFS', 0.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-air-sheen' },
      { effect: 'deesser', mix: 70, presetId: 'ds-rap-vocal' },
      { effect: 'stereo', mix: 85, presetId: 'st-haas-creative' },
      { effect: 'reverb', mix: 35, presetId: 'rvb-trap-dark' },
      { effect: 'limiter', mix: 100, presetId: 'lim-hiphop-smooth' },
    ]),
  chain('rnb', 'urban', 'R&B', 'R&B',
    'Voix soyeuse, basses rondes et dynamique sensuelle.',
    'Silky vocals, round bass and lush smooth dynamics.', '-9 LUFS', 0.5, [
      { effect: 'eq', mix: 100, presetId: 'eq-rnb-silky' },
      { effect: 'deesser', mix: 65, presetId: 'ds-pop-female' },
      { effect: 'compressor', mix: 70, presetId: 'cmp-vocal-smooth' },
      { effect: 'stereo', mix: 80, presetId: 'st-master-gentle' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),
  chain('neo-soul', 'urban', 'Neo-Soul', 'Neo-Soul',
    'Chaleur organique, grain analogique doux et respiration musicale.',
    'Organic warmth, soft analog texture and musical breathing.', '-10.5 LUFS', 0.3, [
      { effect: 'eq', mix: 100, presetId: 'eq-rnb-silky' },
      { effect: 'softclip', mix: 55, presetId: 'sc-warm-tape' },
      { effect: 'compressor', mix: 65, presetId: 'cmp-master-glue' },
      { effect: 'limiter', mix: 100, presetId: 'lim-streaming-1tp' },
    ]),
  chain('reggaeton', 'urban', 'Reggaeton', 'Reggaeton',
    'Dembow percutant, voix claire et basses dansantes solides.',
    'Punchy dembow rhythm, clear vocals and solid dancing bass.', '-7.5 LUFS', 0.9, [
      { effect: 'eq', mix: 100, presetId: 'eq-club-sub' },
      { effect: 'bass-control', mix: 85, presetId: 'bc-house-groove' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-rap-tight' },
      { effect: 'stereo', mix: 80, presetId: 'st-club-safe' },
      { effect: 'maximizer', mix: 100, presetId: 'max-club-house' },
    ]),
  chain('dancehall', 'urban', 'Dancehall', 'Dancehall',
    'Assise sub lourde, percussions sèches et énergie sound-system.',
    'Heavy sub foundation, dry percussion and sound-system energy.', '-7.5 LUFS', 0.9, [
      { effect: 'eq', mix: 100, presetId: 'eq-reggae-dub' },
      { effect: 'bass-control', mix: 85, presetId: 'bc-reggae-deep' },
      { effect: 'transient', mix: 70, presetId: 'tr-house-kick' },
      { effect: 'maximizer', mix: 100, presetId: 'max-club-house' },
    ]),
  chain('afrobeat', 'urban', 'Afrobeat', 'Afrobeat',
    'Groove polyrythmique aéré, voix chaleureuse et basses rondes.',
    'Airy polyrhythmic groove, warm vocals and round bass.', '-8.5 LUFS', 0.6, [
      { effect: 'eq', mix: 100, presetId: 'eq-master-smile' },
      { effect: 'transient', mix: 60, presetId: 'tr-pop-crisp' },
      { effect: 'compressor', mix: 70, presetId: 'cmp-master-glue' },
      { effect: 'stereo', mix: 80, presetId: 'st-pop-chorus' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),
  chain('amapiano', 'urban', 'Amapiano', 'Amapiano',
    'Log drum percutant et profond, shakers fins et espace hypnotique.',
    'Deep punchy log drums, crisp shakers and hypnotic space.', '-8 LUFS', 0.7, [
      { effect: 'eq', mix: 100, presetId: 'eq-club-sub' },
      { effect: 'bass-control', mix: 90, presetId: 'bc-house-groove' },
      { effect: 'transient', mix: 65, presetId: 'tr-house-kick' },
      { effect: 'stereo', mix: 80, presetId: 'st-club-safe' },
      { effect: 'limiter', mix: 100, presetId: 'lim-house-clean' },
    ]),

  // =========================================================================
  // 3. POP & MUSIQUES ACTUELLES (9 styles)
  // =========================================================================
  chain('pop', 'pop', 'Pop Mastering', 'Pop Mastering',
    'Équilibre général, clarté vocale et cohérence prête pour la radio.',
    'Overall balance, vocal clarity and radio-ready consistency.', '-8.5 LUFS', 0.6, [
      { effect: 'eq', mix: 100, presetId: 'eq-pop-vocal' },
      { effect: 'deesser', mix: 65, presetId: 'ds-pop-female' },
      { effect: 'compressor', mix: 75, presetId: 'cmp-pop-level' },
      { effect: 'stereo', mix: 80, presetId: 'st-pop-chorus' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),
  chain('pop-rock', 'pop', 'Pop Rock', 'Pop Rock',
    'Guitares énergiques, voix brillante et refrains ouverts.',
    'Energetic guitars, bright lead vocal and open choruses.', '-8.5 LUFS', 0.7, [
      { effect: 'eq', mix: 100, presetId: 'eq-rock-punch' },
      { effect: 'compressor', mix: 75, presetId: 'cmp-rock-bus' },
      { effect: 'stereo', mix: 80, presetId: 'st-rock-guitars' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),
  chain('electropop', 'pop', 'Electropop', 'Electropop',
    'Synthés brillants, basses propres et refrains larges.',
    'Bright synths, clean bass and wide modern choruses.', '-8 LUFS', 0.8, [
      { effect: 'eq', mix: 100, presetId: 'eq-master-smile' },
      { effect: 'reviver', mix: 65, presetId: 'rv-pop-radio' },
      { effect: 'compressor', mix: 75, presetId: 'cmp-pop-level' },
      { effect: 'stereo', mix: 85, presetId: 'st-pop-chorus' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),
  chain('indie-pop', 'pop', 'Indie Pop', 'Indie Pop',
    'Grain chaleureux, dynamique naturelle et clarté organique.',
    'Warm texture, natural dynamics and organic clarity.', '-10 LUFS', 0.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-warm-analog' },
      { effect: 'softclip', mix: 50, presetId: 'sc-pop-sheen' },
      { effect: 'compressor', mix: 65, presetId: 'cmp-master-glue' },
      { effect: 'limiter', mix: 100, presetId: 'lim-streaming-1tp' },
    ]),
  chain('synthpop', 'pop', 'Synthpop', 'Synthpop',
    'Brillance rétro-moderne, basse synthé stable et stéréo ample.',
    'Retro-modern shine, stable synth bass and wide stereo.', '-8.5 LUFS', 0.6, [
      { effect: 'eq', mix: 100, presetId: 'eq-air-sheen' },
      { effect: 'reviver', mix: 60, presetId: 'rv-pop-radio' },
      { effect: 'stereo', mix: 85, presetId: 'st-pop-chorus' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),
  chain('variete-fr', 'pop', 'Variété française', 'French Pop / Variété',
    'Voix au premier plan, chaleur orchestrale et dynamique élégante.',
    'Upfront vocals, warm arrangement and elegant dynamics.', '-10 LUFS', 0.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-pop-vocal' },
      { effect: 'deesser', mix: 60, presetId: 'ds-pop-female' },
      { effect: 'compressor', mix: 65, presetId: 'cmp-pop-level' },
      { effect: 'stereo', mix: 75, presetId: 'st-master-gentle' },
      { effect: 'maximizer', mix: 100, presetId: 'max-streaming-14' },
    ]),
  chain('chanson-fr', 'pop', 'Chanson française', 'French Chanson',
    'Respect maximal de l’interprétation vocale et des instruments acoustiques.',
    'Utmost respect for vocal nuance and acoustic accompaniment.', '-12 LUFS', 0.2, [
      { effect: 'eq', mix: 100, presetId: 'eq-voice-clarity' },
      { effect: 'compressor', mix: 55, presetId: 'cmp-transparent' },
      { effect: 'limiter', mix: 100, presetId: 'lim-acoustic-soft' },
    ]),
  chain('kpop', 'pop', 'K-Pop', 'K-Pop',
    'Production ultra-léchée, impact moderne et brillance cristalline.',
    'Ultra-polished production, crisp impact and crystal top end.', '-7.5 LUFS', 0.9, [
      { effect: 'eq', mix: 100, presetId: 'eq-edm-bright' },
      { effect: 'reviver', mix: 70, presetId: 'rv-pop-radio' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-pop-level' },
      { effect: 'stereo', mix: 85, presetId: 'st-pop-chorus' },
      { effect: 'maximizer', mix: 100, presetId: 'max-cd-loud' },
    ]),
  chain('jpop', 'pop', 'J-Pop', 'J-Pop',
    'Haute densité mélodique lisible, aigus propres et énergie constante.',
    'Clear dense arrangements, clean highs and steady energy.', '-8 LUFS', 0.8, [
      { effect: 'eq', mix: 100, presetId: 'eq-pop-vocal' },
      { effect: 'deesser', mix: 65, presetId: 'ds-harsh-cymbals' },
      { effect: 'compressor', mix: 75, presetId: 'cmp-pop-level' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),

  // =========================================================================
  // 4. JAZZ, BLUES, SOUL & REGGAE (11 styles)
  // =========================================================================
  chain('jazz', 'jazz-roots', 'Jazz Mastering', 'Jazz Mastering',
    'Préserve les nuances, la dynamique vivante et le naturel acoustique.',
    'Preserves musical nuances, lively dynamics and acoustic realism.', '-14 LUFS', 0.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-jazz-natural' },
      { effect: 'compressor', mix: 45, presetId: 'cmp-jazz-gentle' },
      { effect: 'stereo', mix: 60, presetId: 'st-master-gentle' },
      { effect: 'maximizer', mix: 100, presetId: 'max-acoustic-warm' },
    ]),
  chain('smooth-jazz', 'jazz-roots', 'Smooth Jazz', 'Smooth Jazz',
    'Velouté, basses rondes et brillance douce sur cuivres et claviers.',
    'Velvety warmth, round bass and gentle sheen on brass and keys.', '-12 LUFS', 0.2, [
      { effect: 'eq', mix: 100, presetId: 'eq-jazz-natural' },
      { effect: 'reviver', mix: 45, presetId: 'rv-analog-warmth' },
      { effect: 'compressor', mix: 55, presetId: 'cmp-jazz-gentle' },
      { effect: 'limiter', mix: 100, presetId: 'lim-streaming-1tp' },
    ]),
  chain('bebop', 'jazz-roots', 'Bebop', 'Bebop',
    'Attaque rapide des cymbales et contrebasse articulée sans écrasement.',
    'Crisp ride cymbals and articulate upright bass without squashing.', '-14 LUFS', 0.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-jazz-natural' },
      { effect: 'transient', mix: 45, presetId: 'tr-master-snap' },
      { effect: 'limiter', mix: 100, presetId: 'lim-acoustic-soft' },
    ]),
  chain('swing', 'jazz-roots', 'Swing / Big Band', 'Swing / Big Band',
    'Ampleur des cuivres, cohésion douce et profondeur de salle.',
    'Brass presence, gentle bus cohesion and natural room depth.', '-13 LUFS', 0.2, [
      { effect: 'eq', mix: 100, presetId: 'eq-warm-analog' },
      { effect: 'compressor', mix: 55, presetId: 'cmp-jazz-gentle' },
      { effect: 'reverb', mix: 25, presetId: 'rvb-master-room' },
      { effect: 'limiter', mix: 100, presetId: 'lim-acoustic-soft' },
    ]),
  chain('blues', 'jazz-roots', 'Blues', 'Blues',
    'Chaleur organique, grain de guitare expressif et dynamique authentique.',
    'Organic warmth, expressive guitar tone and authentic dynamics.', '-11.5 LUFS', 0.3, [
      { effect: 'eq', mix: 100, presetId: 'eq-warm-analog' },
      { effect: 'softclip', mix: 55, presetId: 'sc-warm-tape' },
      { effect: 'compressor', mix: 65, presetId: 'cmp-master-glue' },
      { effect: 'limiter', mix: 100, presetId: 'lim-streaming-1tp' },
    ]),
  chain('soul', 'jazz-roots', 'Soul', 'Soul',
    'Voix riche, chaleur analogique vintage et basse profonde.',
    'Rich vocals, vintage analog warmth and deep bass.', '-10.5 LUFS', 0.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-rnb-silky' },
      { effect: 'softclip', mix: 55, presetId: 'sc-warm-tape' },
      { effect: 'compressor', mix: 65, presetId: 'cmp-vocal-smooth' },
      { effect: 'maximizer', mix: 100, presetId: 'max-streaming-14' },
    ]),
  chain('funk', 'jazz-roots', 'Funk', 'Funk',
    'Groove claquant, basse slap précise et cohésion rythmique.',
    'Snappy groove, tight slap bass and rhythmic cohesion.', '-9.5 LUFS', 0.6, [
      { effect: 'eq', mix: 100, presetId: 'eq-master-smile' },
      { effect: 'transient', mix: 65, presetId: 'tr-pop-crisp' },
      { effect: 'compressor', mix: 75, presetId: 'cmp-hiphop-boom' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),
  chain('gospel', 'jazz-roots', 'Gospel', 'Gospel',
    'Chœurs amples, orgue chaleureux et dynamique puissante.',
    'Wide choirs, warm organ and uplifting dynamics.', '-10 LUFS', 0.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-pop-vocal' },
      { effect: 'compressor', mix: 65, presetId: 'cmp-master-glue' },
      { effect: 'stereo', mix: 80, presetId: 'st-pop-chorus' },
      { effect: 'maximizer', mix: 100, presetId: 'max-streaming-14' },
    ]),
  chain('reggae', 'jazz-roots', 'Reggae', 'Reggae',
    'Respecte la place royale de la basse et la profondeur naturelle du mix.',
    'Honors deep bass weight and natural mix depth.', '-10 LUFS', 0.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-reggae-dub' },
      { effect: 'bass-control', mix: 85, presetId: 'bc-reggae-deep' },
      { effect: 'compressor', mix: 65, presetId: 'cmp-master-glue' },
      { effect: 'stereo', mix: 75, presetId: 'st-mono-bass-wide' },
      { effect: 'limiter', mix: 100, presetId: 'lim-hiphop-smooth' },
    ]),
  chain('dub', 'jazz-roots', 'Dub', 'Dub',
    'Sub abyssal, chaleur bande et profondeur spatiale contrôlée.',
    'Abyssal sub, tape warmth and controlled spatial depth.', '-9.5 LUFS', 0.5, [
      { effect: 'eq', mix: 100, presetId: 'eq-reggae-dub' },
      { effect: 'bass-control', mix: 90, presetId: 'bc-reggae-deep' },
      { effect: 'softclip', mix: 65, presetId: 'sc-warm-tape' },
      { effect: 'stereo', mix: 80, presetId: 'st-mono-bass-wide' },
      { effect: 'limiter', mix: 100, presetId: 'lim-hiphop-smooth' },
    ]),
  chain('ska', 'jazz-roots', 'Ska', 'Ska',
    'Cuivres vifs, contretemps nets et basse bondissante.',
    'Lively horns, crisp offbeats and bouncy bass.', '-9.5 LUFS', 0.5, [
      { effect: 'eq', mix: 100, presetId: 'eq-master-smile' },
      { effect: 'transient', mix: 60, presetId: 'tr-pop-crisp' },
      { effect: 'compressor', mix: 70, presetId: 'cmp-master-glue' },
      { effect: 'maximizer', mix: 100, presetId: 'max-pop-radio' },
    ]),

  // =========================================================================
  // 5. ROCK, METAL, ACOUSTIQUE & CLASSIQUE (10 styles)
  // =========================================================================
  chain('rock', 'rock-acoustic', 'Rock', 'Rock',
    'Punch de batterie, guitares pleines et énergie de scène.',
    'Drum punch, full guitars and live stage energy.', '-8.5 LUFS', 0.8, [
      { effect: 'eq', mix: 100, presetId: 'eq-rock-punch' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-rock-bus' },
      { effect: 'stereo', mix: 80, presetId: 'st-rock-guitars' },
      { effect: 'maximizer', mix: 100, presetId: 'max-rock-arena' },
    ]),
  chain('hard-rock', 'rock-acoustic', 'Hard Rock', 'Hard Rock',
    'Mordant analogique, grosse caisse ferme et guitares larges.',
    'Analog bite, firm kick drum and wide guitars.', '-8 LUFS', 0.9, [
      { effect: 'eq', mix: 100, presetId: 'eq-rock-punch' },
      { effect: 'softclip', mix: 70, presetId: 'sc-rock-punch' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-rock-bus' },
      { effect: 'stereo', mix: 85, presetId: 'st-rock-guitars' },
      { effect: 'maximizer', mix: 100, presetId: 'max-rock-arena' },
    ]),
  chain('metal', 'rock-acoustic', 'Metal', 'Metal',
    'Gère la densité extrême et l’énergie des guitares sans sacrifier la lisibilité.',
    'Controls extreme guitar density and energy without losing clarity.', '-7 LUFS', 1.1, [
      { effect: 'eq', mix: 100, presetId: 'eq-metal-tight' },
      { effect: 'deesser', mix: 65, presetId: 'ds-rock-guitars' },
      { effect: 'compressor', mix: 85, presetId: 'cmp-metal-tight' },
      { effect: 'stereo', mix: 85, presetId: 'st-rock-guitars' },
      { effect: 'limiter', mix: 100, presetId: 'lim-rock-tight' },
    ]),
  chain('punk', 'rock-acoustic', 'Punk', 'Punk',
    'Énergie brute, attaque rapide et cohésion serrée.',
    'Raw energy, fast attack and tight cohesion.', '-7.5 LUFS', 1.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-rock-punch' },
      { effect: 'softclip', mix: 75, presetId: 'sc-rock-punch' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-rock-bus' },
      { effect: 'limiter', mix: 100, presetId: 'lim-rock-tight' },
    ]),
  chain('country', 'rock-acoustic', 'Country', 'Country',
    'Clarté des guitares acoustiques, voix proche et grave naturel.',
    'Crisp acoustic guitars, intimate vocals and natural low end.', '-10.5 LUFS', 0.3, [
      { effect: 'eq', mix: 100, presetId: 'eq-pop-vocal' },
      { effect: 'compressor', mix: 60, presetId: 'cmp-master-glue' },
      { effect: 'stereo', mix: 75, presetId: 'st-master-gentle' },
      { effect: 'maximizer', mix: 100, presetId: 'max-streaming-14' },
    ]),
  chain('folk', 'rock-acoustic', 'Folk', 'Folk',
    'Timbres boisés intacts, douceur vocale et dynamique respirante.',
    'Intact woody timbres, gentle vocals and breathable dynamics.', '-13 LUFS', 0.1, [
      { effect: 'eq', mix: 100, presetId: 'eq-warm-analog' },
      { effect: 'compressor', mix: 45, presetId: 'cmp-transparent' },
      { effect: 'limiter', mix: 100, presetId: 'lim-acoustic-soft' },
    ]),
  chain('acoustic', 'rock-acoustic', 'Acoustique', 'Acoustic',
    'Transparence maximale pour guitares, cordes et piano solo.',
    'Maximum transparency for acoustic guitars, strings and piano.', '-14 LUFS', 0.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-jazz-natural' },
      { effect: 'compressor', mix: 40, presetId: 'cmp-transparent' },
      { effect: 'maximizer', mix: 100, presetId: 'max-acoustic-warm' },
    ]),
  chain('classical', 'rock-acoustic', 'Classique', 'Classical',
    'Préservation intégrale des écarts dynamiques et protection crêtes douce.',
    'Full preservation of wide dynamic range with gentle peak safety.', '-18 LUFS', 0.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-classical-pure' },
      { effect: 'limiter', mix: 100, presetId: 'lim-acoustic-soft' },
    ]),
  chain('orchestral', 'rock-acoustic', 'Musique orchestrale', 'Orchestral & Score',
    'Profondeur cinématique, ampleur des cordes et tenue des fortissimos.',
    'Cinematic depth, wide strings and clean fortissimo handling.', '-15 LUFS', 0.0, [
      { effect: 'eq', mix: 100, presetId: 'eq-classical-pure' },
      { effect: 'compressor', mix: 45, presetId: 'cmp-transparent' },
      { effect: 'stereo', mix: 70, presetId: 'st-master-gentle' },
      { effect: 'limiter', mix: 100, presetId: 'lim-acoustic-soft' },
    ]),
  chain('world', 'rock-acoustic', 'Musique du monde', 'World Music',
    'Respecte les percussions acoustiques et instruments traditionnels.',
    'Honors acoustic percussion and traditional world instruments.', '-12 LUFS', 0.2, [
      { effect: 'eq', mix: 100, presetId: 'eq-jazz-natural' },
      { effect: 'transient', mix: 50, presetId: 'tr-master-snap' },
      { effect: 'compressor', mix: 55, presetId: 'cmp-master-glue' },
      { effect: 'maximizer', mix: 100, presetId: 'max-streaming-14' },
    ]),

  // =========================================================================
  // 6. MASTERING & STUDIO (5 utilitaires)
  // =========================================================================
  chain('streaming-14', 'studio', 'Streaming -14 LUFS', 'Streaming -14 LUFS',
    'Calibré pour Spotify, Apple Music et YouTube (-1.0 dBTP).',
    'Calibrated for Spotify, Apple Music and YouTube (-1.0 dBTP).', '-14 LUFS', 0.2, [
      { effect: 'eq', mix: 100, presetId: 'eq-master-smile' },
      { effect: 'compressor', mix: 65, presetId: 'cmp-master-glue' },
      { effect: 'limiter', mix: 100, presetId: 'lim-streaming-1tp' },
    ]),
  chain('transparent-master', 'studio', 'Master Transparent', 'Transparent Master',
    'Finition neutre et propre sans coloration audible.',
    'Clean transparent finish without audible coloration.', '-11 LUFS', 0.2, [
      { effect: 'compressor', mix: 55, presetId: 'cmp-transparent' },
      { effect: 'maximizer', mix: 100, presetId: 'max-transparent' },
    ]),
  chain('broadcast', 'studio', 'Radio & Broadcast', 'Radio & Broadcast',
    'Niveau régulier et plafond strict -1.0 dBTP conforme diffusion.',
    'Consistent loudness and strict -1.0 dBTP broadcast ceiling.', '-14 LUFS', 0.4, [
      { effect: 'eq', mix: 100, presetId: 'eq-voice-clarity' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-broadcast' },
      { effect: 'limiter', mix: 100, presetId: 'lim-broadcast-ebu' },
    ]),
  chain('podcast', 'studio', 'Podcast & Voix-Off', 'Podcast & Voiceover',
    'Voix claire, sibilances maîtrisées et volume confortable.',
    'Clear speech, controlled sibilance and comfortable loudness.', '-16 LUFS', 0.5, [
      { effect: 'eq', mix: 100, presetId: 'eq-voice-clarity' },
      { effect: 'deesser', mix: 80, presetId: 'ds-podcast-clean' },
      { effect: 'compressor', mix: 80, presetId: 'cmp-broadcast' },
      { effect: 'maximizer', mix: 100, presetId: 'max-podcast-voice' },
    ]),
  chain('dynamic-rescue', 'studio', 'Restauration dynamique', 'Dynamic Restoration',
    'Redonne vie et relief aux morceaux trop compressés ou anciens.',
    'Brings punch and life back to over-compressed tracks.', '-12 LUFS', 0.0, [
      { effect: 'unlimiter', mix: 85, presetId: 'unl-loudness-rescue' },
      { effect: 'reviver', mix: 55, presetId: 'rv-mp3-restore' },
      { effect: 'limiter', mix: 100, presetId: 'lim-safety-guard' },
    ]),
];
