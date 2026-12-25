export const REVERB_SPACES = ['room', 'hall', 'plate', 'chamber', 'spring'];
export const REVERB_ENGINES = ['schroeder', 'fdn'];

export const REVERB_SPACE_PROFILES = Object.freeze({
  room: Object.freeze({
    combs: [0.0181, 0.0217, 0.0253, 0.0289, 0.0319, 0.0357, 0.0391, 0.0433],
    taps: [0.003, 0.007, 0.012, 0.019, 0.028],
    aps: [0.0031, 0.0013, 0.0007],
    erGain: 1.35,
  }),
  hall: Object.freeze({
    combs: [0.0297, 0.0371, 0.0411, 0.0437, 0.0479, 0.0531, 0.0593, 0.0677],
    taps: [0.007, 0.013, 0.023, 0.037, 0.061],
    aps: [0.0047, 0.0017, 0.0009],
    erGain: 1.0,
  }),
  plate: Object.freeze({
    combs: [0.0233, 0.0277, 0.0313, 0.0349, 0.0389, 0.0421, 0.0463, 0.0509],
    taps: [0.002, 0.005, 0.009, 0.015, 0.022],
    aps: [0.0061, 0.0037, 0.0019],
    erGain: 0.45,
  }),
  chamber: Object.freeze({
    combs: [0.0241, 0.0293, 0.0337, 0.0379, 0.0419, 0.0467, 0.0517, 0.0571],
    taps: [0.005, 0.011, 0.018, 0.029, 0.044],
    aps: [0.0041, 0.0021, 0.0011],
    erGain: 1.15,
  }),
  spring: Object.freeze({
    combs: [0.0137, 0.0163, 0.0199, 0.0229, 0.0271, 0.0311, 0.0367, 0.0419],
    taps: [0.002, 0.006, 0.011, 0.017, 0.026],
    aps: [0.0079, 0.0053, 0.0029],
    erGain: 0.72,
  }),
});

export const DEFAULT_REVERB = Object.freeze({
  size: 50,
  decay: 2,
  preDelay: 20,
  diffusion: 70,
  damping: 6000,
  lowCut: 100,
  modulation: 20,
  rate: 0.6,
  width: 100,
  direct: 100,
  reflections: 25,
  reverb: 30,
  space: 'hall',
  engine: 'schroeder',
  freeze: false,
  ducking: 0,
  globalMix: 100,
});

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function reverbSettings(v = {}) {
  const limits = {
    size: [0, 100],
    decay: [0.1, 20],
    preDelay: [0, 2000],
    diffusion: [0, 100],
    damping: [200, 20000],
    lowCut: [20, 2000],
    modulation: [0, 100],
    rate: [0.05, 5],
    width: [0, 200],
    direct: [0, 150],
    reflections: [0, 150],
    reverb: [0, 150],
    ducking: [0, 100],
    globalMix: [0, 100],
  };
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(limits)) {
    const raw = v[k];
    out[k] = clamp(Number.isFinite(raw) ? raw : DEFAULT_REVERB[k], lo, hi);
  }
  out.space = REVERB_SPACES.includes(v.space) ? v.space : DEFAULT_REVERB.space;
  out.engine = REVERB_ENGINES.includes(v.engine) ? v.engine : DEFAULT_REVERB.engine;
  out.freeze = typeof v.freeze === 'boolean' ? v.freeze : DEFAULT_REVERB.freeze;
  return out;
}

function validate(ch, sr) {
  if (!Number.isFinite(sr) || sr < 8000 || sr > 384000) throw new RangeError('Fréquence non prise en charge.');
  if (!Array.isArray(ch) || !ch.length || ch.length > 32) throw new RangeError('Un à 32 canaux sont requis.');
  const n = ch[0].length;
  for (const c of ch) {
    if (!(c instanceof Float32Array) || c.length !== n) throw new TypeError('Canaux Float32Array de même longueur requis.');
    for (const x of c) if (!Number.isFinite(x)) throw new TypeError('Échantillon non fini.');
  }
  return n;
}

function line(length) {
  let size = 16;
  while (size < Math.ceil(length) + 8) size <<= 1;
  const data = new Float32Array(size), mask = size - 1, limit = size - 2;
  let at = 0;
  return {
    read(delay) {
      const d = delay < 1 ? 1 : delay > limit ? limit : delay;
      const p = at - d, q = p < 0 ? p + size : p, a = q | 0, f = q - a;
      return data[a] * (1 - f) + data[(a + 1) & mask] * f;
    },
    write(x) {
      data[at] = x;
      at = (at + 1) & mask;
    },
  };
}

export function renderReverb(channels, sampleRate, values = {}, options = {}) {
  const n = validate(channels, sampleRate);
  const p = reverbSettings(values);
  const gMix = p.globalMix / 100;
  if (gMix <= 0) {
    return {
      channels: channels.map((c) => new Float32Array(c)),
      wet: channels.map(() => new Float32Array(n)),
      tailSamples: 0,
    };
  }
  const dry = channels.map((c) => Float32Array.from(c, (x) => (x * p.direct) / 100));
  if (!n || !channels.some((c) => c.some((x) => x !== 0)) || (!p.reflections && !p.reverb)) {
    const out =
      gMix >= 1
        ? dry
        : channels.map((c, k) =>
            Float32Array.from(c, (x, i) => x * (1 - gMix) + dry[k][i] * gMix)
          );
    return { channels: out, wet: channels.map(() => new Float32Array(n)), tailSamples: 0 };
  }

  const profile = REVERB_SPACE_PROFILES[p.space] ?? REVERB_SPACE_PROFILES.hall;
  const scale = 0.35 + (1.65 * p.size) / 100;
  const pre = Math.round((p.preDelay * sampleRate) / 1000);
  const fullTail = Math.ceil(sampleRate * (p.preDelay / 1000 + (p.decay * 5) / 3 + 0.15 * scale));
  const tail = Number.isFinite(options.maxTailSamples)
    ? Math.max(0, Math.min(fullTail, Math.floor(options.maxTailSamples)))
    : fullTail;
  const total = n + tail;

  const duckAmt = p.ducking / 100;
  const duckAtk = Math.exp(-1 / Math.max(1, sampleRate * 0.005));
  const duckRel = Math.exp(-1 / Math.max(1, sampleRate * 0.18));
  const duckEnvArr = duckAmt > 0 ? new Float32Array(total) : null;
  if (duckEnvArr) {
    let env = 0;
    for (let i = 0; i < total; i++) {
      let pk = 0;
      if (i < n) {
        for (let c = 0; c < channels.length; c++) {
          const a = Math.abs(channels[c][i]);
          if (a > pk) pk = a;
        }
      }
      const coeff = pk > env ? duckAtk : duckRel;
      env = coeff * env + (1 - coeff) * pk;
      duckEnvArr[i] = 1 / (1 + env * duckAmt * 6.0);
    }
  }

  const wet = channels.map((input, channel) => {
    const out = new Float32Array(total);
    const predelay = new Float32Array(pre + 1);
    let pos = 0, low = 0, lastInput = 0, high = 0;
    let dcPrevIn = 0, dcPrevOut = 0;
    const highA = Math.exp((-2 * Math.PI * Math.min(p.lowCut, sampleRate * 0.45)) / sampleRate);
    const dampA = Math.exp((-2 * Math.PI * Math.min(p.damping, sampleRate * 0.45)) / sampleRate);
    const depth = (p.modulation / 100) * sampleRate * 0.0005;
    const omega = (2 * Math.PI * p.rate) / sampleRate;

    const combs = profile.combs.map((t, k) => {
      const delay = sampleRate * (t * scale + channel * 0.00073 + k * 0.00011);
      const phase = k * 0.79 + channel * 0.43;
      const baseFb = 10 ** ((-3 * delay) / (sampleRate * p.decay));
      return {
        delay,
        line: line(delay + depth + 4),
        low: 0,
        feedback: p.freeze ? 0.9992 : baseFb,
        cph: Math.cos(phase),
        sph: Math.sin(phase),
      };
    });

    const early = line(sampleRate * 0.12 * scale + 8);
    const taps = profile.taps;
    const aps = profile.aps.map((t) => {
      const delay = Math.max(1, Math.round(t * scale * sampleRate));
      return { delay, line: line(delay + 2) };
    });
    const diff = (p.diffusion / 100) * 0.7;
    const erGain = (p.reflections / 100) * profile.erGain;
    const revGain = p.reverb / 100;

    for (let i = 0; i < total; i++) {
      let x = i < n ? input[i] : 0;
      if (pre) {
        const old = predelay[pos];
        predelay[pos] = x;
        pos = (pos + 1) % pre;
        x = old;
      }
      high = highA * (high + x - lastInput);
      lastInput = x;
      low = (1 - dampA) * high + dampA * low;

      let reflections = 0;
      let late = 0;
      for (let k = 0; k < taps.length; k++) {
        reflections += (early.read(sampleRate * taps[k] * scale) * (k % 2 ? -1 : 1)) / (k + 2);
      }
      early.write(low);

      const sa = depth > 0 ? Math.sin(omega * i) : 0;
      const ca = depth > 0 ? Math.cos(omega * i) : 0;
      const combInj = p.freeze && i > Math.min(n, Math.round(sampleRate * 0.15)) ? 0 : low;
      if (p.engine === 'fdn') {
        // Réseau FDN 8x8 orthogonal Hadamard normalisé (1/sqrt(8)) — stabilité BIBO garantie
        const y0 = combs[0].line.read(combs[0].delay + depth * (sa * combs[0].cph + ca * combs[0].sph));
        const y1 = combs[1].line.read(combs[1].delay + depth * (sa * combs[1].cph + ca * combs[1].sph));
        const y2 = combs[2].line.read(combs[2].delay + depth * (sa * combs[2].cph + ca * combs[2].sph));
        const y3 = combs[3].line.read(combs[3].delay + depth * (sa * combs[3].cph + ca * combs[3].sph));
        const y4 = combs[4].line.read(combs[4].delay + depth * (sa * combs[4].cph + ca * combs[4].sph));
        const y5 = combs[5].line.read(combs[5].delay + depth * (sa * combs[5].cph + ca * combs[5].sph));
        const y6 = combs[6].line.read(combs[6].delay + depth * (sa * combs[6].cph + ca * combs[6].sph));
        const y7 = combs[7].line.read(combs[7].delay + depth * (sa * combs[7].cph + ca * combs[7].sph));

        const d0 = (combs[0].low = (1 - dampA) * y0 + dampA * combs[0].low);
        const d1 = (combs[1].low = (1 - dampA) * y1 + dampA * combs[1].low);
        const d2 = (combs[2].low = (1 - dampA) * y2 + dampA * combs[2].low);
        const d3 = (combs[3].low = (1 - dampA) * y3 + dampA * combs[3].low);
        const d4 = (combs[4].low = (1 - dampA) * y4 + dampA * combs[4].low);
        const d5 = (combs[5].low = (1 - dampA) * y5 + dampA * combs[5].low);
        const d6 = (combs[6].low = (1 - dampA) * y6 + dampA * combs[6].low);
        const d7 = (combs[7].low = (1 - dampA) * y7 + dampA * combs[7].low);

        const a0 = d0 + d1, a1 = d0 - d1, a2 = d2 + d3, a3 = d2 - d3;
        const a4 = d4 + d5, a5 = d4 - d5, a6 = d6 + d7, a7 = d6 - d7;
        const b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3;
        const b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;
        const S = 0.3535533905932738;
        const hs = [
          (b0 + b4) * S, (b1 + b5) * S, (b2 + b6) * S, (b3 + b7) * S,
          (b0 - b4) * S, (b1 - b5) * S, (b2 - b6) * S, (b3 - b7) * S,
        ];
        const inNorm = combInj * S;
        for (let k = 0; k < 8; k++) {
          const v = inNorm + hs[k] * combs[k].feedback;
          combs[k].line.write(Number.isFinite(v) ? v : 0);
        }
        late = (channel === 0 ? (y0 - y2 + y4 - y6) : (y1 - y3 + y5 - y7)) * 0.5;
      } else {
        for (const c of combs) {
          const delayed = c.line.read(c.delay + depth * (sa * c.cph + ca * c.sph));
          c.low = (1 - dampA) * delayed + dampA * c.low;
          const fbSample = combInj + c.low * c.feedback;
          c.line.write(Number.isFinite(fbSample) ? fbSample : 0);
          late += delayed / combs.length;
        }
      }
      for (const a of aps) {
        const delayed = a.line.read(a.delay);
        const y = delayed - diff * late;
        a.line.write(late + diff * y);
        late = y;
      }

      if (p.freeze) {
        // Bloqueur DC anti-dérive sur gel prolongé
        const dcOut = late - dcPrevIn + 0.995 * dcPrevOut;
        dcPrevIn = late;
        dcPrevOut = dcOut;
        late = dcOut;
      }

      const dGain = duckEnvArr ? duckEnvArr[i] : 1;
      const sample = (reflections * erGain + late * revGain) * dGain;
      out[i] = Number.isFinite(sample) ? sample : 0;
    }
    return out;
  });

  if (wet.length === 2) {
    for (let i = 0; i < total; i++) {
      const mid = (wet[0][i] + wet[1][i]) * 0.5;
      const side = ((wet[0][i] - wet[1][i]) * 0.5 * p.width) / 100;
      wet[0][i] = mid + side;
      wet[1][i] = mid - side;
    }
  }
  return {
    channels: wet.map((c, k) =>
      Float32Array.from(c, (x, i) => {
        const proc = x + (dry[k][i] ?? 0);
        if (gMix >= 1) return proc;
        const orig = channels[k][i] ?? 0;
        return orig * (1 - gMix) + proc * gMix;
      })
    ),
    wet,
    tailSamples: tail,
  };
}

export function applyReverbRange(channels, sampleRate, start, end, values = {}) {
  const n = validate(channels, sampleRate);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > n) {
    throw new RangeError('Sélection hors limites.');
  }
  if (start === end) return { channels: channels.map((c) => c.slice()), tailSamples: 0 };
  const r = renderReverb(
    channels.map((c) => c.subarray(start, end)),
    sampleRate,
    values
  );
  const length = Math.max(n, start + r.channels[0].length);
  const count = end - start;
  return {
    channels: channels.map((c, k) => {
      const out = new Float32Array(length);
      out.set(c);
      out.set(r.channels[k].subarray(0, count), start);
      for (let i = count; i < r.channels[k].length; i++) out[start + i] += r.wet[k][i];
      return out;
    }),
    tailSamples: r.tailSamples,
  };
}
