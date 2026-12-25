import type { MasteringChain, MasteringCodecPreview, MasteringSlot } from './types';

export const MASTERING_FADER_MIN = -18;
export const MASTERING_FADER_MAX = 6;

export interface MasteringTrackPre {
  inputGainDb: number;
  outputGainDb?: number;
  trimDb: [number, number];
  outputTrimDb?: [number, number];
  pan: number; // -1 .. +1
  mono: boolean;
  swapLR?: boolean;
}

export const NEUTRAL_MASTERING_PRE: MasteringTrackPre = {
  inputGainDb: 0,
  outputGainDb: 0,
  trimDb: [0, 0],
  outputTrimDb: [0, 0],
  pan: 0,
  mono: false,
  swapLR: false,
};

export function dbToGain(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return 10 ** (db / 20);
}

export function isNeutralPre(pre: MasteringTrackPre): boolean {
  return (
    pre.inputGainDb === 0 &&
    (pre.outputGainDb ?? 0) === 0 &&
    pre.trimDb[0] === 0 &&
    pre.trimDb[1] === 0 &&
    (pre.outputTrimDb?.[0] ?? 0) === 0 &&
    (pre.outputTrimDb?.[1] ?? 0) === 0 &&
    pre.pan === 0 &&
    !pre.mono &&
    !pre.swapLR
  );
}

/**
 * Continuous Mid/Side stereo width factor from knob position `pan` (-1..+1):
 * - pan = 0   -> 1.0 (neutral Panoramique)
 * - pan = +1  -> 0.0 (pure Mono on the right)
 * - pan = -1  -> 2.0 (wide Stereo on the left)
 */
export function stereoWidthFromKnob(pan: number, forceMono = false): number {
  if (forceMono) return 0;
  const clamped = Math.max(-1, Math.min(1, pan));
  return Math.max(0, Math.min(2, 1 - clamped));
}

/**
 * Applies input gain, per-channel trim, and continuous Stereo <-> Mono M/S width
 * on the full track before the mastering effects rack.
 */
export function applyMasteringPre(
  channels: Float32Array[],
  pre: MasteringTrackPre
): Float32Array[] {
  if (!channels.length || isNeutralPre(pre)) return channels;

  const isStereo = channels.length >= 2;
  const baseGain = dbToGain(pre.inputGainDb) * dbToGain(pre.outputGainDb ?? 0);
  const gainL = baseGain * dbToGain(pre.trimDb[0]) * dbToGain(pre.outputTrimDb?.[0] ?? 0);
  const gainR = isStereo
    ? baseGain * dbToGain(pre.trimDb[1]) * dbToGain(pre.outputTrimDb?.[1] ?? 0)
    : gainL;

  if (!isStereo) {
    const src = channels[0];
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) out[i] = src[i] * gainL;
    return [out];
  }

  const len = Math.min(channels[0].length, channels[1].length);
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  const srcL = pre.swapLR ? channels[1] : channels[0];
  const srcR = pre.swapLR ? channels[0] : channels[1];
  const width = stereoWidthFromKnob(pre.pan, pre.mono);

  if (Math.abs(width - 1) < 1e-6) {
    for (let i = 0; i < len; i++) {
      outL[i] = srcL[i] * gainL;
      outR[i] = srcR[i] * gainR;
    }
  } else if (width <= 1e-6) {
    for (let i = 0; i < len; i++) {
      const m = 0.5 * (srcL[i] * gainL + srcR[i] * gainR);
      outL[i] = m;
      outR[i] = m;
    }
  } else {
    for (let i = 0; i < len; i++) {
      const l = srcL[i] * gainL;
      const r = srcR[i] * gainR;
      const mid = 0.5 * (l + r);
      const side = 0.5 * (l - r) * width;
      outL[i] = mid + side;
      outR[i] = mid - side;
    }
  }

  return [outL, outR];
}

/**
 * Blends dry input and wet slot output according to mixPct (0..100).
 */
export function blendMasteringWetDry(
  dry: Float32Array[],
  wet: Float32Array[],
  mixPct: number
): Float32Array[] {
  const m = Math.max(0, Math.min(1, mixPct / 100));
  if (m <= 0.001) return dry;
  if (m >= 0.999) return wet;
  return wet.map((wCh, c) => {
    const dCh = dry[c] ?? dry[0];
    const out = new Float32Array(wCh.length);
    const common = Math.min(dCh.length, wCh.length);
    const inv = 1 - m;
    for (let i = 0; i < common; i++) {
      out[i] = dCh[i] * inv + wCh[i] * m;
    }
    for (let i = common; i < wCh.length; i++) {
      out[i] = wCh[i] * m;
    }
    return out;
  });
}

/**
 * Transparent 0.0 dBFS brickwall safety ceiling on the Master bus:
 * leaves signals below -0.13 dBFS bit-exact, and smoothly caps any hotter peaks at <= 0.0 dBFS.
 */
export function applyMasterCeiling(channels: Float32Array[]): Float32Array[] {
  let exceeds = false;
  const KNEE = 0.985;
  const HEADROOM = 1 - KNEE;
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    for (let i = 0; i < ch.length; i++) {
      if (Math.abs(ch[i]) > KNEE) {
        exceeds = true;
        break;
      }
    }
    if (exceeds) break;
  }
  if (!exceeds) return channels;

  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      const s = ch[i];
      const a = Math.abs(s);
      if (a <= KNEE) {
        out[i] = s;
      } else {
        const capped = KNEE + HEADROOM * Math.tanh((a - KNEE) / HEADROOM);
        out[i] = s < 0 ? -Math.min(1, capped) : Math.min(1, capped);
      }
    }
    return out;
  });
}

/**
 * Computes fast integrated RMS in dBFS across channels (strided for instant UI response).
 */
export function computeRmsDb(channels: Float32Array[]): number {
  if (!channels.length || !channels[0]?.length) return -90;
  const len = channels[0].length;
  const stride = Math.max(1, Math.floor(len / 48000));
  let sumSq = 0;
  let count = 0;
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    for (let i = 0; i < len; i += stride) {
      const s = ch[i];
      sumSq += s * s;
      count++;
    }
  }
  if (!count || sumSq <= 1e-12) return -90;
  return 10 * Math.log10(sumSq / count);
}

/**
 * Returns the dB offset required on the bypassed/source signal so it matches
 * the perceived RMS loudness of the processed master (Ozone Gain Match).
 */
export function computeGainMatchDb(
  source: Float32Array[],
  processed: Float32Array[]
): number {
  const srcDb = computeRmsDb(source);
  const outDb = computeRmsDb(processed);
  if (srcDb <= -80 || outDb <= -80) return 0;
  return Math.max(-18, Math.min(18, outDb - srcDb));
}

/**
 * Computes Ozone-style Delta monitoring signal: `blended(dry, wet, mix) - dry`.
 * Lets the mastering engineer hear strictly what a module adds or removes.
 */
export function renderModuleDelta(
  dry: Float32Array[],
  wet: Float32Array[],
  mixPct: number
): Float32Array[] {
  const blended = blendMasteringWetDry(dry, wet, mixPct);
  return blended.map((bCh, c) => {
    const dCh = dry[c] ?? dry[0];
    const len = Math.min(bCh.length, dCh.length);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      out[i] = bCh[i] - dCh[i];
    }
    return out;
  });
}

/**
 * Simulates lossy streaming/codec playback (MP3 128, AAC 128, MP3 320) via
 * 2nd-order Butterworth band-limiting + gentle psychoacoustic quantization floor.
 */
export function applyCodecPreview(
  channels: Float32Array[],
  sampleRate: number,
  mode: MasteringCodecPreview
): Float32Array[] {
  if (mode === 'off' || !channels.length || !channels[0]?.length) return channels;
  const cutoff =
    mode === 'mp3-128' ? 15800 : mode === 'aac-128' ? 17200 : 19400;
  const quantLevels =
    mode === 'mp3-128' ? 2048 : mode === 'aac-128' ? 4096 : 16384;
  const fc = Math.min(cutoff, sampleRate * 0.45);
  const k = Math.tan((Math.PI * fc) / sampleRate);
  const norm = 1 / (1 + Math.SQRT2 * k + k * k);
  const b0 = k * k * norm;
  const b1 = 2 * b0;
  const b2 = b0;
  const a1 = 2 * (k * k - 1) * norm;
  const a2 = (1 - Math.SQRT2 * k + k * k) * norm;

  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < ch.length; i++) {
      const x0 = ch[i];
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
      // Mild lossy quantization grit in low-level detail
      out[i] = Math.round(y0 * quantLevels) / quantLevels;
    }
    return out;
  });
}

/**
 * Renders the mastering chain from full-track source channels:
 * active rendered slots in order (up to `upTo` exclusive, or only `soloSlotUid` when soloed)
 * -> input/output gain -> trim -> pan -> mono/swapLR -> optional codec preview -> 0.0 dBFS ceiling.
 */
export function renderMastering(
  channels: Float32Array[],
  sampleRate: number,
  chain: MasteringChain,
  upTo = chain.slots.length,
  options?: { soloSlotUid?: string | null }
): Float32Array[] {
  let current = channels;
  const soloUid = options?.soloSlotUid ?? null;

  const limit = Math.min(upTo, chain.slots.length);
  for (let i = 0; i < limit; i++) {
    const slot: MasteringSlot | undefined = chain.slots[i];
    if (!slot || !slot.effect || !slot.output) continue;
    if (soloUid) {
      if (slot.uid === soloUid) {
        current = blendMasteringWetDry(current, slot.output, slot.mix);
      }
    } else if (slot.enabled) {
      current = blendMasteringWetDry(current, slot.output, slot.mix);
    }
  }

  current = applyMasteringPre(current, {
    inputGainDb: chain.inputGainDb,
    outputGainDb: chain.outputGainDb,
    trimDb: chain.trimDb,
    outputTrimDb: chain.outputTrimDb,
    pan: chain.pan,
    mono: chain.mono,
    swapLR: chain.swapLR,
  });

  if (upTo >= chain.slots.length && chain.codecPreview && chain.codecPreview !== 'off') {
    current = applyCodecPreview(current, sampleRate, chain.codecPreview);
  }

  return upTo >= chain.slots.length ? applyMasterCeiling(current) : current;
}
