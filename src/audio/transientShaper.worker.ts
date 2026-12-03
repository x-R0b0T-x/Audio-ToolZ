import {
  renderTransientWindowWithScope,
  type TransientShaperSettings,
} from './transientShaperDsp';

type Request =
  | { kind: 'init'; channels: Float32Array[]; sampleRate: number }
  | {
      kind: 'render';
      id: number;
      settings: TransientShaperSettings;
      from: number;
      to: number;
      scopeOnly?: boolean;
      binsPerSec?: number;
    };

let source: Float32Array[] | null = null;
let rate = 44100;

self.onmessage = (event: MessageEvent<Request>) => {
  const request = event.data;
  if (request.kind === 'init') {
    source = request.channels;
    rate = request.sampleRate;
    return;
  }
  const { id, settings, from, to, scopeOnly = false, binsPerSec = 120 } = request;
  try {
    if (!source) throw new Error('Source Z-Transient non initialisée');
    const { channels, scope } = renderTransientWindowWithScope(
      source,
      rate,
      settings,
      from,
      to,
      binsPerSec,
      scopeOnly
    );
    const transfer: ArrayBuffer[] = channels.map((ch) => ch.buffer as ArrayBuffer);
    if (scope) {
      transfer.push(
        scope.inPeak.buffer as ArrayBuffer,
        scope.outPeak.buffer as ArrayBuffer,
        scope.gainDb.buffer as ArrayBuffer,
        scope.atkDb.buffer as ArrayBuffer,
        scope.pumpDb.buffer as ArrayBuffer,
        scope.susDb.buffer as ArrayBuffer
      );
    }
    self.postMessage(
      { id, channels: scopeOnly ? undefined : channels, scope, from, to, scopeOnly },
      { transfer }
    );
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
