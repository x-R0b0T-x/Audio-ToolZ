import assert from 'node:assert/strict';
import test from 'node:test';

import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
  type SerializedMasteringExportConfig,
} from './masteringExportPipeline';

import {
  getSoftClipLatencySamples,
  processSoftClip,
  type SoftClipSettings,
} from './softClipDsp';

const SAMPLE_RATE = 48000;
const SLOT_MIX = 50;
const LATENCY_SAMPLES = 12;

function makeTestSignal(length: number): Float32Array {
  const signal = new Float32Array(length);

  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;

    signal[i] =
      0.48 * Math.sin(2 * Math.PI * 997 * t) +
      0.22 * Math.sin(2 * Math.PI * 3211 * t);

    if (i === 256) {
      signal[i] += 0.25;
    }
  }

  return signal;
}

function delaySignal(
  input: Float32Array,
  delaySamples: number
): Float32Array {
  const output = new Float32Array(input.length);

  for (let i = delaySamples; i < input.length; i++) {
    output[i] = input[i - delaySamples];
  }

  return output;
}

function maxDifference(
  a: Float32Array,
  b: Float32Array
): number {
  assert.equal(a.length, b.length);

  let maximum = 0;

  for (let i = 0; i < a.length; i++) {
    maximum = Math.max(maximum, Math.abs(a[i] - b[i]));
  }

  return maximum;
}

for (const factor of [2, 4] as const) {
  test(
    `Z-Clipper export : compensation Dry/Wet correcte en ${factor}x avec Mix 50 %`,
    async () => {
      const input = makeTestSignal(4096);

      const settings: SoftClipSettings = {
        mode: 'soft',
        driveDb: 16,
        thresholdDb: -3,
        outputGainDb: 0,
        curve: 'warm',
        oversample: true,
        oversamplingFactor: factor,
        mix: 100,
      };

      assert.equal(
        getSoftClipLatencySamples(settings),
        LATENCY_SAMPLES,
        'La latence annoncée par Z-Clipper doit être de 12 échantillons.'
      );

      // Référence Wet : même traitement DSP que celui utilisé par l'export.
      const wet = processSoftClip(
        [input],
        SAMPLE_RATE,
        { ...settings, mix: 100 }
      ).channels[0];

      // Résultat attendu : mélange aligné à l'échantillon 0 (sans silence de tête).
      const expected = new Float32Array(input.length);

      for (let i = 0; i < input.length; i++) {
        expected[i] =
          input[i] * (1 - SLOT_MIX / 100) +
          wet[i] * (SLOT_MIX / 100);
      }

      const config: SerializedMasteringExportConfig = {
        version: MASTERING_EXPORT_SCHEMA_VERSION,

        pre: {
          inputGainDb: 0,
          trimDb: [0, 0],
          pan: 0,
          mono: false,
          swapLR: false,
        },

        slots: [
          {
            uid: `z-clipper-export-${factor}x`,
            effect: 'softclip',
            enabled: true,
            mix: SLOT_MIX,
            params: settings as unknown as Record<string, unknown>,
          },
        ],

        post: {
          outputGainDb: 0,
          outputTrimDb: [0, 0],
          ceilingEnabled: false,
        },

        bitDepth: 32,
        dither: false,
        format: 'wav',
      };

      // Exécution du véritable moteur d'export.
      const exported = await exportMasteringPipeline(
        [input],
        SAMPLE_RATE,
        config
      );

      assert.equal(exported.cancelled, false);
      assert.ok(exported.wavBytes, 'Le moteur doit produire un fichier WAV.');
      assert.equal(exported.channels.length, 1);
      assert.equal(exported.channels[0].length, input.length);

      const actual = exported.channels[0];

      // Le résultat exporté doit correspondre au mélange aligné à l'échantillon 0.
      const alignedError = maxDifference(actual, expected);

      assert.ok(
        alignedError < 1e-6,
        `Désalignement Dry/Wet en ${factor}x : erreur maximale ${alignedError}`
      );

      // Vérifie qu'aucun silence artificiel n'est inséré en tête et que l'impulsion à i=256 reste à i=256.
      assert.ok(Math.abs(actual[1]) > 1e-3, `Silence parasite en tête d'export en ${factor}x.`);
      let impPeakIdx = 250;
      let impPeakVal = 0;
      for (let i = 250; i <= 275; i++) {
        const v = Math.abs(actual[i] - (0.48 * Math.sin((2 * Math.PI * 997 * i) / SAMPLE_RATE) + 0.22 * Math.sin((2 * Math.PI * 3211 * i) / SAMPLE_RATE)) * 0.5);
        if (v > impPeakVal) { impPeakVal = v; impPeakIdx = i; }
      }
      assert.equal(impPeakIdx, 256, `Impulsion décalée à ${impPeakIdx} au lieu de 256 en ${factor}x.`);

      // Contrôle négatif : un mélange avec Dry retardé de 12 échantillons doit être différent.
      const delayedDry = delaySignal(input, LATENCY_SAMPLES);
      const misAligned = new Float32Array(input.length);

      for (let i = 0; i < input.length; i++) {
        misAligned[i] =
          delayedDry[i] * (1 - SLOT_MIX / 100) +
          wet[i] * (SLOT_MIX / 100);
      }

      const misAlignedError = maxDifference(actual, misAligned);

      assert.ok(
        misAlignedError > 1e-3,
        `Le contrôle négatif ne détecte pas le décalage de 12 éch. en ${factor}x.`
      );

      console.log(
        `  ${factor}x : erreur alignée à 0=${alignedError.toExponential(3)}, ` +
        `erreur avec Dry retardé de 12=${misAlignedError.toExponential(3)}, impulsion à i=${impPeakIdx}`
      );
    }
  );
}
