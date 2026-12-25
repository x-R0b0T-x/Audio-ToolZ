// Deterministic local PBR PNG asset generator for Audio ToolZ Metallic (Hi-Fi) theme.
// Produces 17 realistic machined brushed-aluminum, gunmetal, TIG-welded steel,
// vintage 1970s-1980s Hi-Fi ganged latch keys, chrome knurled dials, and ribbed fader caps.
// Pure Node.js V8 + lossless zlib PNG encoder, 2x2 SSAA, zero external dependencies.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(process.cwd(), 'src/assets/themes/metallic');
fs.mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Minimal lossless PNG encoder (RGBA & RGB)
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

function writePng(filePath, width, height, data, channels = 4) {
  const rowBytes = width * channels;
  const raw = Buffer.alloc(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + rowBytes);
    raw[rowStart] = 0;
    const srcStart = y * rowBytes;
    for (let i = 0; i < rowBytes; i++) raw[rowStart + 1 + i] = data[srcStart + i];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 4 ? 6 : 2;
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
// Math & deterministic noise utilities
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
    return ((t ^ (t >>> 14)) >>> 0) / 4294967295;
  };
}

function tileNoise(u, v, freqX, freqY, seed) {
  const x = u * freqX;
  const y = v * freqY;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % freqX) + freqX) % freqX;
  const iy0 = ((y0 % freqY) + freqY) % freqY;
  const ix1 = (ix0 + 1) % freqX;
  const iy1 = (iy0 + 1) % freqY;
  const n00 = hash2(ix0, iy0, seed);
  const n10 = hash2(ix1, iy0, seed);
  const n01 = hash2(ix0, iy1, seed);
  const n11 = hash2(ix1, iy1, seed);
  return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy);
}

function tileFbm(u, v, baseX, baseY, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const m = 1 << o;
    sum += amp * tileNoise(u, v, baseX * m, baseY * m, seed + o * 31);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function signedDistRoundRect(px, py, hw, hh, r) {
  const qx = Math.abs(px) - (hw - r);
  const qy = Math.abs(py) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function drawScratches(buf, w, h, count, seed, channels, opts = {}) {
  const rng = makeRng(seed);
  const wrap = Boolean(opts.wrap);
  const minLen = opts.minLen ?? 18;
  const maxLen = opts.maxLen ?? 140;
  const brightChance = opts.brightChance ?? 0.65;
  const strength = opts.strength ?? 1.0;

  for (let s = 0; s < count; s++) {
    let x = rng() * w;
    let y = rng() * h;
    const len = lerp(minLen, maxLen, rng() * rng());
    const angle = (rng() - 0.5) * 2.2 + (rng() < 0.5 ? 0 : Math.PI);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const curv = (rng() - 0.5) * 0.004;
    const isBright = rng() < brightChance;
    const width = lerp(0.55, 1.35, rng());
    const alpha = lerp(0.08, 0.34, rng()) * strength;
    const steps = Math.ceil(len * 1.4);

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const fade = Math.sin(t * Math.PI);
      const px = x + dx * t * len - dy * curv * (t * len) * (t * len);
      const py = y + dy * t * len + dx * curv * (t * len) * (t * len);
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          let tx = ix + ox;
          let ty = iy + oy;
          if (wrap) {
            tx = ((tx % w) + w) % w;
            ty = ((ty % h) + h) % h;
          } else if (tx < 0 || tx >= w || ty < 0 || ty >= h) {
            continue;
          }
          const d = Math.hypot((ix + ox + 0.5) - px, (iy + oy + 0.5) - py);
          if (d > width) continue;
          const k = (1 - d / width) * fade * alpha;
          const idx = (ty * w + tx) * channels;
          if (channels === 3) {
            const target = isBright ? 245 : 32;
            buf[idx] = clamp(lerp(buf[idx], target, k), 0, 255);
            buf[idx + 1] = clamp(lerp(buf[idx + 1], isBright ? 249 : 36, k), 0, 255);
            buf[idx + 2] = clamp(lerp(buf[idx + 2], isBright ? 255 : 42, k), 0, 255);
          } else {
            const prevA = buf[idx + 3] / 255;
            const outA = k + prevA * (1 - k);
            if (outA > 1e-4) {
              const r = isBright ? 236 : 24;
              const g = isBright ? 244 : 28;
              const b = isBright ? 255 : 34;
              buf[idx] = clamp(Math.round((r * k + buf[idx] * prevA * (1 - k)) / outA), 0, 255);
              buf[idx + 1] = clamp(Math.round((g * k + buf[idx + 1] * prevA * (1 - k)) / outA), 0, 255);
              buf[idx + 2] = clamp(Math.round((b * k + buf[idx + 2] * prevA * (1 - k)) / outA), 0, 255);
              buf[idx + 3] = clamp(Math.round(outA * 255), 0, 255);
            }
          }
        }
      }
    }
  }
}

function addAnisotropicSheenAndBrush(w, h, baseRgb, rangeRgb, seed, scratchCount, scratchStrength, darkMode = false) {
  const buf = new Uint8ClampedArray(w * h * 3);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    // Fine horizontal hairline brush row bias
    const row1 = hash2(0, y, seed + 7);
    const row2 = tileNoise(0.1, v, 2, 128, seed + 13);
    const rowBand = tileFbm(0.25, v, 2, 14, 3, seed + 29);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const fineBrush = tileNoise(u, v, 6, 384, seed + 101) * 0.55 + row1 * 0.25 + row2 * 0.2;
      const broadMottle = tileFbm(u, v, 4, 4, 4, seed + 211);
      // Soft diagonal metallic rolling-mill sheen (strictly seamless via cos/sin)
      const diag = Math.sin((u * 1.0 + v * 1.0) * Math.PI * 2 + 0.4) * 0.5 + 0.5;
      const sheen2 = Math.cos((u * 2.0 - v * 1.0) * Math.PI * 2 - 0.8) * 0.5 + 0.5;
      const grain = hash2(x, y, seed + 307);

      const brushDelta = (fineBrush - 0.5) * (darkMode ? 24 : 30);
      const bandDelta = (rowBand - 0.5) * (darkMode ? 10 : 12);
      const mottleDelta = (broadMottle - 0.5) * (darkMode ? 14 : 18);
      const sheenDelta = (diag * 0.65 + sheen2 * 0.35 - 0.5) * (darkMode ? 16 : 24);
      const grit = (grain - 0.5) * (darkMode ? 6 : 7);

      const tone = brushDelta + bandDelta + mottleDelta + sheenDelta + grit;
      const idx = (y * w + x) * 3;
      const mixT = clamp(broadMottle * 0.5 + diag * 0.5, 0, 1);
      const r0 = lerp(baseRgb[0], rangeRgb[0], mixT);
      const g0 = lerp(baseRgb[1], rangeRgb[1], mixT);
      const b0 = lerp(baseRgb[2], rangeRgb[2], mixT);
      buf[idx] = clamp(Math.round(r0 + tone), 0, 255);
      buf[idx + 1] = clamp(Math.round(g0 + tone * 1.01), 0, 255);
      buf[idx + 2] = clamp(Math.round(b0 + tone * 1.04), 0, 255);
    }
  }
  drawScratches(buf, w, h, scratchCount, seed + 509, 3, {
    wrap: true,
    minLen: 22,
    maxLen: Math.round(w * 0.28),
    brightChance: darkMode ? 0.72 : 0.58,
    strength: scratchStrength,
  });
  return buf;
}

// ---------------------------------------------------------------------------
// 1. brushed-aluminum.png (768x768 RGB seamless)
// ---------------------------------------------------------------------------
function genBrushedAluminum() {
  const buf = addAnisotropicSheenAndBrush(768, 768, [156, 166, 178], [184, 194, 206], 1011, 210, 0.85, false);
  return { name: 'brushed-aluminum.png', bytes: writePng(path.join(OUT_DIR, 'brushed-aluminum.png'), 768, 768, buf, 3) };
}

// ---------------------------------------------------------------------------
// 2. scratched-steel-dark.png (640x640 RGB seamless)
// ---------------------------------------------------------------------------
function genScratchedSteelDark() {
  const buf = addAnisotropicSheenAndBrush(640, 640, [44, 51, 60], [66, 75, 86], 2027, 240, 0.9, true);
  return { name: 'scratched-steel-dark.png', bytes: writePng(path.join(OUT_DIR, 'scratched-steel-dark.png'), 640, 640, buf, 3) };
}

// ---------------------------------------------------------------------------
// 3. weld-overlay.png (512x512 RGBA seamless scratches + subtle heat flecks)
// ---------------------------------------------------------------------------
function genWeldOverlay() {
  const w = 512;
  const h = 512;
  const buf = new Uint8ClampedArray(w * h * 4);
  drawScratches(buf, w, h, 165, 3037, 4, { wrap: true, minLen: 20, maxLen: 155, brightChance: 0.55, strength: 0.85 });

  // Subtle scattered heat-tint oxidation scuffs & faint grinding marks
  const rng = makeRng(3079);
  for (let i = 0; i < 42; i++) {
    const cx = rng() * w;
    const cy = rng() * h;
    const rad = lerp(12, 42, rng());
    const isWarm = rng() < 0.5;
    const tr = isWarm ? 186 : 112;
    const tg = isWarm ? 148 : 148;
    const tb = isWarm ? 104 : 188;
    const peakA = lerp(0.03, 0.08, rng());
    for (let dy = -Math.ceil(rad); dy <= Math.ceil(rad); dy++) {
      for (let dx = -Math.ceil(rad); dx <= Math.ceil(rad); dx++) {
        const d = Math.hypot(dx, dy);
        if (d > rad) continue;
        const a = Math.pow(1 - d / rad, 2.0) * peakA;
        const tx = ((Math.floor(cx) + dx) % w + w) % w;
        const ty = ((Math.floor(cy) + dy) % h + h) % h;
        const idx = (ty * w + tx) * 4;
        const prevA = buf[idx + 3] / 255;
        const outA = a + prevA * (1 - a);
        if (outA > 1e-4) {
          buf[idx] = Math.round((tr * a + buf[idx] * prevA * (1 - a)) / outA);
          buf[idx + 1] = Math.round((tg * a + buf[idx + 1] * prevA * (1 - a)) / outA);
          buf[idx + 2] = Math.round((tb * a + buf[idx + 2] * prevA * (1 - a)) / outA);
          buf[idx + 3] = Math.round(outA * 255);
        }
      }
    }
  }
  return { name: 'weld-overlay.png', bytes: writePng(path.join(OUT_DIR, 'weld-overlay.png'), w, h, buf, 4) };
}

// ---------------------------------------------------------------------------
// 4. weld-corner.png (64x64 RGBA realistic TIG spot weld gusset with heat ring)
// ---------------------------------------------------------------------------
function genWeldCorner() {
  const size = 64;
  const buf = new Uint8ClampedArray(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let prSum = 0, pgSum = 0, pbSum = 0, aSum = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const px = x + (sx + 0.5) * 0.5;
          const py = y + (sy + 0.5) * 0.5;
          const dx = px - cx;
          const dy = py - cy;
          const dist = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);

          const wobble = Math.sin(ang * 5 + 0.7) * 1.0 + Math.cos(ang * 9 - 0.3) * 0.6;
          const outerR = 24.0 + wobble;
          const beadR = 17.5 + wobble * 0.6;

          // Per-sample premultiplied color
          let sr = 0, sg = 0, sb = 0, sa = 0;

          // Heat-affected straw-amber -> steel-blue halo
          if (dist < outerR + 5.5) {
            const haloT = 1 - smoothstep(beadR - 1.5, outerR + 5.0, dist);
            const ringPos = clamp((dist - beadR) / 7.5, 0, 1);
            const hr = lerp(212, 108, ringPos);
            const hg = lerp(156, 152, ringPos);
            const hb = lerp(92, 206, ringPos);
            const ha = haloT * 0.52 * smoothstep(beadR - 2.0, beadR + 1.2, dist);
            sr = hr * ha;
            sg = hg * ha;
            sb = hb * ha;
            sa = ha;
          }

          // Bright machined TIG spot-weld dome with stacked concentric ripples
          if (dist < beadR + 1.2) {
            const ba = smoothstep(beadR + 1.1, beadR - 0.7, dist);
            const nd = clamp(dist / beadR, 0, 1);
            const ripple1 = Math.sin(nd * Math.PI * 5.0 + Math.sin(ang * 3) * 0.3) * 0.5 + 0.5;
            const ripple2 = Math.cos(ang * 6 + nd * 6.5) * 0.5 + 0.5;
            const ridge = ripple1 * 0.74 + ripple2 * 0.26;

            const nx = dx / Math.max(1, beadR);
            const ny = dy / Math.max(1, beadR);
            const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx * 0.72 - ny * ny * 0.72));
            const ndotl = clamp(-0.52 * nx - 0.62 * ny + 0.58 * nz, 0, 1);
            const spec = Math.pow(clamp(-0.46 * nx - 0.54 * ny + 0.70 * nz, 0, 1), 8);

            const undercut = smoothstep(0.76, 1.0, nd);
            const bright = lerp(118, 224, ridge * 0.42 + ndotl * 0.58) * (1 - undercut * 0.58);
            const br = clamp(bright * 0.98 + spec * 88, 0, 255);
            const bg = clamp(bright * 1.00 + spec * 90, 0, 255);
            const bb = clamp(bright * 1.05 + spec * 96, 0, 255);

            // Standard over-compositing (premultiplied)
            sr = br * ba + sr * (1 - ba);
            sg = bg * ba + sg * (1 - ba);
            sb = bb * ba + sb * (1 - ba);
            sa = ba + sa * (1 - ba);
          }

          prSum += sr;
          pgSum += sg;
          pbSum += sb;
          aSum += sa;
        }
      }
      const idx = (y * size + x) * 4;
      const aAvg = aSum / 4;
      if (aAvg > 0.004) {
        buf[idx] = clamp(Math.round(prSum / aSum), 0, 255);
        buf[idx + 1] = clamp(Math.round(pgSum / aSum), 0, 255);
        buf[idx + 2] = clamp(Math.round(pbSum / aSum), 0, 255);
        buf[idx + 3] = clamp(Math.round(aAvg * 255), 0, 255);
      }
    }
  }
  return { name: 'weld-corner.png', bytes: writePng(path.join(OUT_DIR, 'weld-corner.png'), size, size, buf, 4) };
}

// ---------------------------------------------------------------------------
// 5. weld-seam-h.png (256x24 RGBA seamless horizontal TIG weld bead)
// ---------------------------------------------------------------------------
function genWeldSeamH() {
  const w = 256;
  const h = 24;
  const buf = new Uint8ClampedArray(w * h * 4);
  const dimeCount = 24;
  const spacing = w / dimeCount;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cy = h * 0.5 + Math.sin((x / w) * Math.PI * 4) * 0.45;
      const dy = y + 0.5 - cy;
      const ady = Math.abs(dy);

      // Heat discoloration skirt
      const skirtA = clamp(1 - ady / 11.2, 0, 1);
      let rr = lerp(176, 86, clamp(ady / 11, 0, 1));
      let gg = lerp(132, 118, clamp(ady / 11, 0, 1));
      let bb = lerp(84, 160, clamp(ady / 11, 0, 1));
      let aa = skirtA * 0.34;

      // Dark weld seam groove undercut
      if (ady < 7.2) {
        const gA = smoothstep(7.2, 5.2, ady) * 0.72;
        rr = lerp(rr, 22, gA);
        gg = lerp(gg, 26, gA);
        bb = lerp(bb, 31, gA);
        aa = Math.max(aa, gA);
      }

      // Overlapping C-shaped TIG weld dimes (tileable horizontally)
      let bestH = 0;
      let bestSpec = 0;
      for (let d = -1; d <= dimeCount + 1; d++) {
        const dcx = (d + 0.5) * spacing;
        const dx = x + 0.5 - dcx;
        const dist = Math.hypot(dx * 0.92, dy * 1.18);
        const rad = 5.4 + Math.sin(d * 2.13) * 0.45;
        if (dist < rad) {
          const nd = dist / rad;
          const dome = Math.sqrt(Math.max(0, 1 - nd * nd));
          const cArc = Math.exp(-Math.pow((dx - 1.4) / 1.9, 2)) * (1 - nd * 0.45);
          const height = dome * 0.78 + cArc * 0.25;
          if (height > bestH) {
            bestH = height;
            bestSpec = Math.pow(clamp(1 - Math.hypot((dx + 1.0) / rad, (dy + 1.8) / rad), 0, 1), 2.4);
          }
        }
      }

      if (bestH > 0.08) {
        const bA = smoothstep(0.08, 0.24, bestH);
        const light = clamp(0.42 + bestH * 0.62 + (dy < 0 ? 0.14 : -0.18), 0, 1);
        const br = clamp(lerp(56, 206, light) + bestSpec * 78, 0, 255);
        const bg = clamp(lerp(62, 214, light) + bestSpec * 80, 0, 255);
        const bbl = clamp(lerp(70, 224, light) + bestSpec * 86, 0, 255);
        rr = lerp(rr, br, bA);
        gg = lerp(gg, bg, bA);
        bb = lerp(bb, bbl, bA);
        aa = Math.max(aa, bA * 0.96);
      }

      const idx = (y * w + x) * 4;
      buf[idx] = Math.round(rr);
      buf[idx + 1] = Math.round(gg);
      buf[idx + 2] = Math.round(bb);
      buf[idx + 3] = Math.round(clamp(aa, 0, 1) * 255);
    }
  }
  return { name: 'weld-seam-h.png', bytes: writePng(path.join(OUT_DIR, 'weld-seam-h.png'), w, h, buf, 4) };
}

// ---------------------------------------------------------------------------
// 6-8. Vintage Hi-Fi Ganged Piano-Switch Latch Keys (256x84 RGBA 9-slice)
// 9-11. Standalone Welded Silver Push-Switches (256x84 RGBA 9-slice)
// ---------------------------------------------------------------------------
function genMetalKey(filename, state, ganged, seed) {
  const w = 256;
  const h = 84;
  const buf = new Uint8ClampedArray(w * h * 4);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const pad = ganged ? 1.5 : 4.0;
  const radius = ganged ? 4.0 : 9.0;
  const isLatched = state === 'latched';
  const isHover = state === 'hover';

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const px = x + (sx + 0.5) * 0.5 - hw;
          const py = y + (sy + 0.5) * 0.5 - hh;
          const sd = signedDistRoundRect(px, py, hw - pad, hh - pad, radius);
          const alpha = smoothstep(0.9, -0.7, sd);
          if (alpha <= 0.001) continue;

          const u = (px + hw) / w;
          const v = (py + hh) / h;

          // Brushed aluminum horizontal texture inside key
          const brush = hash2(0, Math.floor((py + hh) * 2), seed) * 0.45 + tileNoise(u, v, 8, 96, seed + 17) * 0.55;
          const sheen = Math.sin(u * Math.PI) * 0.14;
          const micro = (hash2(x * 2 + sx, y * 2 + sy, seed + 41) - 0.5) * 6;

          // Key face tone: idle raised bright silver, hover brighter chrome, latched pressed-in darker cool metal
          let topL = isLatched ? 142 : isHover ? 214 : 196;
          let botL = isLatched ? 168 : isHover ? 176 : 154;
          let lum = lerp(topL, botL, v) + (brush - 0.5) * 24 + sheen * 28 + micro;

          // Outer dark housing border & subtle welded frame
          const edge = smoothstep(-5.2, -0.4, sd);
          const sideBevel = smoothstep(-4.8, -1.2, Math.abs(px) - (hw - pad - 2.0));
          if (isLatched) {
            // Physically pushed IN: top inner shadow + bright bottom edge lip
            const topShadow = smoothstep(0.32, 0.02, v);
            lum -= topShadow * 54;
            lum += smoothstep(0.84, 0.98, v) * 28;
            lum -= sideBevel * 22;
          } else {
            // Physically raised OUT: crisp white top chamfer + bottom depth skirt
            const topBevel = smoothstep(0.20, 0.02, v);
            const botSkirt = smoothstep(0.76, 0.98, v);
            lum += topBevel * 42;
            lum -= botSkirt * 62;
            lum -= sideBevel * 16;
          }

          // Recessed welded rim groove for standalone buttons
          let rr = lum * 0.97;
          let gg = lum * 1.00;
          let bb = lum * 1.05;

          if (!ganged && edge > 0.25) {
            const weldPulse = Math.sin(px * 0.34 + py * 0.21) * 0.5 + 0.5;
            rr = lerp(rr, lerp(64, 148, weldPulse), edge * 0.58);
            gg = lerp(gg, lerp(70, 156, weldPulse), edge * 0.58);
            bb = lerp(bb, lerp(78, 168, weldPulse), edge * 0.58);
          } else if (edge > 0.45) {
            rr = lerp(rr, 48, (edge - 0.45) * 1.35);
            gg = lerp(gg, 55, (edge - 0.45) * 1.35);
            bb = lerp(bb, 64, (edge - 0.45) * 1.35);
          }

          // Recessed vintage Hi-Fi LED slit bar near the top center of the key!
          const ledY = isLatched ? -hh + 15.0 : -hh + 13.5;
          const ledHalfW = ganged ? 40 : 32;
          const ledHalfH = 3.2;
          const ledSd = signedDistRoundRect(px, py - ledY, ledHalfW, ledHalfH, 2.4);

          if (ledSd < 16 && (isLatched || isHover)) {
            // Soft metallic reflection on brushed face around the lit LED
            const glow = Math.exp(-Math.max(0, ledSd) / (isLatched ? 12.0 : 9.0)) * (isLatched ? 0.56 : 0.44);
            if (isLatched) {
              rr = lerp(rr, 255, glow);
              gg = lerp(gg, 156, glow);
              bb = lerp(bb, 36, glow);
            } else {
              rr = lerp(rr, 28, glow);
              gg = lerp(gg, 212, glow);
              bb = lerp(bb, 255, glow);
            }
          }

          if (ledSd < 1.6) {
            const housingA = smoothstep(1.6, 0.2, ledSd);
            rr = lerp(rr, 20, housingA);
            gg = lerp(gg, 24, housingA);
            bb = lerp(bb, 30, housingA);
          }

          if (ledSd < 0.0) {
            const ledA = smoothstep(0.0, -0.9, ledSd);
            const core = smoothstep(-ledHalfH, -0.3, -Math.abs(py - ledY));
            if (isLatched) {
              // Burnished glowing Amber-Gold LED (enclenche!)
              const lr = lerp(235, 255, core);
              const lg = lerp(128, 224, core);
              const lb = lerp(14, 146, core);
              rr = lerp(rr, lr, ledA);
              gg = lerp(gg, lg, ledA);
              bb = lerp(bb, lb, ledA);
            } else if (isHover) {
              // Electric Ice-Cyan LED
              const lr = lerp(16, 198, core);
              const lg = lerp(188, 248, core);
              const lb = lerp(245, 255, core);
              rr = lerp(rr, lr, ledA);
              gg = lerp(gg, lg, ledA);
              bb = lerp(bb, lb, ledA);
            } else {
              // Unlit dark smoked glass LED lens
              rr = lerp(rr, 38, ledA);
              gg = lerp(gg, 46, ledA);
              bb = lerp(bb, 56, ledA);
            }
          }

          // Top hairline crisp edge highlight
          if (sd > -1.4 && py < -hh + 14) {
            const spec = smoothstep(-1.4, -0.3, sd) * (isLatched ? 0.18 : 0.72);
            rr = lerp(rr, 252, spec);
            gg = lerp(gg, 254, spec);
            bb = lerp(bb, 255, spec);
          }

          rAcc += clamp(rr, 0, 255) * alpha;
          gAcc += clamp(gg, 0, 255) * alpha;
          bAcc += clamp(bb, 0, 255) * alpha;
          aAcc += alpha;
        }
      }
      const idx = (y * w + x) * 4;
      const aAvg = clamp(aAcc / 4, 0, 1);
      if (aAvg > 0.004) {
        buf[idx] = Math.round(rAcc / Math.max(1e-4, aAcc));
        buf[idx + 1] = Math.round(gAcc / Math.max(1e-4, aAcc));
        buf[idx + 2] = Math.round(bAcc / Math.max(1e-4, aAcc));
        buf[idx + 3] = Math.round(aAvg * 255);
      }
    }
  }
  return { name: filename, bytes: writePng(path.join(OUT_DIR, filename), w, h, buf, 4) };
}

// ---------------------------------------------------------------------------
// 12-14. Machined Solid Chrome / Titanium / Gunmetal Knurled Hi-Fi Knobs (256x256)
// ---------------------------------------------------------------------------
function genChromeKnob(filename, variant, seed) {
  const size = 256;
  const buf = new Uint8ClampedArray(size * size * 4);
  const c = size / 2;
  const baseTone = variant === 1 ? [196, 204, 214] : variant === 2 ? [168, 178, 192] : [92, 102, 114];
  const topTint = variant === 1 ? [226, 232, 240] : variant === 2 ? [198, 208, 222] : [132, 144, 158];
  const knurlCount = variant === 1 ? 48 : variant === 2 ? 40 : 54;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const px = x + (sx + 0.5) * 0.5 - c;
          const py = y + (sy + 0.5) * 0.5 - c;
          const dist = Math.hypot(px, py);
          const ang = Math.atan2(py, px);
          const outerR = 114;
          const rimR = 92;
          const capR = 76;

          const alpha = smoothstep(outerR + 1.2, outerR - 0.8, dist);
          if (alpha <= 0.001) continue;

          // Anisotropic conical chrome sheen (classic brushed lathe reflection)
          const latheSheen = Math.pow(Math.abs(Math.cos(ang + 0.78)), 2.2) * 0.82
            + Math.pow(Math.abs(Math.cos(ang - 2.35)), 3.0) * 0.45;
          const dirLight = clamp((-px * 0.62 - py * 0.72) / outerR * 0.5 + 0.5, 0, 1);

          let rr = 0, gg = 0, bb = 0;

          if (dist > 104) {
            // Dark recessed machined collar ring
            const colT = smoothstep(104, 114, dist);
            const colL = lerp(42, 18, colT) + dirLight * 28;
            rr = colL * 0.95;
            gg = colL * 1.00;
            bb = colL * 1.07;
          } else if (dist > rimR) {
            // Knurled radial grip ribs around outer barrel
            const knurl = Math.sin(ang * knurlCount) * 0.5 + 0.5;
            const sharpRib = Math.pow(knurl, 0.75);
            const barrelT = (dist - rimR) / (104 - rimR);
            const lum = lerp(0.55, 1.08, sharpRib) * (0.62 + dirLight * 0.55) * (1 - barrelT * 0.22);
            rr = baseTone[0] * lum;
            gg = baseTone[1] * lum;
            bb = baseTone[2] * lum;
          } else if (dist > capR) {
            // Bright chamfered machined chrome bevel ring
            const bevelT = (dist - capR) / (rimR - capR);
            const bevelCurve = Math.sin(bevelT * Math.PI);
            const sheen = 0.64 + dirLight * 0.68 + bevelCurve * 0.24;
            rr = lerp(baseTone[0], 248, bevelCurve * 0.38) * sheen;
            gg = lerp(baseTone[1], 251, bevelCurve * 0.38) * sheen;
            bb = lerp(baseTone[2], 255, bevelCurve * 0.38) * sheen;
            // Fine inner chamfer groove
            if (dist < capR + 2.5) {
              const g = smoothstep(capR + 2.5, capR + 0.2, dist) * 0.55;
              rr *= 1 - g;
              gg *= 1 - g;
              bb *= 1 - g;
            }
          } else {
            // Concentric circular lathe-brushed top face
            const radialGrain = Math.sin(dist * 1.85 + hash2(Math.floor(dist * 2), 3, seed) * 6.28) * 0.5 + 0.5;
            const micro = (hash2(x * 2 + sx, y * 2 + sy, seed + 59) - 0.5) * 9;
            const radNorm = dist / capR;
            const tone = 0.68 + latheSheen * 0.34 + (radialGrain - 0.5) * 0.14 + (1 - radNorm) * 0.06;
            rr = topTint[0] * tone + micro;
            gg = topTint[1] * tone + micro;
            bb = topTint[2] * tone + micro;
            // Subtle dimpled center dot accent
            if (dist < 10) {
              const dimp = smoothstep(10, 2, dist) * 0.16;
              rr *= 1 - dimp;
              gg *= 1 - dimp;
              bb *= 1 - dimp;
            }
          }

          rAcc += clamp(rr, 0, 255) * alpha;
          gAcc += clamp(gg, 0, 255) * alpha;
          bAcc += clamp(bb, 0, 255) * alpha;
          aAcc += alpha;
        }
      }
      const idx = (y * size + x) * 4;
      const aAvg = clamp(aAcc / 4, 0, 1);
      if (aAvg > 0.004) {
        buf[idx] = Math.round(rAcc / Math.max(1e-4, aAcc));
        buf[idx + 1] = Math.round(gAcc / Math.max(1e-4, aAcc));
        buf[idx + 2] = Math.round(bAcc / Math.max(1e-4, aAcc));
        buf[idx + 3] = Math.round(aAvg * 255);
      }
    }
  }
  drawScratches(buf, size, size, 16, seed + 173, 4, { minLen: 14, maxLen: 68, brightChance: 0.62, strength: 0.42 });
  // Re-clip scratches cleanly to knob silhouette alpha
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (d > 114.2) buf[(y * size + x) * 4 + 3] = 0;
    }
  }
  return { name: filename, bytes: writePng(path.join(OUT_DIR, filename), size, size, buf, 4) };
}

// ---------------------------------------------------------------------------
// 15-18. Machined Aluminum Mixer Fader Caps (Vertical & Horizontal)
// ---------------------------------------------------------------------------
function genFaderCap(filename, w, h, vertical, hot, seed) {
  const buf = new Uint8ClampedArray(w * h * 4);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const pad = 5;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const px = x + (sx + 0.5) * 0.5 - hw;
          const py = y + (sy + 0.5) * 0.5 - hh;
          const sd = signedDistRoundRect(px, py, hw - pad, hh - pad, 7);
          const alpha = smoothstep(0.9, -0.7, sd);
          if (alpha <= 0.001) continue;

          // Coordinates aligned along active axis (axisCoord = position along fader travel)
          const axis = vertical ? py : px;
          const cross = vertical ? px : py;
          const axisHalf = (vertical ? hh : hw) - pad;
          const t = (axis + axisHalf) / (2 * axisHalf);

          // Concave sculpted Hi-Fi finger saddle + fine milled grip ribs
          const saddle = 1 - Math.cos(t * Math.PI * 2) * 0.25;
          const ribs = Math.sin(axis * (vertical ? 0.85 : 0.72)) * 0.5 + 0.5;
          const brush = hash2(0, Math.floor((cross + 60) * 2), seed) * 0.4 + 0.3;
          const lum = clamp(128 + saddle * 36 + (ribs - 0.5) * 26 + (brush - 0.5) * 18 + (1 - t) * 26, 40, 245);

          let rr = lum * 0.96;
          let gg = lum * 1.00;
          let bb = lum * 1.06;

          // Crisp outer bevel dark frame
          const rim = smoothstep(-4.8, -0.4, sd);
          rr = lerp(rr, 42, rim * 0.65);
          gg = lerp(gg, 48, rim * 0.65);
          bb = lerp(bb, 56, rim * 0.65);

          // Top chamfer highlight
          if (py < -hh + pad + 4 && sd > -4.5) {
            const hl = smoothstep(-4.5, -0.8, sd) * 0.55;
            rr = lerp(rr, 250, hl);
            gg = lerp(gg, 252, hl);
            bb = lerp(bb, 255, hl);
          }

          // Deep central finger notch indicator slit
          const distCenter = Math.abs(axis);
          if (distCenter < 3.4) {
            const slit = smoothstep(3.4, 0.7, distCenter);
            if (hot) {
              rr = lerp(rr, vertical ? 28 : 255, slit);
              gg = lerp(gg, vertical ? 216 : 162, slit);
              bb = lerp(bb, vertical ? 255 : 42, slit);
            } else {
              rr = lerp(rr, 20, slit * 0.86);
              gg = lerp(gg, 24, slit * 0.86);
              bb = lerp(bb, 30, slit * 0.86);
            }
          } else if (hot && distCenter < 14) {
            const glow = Math.exp(-(distCenter - 3.4) / 5.5) * 0.45;
            rr = lerp(rr, vertical ? 38 : 255, glow);
            gg = lerp(gg, vertical ? 214 : 164, glow);
            bb = lerp(bb, vertical ? 255 : 44, glow);
          }

          rAcc += clamp(rr, 0, 255) * alpha;
          gAcc += clamp(gg, 0, 255) * alpha;
          bAcc += clamp(bb, 0, 255) * alpha;
          aAcc += alpha;
        }
      }
      const idx = (y * w + x) * 4;
      const aAvg = clamp(aAcc / 4, 0, 1);
      if (aAvg > 0.004) {
        buf[idx] = Math.round(rAcc / Math.max(1e-4, aAcc));
        buf[idx + 1] = Math.round(gAcc / Math.max(1e-4, aAcc));
        buf[idx + 2] = Math.round(bAcc / Math.max(1e-4, aAcc));
        buf[idx + 3] = Math.round(aAvg * 255);
      }
    }
  }
  return { name: filename, bytes: writePng(path.join(OUT_DIR, filename), w, h, buf, 4) };
}

// ---------------------------------------------------------------------------
// Generate all 17 assets
// ---------------------------------------------------------------------------
const results = [
  genBrushedAluminum(),
  genScratchedSteelDark(),
  genWeldOverlay(),
  genWeldCorner(),
  genWeldSeamH(),
  genMetalKey('hifi-key-idle.png', 'idle', true, 4001),
  genMetalKey('hifi-key-hover.png', 'hover', true, 4001),
  genMetalKey('hifi-key-latched.png', 'latched', true, 4001),
  genMetalKey('switch-silver-idle.png', 'idle', false, 4111),
  genMetalKey('switch-silver-hover.png', 'hover', false, 4111),
  genMetalKey('switch-silver-active.png', 'latched', false, 4111),
  genChromeKnob('knob-chrome-1.png', 1, 5003),
  genChromeKnob('knob-chrome-2.png', 2, 5059),
  genChromeKnob('knob-chrome-3.png', 3, 5113),
  genFaderCap('fader-v-idle.png', 128, 80, true, false, 6007),
  genFaderCap('fader-v-hot.png', 128, 80, true, true, 6007),
  genFaderCap('fader-h-idle.png', 96, 76, false, false, 6101),
  genFaderCap('fader-h-hot.png', 96, 76, false, true, 6101),
];

const totalKb = results.reduce((sum, r) => sum + r.bytes, 0) / 1024;
console.log(`Generated ${results.length} Metallic PBR PNG assets (${totalKb.toFixed(1)} KB total) in ${OUT_DIR}:`);
for (const r of results) {
  console.log(`  - ${r.name}: ${(r.bytes / 1024).toFixed(1)} KB`);
}
