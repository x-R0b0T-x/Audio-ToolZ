import { renderReviverWindow, type ReviverSettings } from './reviverDsp';

type Request =
  | { kind: 'init'; channels: Float32Array[]; sampleRate: number }
  | { kind: 'render'; id: number; settings: ReviverSettings; from: number; to: number };

let source: Float32Array[] | null = null;
let rate = 44100;

self.onmessage = (event: MessageEvent<Request>) => {
  const request = event.data;
  if (request.kind === 'init') {
    source = request.channels;
    rate = request.sampleRate;
    return;
  }
  const { id, settings, from, to } = request;
  try {
    if (!source) throw new Error('Source Z-Reviver non initialisée');
    const channels = renderReviverWindow(source, rate, settings, from, to);
    self.postMessage(
      { id, channels, from, to },
      { transfer: channels.map((ch) => ch.buffer as ArrayBuffer) }
    );
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
