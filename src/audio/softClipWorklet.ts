
/**
 * Z-Clipper — AudioWorklet temps réel.
 * Interpolateur FIR polyphasé avant la non-linéarité, puis FIR anti-aliasing.
 * Miroir du DSP hors ligne ; aucune allocation dans process().
 * Latence Wet/Dry fixe : 12 échantillons en 2x/4x.
 */

export const SOFTCLIP_WORKLET_NAME = 'zonyx-softclip-processor';

export interface SoftClipWorkletPacket {
  inPeakDb: number;
  outPeakDb: number;
  clipGrDb: number;
}

export const SOFTCLIP_WORKLET_CODE = `
class ZonyxSoftClipProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.disposed = false;
    this.bypass = false;
    this.targetDriveLin = 1;
    this.targetThreshLin = 1;
    this.targetOutLin = 1;
    this.targetWet = 1;
    this.modeCode = 0;
    this.curveCode = 0;
    this.oversamplingFactor = 2;

    this.curDriveLin = 1;
    this.curThreshLin = 1;
    this.curOutLin = 1;
    this.curWet = 1;

    this.maxChannels = 64;
    this.maxInputHistory = 33;
    this.maxOutputHistory = 65;
    this.maxDryDelay = 12;

    this.inputHistory = new Float32Array(
      this.maxChannels * this.maxInputHistory
    );
    this.outputHistory = new Float32Array(
      this.maxChannels * this.maxOutputHistory
    );
    this.inputWrite = new Uint8Array(this.maxChannels);
    this.outputWrite = new Uint8Array(this.maxChannels);
    this.dryDelay = new Float32Array(
      this.maxChannels * this.maxDryDelay
    );
    this.dryWrite = new Uint8Array(this.maxChannels);

    this.interpolator2x = this.makeInterpolationPhases(2, 17);
    this.interpolator4x = this.makeInterpolationPhases(4, 33);
    this.decimator2x = this.makeLowpass(33, 0.225);
    this.decimator4x = this.makeLowpass(65, 0.1125);

    this.smoothAlpha = 1 - Math.exp(
      -1 / Math.max(1, sampleRate * 0.008)
    );

    this.meterCounter = 0;
    this.meterInterval = Math.max(
      128,
      Math.round(sampleRate / 20)
    );

    this.accInPeak = 0;
    this.accOutPeak = 0;
    this.accGrDb = 0;

    this.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;

      if (m.dispose) {
        this.disposed = true;
        return;
      }

      if (
        typeof m.bypass === 'boolean' &&
        m.bypass !== this.bypass
      ) {
        this.bypass = m.bypass;
        this.resetOversamplingState();
      }

      if (m.mode === 'hard') this.modeCode = 1;
      else if (m.mode === 'soft') this.modeCode = 0;

      if (
        typeof m.driveDb === 'number' &&
        Number.isFinite(m.driveDb)
      ) {
        this.targetDriveLin = Math.pow(
          10,
          Math.max(0, Math.min(24, m.driveDb)) / 20
        );
      }

      if (
        typeof m.thresholdDb === 'number' &&
        Number.isFinite(m.thresholdDb)
      ) {
        this.targetThreshLin = Math.pow(
          10,
          Math.max(-18, Math.min(0, m.thresholdDb)) / 20
        );
      }

      if (
        typeof m.outputGainDb === 'number' &&
        Number.isFinite(m.outputGainDb)
      ) {
        this.targetOutLin = Math.pow(
          10,
          Math.max(-12, Math.min(12, m.outputGainDb)) / 20
        );
      }

      if (
        typeof m.mix === 'number' &&
        Number.isFinite(m.mix)
      ) {
        this.targetWet = Math.max(
          0,
          Math.min(100, m.mix)
        ) / 100;
      }

      if (m.curve === 'soft') this.curveCode = 0;
      else if (m.curve === 'warm') this.curveCode = 1;
      else if (
        m.curve === 'tight' ||
        m.curve === 'hard'
      ) {
        this.curveCode = 2;
      }

      let nextFactor = this.oversamplingFactor;

      const hasValidFactor =
        m.oversamplingFactor === 1 ||
        m.oversamplingFactor === 2 ||
        m.oversamplingFactor === 4;

      if (
        hasValidFactor &&
        (
          typeof m.oversample !== 'boolean' ||
          m.oversample === (m.oversamplingFactor > 1)
        )
      ) {
        nextFactor = m.oversamplingFactor;
      } else if (typeof m.oversample === 'boolean') {
        nextFactor = m.oversample ? 2 : 1;
      }

      if (nextFactor !== this.oversamplingFactor) {
        this.oversamplingFactor = nextFactor;
        this.resetOversamplingState();
      }
    };
  }

  makeLowpass(taps, cutoff) {
    const coeffs = new Float64Array(taps);
    const center = (taps - 1) / 2;
    let sum = 0;

    for (let i = 0; i < taps; i++) {
      const x = i - center;

      const sinc = Math.abs(x) < 1e-12
        ? 2 * cutoff
        : Math.sin(2 * Math.PI * cutoff * x) /
          (Math.PI * x);

      const window =
        0.42 -
        0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) +
        0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));

      coeffs[i] = sinc * window;
      sum += coeffs[i];
    }

    if (Math.abs(sum) > 1e-12) {
      for (let i = 0; i < taps; i++) {
        coeffs[i] /= sum;
      }
    }

    return coeffs;
  }

  makeInterpolationPhases(factor, taps) {
    const highRateCoeffs = new Float64Array(taps);
    const center = (taps - 1) / 2;

    for (let i = 0; i < taps; i++) {
      const x = (i - center) / factor;

      const sinc = Math.abs(x) < 1e-12
        ? 1
        : Math.sin(Math.PI * x) / (Math.PI * x);

      const window =
        0.42 -
        0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) +
        0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));

      highRateCoeffs[i] = sinc * window;
    }

    const phases = [];

    for (let phase = 0; phase < factor; phase++) {
      const count = Math.ceil((taps - phase) / factor);
      const coeffs = new Float64Array(count);
      let sum = 0;

      for (let k = 0; k < count; k++) {
        const value = highRateCoeffs[phase + k * factor];
        coeffs[k] = value;
        sum += value;
      }

      if (Math.abs(sum) > 1e-12) {
        for (let k = 0; k < count; k++) {
          coeffs[k] /= sum;
        }
      }

      phases.push(coeffs);
    }

    return phases;
  }

  resetOversamplingState() {
    this.inputHistory.fill(0);
    this.outputHistory.fill(0);
    this.inputWrite.fill(0);
    this.outputWrite.fill(0);
    this.dryDelay.fill(0);
    this.dryWrite.fill(0);
  }

  shape(x, curveCode, modeCode, threshold) {
    const t = threshold > 1e-6 ? threshold : 1e-6;

    if (modeCode === 1) {
      return x < -t ? -t : x > t ? t : x;
    }

    const u = x / t;

    if (curveCode === 1) {
      if (u >= 1.5) return t;
      if (u <= -1.5) return -t;

      return t * (u - (4 / 27) * u * u * u);
    }

    if (curveCode === 2) {
      const absU = u < 0 ? -u : u;

      if (absU <= 0.7) return x;

      const shaped =
        0.7 + 0.3 * Math.tanh((absU - 0.7) / 0.3);

      return (u < 0 ? -shaped : shaped) * t;
    }

    return t * Math.tanh(u);
  }

  process(inputs, outputs) {
    if (this.disposed) return false;

    const input = inputs[0];
    const output = outputs[0];

    if (!output || output.length === 0) return true;

    if (!input || input.length === 0) {
      for (let c = 0; c < output.length; c++) {
        output[c].fill(0);
      }
      return true;
    }

    const channelCount = output.length;
    const frames = output[0].length;

    if (this.bypass) {
      for (let c = 0; c < channelCount; c++) {
        const src = input[Math.min(c, input.length - 1)];
        const dst = output[c];

        for (let i = 0; i < frames; i++) {
          const v = src[i];
          dst[i] = v;

          const a = Math.abs(v);

          if (a > this.accInPeak) {
            this.accInPeak = a;
          }

          if (a > this.accOutPeak) {
            this.accOutPeak = a;
          }
        }
      }

      this.meterCounter += frames;

      if (this.meterCounter >= this.meterInterval) {
        this.postMeters();
      }

      return true;
    }

    const alpha = this.smoothAlpha;

    let drive = this.curDriveLin;
    let threshold = this.curThreshLin;
    let outGain = this.curOutLin;
    let wet = this.curWet;

    const targetDrive = this.targetDriveLin;
    const targetThreshold = this.targetThreshLin;
    const targetOut = this.targetOutLin;
    const targetWet = this.targetWet;

    const modeCode = this.modeCode;
    const curveCode = this.curveCode;
    const factor = this.oversamplingFactor;

    const interpolator =
      factor === 4
        ? this.interpolator4x
        : this.interpolator2x;

    const decimator =
      factor === 4
        ? this.decimator4x
        : this.decimator2x;

    const inputTaps = factor === 4 ? 33 : 17;
    const outputTaps = factor === 4 ? 65 : 33;
    const latency = this.maxDryDelay;

    for (let i = 0; i < frames; i++) {
      drive += (targetDrive - drive) * alpha;
      threshold += (targetThreshold - threshold) * alpha;
      outGain += (targetOut - outGain) * alpha;
      wet += (targetWet - wet) * alpha;

      const dry = 1 - wet;

      const safeThreshold =
        threshold > 1e-6 ? threshold : 1e-6;

      const neutral =
        wet <= 0.0001 ||
        (
          modeCode === 0 &&
          drive <= 1.0001 &&
          safeThreshold >= 0.9999 &&
          Math.abs(outGain - 1) <= 0.0001
        );

      for (let c = 0; c < channelCount; c++) {
        const src = input[Math.min(c, input.length - 1)];
        const dst = output[c];

        const x = src[i];
        const absX = Math.abs(x);

        if (absX > this.accInPeak) {
          this.accInPeak = absX;
        }

        const driven = x * drive;

        let shaped;
        let dryAligned = x;

        if (factor === 1 || c >= this.maxChannels) {
          shaped = this.shape(
            driven,
            curveCode,
            modeCode,
            safeThreshold
          );
        } else {
          const inputBase = c * this.maxInputHistory;
          const outputBase = c * this.maxOutputHistory;

          const inputIndex = this.inputWrite[c];

          this.inputHistory[inputBase + inputIndex] = driven;

          let outputIndex = this.outputWrite[c];
          let filtered = 0;

          for (let phase = 0; phase < factor; phase++) {
            const phaseCoeffs = interpolator[phase];

            let interpolated = 0;

            for (let k = 0; k < phaseCoeffs.length; k++) {
              let read = inputIndex - k;

              if (read < 0) {
                read += inputTaps;
              }

              interpolated +=
                phaseCoeffs[k] *
                this.inputHistory[inputBase + read];
            }

            const highRateSample = this.shape(
              interpolated,
              curveCode,
              modeCode,
              safeThreshold
            );

            this.outputHistory[
              outputBase + outputIndex
            ] = highRateSample;

            outputIndex++;

            if (outputIndex >= outputTaps) {
              outputIndex = 0;
            }

            if (phase === 0) {
              let sum = 0;

              let read =
                outputIndex === 0
                  ? outputTaps - 1
                  : outputIndex - 1;

              for (let k = 0; k < outputTaps; k++) {
                sum +=
                  decimator[k] *
                  this.outputHistory[outputBase + read];

                read--;

                if (read < 0) {
                  read = outputTaps - 1;
                }
              }

              filtered = sum;
            }
          }

          this.inputWrite[c] =
            (inputIndex + 1) % inputTaps;

          this.outputWrite[c] = outputIndex;

          // Compensation de latence : 12 échantillons.
          // Cette ligne reste alimentée même en mode neutre.
          const dryBase = c * latency;
          const dryIndex = this.dryWrite[c];

          dryAligned =
            this.dryDelay[dryBase + dryIndex];

          this.dryDelay[dryBase + dryIndex] = x;

          this.dryWrite[c] =
            (dryIndex + 1) % latency;

          shaped = filtered;
        }

        // En mode neutre, on conserve le signal original,
        // mais on respecte la latence du chemin 2x/4x.
        // Le FIR continue de tourner pour garder son historique
        // prêt lors de la réactivation du traitement.
        if (neutral) {
          const neutralOutput =
            factor > 1 && c < this.maxChannels
              ? dryAligned
              : x;

          dst[i] = neutralOutput;

          const absNeutralOutput = Math.abs(neutralOutput);

          if (absNeutralOutput > this.accOutPeak) {
            this.accOutPeak = absNeutralOutput;
          }

          continue;
        }

        const absDriven = Math.abs(driven);
        const absShaped = Math.abs(shaped);

        if (
          absDriven > 1e-5 &&
          absShaped < absDriven
        ) {
          const gr =
            20 *
            Math.log10(
              absDriven / Math.max(1e-6, absShaped)
            );

          if (gr > this.accGrDb) {
            this.accGrDb = gr;
          }
        }

        const y =
          dryAligned * dry +
          shaped * outGain * wet;

        const outSample =
          Number.isFinite(y) ? y : 0;

        dst[i] = outSample;

        const absY = Math.abs(outSample);

        if (absY > this.accOutPeak) {
          this.accOutPeak = absY;
        }
      }
    }

    this.curDriveLin = drive;
    this.curThreshLin = threshold;
    this.curOutLin = outGain;
    this.curWet = wet;

    this.meterCounter += frames;

    if (this.meterCounter >= this.meterInterval) {
      this.postMeters();
    }

    return true;
  }

  postMeters() {
    const inPeakDb =
      this.accInPeak > 1e-6
        ? 20 * Math.log10(this.accInPeak)
        : -120;

    const outPeakDb =
      this.accOutPeak > 1e-6
        ? 20 * Math.log10(this.accOutPeak)
        : -120;

    this.port.postMessage({
      inPeakDb,
      outPeakDb,
      clipGrDb: this.accGrDb
    });

    this.meterCounter = 0;
    this.accInPeak = 0;
    this.accOutPeak = 0;
    this.accGrDb = 0;
  }
}

registerProcessor('${SOFTCLIP_WORKLET_NAME}', ZonyxSoftClipProcessor);
`;
