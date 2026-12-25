import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {
  DEFAULT_LIMITER_SETTINGS,
  getLimiterLatencySamples,
  LIMITER_CEILING_RANGE,
  normalizeLegacyMasteringSlot,
  processLimiter,
  sanitizeLimiterSettings,
  TP_CAUSAL_DELAY,
  type LimiterSettings,
} from './limiterDsp';
import { LIMITER_WORKLET_CODE, LIMITER_WORKLET_NAME, type LimiterWorkletPacket } from './limiterWorklet';
import { TRUE_PEAK_PHASES } from './loudness';
import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
  type SerializedMasteringExportConfig,
} from './masteringExportPipeline';
import { isRealtimeMasteringEffect, REALTIME_MASTERING_ADAPTERS } from './masteringRackController';
import { MASTERING_PRESETS } from './masteringPresets';

/**
 * Vérificateur True Peak INDÉPENDANT à suréchantillonnage 16x
 * (15 phases fractionnaires x 32 taps, fenêtre Blackman-Harris).
 * N'utilise PAS TRUE_PEAK_PHASES ni aucun code du limiteur.
 */
function buildIndependent16xPhases(): Float64Array[] {
  const taps = 32;
  const half = taps / 2;
  const phases: Float64Array[] = [];
  for (let p = 1; p < 16; p++) {
    const frac = p / 16;
    const h = new Float64Array(taps);
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const t = k - (half - 1) - frac;
      const sinc = Math.abs(t) < 1e-12 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const u = (k + 0.5) / taps;
      const w =
        0.35875 -
        0.48829 * Math.cos(2 * Math.PI * u) +
        0.14128 * Math.cos(4 * Math.PI * u) -
        0.01168 * Math.cos(6 * Math.PI * u);
      h[k] = sinc * w;
      sum += h[k];
    }
    for (let k = 0; k < taps; k++) h[k] /= sum;
    phases.push(h);
  }
  return phases;
}

const INDEPENDENT_16X_PHASES = buildIndependent16xPhases();

function measureIndependentTruePeak16xDb(channels: Float32Array[]): number {
  const taps = 32;
  let maxAbs = 0;
  for (const ch of channels) {
    const ring = new Float64Array(taps);
    let idx = 0;
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      const av = Math.abs(v);
      if (av > maxAbs) maxAbs = av;
      ring[idx] = v;
      for (let p = 0; p < INDEPENDENT_16X_PHASES.length; p++) {
        const h = INDEPENDENT_16X_PHASES[p];
        let acc = 0;
        let r = idx;
        for (let k = 0; k < taps; k++) {
          acc += ring[r] * h[k];
          r = r === 0 ? taps - 1 : r - 1;
        }
        const aa = Math.abs(acc);
        if (aa > maxAbs) maxAbs = aa;
      }
      idx = idx + 1 === taps ? 0 : idx + 1;
    }
  }
  return maxAbs > 1e-9 ? 20 * Math.log10(maxAbs) : -Infinity;
}

function instantiateLimiterWorklet(sampleRate: number) {
  let RegisteredCtor: any = null;
  const posted: LimiterWorkletPacket[] = [];

  class MockAudioWorkletProcessor {
    port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (msg: LimiterWorkletPacket) => {
        posted.push(msg);
      },
    };
  }

  const sandbox = {
    AudioWorkletProcessor: MockAudioWorkletProcessor,
    sampleRate,
    registerProcessor: (name: string, ctor: unknown) => {
      assert.equal(name, LIMITER_WORKLET_NAME);
      RegisteredCtor = ctor;
    },
    Float32Array,
    Float64Array,
    Int32Array,
    Math,
    Number,
  };

  vm.runInNewContext(LIMITER_WORKLET_CODE, sandbox);
  assert.ok(RegisteredCtor, 'ZonyxLimiterProcessor doit être enregistré');
  return { instance: new RegisteredCtor(), posted };
}

test('Z-Limiter : démonstration numérique du délai causal exact = 5 échantillons de TRUE_PEAK_PHASES', () => {
  // Vérifie sur une impulsion de Dirac que le maximum des 3 phases fractionnaires
  // se situe exactement autour de l'indice k = 5 (retard causal 5.25, 5.50, 5.75 échantillons).
  for (let p = 0; p < 3; p++) {
    const h = TRUE_PEAK_PHASES[p];
    let peakIdx = 0;
    let peakVal = -Infinity;
    for (let k = 0; k < h.length; k++) {
      if (h[k] > peakVal) {
        peakVal = h[k];
        peakIdx = k;
      }
    }
    // Pour frac = 0.25 -> peak à k=5 ; pour frac = 0.50 -> symétrique entre k=5 et k=6 ; pour frac = 0.75 -> peak à k=6
    assert.ok(peakIdx === 5 || peakIdx === 6, `Centre causal attendu en 5 ou 6 pour phase ${p + 1}, obtenu ${peakIdx}`);
  }
  assert.equal(TP_CAUSAL_DELAY, 5);
  assert.equal(getLimiterLatencySamples(48000, { lookaheadMs: 5, truePeak: false }), 240);
  assert.equal(getLimiterLatencySamples(48000, { lookaheadMs: 5, truePeak: true }), 245);
  assert.equal(getLimiterLatencySamples(96000, { lookaheadMs: 5, truePeak: true }), 485);
});

test('Z-Limiter : vérification INDÉPENDANTE 16x True Peak sur sinus déphasés, proche Nyquist, transitoires et stéréo complexe (44.1 / 48 / 96 kHz)', () => {
  const ceilingDb = -1.0;

  for (const sr of [44100, 48000, 96000]) {
    const n = 4096;

    // 1. Sinusoïde Fs/4 déphasée de pi/4 : crête d'échantillon 0 dBFS mais crête inter-échantillon +3.01 dBTP !
    const interSample = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      interSample[i] = Math.SQRT2 * Math.sin((Math.PI / 2) * i + Math.PI / 4);
    }

    // 2. Signal proche de Nyquist (0.44 * Fs)
    const nearNyquist = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      nearNyquist[i] = 1.15 * Math.sin(2 * Math.PI * 0.44 * i + 0.3);
    }

    // 3. Transitoires impulsifs répétés (type kick / percussion)
    const transients = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const env = Math.exp(-((i % 512) / 18));
      transients[i] = 1.6 * env * Math.sin((2 * Math.PI * 180 * i) / sr);
    }

    // 4. Stéréo complexe (L et R décorrélés)
    const complexL = new Float32Array(n);
    const complexR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      complexL[i] = 0.9 * Math.sin((2 * Math.PI * 120 * i) / sr) + 0.65 * Math.sin((Math.PI / 2) * i + Math.PI / 4);
      complexR[i] = 0.85 * Math.sin((2 * Math.PI * 310 * i) / sr) + 0.7 * Math.sin(2 * Math.PI * 0.41 * i);
    }

    const signals: Array<{ name: string; ch: Float32Array[] }> = [
      { name: 'inter-sample Fs/4', ch: [interSample] },
      { name: 'near-Nyquist 0.44*Fs', ch: [nearNyquist] },
      { name: 'transients', ch: [transients] },
      { name: 'complex stereo', ch: [complexL, complexR] },
    ];

    for (const sig of signals) {
      const res = processLimiter(sig.ch, sr, {
        inputGainDb: 3.0,
        ceilingDb,
        lookaheadMs: 5,
        releaseMs: 120,
        autoRelease: true,
        truePeak: true,
      });
      const tp16xDb = measureIndependentTruePeak16xDb(res.channels);
      // Tolérance rigoureuse documentée : aucun dépassement > +0.05 dBTP au vérificateur indépendant 16x
      assert.ok(
        tp16xDb <= ceilingDb + 0.05,
        `Dépassement 16x True Peak sur ${sig.name} @ ${sr} Hz : ${tp16xDb.toFixed(3)} dBTP > ${(ceilingDb + 0.05).toFixed(2)} dBTP`
      );
      for (const ch of res.channels) {
        for (let i = 0; i < ch.length; i++) {
          assert.ok(Number.isFinite(ch[i]), 'Échantillon non fini détecté');
        }
      }
    }
  }
});

test('Z-Limiter : parité numérique temps réel Worklet vs DSP hors ligne (stéréo lié, True Peak 4x et Auto-Release)', () => {
  const sr = 48000;
  const totalFrames = 4096;
  const settings: LimiterSettings = {
    inputGainDb: 4.0,
    ceilingDb: -1.0,
    lookaheadMs: 5.0,
    releaseMs: 120,
    autoRelease: true,
    truePeak: true,
  };

  const inL = new Float32Array(totalFrames);
  const inR = new Float32Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) {
    inL[i] = 0.75 * Math.sin((2 * Math.PI * 220 * i) / sr) + 0.35 * Math.sin((2 * Math.PI * 1760 * i) / sr);
    inR[i] = 0.7 * Math.sin((2 * Math.PI * 330 * i) / sr) + 0.3 * Math.sin((2 * Math.PI * 2400 * i) / sr);
  }

  // Sans compensation de latence hors ligne pour aligner échantillon pour échantillon avec le flux temps réel du Worklet
  const offline = processLimiter([inL, inR], sr, settings, { compensateOfflineLatency: false });

  const { instance, posted } = instantiateLimiterWorklet(sr);
  instance.port.onmessage?.({ data: { ...settings, bypass: false, immediate: true } });

  const outL = new Float32Array(totalFrames);
  const outR = new Float32Array(totalFrames);
  const block = 128;
  for (let off = 0; off < totalFrames; off += block) {
    const bOutL = new Float32Array(block);
    const bOutR = new Float32Array(block);
    const keepAlive = instance.process(
      [[inL.subarray(off, off + block), inR.subarray(off, off + block)]],
      [[bOutL, bOutR]]
    );
    assert.equal(keepAlive, true);
    outL.set(bOutL, off);
    outR.set(bOutR, off);
  }

  let sumSq = 0;
  let maxErr = 0;
  for (let i = 0; i < totalFrames; i++) {
    const eL = Math.abs(outL[i] - offline.channels[0][i]);
    const eR = Math.abs(outR[i] - offline.channels[1][i]);
    sumSq += eL * eL + eR * eR;
    if (eL > maxErr) maxErr = eL;
    if (eR > maxErr) maxErr = eR;
  }
  const rmsErr = Math.sqrt(sumSq / (2 * totalFrames));
  assert.ok(rmsErr < 1e-5, `Parité RMS attendue < 1e-5, obtenue ${rmsErr}`);
  assert.ok(maxErr < 1e-4, `Parité maxErr attendue < 1e-4, obtenue ${maxErr}`);
  assert.ok(posted.length >= 1, 'La télémétrie temps réel doit être émise');
  assert.ok(posted.some((p) => p.grDb > 0), 'grDb réel doit être > 0 sous limitation');
});

test('Z-Limiter : migration contrôlée des anciens slots filter (mode COMP, ceiling +12 dBFS) et protection du véritable filtre fréquentiel', async () => {
  // 1. Plage mastering stricte (-18..0 dBTP)
  assert.equal(LIMITER_CEILING_RANGE.min, -18);
  assert.equal(LIMITER_CEILING_RANGE.max, 0);
  assert.equal(sanitizeLimiterSettings({ ceilingDb: 12 }).ceilingDb, 0);

  // 2. Ancien slot filter en mode COMP -> migré vers compressor sans perte
  const compMig = normalizeLegacyMasteringSlot('filter', {
    mode: 'compressor',
    threshold: -14,
    ratio: 3.5,
    knee: 8,
    makeup: 2,
  });
  assert.equal(compMig.effect, 'compressor');
  assert.equal(compMig.migratedFromFilter, true);
  assert.equal(compMig.params.threshold, -14);
  assert.equal(compMig.params.ratio, 3.5);

  // 3. Ancien slot filter en mode LIMIT avec ceiling +12 dBFS -> migré vers limiter avec ceiling borné à 0 dBTP et indicateur legacyCeilingClamped
  const limMig = normalizeLegacyMasteringSlot('filter', {
    mode: 'limiter',
    input: 2.5,
    ceiling: 12,
    release: 200,
  });
  assert.equal(limMig.effect, 'limiter');
  assert.equal(limMig.migratedFromFilter, true);
  assert.equal(limMig.legacyCeilingClamped, true);
  assert.equal(limMig.params.inputGainDb, 2.5);
  assert.equal(limMig.params.ceilingDb, 0);
  assert.equal(limMig.params.releaseMs, 200);

  // 4. Tous les presets Z-Mastering utilisent désormais 'limiter' (aucun 'filter' résiduel)
  assert.equal(
    MASTERING_PRESETS.some((p) => p.effects.some((e) => e.effect === 'filter')),
    false
  );
  assert.ok(MASTERING_PRESETS.some((p) => p.effects.some((e) => e.effect === 'limiter')));

  // 5. Adaptateur temps réel 'limiter' + pipeline export
  assert.equal(isRealtimeMasteringEffect('limiter'), true);
  assert.equal(isRealtimeMasteringEffect('filter'), true); // alias rétrocompatibilité conservé
  assert.equal(
    REALTIME_MASTERING_ADAPTERS.limiter.getLatencySamples(48000, { lookaheadMs: 5, truePeak: true }),
    245
  );

  const sr = 48000;
  const sig = [new Float32Array(2048).fill(0.9), new Float32Array(2048).fill(0.9)];
  const config: SerializedMasteringExportConfig = {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: false },
    bitDepth: 24,
    dither: false,
    format: 'wav',
    slots: [
      {
        uid: 'lim-1',
        effect: 'limiter',
        enabled: true,
        mix: 100,
        params: { ...DEFAULT_LIMITER_SETTINGS, inputGainDb: 3, ceilingDb: -1.0 },
      },
    ],
  };
  const exp = await exportMasteringPipeline(sig, sr, config);
  assert.equal(exp.cancelled, false);
  assert.ok(measureIndependentTruePeak16xDb(exp.channels) <= -0.95);

  // 6. Vérification que presets.ts et batchProcessor.ts conservent intact le véritable effet fréquentiel kind: 'filter'
  const presetsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/audio/presets.ts'), 'utf8');
  const batchSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/audio/batchProcessor.ts'), 'utf8');
  assert.ok(presetsSrc.includes("kind: 'filter'"));
  assert.ok(batchSrc.includes("step.kind === 'filter'"));
});
