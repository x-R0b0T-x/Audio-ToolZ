import { detectAdaptiveKicks, detectBpmAndBeats, type BpmDetectionMode } from './dsp';
import type { BpmDetectionResult } from './types';

export interface RhythmWorkerRequest {
  requestId: number;
  mode: BpmDetectionMode;
  sampleRate: number;
  channels: Float32Array[];
}

export interface RhythmWorkerResponse {
  requestId: number;
  result: BpmDetectionResult;
  elapsedMs: number;
}

self.onmessage = (event: MessageEvent<RhythmWorkerRequest>) => {
  const { requestId, mode, sampleRate, channels } = event.data;
  const t0 = performance.now();
  const result =
    mode === 'kicks'
      ? detectAdaptiveKicks(channels, sampleRate)
      : detectBpmAndBeats(channels, sampleRate);
  const elapsedMs = performance.now() - t0;
  const payload: RhythmWorkerResponse = { requestId, result, elapsedMs };
  self.postMessage(payload);
};
