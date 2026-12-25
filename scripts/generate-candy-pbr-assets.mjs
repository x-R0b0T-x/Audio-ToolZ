// Deterministic local optical-glass & bubble PNG asset generator for Audio ToolZ Candy theme.
// Produces 16 transparent RGBA PNG sprites and seamless dreamy pastel textures
// inspired by MSN Messenger / Frutiger Aero liquid glass, iridescent soap bubbles,
// and delicate girly pastel rainbow pearl shimmer. Zero external dependencies.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(process.cwd(), 'src/assets/themes/candy');
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Minimal lossless RGBA PNG encoder
// ---------------------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function writePng(filePath, width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    const srcStart = y * width * 4;
    for (let i = 0; i < width * 4; i++) raw[rowStart + 1 + i] = rgba[srcStart + i];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
  return png.length;
}

// ---------------------------------------------------------------------------
// Math & color utilities
// ---------------------------------------------------------------------------
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoise(x, y, seed = 0, px = 0, py = 0) {
  let xi = Math.floor(x);
  let yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  let x1 = xi + 1;
  let y1 = yi + 1;
  if (px > 0) {
    xi = ((xi % px) + px) % px;
    x1 = ((x1 % px) + px) % px;
  }
  if (py > 0) {
    yi = ((yi % py) + py) % py;
    y1 = ((y1 % py) + py) % py;
  }
  return lerp(
    lerp(hash2(xi, yi, seed), hash2(x1, yi, seed), u),
    lerp(hash2(xi, y1, seed), hash2(x1, y1, seed), u),
    v
  );
}

function fbm(x, y, octaves, seed = 0, px = 0, py = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 37, px * freq, py * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function downsample2x(srcW, srcH, floatBuf) {
  const dstW = srcW >> 1;
  const dstH = srcH >> 1;
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = ((y * 2 + dy) * srcW + (x * 2 + dx)) * 4;
          const pa = floatBuf[i + 3];
          r += floatBuf[i] * pa;
          g += floatBuf[i + 1] * pa;
          b += floatBuf[i + 2] * pa;
          a += pa;
        }
      }
      const o = (y * dstW + x) * 4;
      const fa = a * 0.25;
      if (a > 1e-6) {
        out[o] = Math.round(clamp(r / a) * 255);
        out[o + 1] = Math.round(clamp(g / a) * 255);
        out[o + 2] = Math.round(clamp(b / a) * 255);
      }
      out[o + 3] = Math.round(clamp(fa) * 255);
    }
  }
  return { width: dstW, height: dstH, data: out };
}

function roundedRectSdf(x, y, hx, hy, r) {
  const dx = Math.abs(x) - (hx - r);
  const dy = Math.abs(y) - (hy - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

// Pastel rainbow iridescence curve (0..1 -> soft pink, peach, lemon, mint, sky, pearl lilac)
function pastelRainbow(t) {
  const s = ((t % 1) + 1) % 1;
  const stops = [
    [1.00, 0.56, 0.80], // cotton-candy pink
    [1.00, 0.78, 0.62], // peach
    [1.00, 0.94, 0.64], // soft lemon
    [0.62, 0.95, 0.82], // pastel mint
    [0.54, 0.84, 1.00], // sky aqua
    [0.82, 0.70, 1.00], // pearl lilac
    [1.00, 0.56, 0.80], // wrap
  ];
  const p = s * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(p));
  const f = p - i;
  const u = f * f * (3 - 2 * f);
  return [
    lerp(stops[i][0], stops[i + 1][0], u),
    lerp(stops[i][1], stops[i + 1][1], u),
    lerp(stops[i][2], stops[i + 1][2], u),
  ];
}

// 4-point diamond star sparkle intensity
function starSparkle(dx, dy, size) {
  const ax = Math.abs(dx) / size;
  const ay = Math.abs(dy) / size;
  const cross = Math.exp(-(ax * 6.5 + ay * 0.55) * 1.4) + Math.exp(-(ay * 6.5 + ax * 0.55) * 1.4);
  const core = Math.exp(-(ax * ax + ay * ay) * 6.5);
  return clamp(cross * 0.55 + core * 0.95, 0, 1);
}

// ---------------------------------------------------------------------------
// 1. Jewel-Like Liquid-Glass Candy Rotary Knobs (4 pastel variants, 256x256 RGBA)
// ---------------------------------------------------------------------------
const KNOB_PALETTES = [
  { name: 'knob-1.png', core: [1.00, 0.51, 0.78], rim: [1.00, 0.82, 0.94], deep: [0.76, 0.24, 0.56], caustic: [1.00, 0.86, 0.95] }, // Cotton-Candy Pink
  { name: 'knob-2.png', core: [0.43, 0.84, 1.00], rim: [0.82, 0.95, 1.00], deep: [0.16, 0.54, 0.84], caustic: [0.78, 0.96, 1.00] }, // Sky Aqua
  { name: 'knob-3.png', core: [0.43, 0.94, 0.78], rim: [0.82, 1.00, 0.94], deep: [0.12, 0.62, 0.54], caustic: [0.80, 1.00, 0.93] }, // Pastel Mint
  { name: 'knob-4.png', core: [1.00, 0.73, 0.55], rim: [1.00, 0.92, 0.78], deep: [0.84, 0.44, 0.28], caustic: [1.00, 0.94, 0.74] }, // Peach-Lemon Pearl
];

function generateCandyKnob(idx) {
  const S = 512; // 2x SSAA -> 256x256
  const pal = KNOB_PALETTES[idx];
  const floatBuf = new Float32Array(S * S * 4);
  const R_OUT = 0.84;
  const R_BEZEL = 0.73;

  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const o = (y * S + x) * 4;
      const r = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);

      if (r <= R_OUT + 0.015) {
        const outerMask = smoothstep(R_OUT + 0.012, R_OUT - 0.010, r);
        const irid = pastelRainbow(ang / (Math.PI * 2) + 0.15 + idx * 0.18);

        let cr = 0;
        let cg = 0;
        let cb = 0;
        let alpha = outerMask;

        if (r > R_BEZEL) {
          // Glossy pearlescent scalloped chrome-pearl outer bezel
          const t = (r - R_BEZEL) / (R_OUT - R_BEZEL);
          const arch = Math.sin(t * Math.PI);
          const flute = Math.sin(ang * 24) * 0.5 + 0.5;
          const sheen = 0.72 + 0.28 * (-nx * 0.5 - ny * 0.6);
          const pearl = 0.52 + arch * 0.34 + flute * 0.06;
          cr = clamp(lerp(pal.rim[0], irid[0], 0.38) * sheen + pearl * 0.22);
          cg = clamp(lerp(pal.rim[1], irid[1], 0.38) * sheen + pearl * 0.22);
          cb = clamp(lerp(pal.rim[2], irid[2], 0.38) * sheen + pearl * 0.22);
          alpha = outerMask * 0.96;
        } else {
          // Sculpted translucent liquid-glass / candy-jelly dome
          const u = r / R_BEZEL;
          const nz = Math.sqrt(Math.max(0.02, 1 - u * u));
          const fres = Math.pow(1 - nz, 2.2);

          // Rich translucent candy body + subtle bottom caustic glow
          const topDepth = smoothstep(-0.85, 0.85, ny);
          const caustic = Math.pow(clamp(1 - Math.hypot(nx - 0.04, ny - 0.46) / 0.58), 2.1);
          const edgeShadow = smoothstep(0.68, 1.0, u);

          cr = lerp(pal.core[0], pal.deep[0], (1 - topDepth) * 0.45 + edgeShadow * 0.32);
          cg = lerp(pal.core[1], pal.deep[1], (1 - topDepth) * 0.45 + edgeShadow * 0.32);
          cb = lerp(pal.core[2], pal.deep[2], (1 - topDepth) * 0.45 + edgeShadow * 0.32);

          // Bottom luminous refracted caustic pool
          cr = lerp(cr, pal.caustic[0], caustic * 0.78);
          cg = lerp(cg, pal.caustic[1], caustic * 0.78);
          cb = lerp(cb, pal.caustic[2], caustic * 0.78);

          // Subtle iridescent thin-film Fresnel ring along glass rim
          cr = lerp(cr, lerp(irid[0], 1, 0.35), fres * 0.82);
          cg = lerp(cg, lerp(irid[1], 1, 0.35), fres * 0.82);
          cb = lerp(cb, lerp(irid[2], 1, 0.35), fres * 0.82);

          // Iconic curved MSN / Frutiger Aero glossy white top reflection arc
          const arcY = ny + 0.34;
          const arcDist = Math.hypot(nx * 0.92, arcY * 1.48);
          const arcMask = smoothstep(0.56, 0.46, arcDist) * smoothstep(-0.08, -0.32, ny);
          const arcFade = smoothstep(-0.04, -0.62, ny);
          const gloss = arcMask * (0.48 + 0.42 * arcFade);
          cr = lerp(cr, 1, gloss);
          cg = lerp(cg, 1, gloss);
          cb = lerp(cb, 1, gloss);

          // Crisp tiny tilted specular droplet glint
          const glint = Math.exp(-(Math.pow((nx + 0.25) / 0.11, 2) + Math.pow((ny + 0.34) / 0.06, 2)));
          cr = clamp(cr + glint * 0.55);
          cg = clamp(cg + glint * 0.55);
          cb = clamp(cb + glint * 0.55);

          // Tiny delicate girly star sparkle on the candy dome
          const sp = starSparkle(nx + 0.22, ny + 0.24, 0.18);
          cr = clamp(cr + sp * 0.75);
          cg = clamp(cg + sp * 0.75);
          cb = clamp(cb + sp * 0.75);

          // Jelly-like slight translucency through the center
          alpha = outerMask * lerp(0.84, 0.96, fres * 0.6 + edgeShadow * 0.4);
        }

        // Crisp glossy white outer hairline
        const rimLine = Math.exp(-Math.pow((r - R_OUT + 0.01) / 0.016, 2));
        cr = lerp(cr, 1, rimLine * 0.7);
        cg = lerp(cg, 1, rimLine * 0.7);
        cb = lerp(cb, 1, rimLine * 0.7);

        floatBuf[o] = clamp(cr);
        floatBuf[o + 1] = clamp(cg);
        floatBuf[o + 2] = clamp(cb);
        floatBuf[o + 3] = alpha;
      } else {
        // Soft pastel tinted drop shadow
        const sd = Math.hypot(nx - 0.025, ny - 0.055);
        const sa = (1 - smoothstep(R_OUT - 0.04, 0.99, sd)) * 0.36;
        floatBuf[o] = pal.deep[0] * 0.65;
        floatBuf[o + 1] = pal.deep[1] * 0.55;
        floatBuf[o + 2] = pal.deep[2] * 0.72;
        floatBuf[o + 3] = sa;
      }
    }
  }

  const ds = downsample2x(S, S, floatBuf);
  const bytes = writePng(path.join(OUT_DIR, pal.name), ds.width, ds.height, ds.data);
  return { name: pal.name, w: ds.width, h: ds.height, bytes };
}

// ---------------------------------------------------------------------------
// 2. MSN / Frutiger Aero Translucent Liquid-Glass 9-Slice Pill Buttons
// ---------------------------------------------------------------------------
function generateCandyPill(state) {
  const S_W = 512; // 2x SSAA -> 256x84
  const S_H = 168;
  const isHover = state === 'hover';
  const isActive = state === 'active';
  const floatBuf = new Float32Array(S_W * S_H * 4);
  const aspect = S_H / S_W;

  for (let y = 0; y < S_H; y++) {
    const ny = (y / (S_H - 1)) * 2 - 1;
    const ay = ny * aspect;
    for (let x = 0; x < S_W; x++) {
      const nx = (x / (S_W - 1)) * 2 - 1;
      const o = (y * S_W + x) * 4;
      const u = (nx + 1) * 0.5;
      const sdf = roundedRectSdf(nx, ay, 0.96, 0.88 * aspect, 0.74 * aspect);
      const m = smoothstep(0.016, -0.012, sdf);

      if (m <= 0) {
        const glow = (1 - smoothstep(0, 0.14 * aspect, sdf)) * (isActive ? 0.52 : isHover ? 0.36 : 0.18);
        const rb = pastelRainbow(u * 0.85 + 0.04);
        floatBuf[o] = isActive ? rb[0] : 0.85;
        floatBuf[o + 1] = isActive ? rb[1] : 0.56;
        floatBuf[o + 2] = isActive ? rb[2] : 0.82;
        floatBuf[o + 3] = glow;
        continue;
      }

      const irid = pastelRainbow(u * 0.72 + (isActive ? 0.0 : isHover ? 0.08 : 0.16));
      let cr = lerp(0.98, irid[0], isActive ? 0.72 : isHover ? 0.44 : 0.22);
      let cg = lerp(0.96, irid[1], isActive ? 0.72 : isHover ? 0.44 : 0.22);
      let cb = lerp(1.00, irid[2], isActive ? 0.72 : isHover ? 0.44 : 0.22);

      // Deeper translucent gel bounce near bottom edge
      const bottomBounce = smoothstep(0.05, 0.98, ny);
      const bCol = isActive ? [1.0, 0.44, 0.76] : isHover ? [0.96, 0.62, 0.88] : irid;
      cr = lerp(cr, bCol[0], bottomBounce * (isActive ? 0.58 : 0.36));
      cg = lerp(cg, bCol[1], bottomBounce * (isActive ? 0.58 : 0.36));
      cb = lerp(cb, bCol[2], bottomBounce * (isActive ? 0.58 : 0.36));

      // Signature MSN / Aqua curved glossy top liquid highlight band
      const topGloss = smoothstep(0.04, -0.06, ny) * smoothstep(-0.98, -0.18, ny) * smoothstep(0.98, 0.78, Math.abs(nx));
      cr = lerp(cr, 1, topGloss * (isActive ? 0.62 : 0.78));
      cg = lerp(cg, 1, topGloss * (isActive ? 0.62 : 0.78));
      cb = lerp(cb, 1, topGloss * (isActive ? 0.62 : 0.78));

      // Crisp iridescent white pearl rim
      const rim = Math.exp(-Math.pow(-sdf / 0.026, 1.4));
      cr = lerp(cr, isActive ? 1.0 : lerp(1, irid[0], 0.35), rim * 0.9);
      cg = lerp(cg, isActive ? 1.0 : lerp(1, irid[1], 0.35), rim * 0.9);
      cb = lerp(cb, isActive ? 1.0 : lerp(1, irid[2], 0.35), rim * 0.9);

      const alpha = m * (isActive ? 0.92 : isHover ? 0.84 : 0.72);
      floatBuf[o] = clamp(cr);
      floatBuf[o + 1] = clamp(cg);
      floatBuf[o + 2] = clamp(cb);
      floatBuf[o + 3] = alpha;
    }
  }

  const ds = downsample2x(S_W, S_H, floatBuf);
  const name = `pill-${state}.png`;
  const bytes = writePng(path.join(OUT_DIR, name), ds.width, ds.height, ds.data);
  return { name, w: ds.width, h: ds.height, bytes };
}

// ---------------------------------------------------------------------------
// 3. Glossy Translucent Pastel Bubble-Gel Fader Caps (Vertical & Horizontal)
// ---------------------------------------------------------------------------
function generateCandyFader(orientation, hot) {
  const isVert = orientation === 'v';
  const S_W = isVert ? 256 : 192;
  const S_H = isVert ? 160 : 152;
  const floatBuf = new Float32Array(S_W * S_H * 4);
  const hx = 0.86;
  const hy = 0.76;
  const crnr = 0.56;

  for (let y = 0; y < S_H; y++) {
    const ny = (y / (S_H - 1)) * 2 - 1;
    for (let x = 0; x < S_W; x++) {
      const nx = (x / (S_W - 1)) * 2 - 1;
      const o = (y * S_W + x) * 4;
      const sdf = roundedRectSdf(nx, ny, hx, hy, crnr);
      const m = smoothstep(0.024, -0.018, sdf);
      if (m <= 0) {
        const g = (1 - smoothstep(0, 0.22, sdf)) * (hot ? 0.58 : 0.28);
        floatBuf[o] = hot ? 1.0 : 0.85;
        floatBuf[o + 1] = hot ? 0.44 : 0.54;
        floatBuf[o + 2] = hot ? 0.78 : 0.80;
        floatBuf[o + 3] = g;
        continue;
      }

      const u = isVert ? ny / hy : nx / hx;
      const v = isVert ? nx / hx : ny / hy;
      const irid = pastelRainbow(v * 0.28 + u * 0.14 + (hot ? 0.0 : 0.58));

      let cr = lerp(0.98, hot ? 1.0 : irid[0], hot ? 0.72 : 0.48);
      let cg = lerp(0.95, hot ? 0.44 : irid[1], hot ? 0.72 : 0.48);
      let cb = lerp(1.00, hot ? 0.76 : irid[2], hot ? 0.72 : 0.48);

      const gloss = smoothstep(0.05, -0.15, ny) * smoothstep(-0.85, -0.18, ny) * smoothstep(0.95, 0.65, Math.abs(nx));
      cr = lerp(cr, 1, gloss * 0.82);
      cg = lerp(cg, 1, gloss * 0.82);
      cb = lerp(cb, 1, gloss * 0.82);

      // Center indicator groove (crisp berry-plum in idle, sparkling white-pink in hot)
      const gHalf = isVert ? 0.10 : 0.11;
      if (Math.abs(u) < gHalf && Math.abs(v) < 0.76) {
        const gt = 1 - Math.abs(u) / gHalf;
        if (hot) {
          cr = lerp(cr, 1.0, gt);
          cg = lerp(cg, 0.96, gt);
          cb = lerp(cb, 1.0, gt);
        } else {
          cr = lerp(cr, 0.48, gt * 0.85);
          cg = lerp(cg, 0.14, gt * 0.85);
          cb = lerp(cb, 0.36, gt * 0.85);
        }
      }

      const rim = Math.exp(-Math.pow(-sdf / 0.05, 1.4));
      cr = lerp(cr, 1, rim * 0.85);
      cg = lerp(cg, 1, rim * 0.85);
      cb = lerp(cb, 1, rim * 0.85);

      floatBuf[o] = clamp(cr);
      floatBuf[o + 1] = clamp(cg);
      floatBuf[o + 2] = clamp(cb);
      floatBuf[o + 3] = m * (hot ? 0.96 : 0.88);
    }
  }

  const ds = downsample2x(S_W, S_H, floatBuf);
  const name = `fader-${orientation}-${hot ? 'hot' : 'idle'}.png`;
  const bytes = writePng(path.join(OUT_DIR, name), ds.width, ds.height, ds.data);
  return { name, w: ds.width, h: ds.height, bytes };
}

// ---------------------------------------------------------------------------
// 4. Girly Iridescent Corner Accents (Soap-Bubble Gem & 4-Point Sparkle Star)
// ---------------------------------------------------------------------------
function generateBubbleGem() {
  const S = 128; // 2x SSAA -> 64x64
  const floatBuf = new Float32Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const o = (y * S + x) * 4;
      const r = Math.hypot(nx, ny);
      const m = smoothstep(0.88, 0.80, r);
      if (m <= 0) continue;
      const u = r / 0.84;
      const ang = Math.atan2(ny, nx);
      const fres = Math.pow(clamp(u), 2.3);
      const irid = pastelRainbow(ang / (Math.PI * 2) + 0.25);
      let cr = lerp(0.96, irid[0], 0.35 + fres * 0.65);
      let cg = lerp(0.95, irid[1], 0.35 + fres * 0.65);
      let cb = lerp(1.00, irid[2], 0.35 + fres * 0.65);
      const spec1 = Math.exp(-(Math.pow((nx + 0.28) / 0.20, 2) + Math.pow((ny + 0.30) / 0.14, 2)));
      const spec2 = Math.exp(-(Math.pow((nx - 0.34) / 0.12, 2) + Math.pow((ny - 0.34) / 0.10, 2))) * 0.55;
      cr = clamp(cr + spec1 * 0.85 + spec2);
      cg = clamp(cg + spec1 * 0.85 + spec2);
      cb = clamp(cb + spec1 * 0.85 + spec2);
      floatBuf[o] = cr;
      floatBuf[o + 1] = cg;
      floatBuf[o + 2] = cb;
      floatBuf[o + 3] = m * lerp(0.32, 0.94, clamp(fres + spec1 * 0.75 + spec2 * 0.5));
    }
  }
  const ds = downsample2x(S, S, floatBuf);
  const bytes = writePng(path.join(OUT_DIR, 'bubble-gem.png'), ds.width, ds.height, ds.data);
  return { name: 'bubble-gem.png', w: ds.width, h: ds.height, bytes };
}

function generateSparkleStar() {
  const S = 128; // 2x SSAA -> 64x64
  const floatBuf = new Float32Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const o = (y * S + x) * 4;
      const sp = starSparkle(nx, ny, 0.72);
      const diag = starSparkle((nx + ny) * 0.707, (ny - nx) * 0.707, 0.34) * 0.45;
      const intensity = clamp(sp + diag, 0, 1);
      if (intensity < 0.01) continue;
      const pink = smoothstep(0.65, 0.1, intensity);
      floatBuf[o] = 1.0;
      floatBuf[o + 1] = lerp(1.0, 0.62, pink);
      floatBuf[o + 2] = lerp(1.0, 0.88, pink);
      floatBuf[o + 3] = intensity;
    }
  }
  const ds = downsample2x(S, S, floatBuf);
  const bytes = writePng(path.join(OUT_DIR, 'sparkle-star.png'), ds.width, ds.height, ds.data);
  return { name: 'sparkle-star.png', w: ds.width, h: ds.height, bytes };
}

// ---------------------------------------------------------------------------
// 5. Seamless Dreamy Pastel Rainbow Sky, Soap Bubbles & Liquid-Glass Sheen
// ---------------------------------------------------------------------------
function generateCandySkyBg() {
  const W = 768;
  const H = 768;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const n1 = fbm(u * 2, v * 2, 4, 8009, 2, 2);
      const n2 = fbm(u * 3 + 0.7, v * 3 + 1.3, 4, 8117, 3, 3);
      // Soft dreamy pastel rainbow aurora gradient (periodic in X and Y!)
      const phase = (Math.sin(u * Math.PI * 2) * 0.28 + Math.cos(v * Math.PI * 2) * 0.22 + n1 * 0.75);
      const rb = pastelRainbow(phase);
      const cloud = smoothstep(0.32, 0.78, n2) * 0.42;
      const cr = lerp(lerp(0.95, rb[0], 0.46), 1.0, cloud);
      const cg = lerp(lerp(0.93, rb[1], 0.46), 1.0, cloud);
      const cb = lerp(lerp(0.98, rb[2], 0.46), 1.0, cloud);
      const o = (y * W + x) * 4;
      rgba[o] = Math.round(clamp(cr) * 255);
      rgba[o + 1] = Math.round(clamp(cg) * 255);
      rgba[o + 2] = Math.round(clamp(cb) * 255);
      rgba[o + 3] = 255;
    }
  }
  const bytes = writePng(path.join(OUT_DIR, 'candy-sky-bg.png'), W, H, rgba);
  return { name: 'candy-sky-bg.png', w: W, h: H, bytes };
}

function generateBubblesOverlay() {
  const W = 640;
  const H = 640;
  const floatBuf = new Float32Array(W * H * 4);
  const rng = makeRng(9127);

  // Seamless floating iridescent soap bubbles
  const bubbles = [];
  for (let i = 0; i < 24; i++) {
    bubbles.push({
      cx: rng() * W,
      cy: rng() * H,
      r: lerp(18, 78, Math.pow(rng(), 1.45)),
      phase: rng(),
      opacity: lerp(0.32, 0.68, rng()),
    });
  }
  const stars = [];
  for (let i = 0; i < 28; i++) {
    stars.push({
      cx: rng() * W,
      cy: rng() * H,
      size: lerp(7, 19, Math.pow(rng(), 1.5)),
      op: lerp(0.35, 0.82, rng()),
    });
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let ar = 0;
      let ag = 0;
      let ab = 0;
      let aa = 0;

      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        let dx = x - b.cx;
        let dy = y - b.cy;
        if (dx > W / 2) dx -= W;
        if (dx < -W / 2) dx += W;
        if (dy > H / 2) dy -= H;
        if (dy < -H / 2) dy += H;
        const d = Math.hypot(dx, dy);
        if (d > b.r * 1.08) continue;

        const u = d / b.r;
        const edge = smoothstep(1.03, 0.96, u);
        const rim = Math.pow(clamp(u), 3.4);
        const ang = Math.atan2(dy, dx);
        const irid = pastelRainbow(ang / (Math.PI * 2) + b.phase + u * 0.2);
        const nx = dx / b.r;
        const ny = dy / b.r;
        const sp1 = Math.exp(-(Math.pow((nx + 0.34) / 0.24, 2) + Math.pow((ny + 0.36) / 0.14, 2)));
        const sp2 = Math.exp(-(Math.pow((nx - 0.38) / 0.14, 2) + Math.pow((ny - 0.40) / 0.10, 2))) * 0.6;
        const ba = edge * b.opacity * clamp(0.10 + rim * 0.72 + sp1 * 0.8 + sp2 * 0.5);
        const br = clamp(lerp(irid[0], 1, sp1 * 0.9 + sp2 * 0.7));
        const bg = clamp(lerp(irid[1], 1, sp1 * 0.9 + sp2 * 0.7));
        const bb = clamp(lerp(irid[2], 1, sp1 * 0.9 + sp2 * 0.7));
        ar = ar * (1 - ba) + br * ba;
        ag = ag * (1 - ba) + bg * ba;
        ab = ab * (1 - ba) + bb * ba;
        aa = aa + ba * (1 - aa);
      }

      for (let i = 0; i < stars.length; i++) {
        const st = stars[i];
        let dx = x - st.cx;
        let dy = y - st.cy;
        if (dx > W / 2) dx -= W;
        if (dx < -W / 2) dx += W;
        if (dy > H / 2) dy -= H;
        if (dy < -H / 2) dy += H;
        if (Math.abs(dx) > st.size * 1.4 || Math.abs(dy) > st.size * 1.4) continue;
        const k = starSparkle(dx, dy, st.size) * st.op;
        if (k > 0.01) {
          ar = ar * (1 - k) + 1.0 * k;
          ag = ag * (1 - k) + 0.90 * k;
          ab = ab * (1 - k) + 0.98 * k;
          aa = aa + k * (1 - aa);
        }
      }

      const o = (y * W + x) * 4;
      floatBuf[o] = aa > 1e-5 ? ar / aa : 0;
      floatBuf[o + 1] = aa > 1e-5 ? ag / aa : 0;
      floatBuf[o + 2] = aa > 1e-5 ? ab / aa : 0;
      floatBuf[o + 3] = clamp(aa);
    }
  }

  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H * 4; i++) rgba[i] = Math.round(clamp(floatBuf[i]) * 255);
  const bytes = writePng(path.join(OUT_DIR, 'candy-bubbles-overlay.png'), W, H, rgba);
  return { name: 'candy-bubbles-overlay.png', w: W, h: H, bytes };
}

function generateGlassSheen() {
  const W = 512;
  const H = 512;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const diag1 = Math.pow(smoothstep(0.32, 0.0, Math.abs(u * 0.72 + v * 0.68 - 0.34)), 1.6) * 0.24;
      const diag2 = Math.pow(smoothstep(0.16, 0.0, Math.abs(u * 0.72 + v * 0.68 - 0.56)), 1.8) * 0.14;
      const topShine = Math.pow(smoothstep(0.28, 0.0, v), 1.8) * 0.20;
      const a = clamp(diag1 + diag2 + topShine, 0, 0.38);
      const o = (y * W + x) * 4;
      rgba[o] = 255;
      rgba[o + 1] = 248;
      rgba[o + 2] = 255;
      rgba[o + 3] = Math.round(a * 255);
    }
  }
  const bytes = writePng(path.join(OUT_DIR, 'candy-glass-sheen.png'), W, H, rgba);
  return { name: 'candy-glass-sheen.png', w: W, h: H, bytes };
}

// ---------------------------------------------------------------------------
// Generate all 16 Candy PNG assets
// ---------------------------------------------------------------------------
const t0 = Date.now();
const results = [
  generateCandyKnob(0),
  generateCandyKnob(1),
  generateCandyKnob(2),
  generateCandyKnob(3),
  generateCandyPill('idle'),
  generateCandyPill('hover'),
  generateCandyPill('active'),
  generateCandyFader('v', false),
  generateCandyFader('v', true),
  generateCandyFader('h', false),
  generateCandyFader('h', true),
  generateBubbleGem(),
  generateSparkleStar(),
  generateCandySkyBg(),
  generateBubblesOverlay(),
  generateGlassSheen(),
];

let total = 0;
for (const r of results) {
  total += r.bytes;
  console.log(`${r.name.padEnd(28)} ${String(r.w).padStart(3)}x${String(r.h).padEnd(3)}  ${(r.bytes / 1024).toFixed(1).padStart(6)} KB`);
}
console.log(`Total: ${results.length} PNG assets, ${(total / 1024).toFixed(1)} KB, generated in ${Date.now() - t0} ms`);
