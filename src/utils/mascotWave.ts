export interface MascotWaveState {
  smooth: Float32Array;
  energy: number;
  phase: number;
  fastPhase: number;
  punch: number;
}

export function createMascotWaveState(pointCount: number): MascotWaveState {
  return {
    smooth: new Float32Array(pointCount),
    energy: 0,
    phase: 0,
    fastPhase: 0,
    punch: 0,
  };
}

/**
 * Computes snappy, energetic green musical wave points behind the mascot.
 * Combines a rising zero-crossing-aligned audio waveform with tight, reactive
 * high-frequency harmonics and transient punch so the line feels electric and alive.
 */
export function stepMascotWave(
  state: MascotWaveState,
  source: Float32Array | null,
  beat: number,
  dt: number,
  width: number,
  height: number,
  reducedMotion: boolean,
  idleRipple = 0.14
): {
  pts: Array<{ x: number; y: number }>;
  crest: { x: number; y: number; amp: number };
  trough: { x: number; y: number; amp: number };
  energy: number;
} {
  const n = state.smooth.length;
  const clampedDt = Math.max(0.001, Math.min(0.05, dt));

  let sumSq = 0;
  let peak = 0;
  let count = 0;
  let highFreqDiff = 0;
  if (!reducedMotion && source && source.length > 0) {
    let prev = source[0];
    for (let i = 0; i < source.length; i += 2) {
      const v = source[i];
      const av = Math.abs(v);
      if (av > peak) peak = av;
      sumSq += v * v;
      highFreqDiff += Math.abs(v - prev);
      prev = v;
      count++;
    }
  }
  const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
  const zing = count > 0 ? Math.min(1, (highFreqDiff / count) * 6.5) : 0;
  const hasAudio = !reducedMotion && peak > 0.002;
  const instantEnergy = reducedMotion
    ? 0
    : hasAudio
      ? Math.min(1, Math.max(0.32, rms * 4.4, peak * 1.35, beat * 1.0))
      : idleRipple;

  const deltaJump = Math.max(0, instantEnergy - state.energy);
  const punchTarget = hasAudio ? Math.min(1, deltaJump * 3.8 + beat * 0.95 + zing * 0.45) : 0;
  const punchRate = punchTarget > state.punch ? 0.008 : 0.055;
  state.punch += (punchTarget - state.punch) * (1 - Math.exp(-clampedDt / punchRate));

  const rate = instantEnergy > state.energy ? 0.01 : 0.065;
  state.energy += (instantEnergy - state.energy) * (1 - Math.exp(-clampedDt / rate));
  state.phase += clampedDt * (7.2 + 19.5 * state.energy + 18.0 * state.punch);
  state.fastPhase += clampedDt * (16.5 + 34.0 * state.energy + 28.0 * state.punch);

  // Align to a rising zero-crossing so high-frequency audio stays phase-coherent across frames
  let triggerIdx = 0;
  if (hasAudio && source && source.length > 16) {
    const searchLimit = Math.floor(source.length * 0.35);
    for (let i = 1; i < searchLimit; i++) {
      if (source[i - 1] <= 0 && source[i] > 0) {
        triggerIdx = i;
        break;
      }
    }
  }

  const usableLen = source ? Math.max(1, source.length - triggerIdx) : 1;
  const autoGain = peak > 0.003 ? Math.min(4.8, 0.96 / Math.max(0.11, peak)) : 1.0;

  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    let audioSample = 0;
    if (hasAudio && source) {
      const sIdx = Math.min(source.length - 1, triggerIdx + Math.floor(u * (usableLen - 1)));
      const raw = source[sIdx] * autoGain;
      audioSample = Math.tanh(raw * 1.85);
    }

    const harmonic1 = Math.sin(u * Math.PI * 5.5 - state.phase) * 0.52;
    const harmonic2 = Math.sin(u * Math.PI * 11.5 + state.phase * 1.65) * 0.32;
    const flutter =
      Math.sin(u * Math.PI * 21.0 - state.fastPhase) * (0.16 + 0.24 * state.punch);
    const flow = (harmonic1 + harmonic2 + flutter) * (state.energy * (0.85 + 0.35 * state.punch));

    const combined = reducedMotion
      ? 0
      : hasAudio
        ? audioSample * (0.76 + 0.14 * state.punch) + flow * 0.54
        : flow;
    const clamped = Math.max(-1, Math.min(1, combined));
    state.smooth[i] += (clamped - state.smooth[i]) * (hasAudio ? 0.9 : 0.48);
  }

  const pts: Array<{ x: number; y: number }> = [];
  let maxDisp = 0;
  let maxIdx = 0;
  let minDisp = 0;
  let minIdx = 0;

  for (let i = 0; i < n; i++) {
    const prev = state.smooth[Math.max(0, i - 1)];
    const curr = state.smooth[i];
    const next = state.smooth[Math.min(n - 1, i + 1)];
    const spatial = prev * 0.08 + curr * 0.84 + next * 0.08;
    const x = (i * width) / Math.max(1, n - 1);
    const edge = Math.pow(Math.max(0, Math.sin((Math.PI * i) / Math.max(1, n - 1))), 0.28);
    const disp = spatial * edge;
    if (disp > maxDisp) {
      maxDisp = disp;
      maxIdx = i;
    }
    if (disp < minDisp) {
      minDisp = disp;
      minIdx = i;
    }
    const y = height / 2 - disp * height * (0.45 + 0.15 * Math.max(beat, state.punch));
    pts.push({ x, y });
  }

  return {
    pts,
    crest: { x: pts[maxIdx]?.x ?? width / 2, y: pts[maxIdx]?.y ?? height / 2, amp: maxDisp },
    trough: { x: pts[minIdx]?.x ?? width / 2, y: pts[minIdx]?.y ?? height / 2, amp: minDisp },
    energy: Math.min(1, state.energy + state.punch * 0.25),
  };
}
