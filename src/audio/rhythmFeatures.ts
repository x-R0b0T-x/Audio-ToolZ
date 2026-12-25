/**
 * Integral audio analysis engine (Stage 1 of Audio ToolZ Rhythm & Kick Engine):
 * Computes full-track STFT spectral bands, log-compressed positive spectral flux,
 * O(1)-memory ring-buffer Harmonic/Percussive Separation (HPSS), spectral flatness,
 * spectral centroid, and composite onset envelopes.
 */

export interface RhythmFeatureTrack {
  sampleRate: number;
  totalSamples: number;
  fftSize: number;
  hopSize: number;
  frameRate: number;
  numFrames: number;
  /** Broadband RMS per frame */
  rms: Float32Array;
  /** 5 spectral band RMS energies */
  subEnergy: Float32Array;     // 30..95 Hz
  bodyEnergy: Float32Array;    // 95..240 Hz
  lowMidEnergy: Float32Array;  // 240..1000 Hz
  highMidEnergy: Float32Array; // 1000..3500 Hz
  highEnergy: Float32Array;    // 3500..10000 Hz
  /** Log-compressed positive spectral flux per band (immune to steady sustaining bass/pads) */
  fluxSub: Float32Array;       // 30..100 Hz
  fluxBody: Float32Array;      // 100..250 Hz
  fluxAttack: Float32Array;    // 110..1500 Hz
  fluxHigh: Float32Array;      // 2000..10000 Hz
  fluxTotal: Float32Array;
  /** Ring-buffer HPSS percussive vs harmonic energy */
  percSub: Float32Array;
  percBody: Float32Array;
  percHigh: Float32Array;
  harmSub: Float32Array;
  harmTotal: Float32Array;
  percussiveRatio: Float32Array;
  /** Spectral shape descriptors */
  spectralCentroidHz: Float32Array;
  highFlatness: Float32Array; // Wiener entropy in 2000..9000 Hz (snare/clap noise detector)
  /** Composite percussive low-end onset curve for tempo & event detection */
  onsetLow: Float32Array;
  /** Broadband onset curve for general rhythmic periodicity */
  onsetFull: Float32Array;
}

/**
 * In-place iterative Cooley-Tukey Radix-2 FFT (power-of-two N).
 */
function fftRadix2(re: Float32Array, im: Float32Array, cosTable: Float32Array, sinTable: Float32Array): void {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let j = 0, idx = 0; j < half; j++, idx += step) {
        const wr = cosTable[idx];
        const wi = sinTable[idx];
        const u = i + j;
        const v = u + half;
        const tr = re[v] * wr - im[v] * wi;
        const ti = re[v] * wi + im[v] * wr;
        re[v] = re[u] - tr;
        im[v] = im[u] - ti;
        re[u] += tr;
        im[u] += ti;
      }
    }
  }
}

function medianOfSmall(arr: Float32Array, count: number): number {
  // Insertion sort on tiny stack buffer (<= 11 items): zero heap allocation
  for (let i = 1; i < count; i++) {
    const key = arr[i];
    let j = i - 1;
    while (j >= 0 && arr[j] > key) {
      arr[j + 1] = arr[j];
      j--;
    }
    arr[j + 1] = key;
  }
  return arr[count >> 1];
}

export function downmixToMono(channels: Float32Array[]): Float32Array {
  const total = channels[0]?.length ?? 0;
  const nCh = channels.length;
  const mono = new Float32Array(total);
  if (nCh === 1) {
    mono.set(channels[0]);
    return mono;
  }
  const inv = 1 / Math.max(1, nCh);
  for (let i = 0; i < total; i++) {
    let sum = 0;
    for (let c = 0; c < nCh; c++) sum += channels[c][i];
    mono[i] = sum * inv;
  }
  return mono;
}

/**
 * Computes the complete integral STFT + HPSS feature timeline for a track.
 * Uses a 9-frame ring buffer for HPSS so RAM stays < 4 MB even on 5+ minute tracks.
 */
export function extractIntegralRhythmFeatures(
  mono: Float32Array,
  sampleRate: number
): RhythmFeatureTrack {
  const totalSamples = mono.length;
  // Choose power-of-2 FFT size (~23 ms window, ~5.8 ms hop)
  const fftSize = sampleRate >= 70000 ? 2048 : sampleRate <= 26000 ? 512 : 1024;
  const hopSize = fftSize >> 2;
  const halfBins = (fftSize >> 1) + 1;
  const frameRate = sampleRate / hopSize;
  const numFrames = Math.max(0, Math.floor((totalSamples - fftSize) / hopSize) + 1);

  const rms = new Float32Array(numFrames);
  const subEnergy = new Float32Array(numFrames);
  const bodyEnergy = new Float32Array(numFrames);
  const lowMidEnergy = new Float32Array(numFrames);
  const highMidEnergy = new Float32Array(numFrames);
  const highEnergy = new Float32Array(numFrames);

  const fluxSub = new Float32Array(numFrames);
  const fluxBody = new Float32Array(numFrames);
  const fluxAttack = new Float32Array(numFrames);
  const fluxHigh = new Float32Array(numFrames);
  const fluxTotal = new Float32Array(numFrames);

  const percSub = new Float32Array(numFrames);
  const percBody = new Float32Array(numFrames);
  const percHigh = new Float32Array(numFrames);
  const harmSub = new Float32Array(numFrames);
  const harmTotal = new Float32Array(numFrames);
  const percussiveRatio = new Float32Array(numFrames);

  const spectralCentroidHz = new Float32Array(numFrames);
  const highFlatness = new Float32Array(numFrames);
  const onsetLow = new Float32Array(numFrames);
  const onsetFull = new Float32Array(numFrames);

  if (numFrames === 0) {
    return {
      sampleRate,
      totalSamples,
      fftSize,
      hopSize,
      frameRate,
      numFrames,
      rms,
      subEnergy,
      bodyEnergy,
      lowMidEnergy,
      highMidEnergy,
      highEnergy,
      fluxSub,
      fluxBody,
      fluxAttack,
      fluxHigh,
      fluxTotal,
      percSub,
      percBody,
      percHigh,
      harmSub,
      harmTotal,
      percussiveRatio,
      spectralCentroidHz,
      highFlatness,
      onsetLow,
      onsetFull,
    };
  }

  // Precompute Hann window & twiddle factors
  const win = new Float32Array(fftSize);
  let winNorm = 0;
  for (let i = 0; i < fftSize; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
    win[i] = w;
    winNorm += w * w;
  }
  const fftScale = 1 / Math.sqrt(Math.max(1, winNorm * fftSize));

  const cosTable = new Float32Array(fftSize >> 1);
  const sinTable = new Float32Array(fftSize >> 1);
  for (let i = 0; i < fftSize >> 1; i++) {
    const ang = (-2 * Math.PI * i) / fftSize;
    cosTable[i] = Math.cos(ang);
    sinTable[i] = Math.sin(ang);
  }

  // Frequency bin boundaries
  const hzToBin = (hz: number) =>
    Math.max(1, Math.min(halfBins - 1, Math.round((hz * fftSize) / sampleRate)));
  const b30 = hzToBin(30);
  const b95 = hzToBin(95);
  const b100 = hzToBin(100);
  const b110 = hzToBin(110);
  const b240 = hzToBin(240);
  const b250 = hzToBin(250);
  const b1000 = hzToBin(1000);
  const b1500 = hzToBin(1500);
  const b2000 = hzToBin(2000);
  const b3500 = hzToBin(3500);
  const b9000 = hzToBin(Math.min(9000, sampleRate * 0.44));
  const b10000 = hzToBin(Math.min(10000, sampleRate * 0.45));
  const binHz = sampleRate / fftSize;

  // Ring buffer of 9 magnitude frames (~52 ms) for causal-latency-compensated O(1)-RAM HPSS
  const hpssFrames = 9;
  const hpssHalf = hpssFrames >> 1; // 4 frames
  const ring: Float32Array[] = Array.from({ length: hpssFrames }, () => new Float32Array(halfBins));
  const prevLogMag = new Float32Array(halfBins);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const scratch = new Float32Array(11);

  const logGain = 60; // Log compression factor (handles both dynamic & brickwall-limited masters)

  const computeHpssAt = (centerFrame: number, ringFilled: number) => {
    const centerMag = ring[centerFrame % hpssFrames];
    let pSub = 0;
    let pBody = 0;
    let pHigh = 0;
    let hSub = 0;
    let hTot = 0;
    let pTot = 0;

    // Limit bin scan up to b10000 for speed
    const maxK = Math.min(halfBins - 1, b10000);
    for (let k = b30; k <= maxK; k++) {
      // Temporal median across ringFilled frames -> Harmonic component H
      for (let r = 0; r < ringFilled; r++) {
        scratch[r] = ring[r][k];
      }
      const H = medianOfSmall(scratch, ringFilled);

      // Frequency median across [k-4..k+4] on center frame -> Percussive component P
      const fLo = Math.max(1, k - 4);
      const fHi = Math.min(halfBins - 1, k + 4);
      let fc = 0;
      for (let fk = fLo; fk <= fHi; fk++) {
        scratch[fc++] = centerMag[fk];
      }
      const P = medianOfSmall(scratch, fc);

      const m = centerMag[k];
      const p2 = P * P;
      const h2 = H * H;
      const denom = p2 + h2 + 1e-12;
      const mp = p2 / denom;
      const mh = h2 / denom;
      const eP = m * mp;
      const eH = m * mh;

      pTot += eP;
      hTot += eH;
      if (k <= b95) {
        pSub += eP;
        hSub += eH;
      } else if (k <= b240) {
        pBody += eP;
      } else if (k >= b2000) {
        pHigh += eP;
      }
    }

    percSub[centerFrame] = pSub;
    percBody[centerFrame] = pBody;
    percHigh[centerFrame] = pHigh;
    harmSub[centerFrame] = hSub;
    harmTotal[centerFrame] = hTot;
    percussiveRatio[centerFrame] = pTot / (pTot + hTot + 1e-9);
  };

  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSize;
    let sumSq = 0;
    for (let i = 0; i < fftSize; i++) {
      const x = mono[start + i];
      sumSq += x * x;
      re[i] = x * win[i];
      im[i] = 0;
    }
    rms[f] = Math.sqrt(sumSq / fftSize);

    fftRadix2(re, im, cosTable, sinTable);

    const mag = ring[f % hpssFrames];
    let eSub = 0;
    let eBody = 0;
    let eLowMid = 0;
    let eHighMid = 0;
    let eHigh = 0;

    let fSub = 0;
    let fBody = 0;
    let fAtk = 0;
    let fHigh = 0;
    let fTot = 0;

    let centroidNum = 0;
    let centroidDen = 0;
    let flatLogSum = 0;
    let flatLinSum = 0;
    let flatCount = 0;

    for (let k = 0; k < halfBins; k++) {
      const m = Math.hypot(re[k], im[k]) * fftScale;
      mag[k] = m;

      if (k >= b30 && k <= b10000) {
        const lm = Math.log1p(logGain * m);
        const diff = f > 0 ? Math.max(0, lm - prevLogMag[k]) : 0;
        prevLogMag[k] = lm;

        const m2 = m * m;
        if (k <= b95) eSub += m2;
        else if (k <= b240) eBody += m2;
        else if (k <= b1000) eLowMid += m2;
        else if (k <= b3500) eHighMid += m2;
        else eHigh += m2;

        if (k <= b100) fSub += diff;
        if (k >= b100 && k <= b250) fBody += diff;
        if (k >= b110 && k <= b1500) fAtk += diff;
        if (k >= b2000) fHigh += diff;
        fTot += diff;

        centroidNum += m * (k * binHz);
        centroidDen += m;

        if (k >= b2000 && k <= b9000) {
          flatLogSum += Math.log(m + 1e-9);
          flatLinSum += m + 1e-9;
          flatCount++;
        }
      }
    }

    subEnergy[f] = Math.sqrt(eSub);
    bodyEnergy[f] = Math.sqrt(eBody);
    lowMidEnergy[f] = Math.sqrt(eLowMid);
    highMidEnergy[f] = Math.sqrt(eHighMid);
    highEnergy[f] = Math.sqrt(eHigh);

    const subBins = Math.max(1, b100 - b30 + 1);
    const bodyBins = Math.max(1, b250 - b100 + 1);
    const atkBins = Math.max(1, b1500 - b110 + 1);
    const highBins = Math.max(1, b10000 - b2000 + 1);
    const totBins = Math.max(1, b10000 - b30 + 1);

    fluxSub[f] = fSub / subBins;
    fluxBody[f] = fBody / bodyBins;
    fluxAttack[f] = fAtk / atkBins;
    fluxHigh[f] = fHigh / highBins;
    fluxTotal[f] = fTot / totBins;

    spectralCentroidHz[f] = centroidDen > 1e-9 ? centroidNum / centroidDen : 0;
    if (flatCount > 0 && flatLinSum > 1e-9) {
      const geoMean = Math.exp(flatLogSum / flatCount);
      const arithMean = flatLinSum / flatCount;
      highFlatness[f] = Math.max(0, Math.min(1, geoMean / arithMean));
    }

    // Flush centered HPSS frame once ring has enough lookahead
    if (f >= hpssFrames - 1) {
      computeHpssAt(f - hpssHalf, hpssFrames);
    }
  }

  // Flush edge frames (head & tail) cleanly
  const filled = Math.min(numFrames, hpssFrames);
  for (let f = 0; f < Math.min(hpssHalf, numFrames); f++) {
    computeHpssAt(f, filled);
  }
  for (let f = Math.max(0, numFrames - hpssHalf); f < numFrames; f++) {
    computeHpssAt(f, filled);
  }

  // Build composite low-end percussive onset curve & broadband onset curve
  // Subtracting excessive high-hat/snare-only flux prevents 8th-note hats from dominating onsetLow
  for (let f = 0; f < numFrames; f++) {
    const pWeight = 0.45 + 0.55 * percussiveRatio[f];
    const hatPenalty = Math.max(0, fluxHigh[f] * 0.45 - (fluxSub[f] * 0.8 + fluxBody[f] * 0.5));
    onsetLow[f] = Math.max(
      0,
      (fluxSub[f] * 0.52 + fluxBody[f] * 0.34 + fluxAttack[f] * 0.14) * pWeight - hatPenalty
    );
    onsetFull[f] = Math.max(
      0,
      fluxSub[f] * 0.35 + fluxBody[f] * 0.30 + fluxAttack[f] * 0.25 + fluxHigh[f] * 0.10
    );
  }

  return {
    sampleRate,
    totalSamples,
    fftSize,
    hopSize,
    frameRate,
    numFrames,
    rms,
    subEnergy,
    bodyEnergy,
    lowMidEnergy,
    highMidEnergy,
    highEnergy,
    fluxSub,
    fluxBody,
    fluxAttack,
    fluxHigh,
    fluxTotal,
    percSub,
    percBody,
    percHigh,
    harmSub,
    harmTotal,
    percussiveRatio,
    spectralCentroidHz,
    highFlatness,
    onsetLow,
    onsetFull,
  };
}
