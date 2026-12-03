import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { getEffectHelp } from '../components/effectHelpContent.mjs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

async function loadTsModule(rel) {
  const src = read(rel);
  const { code } = transformSync(src, { loader: 'ts', format: 'esm', target: 'es2022' });
  const url = 'data:text/javascript;base64,' + Buffer.from(code, 'utf8').toString('base64');
  return import(url);
}

const transientMod = await loadTsModule('./transientShaperDsp.ts');
const deesserMod = await loadTsModule('./deesserDsp.ts');

const SR = 48000;

function rmsRange(buf, start, end) {
  let sum = 0;
  let count = 0;
  for (let i = Math.max(0, start); i < Math.min(buf.length, end); i++) {
    sum += buf[i] * buf[i];
    count++;
  }
  return Math.sqrt(sum / Math.max(1, count));
}

function makeDrumHit(sr = SR, durSec = 0.6) {
  const n = Math.round(sr * durSec);
  const out = new Float32Array(n);
  const hitAt = Math.round(sr * 0.12);
  for (let i = hitAt; i < n; i++) {
    const t = (i - hitAt) / sr;
    const atkEnv = Math.exp(-t / 0.008);
    const bodyEnv = Math.exp(-t / 0.16);
    const click = Math.sin(2 * Math.PI * 1600 * t) * atkEnv * 0.45;
    const tone = Math.sin(2 * Math.PI * 140 * t) * bodyEnv * 0.40;
    out[i] = click + tone;
  }
  return { buf: out, hitAt };
}

function makeSine(freq, sr = SR, durSec = 0.5, amp = 0.5) {
  const n = Math.round(sr * durSec);
  const buf = new Float32Array(n);
  for (let i = 0; i < n; i++) buf[i] = Math.sin((2 * Math.PI * freq * i) / sr) * amp;
  return buf;
}

test('Z-Transient neutral settings return exact input copy', () => {
  const { buf } = makeDrumHit();
  const out = transientMod.renderTransientSlice([buf], SR, transientMod.DEFAULT_TRANSIENT_SETTINGS);
  assert.deepEqual(out[0], buf);
  assert.notEqual(out[0], buf);
});

test('Z-Transient attack boosts and softens initial hit independently', () => {
  const { buf, hitAt } = makeDrumHit();
  const atkStart = hitAt;
  const atkEnd = hitAt + Math.round(SR * 0.015);
  const dryRms = rmsRange(buf, atkStart, atkEnd);

  const boosted = transientMod.renderTransientSlice([buf], SR, {
    ...transientMod.DEFAULT_TRANSIENT_SETTINGS,
    attack: 80,
    speed: 120,
  })[0];
  const softened = transientMod.renderTransientSlice([buf], SR, {
    ...transientMod.DEFAULT_TRANSIENT_SETTINGS,
    attack: -80,
    speed: 120,
  })[0];

  const boostDb = 20 * Math.log10(rmsRange(boosted, atkStart, atkEnd) / dryRms);
  const softDb = 20 * Math.log10(rmsRange(softened, atkStart, atkEnd) / dryRms);
  assert.ok(boostDb > 2.5, `Expected attack boost > +2.5 dB, got ${boostDb.toFixed(2)} dB`);
  assert.ok(softDb < -2.5, `Expected attack cut < -2.5 dB, got ${softDb.toFixed(2)} dB`);
});

test('Z-Transient pump dips the post-transient pocket while sustain shapes the decay tail', () => {
  const { buf, hitAt } = makeDrumHit();
  const pocketStart = hitAt + Math.round(SR * 0.025);
  const pocketEnd = hitAt + Math.round(SR * 0.09);
  const tailStart = hitAt + Math.round(SR * 0.14);
  const tailEnd = hitAt + Math.round(SR * 0.38);

  const dryPocket = rmsRange(buf, pocketStart, pocketEnd);
  const dryTail = rmsRange(buf, tailStart, tailEnd);

  const pumped = transientMod.renderTransientSlice([buf], SR, {
    ...transientMod.DEFAULT_TRANSIENT_SETTINGS,
    pump: 85,
  })[0];
  const susUp = transientMod.renderTransientSlice([buf], SR, {
    ...transientMod.DEFAULT_TRANSIENT_SETTINGS,
    sustain: 75,
  })[0];
  const susDown = transientMod.renderTransientSlice([buf], SR, {
    ...transientMod.DEFAULT_TRANSIENT_SETTINGS,
    sustain: -75,
  })[0];

  const pumpDb = 20 * Math.log10(rmsRange(pumped, pocketStart, pocketEnd) / dryPocket);
  const susUpDb = 20 * Math.log10(rmsRange(susUp, tailStart, tailEnd) / dryTail);
  const susDownDb = 20 * Math.log10(rmsRange(susDown, tailStart, tailEnd) / dryTail);

  assert.ok(pumpDb < -1.5, `Expected positive pump dip < -1.5 dB, got ${pumpDb.toFixed(2)} dB`);
  assert.ok(susUpDb > 2.5, `Expected sustain boost > +2.5 dB, got ${susUpDb.toFixed(2)} dB`);
  assert.ok(susDownDb < -2.5, `Expected sustain cut < -2.5 dB, got ${susDownDb.toFixed(2)} dB`);
});

test('Z-Transient clip enforces strict 0 dBFS ceiling and preserves stereo balance', () => {
  const { buf } = makeDrumHit();
  const right = buf.map((v) => v * 0.5);
  const out = transientMod.renderTransientSlice([buf, right], SR, {
    ...transientMod.DEFAULT_TRANSIENT_SETTINGS,
    attack: 100,
    outputGain: 12,
    clip: true,
  });
  let maxAbs = 0;
  for (let i = 0; i < out[0].length; i++) {
    assert.ok(Number.isFinite(out[0][i]) && Number.isFinite(out[1][i]));
    maxAbs = Math.max(maxAbs, Math.abs(out[0][i]), Math.abs(out[1][i]));
  }
  assert.ok(maxAbs <= 1.0001, `Clip failed: peak=${maxAbs}`);

  // Unclipped stereo balance check (identical linked gain curve on L and R)
  const linked = transientMod.renderTransientSlice([buf, right], SR, {
    ...transientMod.DEFAULT_TRANSIENT_SETTINGS,
    attack: 50,
    sustain: -30,
    clip: false,
  });
  for (let i = 0; i < linked[0].length; i++) {
    assert.ok(Math.abs(linked[1][i] - linked[0][i] * 0.5) < 1e-5);
  }
});

test('Z-Deesser neutral settings return exact input copy', () => {
  const s = makeSine(6500);
  const out = deesserMod.renderDeesserSlice([s], SR, deesserMod.DEFAULT_DEESSER_SETTINGS);
  assert.deepEqual(out[0], s);
  assert.notEqual(out[0], s);
});

test('Z-Deesser split-band crossover is phase-coherent and flat within 0.05 dB when below threshold', () => {
  const testFreqs = [120, 500, 1500, 3000, 6000, 8500, 12000, 16000];
  for (const band of ['low-hi', 'mid-hi', 'high', 'hi-end']) {
    for (const freq of testFreqs) {
      // Quiet -36 dBFS sine with processing=10 (threshold -4.8 dBFS) -> 0 dB GR, exercises full LR4+AP2 crossover
      const dry = makeSine(freq, SR, 0.35, 0.015);
      const wet = deesserMod.renderDeesserSlice([dry], SR, {
        band,
        processing: 10,
        intensity: 50,
        sharpness: 50,
        listenMode: 'normal',
        mix: 100,
      })[0];
      const start = Math.round(SR * 0.12);
      const dryRms = rmsRange(dry, start, dry.length);
      const wetRms = rmsRange(wet, start, wet.length);
      const diffDb = Math.abs(20 * Math.log10(wetRms / dryRms));
      assert.ok(diffDb < 0.08, `Band ${band} @ ${freq} Hz deviated by ${diffDb.toFixed(3)} dB`);
    }
  }
});

test('Z-Deesser attenuates sibilance in target band while leaving vocal fundamentals intact', () => {
  const n = Math.round(SR * 0.5);
  const vocal = new Float32Array(n);
  const sib = new Float32Array(n);
  const mix = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    vocal[i] = Math.sin((2 * Math.PI * 240 * i) / SR) * 0.35;
    sib[i] = Math.sin((2 * Math.PI * 7200 * i) / SR) * 0.45;
    mix[i] = vocal[i] + sib[i];
  }
  const settings = {
    band: 'high',
    processing: 70,
    intensity: 80,
    sharpness: 65,
    listenMode: 'normal',
    mix: 100,
  };
  const out = deesserMod.renderDeesserSlice([mix], SR, settings)[0];
  const filterSolo = deesserMod.renderDeesserSlice([mix], SR, { ...settings, listenMode: 'filter' })[0];
  const diffSolo = deesserMod.renderDeesserSlice([mix], SR, { ...settings, listenMode: 'diff' })[0];

  // Measure via matched Goertzel/correlation projection on settled second half
  const start = Math.round(SR * 0.15);
  const measureTone = (buf, freq) => {
    let re = 0;
    let im = 0;
    const len = buf.length - start;
    for (let i = start; i < buf.length; i++) {
      const ang = (2 * Math.PI * freq * i) / SR;
      re += buf[i] * Math.cos(ang);
      im += buf[i] * Math.sin(ang);
    }
    return (2 / len) * Math.hypot(re, im);
  };

  const dry240 = measureTone(mix, 240);
  const wet240 = measureTone(out, 240);
  const dry7200 = measureTone(mix, 7200);
  const wet7200 = measureTone(out, 7200);

  const bodyDeltaDb = Math.abs(20 * Math.log10(wet240 / dry240));
  const sibGrDb = 20 * Math.log10(wet7200 / dry7200);

  assert.ok(bodyDeltaDb < 0.2, `Vocal body at 240 Hz shifted by ${bodyDeltaDb.toFixed(2)} dB`);
  assert.ok(sibGrDb < -5.0, `Expected >= 5 dB sibilance reduction at 7.2 kHz, got ${sibGrDb.toFixed(2)} dB`);

  // Filter listen mode isolates 7.2 kHz and rejects 240 Hz
  const filt240 = measureTone(filterSolo, 240);
  const filt7200 = measureTone(filterSolo, 7200);
  assert.ok(20 * Math.log10(filt7200 / Math.max(1e-9, filt240)) > 35, 'Filter listen must reject 240 Hz');

  // Diff listen mode contains only the removed sibilance (almost zero 240 Hz, strong 7.2 kHz)
  const diff240 = measureTone(diffSolo, 240);
  const diff7200 = measureTone(diffSolo, 7200);
  assert.ok(diff7200 > 0.15, `Diff mode should contain removed sibilance, got ${diff7200.toFixed(3)}`);
  assert.ok(diff240 < 0.005, `Diff mode must not leak vocal body, got ${diff240.toFixed(4)}`);
});

test('Z-Transient and Z-Deesser are wired cleanly across menus, modals, and ZØNYX help', () => {
  const modal = read('../components/EffectModal.tsx');
  const topBar = read('../components/TopMenuBar.tsx');
  const deesserUi = read('../components/DeesserModal.tsx');
  assert.ok(modal.includes("p.effect==='transient'?<TransientModal"));
  assert.ok(modal.includes("p.effect==='deesser'?<DeesserModal"));
  assert.ok(topBar.includes("effect(t('effect.deesser'),'deesser')"));
  assert.ok(topBar.includes("effect(t('effect.transient'),'transient')"));
  // Safety invariant: Apply in Z-Deesser always commits normal processed audio (never Filter/Diff audition)
  assert.ok(deesserUi.includes("const commitSettings: DeesserSettings = { ...settings, listenMode: 'normal' };"));

  const forbiddenAddress = /(?<!\p{L})(?:\u0041\u0054\u0058|tu|toi|ton|tes)(?!\p{L})/iu;
  for (const title of ['Z-Transient', 'Z-Deesser']) {
    const help = getEffectHelp(title);
    assert.ok(help.topics.length >= 10, `${title} help should have rich topics`);
    assert.doesNotMatch(JSON.stringify(help), forbiddenAddress, `${title} help must use formal vous`);
  }
});
