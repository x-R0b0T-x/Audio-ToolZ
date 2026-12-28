// Deterministic local PBR / Frosted-Glass / Cloud-Mist PNG generator for Audio ToolZ Dream theme.
// Produces 15 serene sky-blue & pearlescent cloud-mist surfaces, frosted capsule buttons,
// satin glass rotary knobs, glowing fader caps, and ethereal sky-pearl emblems.
// Pure Node.js V8 + lossless zlib PNG encoder, 2x2 SSAA, zero external dependencies.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(process.cwd(), 'src/assets/themes/dream');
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
// Math & seamless noise utilities
// ---------------------------------------------------------------------------
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v)));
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
    sum += amp * tileNoise(u, v, baseX << o, baseY << o, seed + o * 73);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function sdRoundBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

function saveAsset(name, w, h, data, channels = 4) {
  const fp = path.join(OUT_DIR, name);
  const bytes = writePng(fp, w, h, data, channels);
  console.log(`${name.padEnd(28)} ${w}x${h}  ${(bytes / 1024).toFixed(1)} KB`);
}

// ---------------------------------------------------------------------------
// 1. dream-sky-bg.png (768x768 RGB seamless soft atmospheric cloud sky)
// ---------------------------------------------------------------------------
function genSkyBg() {
  const W = 768;
  const H = 768;
  const buf = new Uint8Array(W * H * 3);

  for (let y = 0; y < H; y++) {
    const v = y / H;
    // Soft seamless zenith-horizon-zenith wave so tiling vertically never seams
    const skyWave = 0.5 - 0.5 * Math.cos(v * Math.PI * 2);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      // Domain-warped volumetric cloud banks
      const warpX = (tileFbm(u, v, 2, 2, 4, 11) - 0.5) * 0.14;
      const warpY = (tileFbm(u + 0.31, v + 0.47, 2, 2, 4, 29) - 0.5) * 0.12;
      const c1 = tileFbm(u + warpX, v + warpY, 3, 2, 5, 43);
      const c2 = tileFbm(u * 2 - warpY, v + warpX * 0.6, 2, 2, 4, 71);
      const cirrus = tileFbm(u + warpX * 0.5, v + warpY * 0.25, 2, 6, 4, 97);
      const grain = (hash2(x, y, 307) - 0.5) * 2.2;

      // Sky base: calm serene pastel cerulean to luminous ice-white horizon
      let r = lerp(176, 214, skyWave);
      let g = lerp(214, 237, skyWave);
      let b = lerp(246, 253, skyWave);

      // Soft sun-scatter diagonal radiance
      const sunDist = Math.hypot((u - 0.5) * 1.1, (v - 0.35) * 0.85);
      const sunGlow = Math.exp(-sunDist * sunDist * 6.0) * 0.35;
      r = lerp(r, 246, sunGlow);
      g = lerp(g, 251, sunGlow);
      b = lerp(b, 255, sunGlow);

      // Ethereal cumulus billows with gentle blue-lavender underside shading
      const cloudMask = smoothstep(0.42, 0.78, c1 * 0.72 + c2 * 0.28);
      const cloudLit = smoothstep(0.32, 0.80, tileFbm(u + warpX, v + warpY - 0.04, 3, 2, 4, 43));
      const cUnderR = 166;
      const cUnderG = 198;
      const cUnderB = 232;
      const cTopR = 250;
      const cTopG = 253;
      const cTopB = 255;
      const cr = lerp(cUnderR, cTopR, cloudLit);
      const cg = lerp(cUnderG, cTopG, cloudLit);
      const cb = lerp(cUnderB, cTopB, cloudLit);
      r = lerp(r, cr, cloudMask * 0.68);
      g = lerp(g, cg, cloudMask * 0.68);
      b = lerp(b, cb, cloudMask * 0.68);

      // Whisper-thin cirrus wisps
      const wisp = smoothstep(0.56, 0.86, cirrus) * 0.24;
      r = lerp(r, 252, wisp);
      g = lerp(g, 254, wisp);
      b = lerp(b, 255, wisp);

      // Very gentle airy aqua undertone variation for visual depth
      const aquaVeil = smoothstep(0.55, 0.9, tileFbm(u + 0.17, v + 0.63, 2, 2, 3, 131)) * 0.14;
      r = lerp(r, 152, aquaVeil);
      g = lerp(g, 224, aquaVeil);
      b = lerp(b, 248, aquaVeil);

      const idx = (y * W + x) * 3;
      buf[idx] = clamp255(r + grain);
      buf[idx + 1] = clamp255(g + grain);
      buf[idx + 2] = clamp255(b + grain);
    }
  }
  saveAsset('dream-sky-bg.png', W, H, buf, 3);
}

// ---------------------------------------------------------------------------
// 2. dream-clouds-overlay.png (640x640 RGBA seamless drifting mist veils)
// ---------------------------------------------------------------------------
function genCloudsOverlay() {
  const W = 640;
  const H = 640;
  const buf = new Uint8Array(W * H * 4);

  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const wx = (tileFbm(u, v, 2, 2, 3, 211) - 0.5) * 0.18;
      const wy = (tileFbm(u + 0.4, v + 0.2, 2, 2, 3, 223) - 0.5) * 0.12;
      const veilA = tileFbm(u + wx, v + wy, 3, 2, 5, 241);
      const veilB = tileFbm(u - wy * 0.7, v + wx * 0.5, 4, 3, 4, 263);
      const density = smoothstep(0.46, 0.85, veilA * 0.65 + veilB * 0.35);
      const lit = smoothstep(0.35, 0.78, veilB);

      const r = lerp(220, 255, lit);
      const g = lerp(238, 255, lit);
      const b = lerp(252, 255, lit);
      const a = density * 0.38;

      const idx = (y * W + x) * 4;
      buf[idx] = clamp255(r);
      buf[idx + 1] = clamp255(g);
      buf[idx + 2] = clamp255(b);
      buf[idx + 3] = clamp255(a * 255);
    }
  }
  saveAsset('dream-clouds-overlay.png', W, H, buf, 4);
}

// ---------------------------------------------------------------------------
// 3. dream-glass-sheen.png (512x512 RGBA pearlescent frosted glass texture)
// ---------------------------------------------------------------------------
function genGlassSheen() {
  const W = 512;
  const H = 512;
  const buf = new Uint8Array(W * H * 4);

  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const diag = u * 0.72 + v * 0.68;
      const band1 = Math.exp(-Math.pow((diag - 0.38) / 0.19, 2)) * 0.24;
      const band2 = Math.exp(-Math.pow((diag - 0.96) / 0.24, 2)) * 0.14;
      const frost = (hash2(x, y, 401) - 0.5) * 0.03 + (tileFbm(u, v, 8, 8, 3, 419) - 0.5) * 0.06;
      const prism = Math.sin((u - v * 0.6) * Math.PI * 2) * 0.5 + 0.5;
      const r = lerp(232, 255, prism * 0.55 + 0.35);
      const g = lerp(244, 255, 0.7);
      const b = lerp(255, 255, 1.0);
      const a = clamp(band1 + band2 + frost + 0.04, 0, 0.42);
      const idx = (y * W + x) * 4;
      buf[idx] = clamp255(r);
      buf[idx + 1] = clamp255(g);
      buf[idx + 2] = clamp255(b);
      buf[idx + 3] = clamp255(a * 255);
    }
  }
  saveAsset('dream-glass-sheen.png', W, H, buf, 4);
}

// ---------------------------------------------------------------------------
// 4. dream-emblem.png (64x64 RGBA serene sky-pearl mist orb)
// ---------------------------------------------------------------------------
function genDreamEmblem() {
  const S = 64;
  const buf = new Uint8Array(S * S * 4);
  const samples = [0.25, 0.75];

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let pr = 0, pg = 0, pb = 0, pa = 0;
      for (const oy of samples) {
        for (const ox of samples) {
          const px = ((x + ox) / S) * 2 - 1;
          const py = ((y + oy) / S) * 2 - 1;
          const d = Math.hypot(px, py);

          // Soft outer mist halo
          const halo = Math.exp(-Math.pow(Math.max(0, d - 0.56) / 0.24, 2)) * (d < 0.98 ? 0.52 : 0);
          // Delicate slanted glass orbital ring
          const rx = px * 0.92 + py * 0.38;
          const ry = (-px * 0.38 + py * 0.92) * 2.55;
          const ringD = Math.abs(Math.hypot(rx, ry) - 0.80);
          const ring = (1 - smoothstep(0.03, 0.09, ringD)) * (py > -0.18 ? 0.75 : 0.35);

          // Main sky-pearl sphere
          const rSphere = 0.58;
          const sphereA = 1 - smoothstep(rSphere - 0.03, rSphere + 0.02, d);
          let sr = 0, sg = 0, sb = 0, sa = 0;

          if (sphereA > 0) {
            const nx = px / rSphere;
            const ny = py / rSphere;
            const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
            const lx = -0.38, ly = -0.52, lz = 0.76;
            const ndl = Math.max(0, nx * lx + ny * ly + nz * lz);
            const rim = Math.pow(1 - nz, 2.2);
            const spec = Math.pow(Math.max(0, nx * -0.25 + ny * -0.45 + nz * 0.86), 24);
            // Sky cerulean core transitioning to frosted ice-pearl upper rim
            const vGrad = smoothstep(-0.85, 0.9, ny);
            sr = lerp(216, 48, vGrad * 0.78) + ndl * 46 + rim * 62 + spec * 185;
            sg = lerp(246, 152, vGrad * 0.62) + ndl * 36 + rim * 42 + spec * 165;
            sb = lerp(255, 232, vGrad * 0.32) + ndl * 24 + rim * 28 + spec * 140;
            // Subtle inner pearl crescent
            const coreGlow = Math.exp(-Math.hypot(px + 0.14, py + 0.16) * 5.2) * 0.55;
            sr = lerp(sr, 255, coreGlow);
            sg = lerp(sg, 255, coreGlow);
            sb = lerp(sb, 255, coreGlow);
            sa = sphereA;
          }

          // Composite halo -> sphere -> front ring
          let a = halo * 0.55;
          let r = 135 * a;
          let g = 216 * a;
          let b = 255 * a;

          r = r * (1 - sa) + clamp(sr, 0, 255) * sa;
          g = g * (1 - sa) + clamp(sg, 0, 255) * sa;
          b = b * (1 - sa) + clamp(sb, 0, 255) * sa;
          a = a * (1 - sa) + sa;

          const rA = ring * (d > rSphere - 0.04 || ry > 0.05 ? 0.95 : 0.25);
          r = r * (1 - rA) + 235 * rA;
          g = g * (1 - rA) + 249 * rA;
          b = b * (1 - rA) + 255 * rA;
          a = a * (1 - rA) + rA;

          pr += r;
          pg += g;
          pb += b;
          pa += a;
        }
      }
      const inv = 1 / 4;
      const a = clamp(pa * inv, 0, 1);
      const idx = (y * S + x) * 4;
      if (a > 0.002) {
        buf[idx] = clamp255((pr * inv) / a);
        buf[idx + 1] = clamp255((pg * inv) / a);
        buf[idx + 2] = clamp255((pb * inv) / a);
        buf[idx + 3] = clamp255(a * 255);
      }
    }
  }
  saveAsset('dream-emblem.png', S, S, buf, 4);
}

// ---------------------------------------------------------------------------
// 5. mist-spark.png (64x64 RGBA feathered sky-white luminous mist orb)
// ---------------------------------------------------------------------------
function genMistSpark() {
  const S = 64;
  const buf = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const px = (x + 0.5) / S * 2 - 1;
      const py = (y + 0.5) / S * 2 - 1;
      const d = Math.hypot(px, py);
      const core = Math.exp(-d * d * 10.5);
      const mist = Math.exp(-d * d * 3.2) * 0.58;
      const a = clamp((core + mist) * (1 - smoothstep(0.75, 1.0, d)), 0, 1);
      const r = lerp(162, 255, core);
      const g = lerp(224, 255, core);
      const b = 255;
      const idx = (y * S + x) * 4;
      buf[idx] = clamp255(r);
      buf[idx + 1] = clamp255(g);
      buf[idx + 2] = clamp255(b);
      buf[idx + 3] = clamp255(a * 255);
    }
  }
  saveAsset('mist-spark.png', S, S, buf, 4);
}

// ---------------------------------------------------------------------------
// 6-8. pill-idle / pill-hover / pill-active (256x84 RGBA 9-slice capsules)
// ---------------------------------------------------------------------------
function genPill(name, mode) {
  const W = 256;
  const H = 84;
  const buf = new Uint8Array(W * H * 4);
  const bx = W * 0.5 - 5;
  const by = H * 0.5 - 5;
  const radius = 34; // Smooth full-pill capsule, zero 90-degree corners
  const samples = [0.25, 0.75];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let pr = 0, pg = 0, pb = 0, pa = 0;
      for (const oy of samples) {
        for (const ox of samples) {
          const px = x + ox - W * 0.5;
          const py = y + oy - H * 0.5;
          const sd = sdRoundBox(px, py, bx, by, radius);
          const vNorm = clamp((py + by) / (by * 2), 0, 1);
          const uNorm = clamp((px + bx) / (bx * 2), 0, 1);

          // Soft outer mist glow
          const glowSpread = mode === 'active' ? 6.5 : mode === 'hover' ? 5.5 : 4.2;
          const glowAmt = mode === 'active' ? 0.52 : mode === 'hover' ? 0.42 : 0.22;
          const outerA = sd > 0 ? Math.exp(-sd / (glowSpread * 0.55)) * glowAmt * (1 - smoothstep(0, glowSpread, sd)) : 0;

          const bodyA = 1 - smoothstep(-0.7, 0.8, sd);
          let r = 135, g = 206, b = 250, a = outerA;

          if (bodyA > 0) {
            const inner = clamp(-sd / 14, 0, 1);
            const sheen = smoothstep(0.55, 0.0, vNorm);
            const gloss = Math.exp(-Math.pow((vNorm - 0.19) / 0.13, 2)) * (mode === 'active' ? 0.52 : mode === 'hover' ? 0.48 : 0.40);
            const mistWave = tileFbm(uNorm * 0.8, vNorm * 0.8, 3, 2, 3, mode === 'active' ? 501 : 509) * 0.08;
            const rimEdge = Math.exp(-Math.pow((sd + 1.5) / 1.4, 2));

            let br, bg, bb, ba;
            if (mode === 'idle') {
              br = lerp(242, 212, vNorm) + mistWave * 28;
              bg = lerp(249, 232, vNorm) + mistWave * 26;
              bb = lerp(255, 250, vNorm) + mistWave * 16;
              ba = lerp(0.84, 0.72, inner);
              br = lerp(br, 174, rimEdge * 0.45);
              bg = lerp(bg, 214, rimEdge * 0.35);
              bb = lerp(bb, 248, rimEdge * 0.25);
            } else if (mode === 'hover') {
              br = lerp(250, 198, vNorm) + mistWave * 24;
              bg = lerp(253, 229, vNorm) + mistWave * 24;
              bb = 255;
              ba = lerp(0.92, 0.80, inner);
              br = lerp(br, 98, rimEdge * 0.35);
              bg = lerp(bg, 188, rimEdge * 0.25);
              bb = lerp(bb, 255, rimEdge * 0.2);
            } else {
              // Active luminous cerulean-aqua mist glass
              br = lerp(164, 72, vNorm) + mistWave * 22;
              bg = lerp(230, 172, vNorm) + mistWave * 20;
              bb = lerp(255, 242, vNorm);
              ba = lerp(0.95, 0.88, inner);
              br = lerp(br, 255, rimEdge * 0.52 * (1 - vNorm * 0.6));
              bg = lerp(bg, 255, rimEdge * 0.52 * (1 - vNorm * 0.6));
              bb = lerp(bb, 255, rimEdge * 0.45);
            }

            // Crisp top pearl reflection arc
            br = lerp(br, 255, gloss + sheen * 0.16);
            bg = lerp(bg, 255, gloss + sheen * 0.14);
            bb = lerp(bb, 255, gloss + sheen * 0.10);

            // Subtle lower rim sky bounce
            const bottomBounce = Math.exp(-Math.pow((vNorm - 0.90) / 0.10, 2)) * (mode === 'active' ? 0.35 : 0.22);
            br = lerp(br, 214, bottomBounce);
            bg = lerp(bg, 244, bottomBounce);
            bb = lerp(bb, 255, bottomBounce);

            r = r * (1 - bodyA) + clamp(br, 0, 255) * bodyA;
            g = g * (1 - bodyA) + clamp(bg, 0, 255) * bodyA;
            b = b * (1 - bodyA) + clamp(bb, 0, 255) * bodyA;
            a = a * (1 - bodyA) + ba * bodyA;
          }

          pr += r * a;
          pg += g * a;
          pb += b * a;
          pa += a;
        }
      }
      const inv = 1 / 4;
      const a = clamp(pa * inv, 0, 1);
      const idx = (y * W + x) * 4;
      if (a > 0.002) {
        buf[idx] = clamp255((pr * inv) / a);
        buf[idx + 1] = clamp255((pg * inv) / a);
        buf[idx + 2] = clamp255((pb * inv) / a);
        buf[idx + 3] = clamp255(a * 255);
      }
    }
  }
  saveAsset(name, W, H, buf, 4);
}

// ---------------------------------------------------------------------------
// 9-11. knob-dream-1..3.png (256x256 RGBA satin frosted glass rotary dials)
// ---------------------------------------------------------------------------
function genKnob(name, variant) {
  const S = 256;
  const buf = new Uint8Array(S * S * 4);
  const samples = [0.25, 0.75];

  const palettes = [
    // 1: Frosted pearl-white with cerulean halo
    { top: [248, 252, 255], bot: [204, 224, 246], ring: [84, 174, 244], collar: [176, 206, 236], seed: 601 },
    // 2: Satin cerulean sky-glass
    { top: [226, 244, 255], bot: [148, 202, 244], ring: [46, 148, 238], collar: [152, 198, 238], seed: 617 },
    // 3: Glacier-aqua mist glass
    { top: [226, 251, 255], bot: [148, 218, 236], ring: [48, 186, 214], collar: [150, 212, 228], seed: 631 },
  ];
  const pal = palettes[variant - 1];

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let pr = 0, pg = 0, pb = 0, pa = 0;
      for (const oy of samples) {
        for (const ox of samples) {
          const px = ((x + ox) / S) * 2 - 1;
          const py = ((y + oy) / S) * 2 - 1;
          const d = Math.hypot(px, py);
          const ang = Math.atan2(py, px);

          // Soft ambient cloud-drop shadow
          const sdShadow = Math.hypot(px, py - 0.045);
          const drop = sdShadow < 0.98 ? Math.exp(-Math.pow(Math.max(0, sdShadow - 0.68) / 0.16, 2)) * 0.28 : 0;

          const bodyA = 1 - smoothstep(0.84, 0.865, d);
          let r = 82 * drop;
          let g = 128 * drop;
          let b = 182 * drop;
          let a = drop;

          if (bodyA > 0) {
            let kr = 0, kg = 0, kb = 0;
            // Subtle radial satin brushing
            const brush = (tileNoise((ang + Math.PI) / (Math.PI * 2), d * 0.5, 48, 6, pal.seed) - 0.5) * 8;

            if (d > 0.72) {
              // Outer frosted glass skirt & scalloped grip
              const grip = Math.sin(ang * 24) * 0.5 + 0.5;
              const bevel = smoothstep(0.86, 0.72, d);
              const lit = 0.55 - py * 0.45 - px * 0.18;
              kr = lerp(pal.collar[0], 246, lit * 0.55 + bevel * 0.25) + grip * 7;
              kg = lerp(pal.collar[1], 251, lit * 0.55 + bevel * 0.25) + grip * 7;
              kb = lerp(pal.collar[2], 255, lit * 0.55 + bevel * 0.25) + grip * 5;
            } else if (d > 0.64) {
              // Luminous sky-mist recessed halo ring
              const groove = Math.exp(-Math.pow((d - 0.68) / 0.025, 2));
              kr = lerp(pal.collar[0] * 0.86, pal.ring[0], groove * 0.85);
              kg = lerp(pal.collar[1] * 0.90, pal.ring[1], groove * 0.85);
              kb = lerp(pal.collar[2] * 0.94, pal.ring[2], groove * 0.85);
            } else {
              // Satin ceramic-glass dome cap
              const rNorm = d / 0.64;
              const nz = Math.sqrt(Math.max(0.08, 1 - rNorm * rNorm * 0.42));
              const nx = px * 0.55;
              const ny = py * 0.55;
              const ndl = clamp(nx * -0.35 + ny * -0.60 + nz * 0.72, 0, 1);
              const spec = Math.pow(clamp(nx * -0.30 + ny * -0.52 + nz * 0.80, 0, 1), 16);
              const vGrad = smoothstep(-0.65, 0.65, py);
              kr = lerp(pal.top[0], pal.bot[0], vGrad) + (ndl - 0.5) * 24 + spec * 44 + brush;
              kg = lerp(pal.top[1], pal.bot[1], vGrad) + (ndl - 0.5) * 22 + spec * 40 + brush;
              kb = lerp(pal.top[2], pal.bot[2], vGrad) + (ndl - 0.5) * 14 + spec * 32 + brush * 0.6;

              // Delicate pearlescent inner rim
              const innerRim = Math.exp(-Math.pow((d - 0.61) / 0.022, 2)) * 0.48;
              kr = lerp(kr, 255, innerRim);
              kg = lerp(kg, 255, innerRim);
              kb = lerp(kb, 255, innerRim);

              // Subtle recessed top concave sheen
              const sheen = Math.exp(-Math.hypot(px + 0.12, py + 0.22) * 3.8) * 0.34;
              kr = lerp(kr, 255, sheen);
              kg = lerp(kg, 255, sheen);
              kb = lerp(kb, 255, sheen);
            }

            r = r * (1 - bodyA) + clamp(kr, 0, 255) * bodyA;
            g = g * (1 - bodyA) + clamp(kg, 0, 255) * bodyA;
            b = b * (1 - bodyA) + clamp(kb, 0, 255) * bodyA;
            a = a * (1 - bodyA) + bodyA;
          }

          pr += r * a;
          pg += g * a;
          pb += b * a;
          pa += a;
        }
      }
      const inv = 1 / 4;
      const a = clamp(pa * inv, 0, 1);
      const idx = (y * S + x) * 4;
      if (a > 0.002) {
        buf[idx] = clamp255((pr * inv) / a);
        buf[idx + 1] = clamp255((pg * inv) / a);
        buf[idx + 2] = clamp255((pb * inv) / a);
        buf[idx + 3] = clamp255(a * 255);
      }
    }
  }
  saveAsset(name, S, S, buf, 4);
}

// ---------------------------------------------------------------------------
// 12-15. fader-v-idle/hot (128x80) & fader-h-idle/hot (96x76) frosted caps
// ---------------------------------------------------------------------------
function genFaderCap(name, vertical, hot) {
  const W = vertical ? 128 : 96;
  const H = vertical ? 80 : 76;
  const buf = new Uint8Array(W * H * 4);
  const bx = W * 0.5 - 6;
  const by = H * 0.5 - 6;
  const radius = vertical ? 24 : 22;
  const samples = [0.25, 0.75];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let pr = 0, pg = 0, pb = 0, pa = 0;
      for (const oy of samples) {
        for (const ox of samples) {
          const px = x + ox - W * 0.5;
          const py = y + oy - H * 0.5;
          const sd = sdRoundBox(px, py, bx, by, radius);
          const u = (px + bx) / (bx * 2);
          const v = (py + by) / (by * 2);

          // Luminous mist cloud halo around hot caps
          const outerG = sd > 0
            ? Math.exp(-sd / (hot ? 4.2 : 2.6)) * (hot ? 0.58 : 0.25) * (1 - smoothstep(0, hot ? 7 : 5, sd))
            : 0;
          const bodyA = 1 - smoothstep(-0.7, 0.8, sd);

          let r = (hot ? 120 : 120) * outerG;
          let g = (hot ? 210 : 162) * outerG;
          let b = (hot ? 255 : 210) * outerG;
          let a = outerG;

          if (bodyA > 0) {
            // Pillowed frosted glass gradient
            const curve = vertical ? Math.sin(clamp(v, 0, 1) * Math.PI) : Math.sin(clamp(u, 0, 1) * Math.PI);
            const lit = clamp((1 - v) * 0.7 + curve * 0.35, 0, 1);
            let cr = lerp(hot ? 168 : 204, 255, lit);
            let cg = lerp(hot ? 222 : 228, 255, lit);
            let cb = lerp(hot ? 255 : 250, 255, lit);

            // Top specular glass sheen
            const topGloss = Math.exp(-Math.pow((v - 0.22) / 0.14, 2)) * 0.48;
            cr = lerp(cr, 255, topGloss);
            cg = lerp(cg, 255, topGloss);
            cb = lerp(cb, 255, topGloss);

            // Delicate crisp center hairline groove
            const midDist = Math.abs(vertical ? py : px);
            const lineCore = Math.exp(-Math.pow(midDist / 2.2, 2));
            const lineGlow = Math.exp(-Math.pow(midDist / 7.5, 2));
            if (hot) {
              cr = lerp(cr, 56, lineGlow * 0.35);
              cg = lerp(cg, 178, lineGlow * 0.40);
              cb = lerp(cb, 255, lineGlow * 0.55);
              cr = lerp(cr, 255, lineCore * 0.90);
              cg = lerp(cg, 255, lineCore * 0.96);
              cb = lerp(cb, 255, lineCore);
            } else {
              cr = lerp(cr, 68, lineCore * 0.60);
              cg = lerp(cg, 142, lineCore * 0.48);
              cb = lerp(cb, 214, lineCore * 0.35);
            }

            // Frosted rim edge
            const rim = Math.exp(-Math.pow((sd + 1.5) / 1.4, 2));
            cr = lerp(cr, hot ? 70 : 148, rim * 0.48);
            cg = lerp(cg, hot ? 178 : 196, rim * 0.40);
            cb = lerp(cb, 245, rim * 0.30);

            r = r * (1 - bodyA) + clamp(cr, 0, 255) * bodyA;
            g = g * (1 - bodyA) + clamp(cg, 0, 255) * bodyA;
            b = b * (1 - bodyA) + clamp(cb, 0, 255) * bodyA;
            a = a * (1 - bodyA) + bodyA;
          }

          pr += r * a;
          pg += g * a;
          pb += b * a;
          pa += a;
        }
      }
      const inv = 1 / 4;
      const a = clamp(pa * inv, 0, 1);
      const idx = (y * W + x) * 4;
      if (a > 0.002) {
        buf[idx] = clamp255((pr * inv) / a);
        buf[idx + 1] = clamp255((pg * inv) / a);
        buf[idx + 2] = clamp255((pb * inv) / a);
        buf[idx + 3] = clamp255(a * 255);
      }
    }
  }
  saveAsset(name, W, H, buf, 4);
}

console.log('Generating Audio ToolZ Dream PBR PNG kit...');
genSkyBg();
genCloudsOverlay();
genGlassSheen();
genDreamEmblem();
genMistSpark();
genPill('pill-idle.png', 'idle');
genPill('pill-hover.png', 'hover');
genPill('pill-active.png', 'active');
genKnob('knob-dream-1.png', 1);
genKnob('knob-dream-2.png', 2);
genKnob('knob-dream-3.png', 3);
genFaderCap('fader-v-idle.png', true, false);
genFaderCap('fader-v-hot.png', true, true);
genFaderCap('fader-h-idle.png', false, false);
genFaderCap('fader-h-hot.png', false, true);
console.log('Done! 15 Dream assets generated in src/assets/themes/dream/');
