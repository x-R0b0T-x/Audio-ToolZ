/**
 * Procedural 6.4-second chaotic horror/glitch synthesizer for the angry ZØNYX creepypasta Easter Egg:
 * combines a long sustained robotic growl, ring-modulated snarls, frozen-buffer digital stutters,
 * left/right hard-panned glitch tears, and a collapsing power-down finale.
 */

function makeDistortionCurve(drive: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * drive);
  }
  return curve;
}

function makeChaoticGlitchBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sr * durationSec));
  const buffer = ctx.createBuffer(2, length, sr);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = ch === 0 ? 0x9e3779b9 : 0x7f4a7c15;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    let held = 0;
    let holdLeft = 0;
    let modeLeft = 0;
    let mode = 0; // 0 = bitcrush noise, 1 = buffer stutter repeat, 2 = metallic buzz
    let stutterPeriod = 120;
    let phase = 0;

    for (let i = 0; i < length; i++) {
      if (modeLeft <= 0) {
        mode = Math.floor(Math.abs(rand()) * 3);
        modeLeft = Math.floor(sr * (0.04 + Math.abs(rand()) * 0.16));
        stutterPeriod = Math.max(24, Math.floor(sr * (0.003 + Math.abs(rand()) * 0.022)));
      }
      modeLeft--;

      if (mode === 0) {
        if (holdLeft <= 0) {
          holdLeft = 4 + Math.floor(Math.abs(rand()) * 46);
          held = Math.round(rand() * 3) / 3;
        }
        data[i] = held;
        holdLeft--;
      } else if (mode === 1 && i > stutterPeriod) {
        // Frozen PC audio buffer stutter (repeats a tiny dirty slice)
        data[i] = data[i - stutterPeriod] * 0.985;
      } else {
        phase += 0.12 + Math.abs(rand()) * 0.35;
        const sq = Math.sin(phase) >= 0 ? 0.8 : -0.8;
        data[i] = sq * (0.5 + 0.5 * rand());
      }
    }
  }
  return buffer;
}

export const ANGRY_EGG_DURATION_MS = 6400;

export function playAngryGlitchSound(): () => void {
  if (typeof window === 'undefined') return () => {};
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};

  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  const now = ctx.currentTime + 0.015;
  const totalDuration = ANGRY_EGG_DURATION_MS / 1000;

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, now);
  master.gain.linearRampToValueAtTime(0.84, now + 0.035);
  master.gain.setValueAtTime(0.82, now + 5.35);
  master.gain.exponentialRampToValueAtTime(0.0001, now + totalDuration);

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-12, now);
  limiter.knee.setValueAtTime(5, now);
  limiter.ratio.setValueAtTime(14, now);
  limiter.attack.setValueAtTime(0.002, now);
  limiter.release.setValueAtTime(0.12, now);

  master.connect(limiter);
  limiter.connect(ctx.destination);

  // Layer 1: Long sustained demonic robotic growl (dual detuned saw + sub + chaotic rasp FM)
  const growlA = ctx.createOscillator();
  growlA.type = 'sawtooth';
  growlA.frequency.setValueAtTime(76, now);
  growlA.frequency.exponentialRampToValueAtTime(48, now + 0.6);
  growlA.frequency.linearRampToValueAtTime(62, now + 1.5);
  growlA.frequency.exponentialRampToValueAtTime(41, now + 3.1);
  growlA.frequency.linearRampToValueAtTime(54, now + 4.0);
  growlA.frequency.exponentialRampToValueAtTime(24, now + 6.1);

  const growlB = ctx.createOscillator();
  growlB.type = 'sawtooth';
  growlB.frequency.setValueAtTime(70.5, now);
  growlB.frequency.exponentialRampToValueAtTime(43, now + 0.6);
  growlB.frequency.linearRampToValueAtTime(57.5, now + 1.5);
  growlB.frequency.exponentialRampToValueAtTime(36.5, now + 3.1);
  growlB.frequency.exponentialRampToValueAtTime(21.5, now + 6.1);

  const subOsc = ctx.createOscillator();
  subOsc.type = 'triangle';
  subOsc.frequency.setValueAtTime(44, now);
  subOsc.frequency.exponentialRampToValueAtTime(23, now + 5.9);

  const raspLfo = ctx.createOscillator();
  raspLfo.type = 'sawtooth';
  raspLfo.frequency.setValueAtTime(32, now);
  raspLfo.frequency.linearRampToValueAtTime(16, now + 1.7);
  raspLfo.frequency.linearRampToValueAtTime(39, now + 2.8);
  raspLfo.frequency.linearRampToValueAtTime(13, now + 4.4);
  raspLfo.frequency.linearRampToValueAtTime(7, now + 6.0);

  const raspDepth = ctx.createGain();
  raspDepth.gain.setValueAtTime(28, now);
  raspDepth.gain.linearRampToValueAtTime(52, now + 2.2);
  raspDepth.gain.linearRampToValueAtTime(36, now + 4.5);
  raspDepth.gain.linearRampToValueAtTime(18, now + 6.0);

  raspLfo.connect(raspDepth);
  raspDepth.connect(growlA.frequency);
  raspDepth.connect(growlB.frequency);

  const growlFilter = ctx.createBiquadFilter();
  growlFilter.type = 'lowpass';
  growlFilter.frequency.setValueAtTime(520, now);
  growlFilter.frequency.exponentialRampToValueAtTime(240, now + 1.2);
  growlFilter.frequency.linearRampToValueAtTime(460, now + 2.4);
  growlFilter.frequency.exponentialRampToValueAtTime(190, now + 4.2);
  growlFilter.frequency.exponentialRampToValueAtTime(95, now + 6.1);
  growlFilter.Q.setValueAtTime(7.5, now);

  const growlShaper = ctx.createWaveShaper();
  growlShaper.curve = makeDistortionCurve(13.5);
  growlShaper.oversample = '2x';

  const growlGain = ctx.createGain();
  growlGain.gain.setValueAtTime(0.001, now);
  growlGain.gain.linearRampToValueAtTime(0.66, now + 0.05);
  growlGain.gain.setValueAtTime(0.64, now + 4.8);
  growlGain.gain.exponentialRampToValueAtTime(0.001, now + 6.2);

  growlA.connect(growlFilter);
  growlB.connect(growlFilter);
  subOsc.connect(growlFilter);
  growlFilter.connect(growlShaper);
  growlShaper.connect(growlGain);
  growlGain.connect(master);

  // Layer 2: Ring-modulated robotic vocal snarl
  const snarlOsc = ctx.createOscillator();
  snarlOsc.type = 'sawtooth';
  snarlOsc.frequency.setValueAtTime(126, now);
  snarlOsc.frequency.exponentialRampToValueAtTime(88, now + 1.6);
  snarlOsc.frequency.linearRampToValueAtTime(104, now + 2.7);
  snarlOsc.frequency.exponentialRampToValueAtTime(52, now + 5.8);

  const ringOsc = ctx.createOscillator();
  ringOsc.type = 'square';
  ringOsc.frequency.setValueAtTime(43, now);
  ringOsc.frequency.linearRampToValueAtTime(19, now + 3.2);
  ringOsc.frequency.linearRampToValueAtTime(61, now + 4.4);
  ringOsc.frequency.exponentialRampToValueAtTime(11, now + 6.0);

  const ringGain = ctx.createGain();
  ringGain.gain.setValueAtTime(0.0, now);
  ringOsc.connect(ringGain.gain);

  const formantA = ctx.createBiquadFilter();
  formantA.type = 'bandpass';
  formantA.frequency.setValueAtTime(560, now);
  formantA.frequency.linearRampToValueAtTime(310, now + 5.6);
  formantA.Q.setValueAtTime(7.5, now);

  const formantB = ctx.createBiquadFilter();
  formantB.type = 'bandpass';
  formantB.frequency.setValueAtTime(1320, now);
  formantB.frequency.linearRampToValueAtTime(720, now + 5.6);
  formantB.Q.setValueAtTime(8.5, now);

  const snarlOut = ctx.createGain();
  snarlOut.gain.setValueAtTime(0.001, now);
  snarlOut.gain.linearRampToValueAtTime(0.52, now + 0.08);
  snarlOut.gain.setValueAtTime(0.46, now + 4.4);
  snarlOut.gain.exponentialRampToValueAtTime(0.001, now + 6.1);

  snarlOsc.connect(ringGain);
  ringGain.connect(formantA);
  ringGain.connect(formantB);
  formantA.connect(snarlOut);
  formantB.connect(snarlOut);
  snarlOut.connect(master);

  // Layer 3: Chaotic hard-panned computer corruption / buffer stutter bursts
  const glitchNoise = ctx.createBufferSource();
  glitchNoise.buffer = makeChaoticGlitchBuffer(ctx, totalDuration);

  const glitchFilter = ctx.createBiquadFilter();
  glitchFilter.type = 'bandpass';
  glitchFilter.frequency.setValueAtTime(2100, now);
  glitchFilter.Q.setValueAtTime(1.1, now);

  const glitchPanner = ctx.createStereoPanner();
  const glitchGate = ctx.createGain();
  glitchGate.gain.setValueAtTime(0.0001, now);

  let seed = 0x1337c0de;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  let t = 0.0;
  while (t < totalDuration - 0.15) {
    const onLen = 0.03 + nextRand() * 0.14;
    const offLen = 0.015 + nextRand() * 0.11;
    const intensity = t > 5.4 ? 0.28 + nextRand() * 0.25 : 0.36 + nextRand() * 0.34;
    const pan = (nextRand() * 2 - 1) * 0.92;
    const freq = 650 + nextRand() * 3400;

    glitchPanner.pan.setValueAtTime(pan, now + t);
    glitchFilter.frequency.setValueAtTime(freq, now + t);
    glitchGate.gain.setValueAtTime(intensity, now + t);
    glitchGate.gain.setValueAtTime(0.0001, now + Math.min(totalDuration - 0.05, t + onLen));
    t += onLen + offLen;
  }

  glitchNoise.connect(glitchFilter);
  glitchFilter.connect(glitchPanner);
  glitchPanner.connect(glitchGate);
  glitchGate.connect(master);

  // Layer 4: Chaotic computer-crash square screech & final power-collapse pitch drop
  const crashOsc = ctx.createOscillator();
  crashOsc.type = 'square';
  const crashPanner = ctx.createStereoPanner();
  const crashGain = ctx.createGain();
  crashGain.gain.setValueAtTime(0.0001, now);

  let ct = 0.02;
  while (ct < 5.45) {
    const dur = 0.025 + nextRand() * 0.085;
    const gap = 0.02 + nextRand() * 0.14;
    const freq = nextRand() < 0.35 ? 180 + nextRand() * 480 : 950 + nextRand() * 3200;
    const amp = 0.12 + nextRand() * 0.14;
    const pan = (nextRand() * 2 - 1) * 0.95;

    crashOsc.frequency.setValueAtTime(freq, now + ct);
    crashPanner.pan.setValueAtTime(pan, now + ct);
    crashGain.gain.setValueAtTime(amp, now + ct);
    crashGain.gain.setValueAtTime(0.0001, now + ct + dur);
    ct += dur + gap;
  }

  // Final system-crash pitch collapse (5.5s -> 6.3s)
  crashOsc.frequency.setValueAtTime(1680, now + 5.5);
  crashOsc.frequency.exponentialRampToValueAtTime(42, now + 6.28);
  crashPanner.pan.setValueAtTime(0, now + 5.5);
  crashGain.gain.setValueAtTime(0.24, now + 5.5);
  crashGain.gain.exponentialRampToValueAtTime(0.0001, now + 6.32);

  const crashBp = ctx.createBiquadFilter();
  crashBp.type = 'bandpass';
  crashBp.frequency.setValueAtTime(1750, now);
  crashBp.Q.setValueAtTime(1.0, now);

  crashOsc.connect(crashBp);
  crashBp.connect(crashPanner);
  crashPanner.connect(crashGain);
  crashGain.connect(master);

  // Start all nodes
  growlA.start(now);
  growlB.start(now);
  subOsc.start(now);
  raspLfo.start(now);
  snarlOsc.start(now);
  ringOsc.start(now);
  glitchNoise.start(now);
  crashOsc.start(now);

  const stopAt = now + totalDuration + 0.06;
  growlA.stop(stopAt);
  growlB.stop(stopAt);
  subOsc.stop(stopAt);
  raspLfo.stop(stopAt);
  snarlOsc.stop(stopAt);
  ringOsc.stop(stopAt);
  glitchNoise.stop(stopAt);
  crashOsc.stop(stopAt);

  void ctx.resume().catch(() => {});

  let closed = false;
  const closeTimer = window.setTimeout(() => {
    if (!closed) {
      closed = true;
      void ctx.close().catch(() => {});
    }
  }, Math.ceil((totalDuration + 0.3) * 1000));

  return () => {
    window.clearTimeout(closeTimer);
    if (closed) return;
    closed = true;
    try {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
    } catch {
      /* ignore */
    }
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 80);
  };
}
