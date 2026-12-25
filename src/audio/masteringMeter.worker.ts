import { analyzeAudio } from './loudness';

type Request = {
  id: number;
  channels: Float32Array[];
  sampleRate: number;
};

let currentToken: { cancelled: boolean } | null = null;

self.onmessage = async (event: MessageEvent<Request>) => {
  const { id, channels, sampleRate } = event.data;
  if (currentToken) currentToken.cancelled = true;
  const token = { cancelled: false };
  currentToken = token;

  try {
    const analysis = await analyzeAudio(channels, sampleRate, token);
    if (token.cancelled || !analysis) return;
    const transfers: ArrayBuffer[] = [
      ...analysis.kEnergy.map((a) => a.buffer as ArrayBuffer),
      ...analysis.rawEnergy.map((a) => a.buffer as ArrayBuffer),
      ...analysis.rawPeak.map((a) => a.buffer as ArrayBuffer),
    ];
    self.postMessage({ id, analysis }, { transfer: transfers });
  } catch (error) {
    if (!token.cancelled) {
      self.postMessage({ id, error: String(error) });
    }
  }
};
