export interface KickRefineOptions {
  searchBeforeMs?: number;
  searchAfterMs?: number;
  floorWindowMs?: number;
  thresholdRatio?: number;
  maxShiftMs?: number;
}

/**
 * Recale chaque kick au tout debut de son attaque, a l'echantillon pres.
 * Pour chaque repere : enveloppe rectifiee a attaque tres rapide (~0,2 ms), recherche de la crete
 * dans [-before, +after], mesure du plancher avant l'attaque, puis recul depuis la crete jusqu'au
 * franchissement d'un seuil bas (plancher + ratio x (crete - plancher)).
 */
export function refineKickAttacks(
  channels: Float32Array[],
  sampleRate: number,
  kickSamples: number[],
  options: KickRefineOptions = {}
): number[] {
  const total = channels[0]?.length ?? 0;
  if (total === 0 || sampleRate <= 0 || kickSamples.length === 0) return kickSamples.slice();

  const ms = (v: number) => Math.max(1, Math.round((sampleRate * v) / 1000));
  const before = ms(options.searchBeforeMs ?? 12);
  const after = ms(options.searchAfterMs ?? 25);
  const floorWin = ms(options.floorWindowMs ?? 20);
  const maxShift = ms(options.maxShiftMs ?? 15);
  const ratio = options.thresholdRatio ?? 0.12;
  const warm = ms(10);
  const aAtk = 1 - Math.exp(-1 / (0.0002 * sampleRate));
  const aRel = 1 - Math.exp(-1 / (0.003 * sampleRate));
  const nCh = channels.length;

  const refined: number[] = [];
  for (const kick of kickSamples) {
    const s = Math.round(kick);
    const lo = Math.max(0, s - before - floorWin - warm);
    const hi = Math.min(total, s + after);
    if (hi - lo < 8) {
      refined.push(s);
      continue;
    }

    const env = new Float32Array(hi - lo);
    let e = 0;
    for (let i = lo; i < hi; i++) {
      let m = 0;
      for (let c = 0; c < nCh; c++) m += channels[c][i];
      const a = Math.abs(m / nCh);
      e += (a > e ? aAtk : aRel) * (a - e);
      env[i - lo] = e;
    }

    const searchLo = Math.max(lo, s - before) - lo;
    const searchHi = hi - lo;
    let crest = searchLo;
    for (let i = searchLo; i < searchHi; i++) if (env[i] > env[crest]) crest = i;
    const crestVal = env[crest];

    const floorEnd = Math.max(1, searchLo);
    const floorStart = Math.max(Math.min(warm, floorEnd - 1), floorEnd - floorWin);
    let floor = 0;
    let n = 0;
    for (let i = floorStart; i < floorEnd; i++) {
      floor += env[i];
      n++;
    }
    floor = n > 0 ? floor / n : 0;

    if (crestVal < floor * 1.5 + 1e-5) {
      refined.push(s);
      continue;
    }

    const threshold = floor + ratio * (crestVal - floor);
    let i = crest;
    while (i > searchLo && env[i] > threshold) i--;
    let sample = lo + i + 1;
    sample = Math.min(s + maxShift, Math.max(s - maxShift, sample));
    refined.push(Math.min(total - 1, Math.max(0, sample)));
  }

  for (let k = 1; k < refined.length; k++) {
    if (refined[k] <= refined[k - 1]) refined[k] = refined[k - 1] + 1;
  }
  return refined;
}
