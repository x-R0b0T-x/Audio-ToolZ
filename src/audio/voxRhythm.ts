/**
 * Z-VoX — Synchronisation musicale & subdivisions rythmiques (V2.1).
 *
 * Modèle de référence interne : Z-Delay (`src/audio/musicalDelay.ts`), étendu aux
 * 22 valeurs rythmiques demandées :
 * - Normales (9) : 4/1, 2/1, 1/1, 1/2, 1/4, 1/8, 1/16, 1/32, 1/64
 * - Pointées (7, D = ×1,5) : 1/1D, 1/2D, 1/4D, 1/8D, 1/16D, 1/32D, 1/64D
 * - Triolets (6, T = ×2/3) : 1/1T, 1/2T, 1/4T, 1/8T, 1/16T, 1/32T
 *
 * Module pur et isolé — Z-Delay reste strictement intact.
 */

export type VoxTimeSignature = '4/4' | '3/4' | '6/8' | '2/4' | '5/4' | '7/8';
export type VoxDivisionGroup = 'normal' | 'dotted' | 'triplet';

export interface VoxDivisionEntry {
  id: string;
  code: string;
  group: VoxDivisionGroup;
  labelFr: string;
  labelEn: string;
  /** Durée en noires (beats 4/4) avant ajustement de signature pour 2/1 et 4/1 */
  quarterBeats: number;
  isMultiBar?: boolean;
  bars?: number;
}

export const VOX_TIME_SIGNATURES: readonly VoxTimeSignature[] = [
  '4/4',
  '3/4',
  '6/8',
  '2/4',
  '5/4',
  '7/8',
];

export const VOX_DIVISIONS: readonly VoxDivisionEntry[] = [
  // Normales (9)
  { id: '4/1', code: '4/1', group: 'normal', labelFr: '4/1 (4 mesures)', labelEn: '4/1 (4 bars)', quarterBeats: 16, isMultiBar: true, bars: 4 },
  { id: '2/1', code: '2/1', group: 'normal', labelFr: '2/1 (2 mesures)', labelEn: '2/1 (2 bars)', quarterBeats: 8, isMultiBar: true, bars: 2 },
  { id: '1/1', code: '1/1', group: 'normal', labelFr: '1/1 (ronde)', labelEn: '1/1 (whole)', quarterBeats: 4 },
  { id: '1/2', code: '1/2', group: 'normal', labelFr: '1/2 (blanche)', labelEn: '1/2 (half)', quarterBeats: 2 },
  { id: '1/4', code: '1/4', group: 'normal', labelFr: '1/4 (noire)', labelEn: '1/4 (quarter)', quarterBeats: 1 },
  { id: '1/8', code: '1/8', group: 'normal', labelFr: '1/8 (croche)', labelEn: '1/8 (eighth)', quarterBeats: 0.5 },
  { id: '1/16', code: '1/16', group: 'normal', labelFr: '1/16 (double)', labelEn: '1/16 (sixteenth)', quarterBeats: 0.25 },
  { id: '1/32', code: '1/32', group: 'normal', labelFr: '1/32 (triple)', labelEn: '1/32 (32nd)', quarterBeats: 0.125 },
  { id: '1/64', code: '1/64', group: 'normal', labelFr: '1/64 (quadruple)', labelEn: '1/64 (64th)', quarterBeats: 0.0625 },

  // Pointées — D = ×1,5 (7)
  { id: '1/1D', code: '1/1D', group: 'dotted', labelFr: '1/1D (pointée ×1,5)', labelEn: '1/1D (dotted ×1.5)', quarterBeats: 4 * 1.5 },
  { id: '1/2D', code: '1/2D', group: 'dotted', labelFr: '1/2D (pointée ×1,5)', labelEn: '1/2D (dotted ×1.5)', quarterBeats: 2 * 1.5 },
  { id: '1/4D', code: '1/4D', group: 'dotted', labelFr: '1/4D (pointée ×1,5)', labelEn: '1/4D (dotted ×1.5)', quarterBeats: 1 * 1.5 },
  { id: '1/8D', code: '1/8D', group: 'dotted', labelFr: '1/8D (pointée ×1,5)', labelEn: '1/8D (dotted ×1.5)', quarterBeats: 0.5 * 1.5 },
  { id: '1/16D', code: '1/16D', group: 'dotted', labelFr: '1/16D (pointée ×1,5)', labelEn: '1/16D (dotted ×1.5)', quarterBeats: 0.25 * 1.5 },
  { id: '1/32D', code: '1/32D', group: 'dotted', labelFr: '1/32D (pointée ×1,5)', labelEn: '1/32D (dotted ×1.5)', quarterBeats: 0.125 * 1.5 },
  { id: '1/64D', code: '1/64D', group: 'dotted', labelFr: '1/64D (pointée ×1,5)', labelEn: '1/64D (dotted ×1.5)', quarterBeats: 0.0625 * 1.5 },

  // Triolets — T = ×2/3 (6)
  { id: '1/1T', code: '1/1T', group: 'triplet', labelFr: '1/1T (triolet ×2/3)', labelEn: '1/1T (triplet ×2/3)', quarterBeats: (4 * 2) / 3 },
  { id: '1/2T', code: '1/2T', group: 'triplet', labelFr: '1/2T (triolet ×2/3)', labelEn: '1/2T (triplet ×2/3)', quarterBeats: (2 * 2) / 3 },
  { id: '1/4T', code: '1/4T', group: 'triplet', labelFr: '1/4T (triolet ×2/3)', labelEn: '1/4T (triplet ×2/3)', quarterBeats: (1 * 2) / 3 },
  { id: '1/8T', code: '1/8T', group: 'triplet', labelFr: '1/8T (triolet ×2/3)', labelEn: '1/8T (triplet ×2/3)', quarterBeats: (0.5 * 2) / 3 },
  { id: '1/16T', code: '1/16T', group: 'triplet', labelFr: '1/16T (triolet ×2/3)', labelEn: '1/16T (triplet ×2/3)', quarterBeats: (0.25 * 2) / 3 },
  { id: '1/32T', code: '1/32T', group: 'triplet', labelFr: '1/32T (triolet ×2/3)', labelEn: '1/32T (triplet ×2/3)', quarterBeats: (0.125 * 2) / 3 },
];

/** Subdivisions adaptées aux LFO de modulation (Chorus / Phaser) : 4/1 → 1/16. */
export const VOX_MOD_DIVISIONS: readonly VoxDivisionEntry[] = VOX_DIVISIONS.filter(
  (d) => !['1/32', '1/64', '1/32D', '1/64D', '1/32T'].includes(d.id)
);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function getVoxBarQuarterBeats(signature: VoxTimeSignature = '4/4'): number {
  const [numStr, denStr] = signature.split('/');
  const num = Number(numStr) || 4;
  const den = Number(denStr) || 4;
  return num * (4 / den);
}

export function findVoxDivision(divisionId: string): VoxDivisionEntry {
  return VOX_DIVISIONS.find((d) => d.id === divisionId) ?? VOX_DIVISIONS.find((d) => d.id === '1/4')!;
}

/**
 * Convertit une subdivision rythmique Z-VoX en millisecondes exactes.
 * - Pointée (`D`) : durée binaire × 1,5
 * - Triolet (`T`) : durée binaire × 2/3
 * - Multi-mesures (`2/1`, `4/1`) : respecte la signature rythmique
 */
export function voxDivisionToMs(
  divisionId: string,
  bpm: number,
  signature: VoxTimeSignature = '4/4'
): number {
  const safeBpm = clamp(Number.isFinite(bpm) && bpm > 0 ? bpm : 120, 20, 320);
  const entry = findVoxDivision(divisionId);
  const beats = entry.isMultiBar && entry.bars
    ? entry.bars * getVoxBarQuarterBeats(signature)
    : entry.quarterBeats;
  return (60_000 / safeBpm) * beats;
}

/** Convertit une subdivision rythmique en fréquence LFO (Hz) bornée à [0,05 ; 12] Hz pour Chorus/Phaser. */
export function voxDivisionToLfoHz(
  divisionId: string,
  bpm: number,
  signature: VoxTimeSignature = '4/4'
): number {
  const ms = Math.max(1, voxDivisionToMs(divisionId, bpm, signature));
  return clamp(1000 / ms, 0.05, 12);
}

export interface ResolvedVoxDelayMs {
  rawMs: number;
  effectiveMs: number;
  clamped: boolean;
}

/** Résout la durée réelle du Delay Z-VoX bornée à [1 ; 2000] ms (limite tampon `delayDsp.ts` / `delayWorklet.ts`). */
export function resolveVoxDelayMs(
  params: { sync?: boolean; divisionId?: string; timeMs?: number },
  bpm: number,
  signature: VoxTimeSignature = '4/4'
): ResolvedVoxDelayMs {
  const rawMs = params.sync
    ? voxDivisionToMs(params.divisionId ?? '1/4', bpm, signature)
    : clamp(Number(params.timeMs ?? 180) || 180, 1, 2000);
  const effectiveMs = clamp(rawMs, 1, 2000);
  return { rawMs, effectiveMs, clamped: rawMs > 2000.01 };
}

export function formatVoxMs(ms: number): string {
  if (!Number.isFinite(ms)) return '0 ms';
  return ms >= 100 ? `${Math.round(ms)} ms` : `${ms.toFixed(1)} ms`;
}
