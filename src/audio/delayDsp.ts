/**
 * Z-Delay — Cœur DSP partagé temps réel / hors ligne (LOT 3.3).
 *
 * Fonctionnalités V2.0 :
 * - Modes Off, Mono, Stereo et Ping-Pong.
 * - Synchro BPM (18 divisions musicales héritées de musicalDelay.ts) et temps libre en ms (1..2000 ms).
 * - Temps Gauche / Droite indépendants avec liaison Link G/D.
 * - Boucle de rétroaction réelle (Feedback 0..95 %) avec filtrage passe-haut et passe-bas.
 * - Saturation douce Tape (tanh) dans la boucle (chaleur + protection contre l'emballement).
 * - Ducking interne piloté par l'enveloppe Dry.
 * - Largeur stéréo M/S (0..200 %) et panoramique d'entrée (-100..+100 %).
 * - Aucun écrêtage dur systématique (coude doux uniquement au-delà de 0.96).
 *
 * Latence fixe : 0 échantillon.
 * Parité numérique exacte avec `src/audio/delayWorklet.ts`.
 */

import { DEFAULT_DIVISION, DELAY_DIVISIONS, type DelayMode } from './musicalDelay';

export type { DelayMode };

export interface DelaySettings {
  mode: DelayMode;
  /** true = division musicale synchronisée au BPM, false = temps libre en ms */
  syncBpm: boolean;
  /** Tempo de référence (BPM) utilisé lorsque syncBpm = true */
  bpm: number;
  /** Indice dans DELAY_DIVISIONS (0..17) pour le canal gauche (et droit si linkLR) */
  divisionL: number;
  /** Indice dans DELAY_DIVISIONS (0..17) pour le canal droit (si !linkLR) */
  divisionR: number;
  /** Temps libre canal gauche en ms (1..2000) */
  timeMsL: number;
  /** Temps libre canal droit en ms (1..2000) */
  timeMsR: number;
  /** Liaison des temps Gauche et Droite */
  linkLR: boolean;
  /** Rétroaction de la boucle : 0 .. 95 % */
  feedback: number;
  /** Filtre passe-haut dans la boucle : 20 .. 2000 Hz */
  lowCutHz: number;
  /** Filtre passe-bas dans la boucle : 800 .. 20000 Hz */
  highCutHz: number;
  /** Saturation douce bande dans la boucle : 0 .. 100 % */
  tapeDrive: number;
  /** Modulation lente de bande (Wow, ~0.55 Hz, ±3.5 ms) : 0 .. 100 % */
  wow?: number;
  /** Modulation rapide de bande (Flutter, ~6.2 Hz, ±0.45 ms) : 0 .. 100 % */
  flutter?: number;
  /** Atténuation automatique du Wet par le signal Dry : 0 .. 100 % */
  ducking: number;
  /** Largeur stéréo du signal Wet : 0 .. 200 % */
  width: number;
  /** Panoramique de départ : -100 .. +100 % */
  pan: number;
  /** Volume de l'effet (Wet) : 0 .. 100 % */
  wet: number;
  /** Mélange global de sortie (0 = signal sec bit-exact, 100 = comportement autonome) */
  globalMix?: number;
}

export const DEFAULT_DELAY_SETTINGS: DelaySettings = {
  mode: 'stereo',
  syncBpm: true,
  bpm: 120,
  divisionL: DEFAULT_DIVISION - 6, // 1/2 triolet (index 11 conservé pour rétrocompatibilité ; 1/4 droite = index 10)
  divisionR: DEFAULT_DIVISION - 6,
  timeMsL: 375,
  timeMsR: 375,
  linkLR: true,
  feedback: 42,
  lowCutHz: 120,
  highCutHz: 8000,
  tapeDrive: 15,
  wow: 0,
  flutter: 0,
  ducking: 0,
  width: 100,
  pan: 0,
  wet: 0,
  globalMix: 100,
};

export interface DelayRenderResult {
  channels: Float32Array[];
  tailSamples: number;
  maxWetPeak: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function sanitizeDelaySettings(raw?: Partial<DelaySettings> | Record<string, unknown>): DelaySettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const mode: DelayMode =
    r.mode === 'off' || r.mode === 'mono' || r.mode === 'stereo' || r.mode === 'ping-pong'
      ? r.mode
      : DEFAULT_DELAY_SETTINGS.mode;
  const maxDiv = DELAY_DIVISIONS.length - 1;
  const divL = Number.isFinite(Number(r.divisionL ?? r.division))
    ? clamp(Math.round(Number(r.divisionL ?? r.division)), 0, maxDiv)
    : DEFAULT_DELAY_SETTINGS.divisionL;
  const linkLR = typeof r.linkLR === 'boolean' ? r.linkLR : DEFAULT_DELAY_SETTINGS.linkLR;
  const divR = linkLR
    ? divL
    : Number.isFinite(Number(r.divisionR))
      ? clamp(Math.round(Number(r.divisionR)), 0, maxDiv)
      : divL;
  const timeMsL = Number.isFinite(Number(r.timeMsL))
    ? clamp(Number(r.timeMsL), 1, 2000)
    : DEFAULT_DELAY_SETTINGS.timeMsL;
  const timeMsR = linkLR
    ? timeMsL
    : Number.isFinite(Number(r.timeMsR))
      ? clamp(Number(r.timeMsR), 1, 2000)
      : timeMsL;

  // Rétrocompatibilité éventuelle depuis `repetitions` (0..16) -> feedback
  let fb = DEFAULT_DELAY_SETTINGS.feedback;
  if (Number.isFinite(Number(r.feedback))) {
    fb = clamp(Number(r.feedback), 0, 95);
  } else if (Number.isFinite(Number(r.repetitions))) {
    const reps = clamp(Number(r.repetitions), 0, 16);
    fb = reps <= 0 ? 0 : clamp(Math.round((1 - Math.pow(0.05, 1 / reps)) * 95), 0, 95);
  }

  return {
    mode,
    syncBpm: typeof r.syncBpm === 'boolean' ? r.syncBpm : DEFAULT_DELAY_SETTINGS.syncBpm,
    bpm: Number.isFinite(Number(r.bpm)) && Number(r.bpm) > 0 ? clamp(Number(r.bpm), 20, 320) : DEFAULT_DELAY_SETTINGS.bpm,
    divisionL: divL,
    divisionR: divR,
    timeMsL,
    timeMsR,
    linkLR,
    feedback: fb,
    lowCutHz: Number.isFinite(Number(r.lowCutHz)) ? clamp(Number(r.lowCutHz), 20, 2000) : DEFAULT_DELAY_SETTINGS.lowCutHz,
    highCutHz: Number.isFinite(Number(r.highCutHz)) ? clamp(Number(r.highCutHz), 800, 20000) : DEFAULT_DELAY_SETTINGS.highCutHz,
    tapeDrive: Number.isFinite(Number(r.tapeDrive)) ? clamp(Number(r.tapeDrive), 0, 100) : DEFAULT_DELAY_SETTINGS.tapeDrive,
    wow: Number.isFinite(Number(r.wow)) ? clamp(Number(r.wow), 0, 100) : 0,
    flutter: Number.isFinite(Number(r.flutter)) ? clamp(Number(r.flutter), 0, 100) : 0,
    ducking: Number.isFinite(Number(r.ducking)) ? clamp(Number(r.ducking), 0, 100) : DEFAULT_DELAY_SETTINGS.ducking,
    width: Number.isFinite(Number(r.width)) ? clamp(Number(r.width), 0, 200) : DEFAULT_DELAY_SETTINGS.width,
    pan: Number.isFinite(Number(r.pan)) ? clamp(Number(r.pan), -100, 100) : DEFAULT_DELAY_SETTINGS.pan,
    wet: Number.isFinite(Number(r.wet)) ? clamp(Number(r.wet), 0, 100) : DEFAULT_DELAY_SETTINGS.wet,
    globalMix:
      r.globalMix !== undefined && Number.isFinite(Number(r.globalMix))
        ? clamp(Number(r.globalMix), 0, 100)
        : 100,
  };
}

/** Calcule les temps de délai effectifs G/D en millisecondes (bornés à 1..2500 ms). */
export function resolveDelayTimesMs(s: DelaySettings): { msL: number; msR: number } {
  if (!s.syncBpm) {
    return {
      msL: clamp(s.timeMsL, 1, 2000),
      msR: clamp(s.linkLR ? s.timeMsL : s.timeMsR, 1, 2000),
    };
  }
  const bpm = clamp(s.bpm || 120, 20, 320);
  const beatMs = 60000 / bpm;
  const stepL = DELAY_DIVISIONS[clamp(s.divisionL, 0, DELAY_DIVISIONS.length - 1)] ?? DELAY_DIVISIONS[0];
  const stepR = s.linkLR
    ? stepL
    : (DELAY_DIVISIONS[clamp(s.divisionR, 0, DELAY_DIVISIONS.length - 1)] ?? stepL);
  return {
    msL: clamp(beatMs * stepL.beats, 1, 2500),
    msR: clamp(beatMs * stepR.beats, 1, 2500),
  };
}

/** Saturation douce Tape dans la boucle de feedback (prévient aussi tout emballement numérique). */
function tapeSaturate(x: number, driveNorm: number): number {
  const drive = 1 + driveNorm * 2.5;
  if (driveNorm <= 0.001) {
    // Protection anti-emballement douce même à tapeDrive = 0 (transparent jusqu'à ±0.95)
    const a = x < 0 ? -x : x;
    if (a <= 0.95) return x;
    return (x < 0 ? -1 : 1) * (0.95 + 0.05 * Math.tanh((a - 0.95) / 0.05));
  }
  return Math.tanh(x * drive) / Math.tanh(drive);
}

/** Coude doux de sécurité en sortie (aucun écrêtage dur systématique). */
function softOutputLimit(x: number): number {
  const a = x < 0 ? -x : x;
  if (a <= 0.96) return x;
  return (x < 0 ? -1 : 1) * (0.96 + 0.04 * Math.tanh((a - 0.96) / 0.04));
}

/**
 * Traitement hors ligne / export Z-Delay (parité stricte avec `delayWorklet.ts`).
 */
export function processDelay(
  channels: Float32Array[],
  sampleRate: number,
  rawSettings: Partial<DelaySettings> | Record<string, unknown>,
  options?: { wetOnly?: boolean; includeTail?: boolean; maxTailSamples?: number }
): DelayRenderResult {
  const n = channels[0]?.length ?? 0;
  if (!Number.isFinite(sampleRate) || sampleRate < 1 || channels.some((ch) => ch.length !== n)) {
    throw new Error('Paramètres audio invalides pour Z-Delay');
  }
  const s = sanitizeDelaySettings(rawSettings);
  const wetOnly = Boolean(options?.wetOnly);
  const gMix = clamp(s.globalMix ?? 100, 0, 100) / 100;
  if (n === 0 || s.mode === 'off' || s.wet <= 0.001 || gMix <= 0) {
    return {
      channels: channels.map((ch) => (wetOnly ? new Float32Array(n) : new Float32Array(ch))),
      tailSamples: 0,
      maxWetPeak: 0,
    };
  }

  const { msL, msR } = resolveDelayTimesMs(s);
  const delayL = Math.max(1, (msL * sampleRate) / 1000);
  const delayR = Math.max(1, (msR * sampleRate) / 1000);
  const wowDepthSamples = ((s.wow ?? 0) / 100) * 0.0035 * sampleRate;
  const flutterDepthSamples = ((s.flutter ?? 0) / 100) * 0.00045 * sampleRate;
  const maxModSamples = Math.ceil(wowDepthSamples + flutterDepthSamples) + 4;
  const maxDelay = Math.ceil(Math.max(delayL, delayR)) + maxModSamples + 8;

  const wowInc = (2 * Math.PI * 0.55) / sampleRate;
  const flutterInc = (2 * Math.PI * 6.2) / sampleRate;
  let wowPhase = 0;
  let flutterPhase = 0;

  const fb = clamp(s.feedback, 0, 95) / 100;
  const wetGain = s.wet / 100;
  const pan = clamp(s.pan, -100, 100) / 100;
  const inPanL = pan <= 0 ? 1 : 1 - pan;
  const inPanR = pan >= 0 ? 1 : 1 + pan;
  const widthScale = s.width / 100;
  const tapeNorm = s.tapeDrive / 100;
  const duckAmt = s.ducking / 100;

  // Calcul de la queue si includeTail = true (mode autonome)
  let tailSamples = 0;
  if (options?.includeTail) {
    const maxStepSec = Math.max(msL, msR) / 1000;
    const estRepeats = fb > 0.01 ? Math.min(24, Math.ceil(Math.log(0.002) / Math.log(fb))) : 1;
    const rawTail = Math.ceil(sampleRate * maxStepSec * (estRepeats + 1));
    const cap = Number.isFinite(options.maxTailSamples) ? Math.max(0, Math.floor(options.maxTailSamples!)) : Math.round(sampleRate * 8);
    tailSamples = Math.min(rawTail, cap);
  }
  const total = n + tailSamples;

  // Sortie stéréo si l'entrée est stéréo ou si ping-pong / pan != 0
  const outChannels = channels.length >= 2 || s.mode === 'ping-pong' || Math.abs(pan) > 1e-4 ? 2 : 1;
  const out = Array.from({ length: outChannels }, () => new Float32Array(total));

  // Lignes de délai circulaires (taille puissance de 2)
  let ringSize = 16;
  while (ringSize < maxDelay + 16) ringSize <<= 1;
  const mask = ringSize - 1;
  const bufL = new Float32Array(ringSize);
  const bufR = new Float32Array(ringSize);
  let writePos = 0;

  const readFrac = (buf: Float32Array, d: number) => {
    const p = writePos - d;
    const base = Math.floor(p);
    const f = p - base;
    const i0 = base & mask;
    const i1 = (base + 1) & mask;
    return buf[i0] * (1 - f) + buf[i1] * f;
  };

  // Filtres 1-pôle HP (lowCutHz) et LP (highCutHz) dans la boucle de feedback
  const hpA = Math.exp((-2 * Math.PI * Math.min(s.lowCutHz, sampleRate * 0.45)) / sampleRate);
  const lpA = Math.exp((-2 * Math.PI * Math.min(s.highCutHz, sampleRate * 0.45)) / sampleRate);
  let hpStateL = 0, hpPrevL = 0, lpStateL = 0;
  let hpStateR = 0, hpPrevR = 0, lpStateR = 0;

  // Enveloppe de ducking sur le signal Dry (attaque 5 ms, relâchement 180 ms)
  const duckAtk = Math.exp(-1 / Math.max(1, sampleRate * 0.005));
  const duckRel = Math.exp(-1 / Math.max(1, sampleRate * 0.180));
  let duckEnv = 0;
  let maxWetPeak = 0;

  const hasStereoIn = channels.length >= 2;
  const inL = channels[0];
  const inR = hasStereoIn ? channels[1] : channels[0];

  for (let i = 0; i < total; i++) {
    const dryL = i < n ? inL[i] : 0;
    const dryR = i < n ? inR[i] : 0;

    // Enveloppe Dry pour le ducking
    const dryPeak = Math.max(dryL < 0 ? -dryL : dryL, dryR < 0 ? -dryR : dryR);
    const dCoeff = dryPeak > duckEnv ? duckAtk : duckRel;
    duckEnv = dCoeff * duckEnv + (1 - dCoeff) * dryPeak;
    const duckGain = duckAmt > 0 ? 1 / (1 + duckEnv * duckAmt * 6.0) : 1;

    // Lecture des têtes de délai (avec modulation Wow/Flutter si active)
    let modL = 0;
    let modR = 0;
    if (wowDepthSamples > 1e-6 || flutterDepthSamples > 1e-6) {
      modL = Math.sin(wowPhase) * wowDepthSamples + Math.sin(flutterPhase) * flutterDepthSamples;
      modR = Math.sin(wowPhase + 1.5707963267948966) * wowDepthSamples + Math.sin(flutterPhase + 1.0471975511965976) * flutterDepthSamples;
      wowPhase += wowInc;
      if (wowPhase > 6.283185307179586) wowPhase -= 6.283185307179586;
      flutterPhase += flutterInc;
      if (flutterPhase > 6.283185307179586) flutterPhase -= 6.283185307179586;
    }
    const maxSafeDelay = ringSize - 8;
    const effDelayL = Math.max(1, Math.min(maxSafeDelay, delayL + modL));
    const effDelayR = Math.max(1, Math.min(maxSafeDelay, delayR + modR));
    const tapL = readFrac(bufL, effDelayL);
    const tapR = readFrac(bufR, effDelayR);

    // Filtrage HP + LP + Saturation Tape dans la boucle
    hpStateL = hpA * (hpStateL + tapL - hpPrevL);
    hpPrevL = tapL;
    lpStateL = (1 - lpA) * hpStateL + lpA * lpStateL;
    const fbL = tapeSaturate(lpStateL * fb, tapeNorm);

    hpStateR = hpA * (hpStateR + tapR - hpPrevR);
    hpPrevR = tapR;
    lpStateR = (1 - lpA) * hpStateR + lpA * lpStateR;
    const fbR = tapeSaturate(lpStateR * fb, tapeNorm);

    // Injection selon le mode (Mono / Stereo / Ping-Pong)
    let injL = 0;
    let injR = 0;
    if (s.mode === 'mono') {
      const monoIn = 0.5 * (dryL + dryR);
      injL = monoIn * inPanL + fbL;
      injR = monoIn * inPanR + fbR;
    } else if (s.mode === 'ping-pong') {
      const monoIn = 0.5 * (dryL + dryR);
      // Départ alterné strict G -> D -> G (pan <= 0) ou D -> G -> D (pan > 0)
      const seedL = pan <= 0 ? monoIn : 0;
      const seedR = pan > 0 ? monoIn : 0;
      injL = seedL + fbR;
      injR = seedR + fbL;
    } else {
      // 'stereo'
      injL = dryL * inPanL + fbL;
      injR = dryR * inPanR + fbR;
    }

    bufL[writePos] = Number.isFinite(injL) ? injL : 0;
    bufR[writePos] = Number.isFinite(injR) ? injR : 0;
    writePos = (writePos + 1) & mask;

    // Largeur stéréo M/S + Ducking sur la sortie Wet
    let wL = tapL;
    let wR = tapR;
    if (outChannels === 2) {
      const mid = 0.5 * (wL + wR);
      const side = 0.5 * (wL - wR) * widthScale;
      wL = (mid + side) * wetGain * duckGain;
      wR = (mid - side) * wetGain * duckGain;
    } else {
      wL = wL * wetGain * duckGain;
    }

    const wp = Math.max(Math.abs(wL), outChannels === 2 ? Math.abs(wR) : 0);
    if (wp > maxWetPeak) maxWetPeak = wp;

    const yL = wetOnly ? wL : dryL + wL;
    const procL = Number.isFinite(yL) ? softOutputLimit(yL) : 0;
    out[0][i] = wetOnly ? procL * gMix : gMix >= 1 ? procL : dryL * (1 - gMix) + procL * gMix;
    if (outChannels === 2) {
      const yR = wetOnly ? wR : dryR + wR;
      const procR = Number.isFinite(yR) ? softOutputLimit(yR) : 0;
      out[1][i] = wetOnly ? procR * gMix : gMix >= 1 ? procR : dryR * (1 - gMix) + procR * gMix;
    }
  }

  return { channels: out, tailSamples, maxWetPeak };
}

/**
 * Applique Z-Delay à la plage [rangeStart, rangeEnd) d'un document en mode autonome :
 * - En fin de document, prolonge proprement le rendu pour préserver les répétitions.
 * - Sur une sélection partielle, mélange la queue wet sur la suite sans décaler les échantillons suivants.
 * - À l'état neutre, retourne une copie strictement bit-exacte de même longueur.
 */
export function applyDelayToDocumentRange(
  docChannels: Float32Array[],
  sampleRate: number,
  rangeStart: number,
  rangeEnd: number,
  rawSettings: Partial<DelaySettings> | Record<string, unknown>
): { channels: Float32Array[]; tailSamples: number } {
  const docLen = docChannels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(docLen, Math.floor(rangeStart)));
  const end = Math.max(start, Math.min(docLen, Math.floor(rangeEnd)));
  const selLen = end - start;
  const selection = docChannels.map((ch) => ch.subarray(start, end));
  const res = processDelay(selection, sampleRate, rawSettings, { includeTail: true });
  const outCount = Math.max(docChannels.length, res.channels.length);
  const resLen = res.channels[0]?.length ?? selLen;
  const targetLen = Math.max(docLen, start + resLen);

  const channels = Array.from({ length: outCount }, (_, c) => {
    const base = docChannels[c] ?? docChannels[0] ?? new Float32Array(0);
    const full = new Float32Array(targetLen);
    if (base.length > 0) full.set(base, 0);
    const wetCh = res.channels[c] ?? res.channels[0];
    if (wetCh && selLen > 0) {
      full.set(wetCh.subarray(0, selLen), start);
    }
    if (wetCh && resLen > selLen) {
      for (let i = selLen; i < resLen; i++) {
        const destIdx = start + i;
        const tailVal = wetCh[i];
        if (destIdx < docLen) {
          const summed = full[destIdx] + tailVal;
          full[destIdx] = Math.abs(summed) <= 0.96 ? summed : softOutputLimit(summed);
        } else {
          full[destIdx] = tailVal;
        }
      }
    }
    return full;
  });

  return { channels, tailSamples: res.tailSamples };
}
