const ORDER = 16;
const BLOCK = 2048;
const SUB = 256;
const ONSET_RATIO = 1.6;
export const MIN_SAMPLES = 4000;
export const DEFAULTS = Object.freeze({
  tolerance: 1000,
  maxMs: 5,
  passes: 3,
  stereoVinyl: true,
  popStrength: 0,
  decrackle: 0,
});

function levinson(r, p) {
  const a = new Float64Array(p + 1);
  a[0] = 1;
  const tmp = new Float64Array(p + 1);
  let err = r[0];
  if (!(err > 0)) return a;
  for (let i = 1; i <= p; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / err;
    tmp.set(a);
    for (let j = 1; j < i; j++) a[j] = tmp[j] + k * tmp[i - j];
    a[i] = k;
    err *= 1 - k * k;
    if (!(err > 1e-12 * r[0])) break;
  }
  return a;
}

function autocorrelate(x, start, end, p, r) {
  const n = end - start;
  if (n <= p) return;
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    w[i] = x[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n));
  }
  for (let k = 0; k <= p; k++) {
    let s = 0;
    for (let i = 0; i + k < n; i++) s += w[i] * w[i + k];
    r[k] += s;
  }
}

function lpcFromSegments(x, segments, p) {
  const r = new Float64Array(p + 1);
  for (const [a, b] of segments) autocorrelate(x, a, b, p, r);
  r[0] = r[0] * 1.0001 + 1e-12;
  return levinson(r, p);
}

function median(values) {
  const sorted = Float64Array.from(values).sort();
  return sorted[sorted.length >> 1] || 0;
}

// |e| d'un bruit gaussien : premier quartile = 0,3186 sigma.
const QUARTILE_SCALE = 1 / 0.3186;

function quantile(values, q) {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.floor((sorted.length - 1) * q)] || 0;
}

function rms(x, a, b) {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
}

function peakAbs(x, a, b) {
  let m = 0;
  for (let i = a; i < b; i++) {
    const v = Math.abs(x[i]);
    if (v > m) m = v;
  }
  return m;
}

function computeLpcResidual(x, p) {
  const length = x.length;
  const residualAll = new Float64Array(length);
  const blockSigma = new Float64Array(Math.ceil(length / BLOCK));

  for (let start = 0; start < length; start += BLOCK) {
    const end = Math.min(length, start + BLOCK);
    const a0 = Math.max(0, start - BLOCK / 2);
    const a1 = Math.min(length, end + BLOCK / 2);
    if (a1 - a0 < p * 4) continue;
    const a = lpcFromSegments(x, [[a0, a1]], p);
    const residual = new Float64Array(end - start);
    for (let n = start; n < end; n++) {
      if (n < p) continue;
      let acc = 0;
      for (let j = 0; j <= p; j++) acc += a[j] * x[n - j];
      residual[n - start] = Math.abs(acc);
    }
    blockSigma[start / BLOCK] = Math.max(1.4826 * median(residual), 1e-4);
    residualAll.set(residual, start);
  }
  return { residualAll, blockSigma };
}

export function detectClicks(x, rate, options = {}, stereoCtx = null) {
  const tolerance = options.tolerance ?? DEFAULTS.tolerance;
  const maxMs = options.maxMs ?? DEFAULTS.maxMs;
  const p = ORDER;
  const length = x.length;
  if (length < MIN_SAMPLES) return [];

  const factor = Math.max(3, tolerance / 100);
  const maxLength = Math.max(2, Math.round((rate * maxMs) / 1000)) + p;
  const guard = Math.max(16, Math.round(rate * 0.003));
  const flags = new Uint8Array(length);
  const { residualAll, blockSigma } = stereoCtx?.self ?? computeLpcResidual(x, p);
  const otherRes = stereoCtx?.other?.residualAll ?? null;
  const otherSigma = stereoCtx?.other?.blockSigma ?? null;

  const subCount = Math.ceil(length / SUB);
  const subSigma = new Float64Array(subCount);
  for (let k = 0; k < subCount; k++) {
    subSigma[k] = QUARTILE_SCALE * quantile(residualAll.subarray(k * SUB, Math.min(length, (k + 1) * SUB)), 0.25);
  }
  const seeds = new Uint8Array(length);
  const asymmetricSeeds = new Uint8Array(length);
  for (let i = p; i < length; i++) {
    const bIdx = (i / BLOCK) | 0;
    const block = blockSigma[bIdx];
    const rVal = residualAll[i];
    // Stereo vinyl groove-wall asymmetry check: dust/scratches often hit one wall (L or R) much harder
    // than the other, whereas real musical drums/snare hits produce correlated residuals on both channels.
    let isAsymmetricVinyl = false;
    if (otherRes && otherSigma) {
      const oVal = otherRes[i];
      const oBlock = otherSigma[bIdx] || block;
      if (rVal > factor * 0.68 * block && oVal < Math.max(rVal * 0.42, oBlock * 2.4)) {
        isAsymmetricVinyl = true;
      }
    }
    if (!(rVal > factor * block || isAsymmetricVinyl)) continue;
    flags[i] = 1;
    const k = (i / SUB) | 0;
    const local = Math.max(subSigma[k], k > 0 ? subSigma[k - 1] : 0, k + 1 < subCount ? subSigma[k + 1] : 0);
    if (rVal > factor * Math.max(block, local) || (isAsymmetricVinyl && rVal > factor * 0.68 * Math.max(block, local))) {
      seeds[i] = 1;
      if (isAsymmetricVinyl) asymmetricSeeds[i] = 1;
    }
  }

  const regions = [];
  let n = 0;
  while (n < length) {
    if (!flags[n]) {
      n++;
      continue;
    }
    let first = n;
    let last = n;
    let gap = 0;
    let seeded = false;
    let isAsym = false;
    while (n < length && gap <= p + 2) {
      if (flags[n]) {
        last = n;
        gap = 0;
        if (seeds[n]) seeded = true;
        if (asymmetricSeeds[n]) isAsym = true;
      } else {
        gap++;
      }
      n++;
    }
    if (!seeded) continue;

    const spread = Math.round((last - first) * 0.1);
    const begin = Math.max(p, first - 1);
    const finish = Math.min(length - 1, last + 2 + spread);
    if (finish < begin) continue;

    const width = finish - begin + 1;
    if (width > maxLength) continue;

    if (!isAsym) {
      const postWindowEnd = Math.min(length, finish + 1 + Math.max(guard * 3, Math.round(rate * 0.012)));
      const preWindowStart = Math.max(0, begin - Math.max(guard, Math.round(rate * 0.004)));
      const postPeak = peakAbs(x, finish + 1, postWindowEnd);
      const prePeak = peakAbs(x, preWindowStart, begin);
      const regionPeak = peakAbs(x, begin, finish + 1);
      if (
        width > Math.max(6, Math.round(rate * 0.0012)) &&
        postPeak > regionPeak * 0.55 &&
        postPeak > prePeak * 1.4
      ) {
        continue;
      }

      if (begin - guard >= 0 && finish + 1 + guard <= length) {
        const before = rms(x, begin - guard, begin);
        const after = rms(x, finish + 1, finish + 1 + guard);
        const ratio = (before + 1e-6) / (after + 1e-6);
        if (ratio > 6 || ratio < 1 / 6) continue;
      }

      // Attaque musicale : après un clic, le signal reprend son cours ; après
      // un kick, un clap ou une snare, le niveau reste nettement plus haut.
      const tail = Math.round(rate * 0.001);
      const span = Math.round(rate * 0.01);
      if (begin - span >= 0 && finish + 1 + tail + span <= length) {
        const before = rms(x, begin - span, begin);
        const after = rms(x, finish + 1 + tail, finish + 1 + tail + span);
        if (after > before * ONSET_RATIO + 1e-4) continue;
      }
    }

    regions.push({ start: begin, end: finish });
  }

  return regions;
}

/**
 * Low-frequency vinyl pop / deep-scratch thump detector (40..700 Hz):
 * Catches dull cartridge-bounce pops (4..24 ms) that narrow HF LPC misses, while
 * rejecting real musical kicks (which sustain a long low-end tail after the onset).
 */
function detectLowPops(x, rate, strength, maxMs) {
  if (!(strength > 0) || x.length < MIN_SAMPLES) return [];
  const n = x.length;
  const aHi = 1 - Math.exp((-2 * Math.PI * 700) / rate);
  const aLo = 1 - Math.exp((-2 * Math.PI * 35) / rate);
  const band = new Float64Array(n);
  let yHi = 0;
  let yLo = 0;
  for (let i = 0; i < n; i++) {
    const v = x[i];
    yHi += aHi * (v - yHi);
    yLo += aLo * (v - yLo);
    band[i] = yHi - yLo;
  }

  // 2nd derivative of the low band highlights abrupt cartridge-bounce impulses
  const d2 = new Float64Array(n);
  for (let i = 2; i < n; i++) {
    d2[i] = Math.abs(band[i] - 2 * band[i - 1] + band[i - 2]);
  }

  const threshMult = 11.5 - (Math.min(100, Math.max(0, strength)) / 100) * 6.5; // 11.5 -> 5.0
  const maxWidth = Math.max(16, Math.round((rate * Math.max(maxMs, 8)) / 1000));
  const regions = [];
  const win = Math.round(rate * 0.035);

  for (let start = 0; start < n; start += BLOCK) {
    const end = Math.min(n, start + BLOCK);
    const med = 1.4826 * median(d2.subarray(start, end));
    const thr = Math.max(med * threshMult, 1e-4);
    let i = start;
    while (i < end) {
      if (d2[i] <= thr) {
        i++;
        continue;
      }
      const first = i;
      let last = i;
      let gap = 0;
      while (i < n && gap < 24) {
        if (d2[i] > thr * 0.55) {
          last = i;
          gap = 0;
        } else {
          gap++;
        }
        i++;
      }
      const begin = Math.max(48, first - 6);
      const finish = Math.min(n - 49, last + 10);
      const w = finish - begin + 1;
      if (w < 6 || w > maxWidth) continue;

      // Reject real musical kick drums: kicks sustain high low-band RMS for 35 ms AFTER the attack
      const preRms = rms(band, Math.max(0, begin - win), begin);
      const postRms = rms(band, finish + 1, Math.min(n, finish + 1 + win));
      const popRms = rms(band, begin, finish + 1);
      if (postRms > preRms * 1.45 + 1e-4) continue;
      if (popRms < Math.max(preRms, postRms) * 1.65) continue;

      regions.push({ start: begin, end: finish });
    }
  }
  return regions;
}

/**
 * CEDAR-style Split-Band De-Crackle:
 * Isolates > 2.6 kHz high-frequency surface crackle, locates tiny isolated micro-impulses
 * (1..6 samples) via local MAD on the 1st difference, and smoothly replaces only those
 * micro-spikes with Catmull-Rom cubic interpolation without dulling cymbals or air.
 */
function applyDeCrackle(work, rate, amount) {
  if (!(amount > 0) || work.length < 512) return 0;
  const n = work.length;
  const normAmt = Math.min(100, Math.max(0, amount)) / 100;
  const aLp = 1 - Math.exp((-2 * Math.PI * 2600) / rate);
  const low = new Float64Array(n);
  const hi = new Float64Array(n);
  let y1 = work[0];
  let y2 = work[0];
  for (let i = 0; i < n; i++) {
    y1 += aLp * (work[i] - y1);
    y2 += aLp * (y1 - y2);
    low[i] = y2;
    hi[i] = work[i] - y2;
  }

  const diff = new Float64Array(n);
  for (let i = 1; i < n; i++) diff[i] = Math.abs(hi[i] - hi[i - 1]);

  const kThresh = 8.2 - normAmt * 4.4; // 8.2 (gentle) -> 3.8 (strong)
  const sub = 128;
  let fixedCount = 0;

  for (let s0 = 4; s0 < n - 8; s0 += sub) {
    const s1 = Math.min(n - 8, s0 + sub);
    const sigma = 1.4826 * median(diff.subarray(s0, s1));
    const thr = Math.max(sigma * kThresh, 0.0025);
    let i = s0;
    while (i < s1) {
      if (diff[i] <= thr) {
        i++;
        continue;
      }
      const first = i;
      let last = i;
      while (i < s1 && i - first < 7 && diff[i] > thr * 0.5) {
        last = i;
        i++;
      }
      const w = last - first + 1;
      if (w <= 6 && first >= 2 && last + 2 < n) {
        // Catmull-Rom cubic interpolation across the tiny micro-crackle
        const p0 = hi[first - 2];
        const p1 = hi[first - 1];
        const p2 = hi[last + 1];
        const p3 = hi[last + 2];
        for (let k = 0; k < w; k++) {
          const t = (k + 1) / (w + 1);
          const t2 = t * t;
          const t3 = t2 * t;
          const interp =
            0.5 *
            (2 * p1 +
              (-p0 + p2) * t +
              (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
              (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
          hi[first + k] = hi[first + k] * (1 - normAmt * 0.92) + interp * (normAmt * 0.92);
        }
        fixedCount++;
      }
      i++;
    }
  }

  for (let i = 0; i < n; i++) {
    work[i] = Math.max(-1, Math.min(1, low[i] + hi[i]));
  }
  return fixedCount;
}

function solve(matrix, rhs, m) {
  let trace = 0;
  for (let i = 0; i < m; i++) trace += matrix[i * m + i];
  const ridge = (1e-9 * trace) / Math.max(1, m) + 1e-15;
  for (let i = 0; i < m; i++) matrix[i * m + i] += ridge;
  for (let j = 0; j < m; j++) {
    let d = matrix[j * m + j];
    for (let k = 0; k < j; k++) d -= matrix[j * m + k] * matrix[j * m + k];
    if (!(d > 0)) return false;
    d = Math.sqrt(d);
    matrix[j * m + j] = d;
    for (let i = j + 1; i < m; i++) {
      let s = matrix[i * m + j];
      for (let k = 0; k < j; k++) s -= matrix[i * m + k] * matrix[j * m + k];
      matrix[i * m + j] = s / d;
    }
  }
  for (let i = 0; i < m; i++) {
    let s = rhs[i];
    for (let k = 0; k < i; k++) s -= matrix[i * m + k] * rhs[k];
    rhs[i] = s / matrix[i * m + i];
  }
  for (let i = m - 1; i >= 0; i--) {
    let s = rhs[i];
    for (let k = i + 1; k < m; k++) s -= matrix[k * m + i] * rhs[k];
    rhs[i] = s / matrix[i * m + i];
  }
  return true;
}

function linearFill(x, start, end) {
  const left = start > 0 ? x[start - 1] : 0;
  const right = end + 1 < x.length ? x[end + 1] : left;
  const m = end - start + 1;
  for (let i = 0; i < m; i++) {
    x[start + i] = left + ((right - left) * (i + 1)) / (m + 1);
  }
}

// La reconstruction LSAR est déjà continue avec les échantillons sains qui
// entourent la région : on l'écrit telle quelle, sans fondu avec les
// échantillons abîmés du clic.
function writeReconstruction(x, start, reconstructed, m) {
  for (let i = 0; i < m; i++) {
    const value = reconstructed[i];
    x[start + i] = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
  }
}

export function repairRegion(x, start, end) {
  const m = end - start + 1;
  const context = 2048;
  const p = m > 120 ? 64 : m > 40 ? 48 : m > 12 ? 32 : ORDER;
  if (m < 1) return;
  if (start < p + 8 || end + 1 + p + 8 > x.length) {
    linearFill(x, start, end);
    return;
  }

  const segments = [];
  const l0 = Math.max(0, start - context);
  const r1 = Math.min(x.length, end + 1 + context);
  if (start - l0 > p * 2) segments.push([l0, start]);
  if (r1 - (end + 1) > p * 2) segments.push([end + 1, r1]);
  if (!segments.length) {
    linearFill(x, start, end);
    return;
  }

  const a = lpcFromSegments(x, segments, p);
  const matrix = new Float64Array(m * m);
  const rhs = new Float64Array(m);
  const cols = new Int32Array(p + 1);
  const coef = new Float64Array(p + 1);
  const last = Math.min(x.length - 1, end + p);

  for (let n = start; n <= last; n++) {
    let count = 0;
    let constant = 0;
    for (let j = 0; j <= p; j++) {
      const index = n - j;
      if (index < 0) continue;
      if (index >= start && index <= end) {
        cols[count] = index - start;
        coef[count] = a[j];
        count++;
      } else {
        constant += a[j] * x[index];
      }
    }
    for (let u = 0; u < count; u++) {
      rhs[cols[u]] -= coef[u] * constant;
      for (let v = 0; v < count; v++) {
        matrix[cols[u] * m + cols[v]] += coef[u] * coef[v];
      }
    }
  }

  if (!solve(matrix, rhs, m)) {
    linearFill(x, start, end);
    return;
  }

  writeReconstruction(x, start, rhs, m);
}

function mergeStereoRegions(perChannel) {
  const all = [];
  perChannel.forEach((regions, channel) => {
    for (const r of regions) all.push({ start: r.start, end: r.end, channel });
  });
  all.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const r of all) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + ORDER + 2) {
      last.end = Math.max(last.end, r.end);
      if (!last.channels.includes(r.channel)) last.channels.push(r.channel);
    } else {
      merged.push({ start: r.start, end: r.end, channels: [r.channel] });
    }
  }
  return merged;
}

export function removeClicks(channels, rate, options = {}) {
  const out = [];
  const found = [];
  const passes = options.passes ?? DEFAULTS.passes;
  const stereoVinyl = options.stereoVinyl ?? DEFAULTS.stereoVinyl;
  const popStrength = options.popStrength ?? DEFAULTS.popStrength;
  const decrackle = options.decrackle ?? DEFAULTS.decrackle;
  const works = channels.map((channel) => Float64Array.from(channel));

  const events = [];
  const linked = works.length > 1 && works.every((w) => w.length === works[0].length);

  // Stage 1: Multi-pass LSAR Click Removal (with stereo groove-wall asymmetry detection)
  if (!linked) {
    for (let index = 0; index < works.length; index++) {
      const work = works[index];
      for (let pass = 0; pass < passes; pass++) {
        const regions = detectClicks(work, rate, options);
        if (!regions.length) break;
        for (const region of regions) {
          repairRegion(work, region.start, region.end);
          found.push({ channel: index, pass, ...region });
          events.push({ start: region.start, end: region.end });
        }
      }
    }
  } else {
    for (let pass = 0; pass < passes; pass++) {
      const lpcData = stereoVinyl && works.length === 2 ? works.map((w) => computeLpcResidual(w, ORDER)) : null;
      const perCh = works.map((w, idx) =>
        detectClicks(
          w,
          rate,
          options,
          lpcData ? { self: lpcData[idx], other: lpcData[idx === 0 ? 1 : 0] } : null
        )
      );
      const merged = mergeStereoRegions(perCh);
      if (!merged.length) break;
      for (const region of merged) {
        for (const index of region.channels) {
          repairRegion(works[index], region.start, region.end);
          found.push({ channel: index, pass, start: region.start, end: region.end });
        }
        events.push({ start: region.start, end: region.end });
      }
    }
  }

  // Stage 2: Dedicated Low-Frequency Vinyl Pop / Deep-Scratch Thump Removal (LSAR up to order 64)
  if (popStrength > 0) {
    const popPerCh = works.map((w) => detectLowPops(w, rate, popStrength, options.maxMs ?? DEFAULTS.maxMs));
    const popMerged = linked ? mergeStereoRegions(popPerCh) : null;
    if (popMerged) {
      for (const region of popMerged) {
        for (const index of region.channels) {
          repairRegion(works[index], region.start, region.end);
          found.push({ channel: index, pass: passes, start: region.start, end: region.end });
        }
        events.push({ start: region.start, end: region.end });
      }
    } else {
      popPerCh.forEach((regions, index) => {
        for (const region of regions) {
          repairRegion(works[index], region.start, region.end);
          found.push({ channel: index, pass: passes, ...region });
          events.push({ start: region.start, end: region.end });
        }
      });
    }
  }

  // Stage 3: Split-Band CEDAR-style Vinyl De-Crackle (continuous wear micro-impulses)
  let cracklesFixed = 0;
  if (decrackle > 0) {
    for (let index = 0; index < works.length; index++) {
      cracklesFixed += applyDeCrackle(works[index], rate, decrackle);
    }
  }

  for (const work of works) out.push(Float32Array.from(work));
  events.sort((a, b) => a.start - b.start);
  return { channels: out, clicks: found, events, cracklesFixed };
}
