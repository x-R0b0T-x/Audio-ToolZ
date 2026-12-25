import { removeClicks } from './declick.mjs';

const ctx = self;

ctx.onmessage = (event) => {
  const { id, channels, sampleRate, tolerance, maxMs, stereoVinyl, popStrength, decrackle } = event.data;
  try {
    const result = removeClicks(channels, sampleRate, {
      tolerance,
      maxMs,
      stereoVinyl,
      popStrength,
      decrackle,
    });
    const marks = result.events.map((c) => c.start);
    const transferables = result.channels.map((ch) => ch.buffer);
    ctx.postMessage(
      { id, ok: true, channels: result.channels, marks, cracklesFixed: result.cracklesFixed ?? 0 },
      { transfer: transferables }
    );
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
