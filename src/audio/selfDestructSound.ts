/**
 * Synthesizes a realistic PC audio-driver freeze, VRAM crash power-down,
 * CRT/relay power-off click, BIOS POST beep, disk ticks during the slow REBOOT,
 * and final relief chime using Web Audio API for the Self-Destruct Easter Egg.
 */

export const SELF_DESTRUCT_DURATION_MS = 14400;

export function playSelfDestructSound(): () => void {
  if (typeof window === 'undefined') return () => {};
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return () => {};

  let ctx: AudioContext | null = null;
  let closed = false;

  try {
    ctx = new Ctx();
    const now = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.26, now);
    master.connect(ctx.destination);

    // 1. 0.00s - 1.15s: Harsh Windows BSOD audio-driver hang stutter buzz
    const buzzOsc = ctx.createOscillator();
    const buzzSub = ctx.createOscillator();
    const buzzGain = ctx.createGain();
    const buzzClip = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 5);
    }
    buzzClip.curve = curve;

    buzzOsc.type = 'sawtooth';
    buzzOsc.frequency.setValueAtTime(112, now);
    buzzOsc.frequency.setValueAtTime(78, now + 0.28);
    buzzOsc.frequency.setValueAtTime(134, now + 0.56);
    buzzOsc.frequency.setValueAtTime(62, now + 0.86);

    buzzSub.type = 'square';
    buzzSub.frequency.setValueAtTime(56, now);
    buzzSub.frequency.setValueAtTime(42, now + 0.56);

    const stutter = ctx.createOscillator();
    const stutterDepth = ctx.createGain();
    stutter.type = 'square';
    stutter.frequency.setValueAtTime(28, now);
    stutter.frequency.setValueAtTime(19, now + 0.56);
    stutterDepth.gain.setValueAtTime(0.42, now);
    stutter.connect(stutterDepth);
    stutterDepth.connect(buzzGain.gain);

    buzzGain.gain.setValueAtTime(0.5, now);
    buzzGain.gain.setValueAtTime(0.46, now + 1.02);
    buzzGain.gain.exponentialRampToValueAtTime(0.001, now + 1.18);

    buzzOsc.connect(buzzClip);
    buzzSub.connect(buzzClip);
    buzzClip.connect(buzzGain);
    buzzGain.connect(master);
    buzzOsc.start(now);
    buzzSub.start(now);
    stutter.start(now);
    buzzOsc.stop(now + 1.2);
    buzzSub.stop(now + 1.2);
    stutter.stop(now + 1.2);

    // 2. 1.12s - 3.38s: GPU corruption static crackles + heavy power-down pitch drop
    const dropOsc = ctx.createOscillator();
    const dropGain = ctx.createGain();
    dropOsc.type = 'sawtooth';
    dropOsc.frequency.setValueAtTime(640, now + 1.12);
    dropOsc.frequency.exponentialRampToValueAtTime(140, now + 2.35);
    dropOsc.frequency.exponentialRampToValueAtTime(28, now + 3.35);

    const dropFilter = ctx.createBiquadFilter();
    dropFilter.type = 'lowpass';
    dropFilter.frequency.setValueAtTime(1900, now + 1.12);
    dropFilter.frequency.exponentialRampToValueAtTime(180, now + 3.35);

    dropGain.gain.setValueAtTime(0.001, now + 1.12);
    dropGain.gain.linearRampToValueAtTime(0.28, now + 1.24);
    dropGain.gain.exponentialRampToValueAtTime(0.001, now + 3.38);
    dropOsc.connect(dropFilter);
    dropFilter.connect(dropGain);
    dropGain.connect(master);
    dropOsc.start(now + 1.12);
    dropOsc.stop(now + 3.4);

    const noiseLen = Math.floor(ctx.sampleRate * 2.3);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let hold = 0;
    for (let i = 0; i < noiseLen; i += 1) {
      if (i % 12 === 0) {
        hold = Math.random() < 0.3 ? Math.random() * 2 - 1 : hold * 0.35;
      }
      data[i] = hold;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2800, now + 1.12);
    filter.frequency.exponentialRampToValueAtTime(320, now + 3.35);
    filter.Q.setValueAtTime(1.2, now + 1.12);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.001, now + 1.12);
    noiseGain.gain.linearRampToValueAtTime(0.32, now + 1.35);
    noiseGain.gain.setValueAtTime(0.26, now + 2.95);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 3.38);
    noiseSrc.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(master);
    noiseSrc.start(now + 1.12);
    noiseSrc.stop(now + 3.4);

    // 3. 3.35s - 6.08s: Low eerie electrical BSOD hum + sharp error beep on BSOD entry
    const errBeep = ctx.createOscillator();
    const errBeepG = ctx.createGain();
    errBeep.type = 'square';
    errBeep.frequency.setValueAtTime(420, now + 3.36);
    errBeepG.gain.setValueAtTime(0.18, now + 3.36);
    errBeepG.gain.exponentialRampToValueAtTime(0.001, now + 3.52);
    errBeep.connect(errBeepG);
    errBeepG.connect(master);
    errBeep.start(now + 3.36);
    errBeep.stop(now + 3.54);

    const hum = ctx.createOscillator();
    const humGain = ctx.createGain();
    hum.type = 'sine';
    hum.frequency.setValueAtTime(60, now + 3.38);
    humGain.gain.setValueAtTime(0.001, now + 3.38);
    humGain.gain.linearRampToValueAtTime(0.075, now + 3.6);
    humGain.gain.setValueAtTime(0.075, now + 6.02);
    humGain.gain.exponentialRampToValueAtTime(0.0005, now + 6.1);
    hum.connect(humGain);
    humGain.connect(master);
    hum.start(now + 3.38);
    hum.stop(now + 6.12);

    // 4. 6.10s: Hard monitor relay power-off click (then eerie dead silence!)
    const clickBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.04), ctx.sampleRate);
    const clickData = clickBuf.getChannelData(0);
    for (let i = 0; i < clickData.length; i++) {
      clickData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.004));
    }
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = clickBuf;
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.45, now + 6.1);
    clickSrc.connect(clickGain);
    clickGain.connect(master);
    clickSrc.start(now + 6.1);

    // 5. 7.12s: Classic single short BIOS POST beep as REBOOT begins + subtle boot ticks
    const postBeep = ctx.createOscillator();
    const postGain = ctx.createGain();
    postBeep.type = 'square';
    postBeep.frequency.setValueAtTime(880, now + 7.14);
    postGain.gain.setValueAtTime(0.001, now + 7.14);
    postGain.gain.linearRampToValueAtTime(0.16, now + 7.15);
    postGain.gain.setValueAtTime(0.16, now + 7.26);
    postGain.gain.exponentialRampToValueAtTime(0.001, now + 7.31);
    postBeep.connect(postGain);
    postGain.connect(master);
    postBeep.start(now + 7.14);
    postBeep.stop(now + 7.33);

    const tickTimes = [8.25, 9.35, 10.6, 11.75];
    tickTimes.forEach((tSec) => {
      if (!ctx) return;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(1320, now + tSec);
      g.gain.setValueAtTime(0.06, now + tSec);
      g.gain.exponentialRampToValueAtTime(0.001, now + tSec + 0.035);
      o.connect(g);
      g.connect(master);
      o.start(now + tSec);
      o.stop(now + tSec + 0.04);
    });

    // 6. 12.82s: Clean triumphant studio chime as the relief punchline pops in!
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      if (!ctx) return;
      const t0 = now + 12.82 + idx * 0.08;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.24, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
      o.connect(g);
      g.connect(master);
      o.start(t0);
      o.stop(t0 + 0.48);
    });
  } catch {
    // Ignore autoplay or AudioContext restrictions cleanly
  }

  return () => {
    if (closed) return;
    closed = true;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  };
}
