// Deterministic local PBR / CRT / Phosphor PNG generator for Audio ToolZ Matrix theme.
// Produces 16 realistic dark-obsidian emerald console surfaces, P31 CRT scanlines,
// operator terminal keys, radar-etched rotary dials, phosphor fader caps, and reticle badges.
// Pure Node.js V8 + lossless zlib PNG encoder, 2x2 SSAA, zero external dependencies.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(process.cwd(), 'src/assets/themes/matrix');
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
  return lerp(
    lerp(hash2(ix0, iy0, seed), hash2(ix1, iy0, seed), sx),
    lerp(hash2(ix0, iy1, seed), hash2(ix1, iy1, seed), sx),
    sy
  );
}

function tileFbm(u, v, baseX, baseY, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const m = 1 << o;
    sum += amp * tileNoise(u, v, baseX * m, baseY * m, seed + o * 37);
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

// ---------------------------------------------------------------------------
// 1. crt-chassis-bg.png (768x768 RGB seamless obsidian-emerald PCB casing)
// ---------------------------------------------------------------------------
function genCrtChassisBg() {
  const w = 768;
  const h = 768;
  const buf = new Uint8ClampedArray(w * h * 3);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const mottle = tileFbm(u, v, 4, 4, 4, 7001);
      const grain = hash2(x, y, 7019);
      const brush = tileNoise(u, v, 6, 192, 7039);
      let r = lerp(3, 9, mottle) + (grain - 0.5) * 4 + (brush - 0.5) * 3;
      let g = lerp(11, 27, mottle) + (grain - 0.5) * 7 + (brush - 0.5) * 5;
      let b = lerp(5, 13, mottle) + (grain - 0.5) * 4 + (brush - 0.5) * 3;

      // Subtle etched circuit gridlines (64px macro, 16px micro)
      const gx = x % 64;
      const gy = y % 64;
      if (gx === 0 || gy === 0) {
        g += 10;
        b += 4;
      } else if (x % 16 === 0 || y % 16 === 0) {
        g += 3.5;
      }

      // Faint PCB bus nodes at intersections
      if ((gx < 3 || gx > 61) && (gy < 3 || gy > 61)) {
        const d = Math.hypot(Math.min(gx, 64 - gx), Math.min(gy, 64 - gy));
        const glow = clamp(1 - d / 3.0, 0, 1);
        g += glow * 26;
        r += glow * 4;
        b += glow * 8;
      }

      const idx = (y * w + x) * 3;
      buf[idx] = clamp(Math.round(r), 0, 255);
      buf[idx + 1] = clamp(Math.round(g), 0, 255);
      buf[idx + 2] = clamp(Math.round(b), 0, 255);
    }
  }

  // Deterministic PCB traces etched faintly into the obsidian surface
  const rng = makeRng(7127);
  for (let t = 0; t < 28; t++) {
    let tx = Math.floor(rng() * 12) * 64;
    let ty = Math.floor(rng() * 12) * 64;
    const len = 48 + Math.floor(rng() * 140);
    const horiz = rng() < 0.5;
    for (let i = 0; i < len; i++) {
      const px = ((tx + (horiz ? i : 0)) % w + w) % w;
      const py = ((ty + (horiz ? 0 : i)) % h + h) % h;
      const idx = (py * w + px) * 3;
      buf[idx + 1] = clamp(buf[idx + 1] + 15, 0, 255);
      buf[idx + 2] = clamp(buf[idx + 2] + 5, 0, 255);
    }
  }

  return { name: 'crt-chassis-bg.png', bytes: writePng(path.join(OUT_DIR, 'crt-chassis-bg.png'), w, h, buf, 3) };
}

// ---------------------------------------------------------------------------
// 2. crt-scanlines.png (256x256 RGBA seamless P31 aperture grille)
// ---------------------------------------------------------------------------
function genCrtScanlines() {
  const size = 256;
  const buf = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const scanDark = y % 3 === 0 ? 1 : 0;
    const phosphorRow = y % 3 === 1 ? 1 : 0;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const grille = x % 4 === 0 ? 0.08 : 0.0;
      if (scanDark) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 56;
      } else if (phosphorRow) {
        buf[idx] = 0;
        buf[idx + 1] = 255;
        buf[idx + 2] = 65;
        buf[idx + 3] = Math.round((0.025 + grille * 0.25) * 255);
      } else {
        buf[idx] = 0;
        buf[idx + 1] = 16;
        buf[idx + 2] = 6;
        buf[idx + 3] = Math.round(grille * 255);
      }
    }
  }
  return { name: 'crt-scanlines.png', bytes: writePng(path.join(OUT_DIR, 'crt-scanlines.png'), size, size, buf, 4) };
}

// ---------------------------------------------------------------------------
// 3. code-rain-static.png (512x512 RGBA seamless static digital rain streaks)
// ---------------------------------------------------------------------------
function genCodeRainStatic() {
  const w = 512;
  const h = 512;
  const buf = new Uint8ClampedArray(w * h * 4);
  const rng = makeRng(7333);
  const cols = 42;
  for (let c = 0; c < cols; c++) {
    const cx = Math.floor((c + 0.5) * (w / cols));
    const headY = Math.floor(rng() * h);
    const trail = 90 + Math.floor(rng() * 190);
    const intensity = lerp(0.18, 0.55, rng());
    for (let i = 0; i < trail; i++) {
      const py = ((headY - i) % h + h) % h;
      const fade = Math.pow(1 - i / trail, 1.5);
      const isHead = i < 6;
      const segOn = ((Math.floor(py / 7) + c * 3) % 5) !== 0;
      if (!segOn && !isHead) continue;
      for (let ox = -2; ox <= 2; ox++) {
        const px = ((cx + ox) % w + w) % w;
        const barW = ox === 0 ? 1.0 : Math.abs(ox) === 1 ? 0.65 : 0.28;
        const a = clamp(fade * intensity * barW, 0, 1);
        const idx = (py * w + px) * 4;
        buf[idx] = isHead ? 210 : 0;
        buf[idx + 1] = 255;
        buf[idx + 2] = isHead ? 225 : 75;
        buf[idx + 3] = Math.max(buf[idx + 3], Math.round(a * 255));
      }
    }
  }
  return { name: 'code-rain-static.png', bytes: writePng(path.join(OUT_DIR, 'code-rain-static.png'), w, h, buf, 4) };
}

// ---------------------------------------------------------------------------
// 4. matrix-emblem.png (64x64 RGBA glowing P31 octagonal operator core emblem)
// ---------------------------------------------------------------------------
function genMatrixEmblem() {
  const size = 64;
  const buf = new Uint8ClampedArray(size * size * 4);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let pr = 0, pg = 0, pb = 0, pa = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const px = x + (sx + 0.5) * 0.5 - c;
          const py = y + (sy + 0.5) * 0.5 - c;
          const ax = Math.abs(px);
          const ay = Math.abs(py);
          // Octagonal SDF
          const oct = Math.max(ax, ay, (ax + ay) * 0.7071) - 21.5;
          const dist = Math.hypot(px, py);

          let sr = 0, sg = 0, sb = 0, sa = 0;
          // Outer phosphor glow
          const glow = Math.exp(-Math.max(0, oct) / 6.0) * 0.42;
          if (glow > 0.01) {
            sr = 0;
            sg = 255 * glow;
            sb = 72 * glow;
            sa = glow;
          }
          // Dark obsidian body
          if (oct < 0.8) {
            const ba = smoothstep(0.8, -0.6, oct);
            sr = lerp(sr, 4 * ba, ba);
            sg = lerp(sg, 22 * ba, ba);
            sb = lerp(sb, 10 * ba, ba);
            sa = ba + sa * (1 - ba);
          }
          // Outer glowing phosphor border ring
          const ring = Math.abs(oct + 2.2);
          if (ring < 1.6) {
            const ra = smoothstep(1.6, 0.3, ring);
            sr = 40 * ra + sr * (1 - ra);
            sg = 255 * ra + sg * (1 - ra);
            sb = 92 * ra + sb * (1 - ra);
            sa = ra + sa * (1 - ra);
          }
          // Inner crosshair ticks
          const cross = (ax < 1.2 && ay > 6.5 && ay < 15.5) || (ay < 1.2 && ax > 6.5 && ax < 15.5);
          if (cross) {
            sr = 180; sg = 255; sb = 200; sa = 0.92;
          }
          // Bright phosphor-white core node
          if (dist < 6.2) {
            const ca = smoothstep(6.2, 1.5, dist);
            const cr = lerp(0, 232, ca);
            const cg = 255;
            const cb = lerp(65, 240, ca);
            sr = cr * ca + sr * (1 - ca);
            sg = cg * ca + sg * (1 - ca);
            sb = cb * ca + sb * (1 - ca);
            sa = ca + sa * (1 - ca);
          }
          pr += sr; pg += sg; pb += sb; pa += sa;
        }
      }
      const idx = (y * size + x) * 4;
      const aAvg = clamp(pa / 4, 0, 1);
      if (aAvg > 0.004) {
        buf[idx] = clamp(Math.round(pr / Math.max(1e-4, pa)), 0, 255);
        buf[idx + 1] = clamp(Math.round(pg / Math.max(1e-4, pa)), 0, 255);
        buf[idx + 2] = clamp(Math.round(pb / Math.max(1e-4, pa)), 0, 255);
        buf[idx + 3] = Math.round(aAvg * 255);
      }
    }
  }
  return { name: 'matrix-emblem.png', bytes: writePng(path.join(OUT_DIR, 'matrix-emblem.png'), size, size, buf, 4) };
}

// ---------------------------------------------------------------------------
// 5. corner-bracket.png (64x64 RGBA glowing CRT phosphor reticle dot/diamond)
// ---------------------------------------------------------------------------
function genCornerBracket() {
  const size = 64;
  const buf = new Uint8ClampedArray(size * size * 4);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5 - c;
      const py = y + 0.5 - c;
      const d = Math.hypot(px, py);
      const diam = Math.abs(px) + Math.abs(py);
      const outerA = clamp(1 - Math.abs(diam - 18) / 3.2, 0, 1) * 0.85;
      const coreA = clamp(1 - d / 6.5, 0, 1);
      const glowA = Math.exp(-d / 11.0) * 0.45;
      const a = clamp(Math.max(outerA, coreA, glowA), 0, 1);
      if (a > 0.008) {
        const idx = (y * size + x) * 4;
        buf[idx] = Math.round(lerp(0, 224, coreA));
        buf[idx + 1] = 255;
        buf[idx + 2] = Math.round(lerp(65, 232, coreA));
        buf[idx + 3] = Math.round(a * 255);
      }
    }
  }
  return { name: 'corner-bracket.png', bytes: writePng(path.join(OUT_DIR, 'corner-bracket.png'), size, size, buf, 4) };
}

// ---------------------------------------------------------------------------
// 6. crt-bezel-seam.png (256x24 RGBA horizontal glowing data-bus rail)
// ---------------------------------------------------------------------------
function genCrtBezelSeam() {
  const w = 256;
  const h = 24;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const dy = Math.abs(y + 0.5 - h * 0.5);
    for (let x = 0; x < w; x++) {
      const node = Math.pow(Math.max(0, Math.cos(((x % 32) / 32) * Math.PI * 2)), 12);
      const railGlow = Math.exp(-dy / 2.2) * (0.45 + 0.55 * node);
      const darkBase = smoothstep(10.5, 7.5, dy) * 0.85;
      let rr = 4 * darkBase;
      let gg = 18 * darkBase;
      let bb = 8 * darkBase;
      let aa = darkBase;
      if (railGlow > 0.02) {
        rr = lerp(rr, 190 * node + 0 * (1 - node), railGlow);
        gg = lerp(gg, 255, railGlow);
        bb = lerp(bb, 200 * node + 65 * (1 - node), railGlow);
        aa = Math.max(aa, clamp(railGlow * 1.15, 0, 1));
      }
      const idx = (y * w + x) * 4;
      buf[idx] = clamp(Math.round(rr), 0, 255);
      buf[idx + 1] = clamp(Math.round(gg), 0, 255);
      buf[idx + 2] = clamp(Math.round(bb), 0, 255);
      buf[idx + 3] = clamp(Math.round(aa * 255), 0, 255);
    }
  }
  return { name: 'crt-bezel-seam.png', bytes: writePng(path.join(OUT_DIR, 'crt-bezel-seam.png'), w, h, buf, 4) };
}

// ---------------------------------------------------------------------------
// 7-9. Operator Terminal Keys (256x84 RGBA 9-slice: idle / hover / active)
// ---------------------------------------------------------------------------
function genTermKey(filename, state) {
  const w = 256;
  const h = 84;
  const buf = new Uint8ClampedArray(w * h * 4);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const isHover = state === 'hover';
  const isActive = state === 'active';

  for (let y = 0; y < h; y++) {
    const scan = y % 3 === 0 ? 0.88 : 1.0;
    for (let x = 0; x < w; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const px = x + (sx + 0.5) * 0.5 - hw;
          const py = y + (sy + 0.5) * 0.5 - hh;
          const sd = signedDistRoundRect(px, py, hw - 3, hh - 3, 34);
          const alpha = smoothstep(0.9, -0.7, sd);
          if (alpha <= 0.001) continue;

          const v = (py + hh) / h;
          const grain = (hash2(x * 2 + sx, y * 2 + sy, 7507) - 0.5) * 5;
          let rr = (isActive ? 10 : isHover ? 6 : 3) + grain * 0.4;
          let gg = lerp(isActive ? 74 : isHover ? 44 : 26, isActive ? 42 : isHover ? 24 : 13, v) * scan + grain;
          let bb = (isActive ? 28 : isHover ? 16 : 9) * scan + grain * 0.5;

          // Subtle top glass reflection
          if (v < 0.36) {
            const hl = (1 - v / 0.36) * (isActive ? 0.22 : 0.12);
            rr += 110 * hl;
            gg += 255 * hl;
            bb += 140 * hl;
          }

          // Phosphor border rim
          const border = smoothstep(-4.8, -0.6, sd);
          if (border > 0.01) {
            const br = isActive ? 120 : isHover ? 24 : 0;
            const bg = isActive ? 255 : isHover ? 255 : 178;
            const bbCol = isActive ? 148 : isHover ? 86 : 48;
            rr = lerp(rr, br, border * (isActive || isHover ? 0.96 : 0.78));
            gg = lerp(gg, bg, border * (isActive || isHover ? 0.96 : 0.78));
            bb = lerp(bb, bbCol, border * (isActive || isHover ? 0.96 : 0.78));
          }

          // Top phosphor LED indicator strip
          const ledY = -hh + 12.5;
          const ledSd = signedDistRoundRect(px, py - ledY, 28, 2.2, 1.8);
          if (ledSd < 0) {
            const la = smoothstep(0, -0.8, ledSd);
            if (isActive) {
              rr = lerp(rr, 224, la); gg = lerp(gg, 255, la); bb = lerp(bb, 232, la);
            } else if (isHover) {
              rr = lerp(rr, 32, la); gg = lerp(gg, 255, la); bb = lerp(bb, 88, la);
            } else {
              rr = lerp(rr, 8, la); gg = lerp(gg, 68, la); bb = lerp(bb, 24, la);
            }
          } else if ((isActive || isHover) && ledSd < 14) {
            const lg = Math.exp(-ledSd / 7.5) * (isActive ? 0.45 : 0.28);
            rr += 60 * lg; gg += 255 * lg; bb += 90 * lg;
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
// 10-12. Obsidian-Phosphor CRT Rotary Knobs (256x256 RGBA)
// ---------------------------------------------------------------------------
function genMatrixKnob(filename, variant, seed) {
  const size = 256;
  const buf = new Uint8ClampedArray(size * size * 4);
  const c = size / 2;
  const flutes = variant === 1 ? 36 : variant === 2 ? 28 : 44;
  const accentMix = variant === 1 ? [0, 255, 65] : variant === 2 ? [0, 232, 148] : [132, 255, 92];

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
          const ringR = 102;
          const barrelR = 80;

          const alpha = smoothstep(outerR + 1.2, outerR - 0.8, dist);
          if (alpha <= 0.001) continue;

          const dirLight = clamp((-px * 0.6 - py * 0.72) / outerR * 0.5 + 0.5, 0, 1);
          let rr = 0, gg = 0, bb = 0;

          if (dist > ringR) {
            // Glowing recessed phosphor bezel groove
            const glowT = 1 - Math.abs(dist - 107) / 6.5;
            const gPow = Math.pow(clamp(glowT, 0, 1), 1.6);
            rr = lerp(4, accentMix[0] * 0.55, gPow);
            gg = lerp(16, accentMix[1], gPow * 0.88);
            bb = lerp(8, accentMix[2] * 0.6, gPow);
          } else if (dist > barrelR) {
            // Knurled matte anodized obsidian grip barrel
            const knurl = Math.pow(Math.sin(ang * flutes) * 0.5 + 0.5, 0.8);
            const lum = lerp(0.45, 1.0, knurl) * (0.65 + dirLight * 0.52);
            rr = 14 * lum;
            gg = 44 * lum;
            bb = 22 * lum;
          } else {
            // Concentric CRT radar-etched top dial cap
            const micro = (hash2(x * 2 + sx, y * 2 + sy, seed) - 0.5) * 6;
            const lathe = Math.pow(Math.abs(Math.cos(ang + 0.75)), 2.5) * 0.35;
            const radNorm = dist / barrelR;
            rr = (8 + lathe * 14) + micro * 0.3;
            gg = (28 + lathe * 46 + (1 - radNorm) * 14) + micro;
            bb = (13 + lathe * 20) + micro * 0.4;

            // Fine glowing concentric radar rings
            if (Math.abs(dist - 62) < 1.3 || Math.abs(dist - 36) < 1.1) {
              rr = lerp(rr, accentMix[0], 0.55);
              gg = lerp(gg, accentMix[1], 0.75);
              bb = lerp(bb, accentMix[2], 0.55);
            }
            // Faint cross-reticle
            if ((Math.abs(px) < 1.0 || Math.abs(py) < 1.0) && dist < 62 && dist > 16) {
              rr = lerp(rr, accentMix[0], 0.25);
              gg = lerp(gg, accentMix[1], 0.38);
              bb = lerp(bb, accentMix[2], 0.25);
            }
            // Center illuminated dot
            if (dist < 11) {
              const ca = smoothstep(11, 2, dist);
              rr = lerp(rr, 190, ca * 0.5);
              gg = lerp(gg, 255, ca * 0.72);
              bb = lerp(bb, 200, ca * 0.5);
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
  return { name: filename, bytes: writePng(path.join(OUT_DIR, filename), size, size, buf, 4) };
}

// ---------------------------------------------------------------------------
// 13-16. Obsidian-Phosphor Fader Caps (Vertical & Horizontal)
// ---------------------------------------------------------------------------
function genMatrixFader(filename, w, h, vertical, hot) {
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
          const sd = signedDistRoundRect(px, py, hw - pad, hh - pad, 6);
          const alpha = smoothstep(0.9, -0.7, sd);
          if (alpha <= 0.001) continue;

          const axis = vertical ? py : px;
          const axisHalf = (vertical ? hh : hw) - pad;
          const t = (axis + axisHalf) / (2 * axisHalf);
          const ribs = Math.sin(axis * 0.85) * 0.5 + 0.5;

          let rr = 6 + (1 - t) * 8 + ribs * 4;
          let gg = 22 + (1 - t) * 26 + ribs * 12;
          let bb = 10 + (1 - t) * 10 + ribs * 5;

          const rim = smoothstep(-4.0, -0.4, sd);
          rr = lerp(rr, hot ? 40 : 0, rim * 0.72);
          gg = lerp(gg, hot ? 255 : 196, rim * 0.78);
          bb = lerp(bb, hot ? 105 : 54, rim * 0.72);

          const dc = Math.abs(axis);
          if (dc < 3.6) {
            const slit = smoothstep(3.6, 0.7, dc);
            rr = lerp(rr, hot ? 230 : 0, slit);
            gg = lerp(gg, 255, slit);
            bb = lerp(bb, hot ? 236 : 65, slit);
          } else if (hot && dc < 14) {
            const glow = Math.exp(-(dc - 3.6) / 5.5) * 0.45;
            rr += 60 * glow; gg += 255 * glow; bb += 85 * glow;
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

const results = [
  genCrtChassisBg(),
  genCrtScanlines(),
  genCodeRainStatic(),
  genMatrixEmblem(),
  genCornerBracket(),
  genCrtBezelSeam(),
  genTermKey('term-key-idle.png', 'idle'),
  genTermKey('term-key-hover.png', 'hover'),
  genTermKey('term-key-active.png', 'active'),
  genMatrixKnob('knob-matrix-1.png', 1, 8009),
  genMatrixKnob('knob-matrix-2.png', 2, 8069),
  genMatrixKnob('knob-matrix-3.png', 3, 8111),
  genMatrixFader('fader-v-idle.png', 128, 80, true, false),
  genMatrixFader('fader-v-hot.png', 128, 80, true, true),
  genMatrixFader('fader-h-idle.png', 96, 76, false, false),
  genMatrixFader('fader-h-hot.png', 96, 76, false, true),
];

const totalKb = results.reduce((sum, r) => sum + r.bytes, 0) / 1024;
console.log(`Generated ${results.length} Matrix PBR CRT PNG assets (${totalKb.toFixed(1)} KB total) in ${OUT_DIR}:`);
for (const r of results) {
  console.log(`  - ${r.name}: ${(r.bytes / 1024).toFixed(1)} KB`);
}
