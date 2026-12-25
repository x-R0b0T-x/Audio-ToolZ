// Deterministic local PBR asset generator for Audio ToolZ Foundry (Hardcore Metallurgy kit).
// Produces 17 transparent RGBA PNG sprites and seamless non-repetitive metal textures
// using pure V8 Float32Array math, Cook-Torrance GGX microfacet shading, 2x2 supersampling,
// and lossless zlib PNG encoding. Zero external dependencies.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve(process.cwd(), 'src/assets/themes/foundry');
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
// Math & deterministic noise utilities
// ---------------------------------------------------------------------------
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const fract = (x) => x - Math.floor(x);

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
  const n00 = hash2(xi, yi, seed);
  const n10 = hash2(x1, yi, seed);
  const n01 = hash2(xi, y1, seed);
  const n11 = hash2(x1, y1, seed);
  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
}

function fbm(x, y, octaves, seed = 0, px = 0, py = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 31, px * freq, py * freq);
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

function linearToSrgb(v) {
  const x = clamp(v, 0, 1);
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function norm3(x, y, z) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

// ---------------------------------------------------------------------------
// Cook-Torrance GGX PBR shader tuned for dull weathered iron & furnace bounce
// ---------------------------------------------------------------------------
const KEY_DIR = norm3(-0.48, -0.66, 0.58);
const KEY_COL = [2.65, 2.48, 2.26]; // softer dull industrial light (not blinding chrome)
const RIM_DIR = norm3(0.68, -0.44, 0.58);
const RIM_COL = [0.85, 0.92, 1.04];
const HEAT_DIR = norm3(0.04, 0.88, 0.47);
const HEAT_COL = [1.85, 0.56, 0.08];

function sampleEnv(rx, ry, rz, rough, heatBoost = 1.0) {
  const softbox = Math.pow(clamp(rx * -0.46 + ry * -0.62 + rz * 0.63), lerp(10, 2.0, rough));
  const rimStrip = Math.pow(clamp(rx * 0.72 + ry * -0.35 + rz * 0.58), lerp(9, 1.8, rough));
  const sky = smoothstep(-0.3, 0.9, -ry * 0.65 + rz * 0.55);
  const furnaceBand = Math.pow(clamp(ry * 0.86 + 0.16), lerp(4.2, 1.35, rough)) * heatBoost;
  return [
    0.05 + sky * 0.12 + softbox * 0.82 + rimStrip * 0.28 + furnaceBand * 0.72,
    0.048 + sky * 0.115 + softbox * 0.78 + rimStrip * 0.30 + furnaceBand * 0.24,
    0.046 + sky * 0.11 + softbox * 0.72 + rimStrip * 0.34 + furnaceBand * 0.04,
  ];
}

function evalLightGGX(nx, ny, nz, lx, ly, lz, lightCol, baseR, baseG, baseB, metallic, rough) {
  const ndl = Math.max(0, nx * lx + ny * ly + nz * lz);
  if (ndl <= 0) return [0, 0, 0];
  const ndv = Math.max(0.001, nz);
  const hx0 = lx;
  const hy0 = ly;
  const hz0 = lz + 1;
  const hl = Math.hypot(hx0, hy0, hz0) || 1;
  const hx = hx0 / hl;
  const hy = hy0 / hl;
  const hz = hz0 / hl;
  const ndh = Math.max(0, nx * hx + ny * hy + nz * hz);
  const vdh = Math.max(0, hz);

  const a = Math.max(0.08, rough * rough);
  const a2 = a * a;
  const denom = ndh * ndh * (a2 - 1) + 1;
  const D = a2 / (Math.PI * denom * denom + 1e-6);
  const k = ((rough + 1) * (rough + 1)) / 8;
  const G = (ndv / (ndv * (1 - k) + k)) * (ndl / (ndl * (1 - k) + k));
  const f0R = lerp(0.04, baseR, metallic);
  const f0G = lerp(0.04, baseG, metallic);
  const f0B = lerp(0.04, baseB, metallic);
  const fTerm = Math.pow(1 - vdh, 5);
  const fR = f0R + (1 - f0R) * fTerm;
  const fG = f0G + (1 - f0G) * fTerm;
  const fB = f0B + (1 - f0B) * fTerm;
  const spec = (D * G) / (4 * ndv * ndl + 1e-4);
  const kd = (1 - metallic) * (1 - 0.5 * (fR + fG + fB) / 3);
  return [
    lightCol[0] * ndl * (kd * baseR / Math.PI + fR * spec),
    lightCol[1] * ndl * (kd * baseG / Math.PI + fG * spec),
    lightCol[2] * ndl * (kd * baseB / Math.PI + fB * spec),
  ];
}

function shadeMetal(nx, ny, nz, baseR, baseG, baseB, metallic, rough, ao = 1, heatBoost = 0.9) {
  const n = norm3(nx, ny, nz);
  nx = n[0];
  ny = n[1];
  nz = n[2];
  const ndv = Math.max(0, nz);
  const rx = -2 * ndv * nx;
  const ry = -2 * ndv * ny;
  const rz = 1 - 2 * ndv * nz;
  const env = sampleEnv(rx, ry, rz, rough, heatBoost);
  const kR = evalLightGGX(nx, ny, nz, KEY_DIR[0], KEY_DIR[1], KEY_DIR[2], KEY_COL, baseR, baseG, baseB, metallic, rough);
  const rR = evalLightGGX(nx, ny, nz, RIM_DIR[0], RIM_DIR[1], RIM_DIR[2], RIM_COL, baseR, baseG, baseB, metallic, rough);
  const hR = evalLightGGX(nx, ny, nz, HEAT_DIR[0], HEAT_DIR[1], HEAT_DIR[2], [HEAT_COL[0] * heatBoost, HEAT_COL[1] * heatBoost, HEAT_COL[2] * heatBoost], baseR, baseG, baseB, metallic, rough);

  const f0R = lerp(0.04, baseR, metallic);
  const f0G = lerp(0.04, baseG, metallic);
  const f0B = lerp(0.04, baseB, metallic);
  const fres = Math.pow(1 - ndv, 4) * lerp(0.65, 0.16, rough);
  const envWeight = ao * (0.58 + 0.34 * (1 - rough));

  const outR = kR[0] + rR[0] + hR[0] + env[0] * lerp(f0R, 1, fres) * envWeight + baseR * 0.06 * ao;
  const outG = kR[1] + rR[1] + hR[1] + env[1] * lerp(f0G, 1, fres) * envWeight + baseG * 0.06 * ao;
  const outB = kR[2] + rR[2] + hR[2] + env[2] * lerp(f0B, 1, fres) * envWeight + baseB * 0.06 * ao;

  const tm = (x) => (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  return [linearToSrgb(tm(outR)), linearToSrgb(tm(outG)), linearToSrgb(tm(outB))];
}

function segDist(px, py, x0, y0, x1, y1) {
  const vx = x1 - x0;
  const vy = y1 - y0;
  const wx = px - x0;
  const wy = py - y0;
  const l2 = vx * vx + vy * vy || 1;
  const t = clamp((wx * vx + wy * vy) / l2, 0, 1);
  return Math.hypot(wx - vx * t, wy - vy * t);
}

function generateScratches(count, seed, xMax = 2, yMax = 2, minLen = 0.14, maxLen = 0.58, wMin = 0.005, wMax = 0.014, horizBias = 0) {
  const rng = makeRng(seed);
  const list = [];
  for (let i = 0; i < count; i++) {
    const cx = rng() * xMax;
    const cy = rng() * yMax;
    let angle = rng() * Math.PI * 2;
    if (horizBias > 0) angle = (rng() - 0.5) * Math.PI * (1 - horizBias);
    const len = lerp(minLen, maxLen, Math.pow(rng(), 1.3));
    const dx = Math.cos(angle) * len * 0.5;
    const dy = Math.sin(angle) * len * 0.5;
    list.push({ x0: cx - dx, y0: cy - dy, x1: cx + dx, y1: cy + dy, w: lerp(wMin, wMax, rng()), depth: lerp(0.45, 1.0, rng()) });
  }
  return list;
}

function roundedRectSdf(x, y, hx, hy, r) {
  const dx = Math.abs(x) - (hx - r);
  const dy = Math.abs(y) - (hy - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function hexSdf(x, y, r) {
  const px = Math.abs(x);
  const py = Math.abs(y);
  return Math.max(px * 0.8660254 + py * 0.5, py) - r;
}

// ---------------------------------------------------------------------------
// 1. Battered Dull Vintage Mixing-Console Knobs (scalloped skirt + damaged concave well)
// ---------------------------------------------------------------------------
function generateKnob(variantIdx) {
  const S = 512; // 2x SSAA -> 256x256
  const seed = 910 + variantIdx * 193;
  const rng = makeRng(seed);
  const scallops = [10, 12, 11, 10][variantIdx];
  const rotOff = [0.22, 1.15, 2.45, 3.85][variantIdx];
  const rustAmount = [0.85, 1.25, 1.45, 1.0][variantIdx];
  const scratches = generateScratches(26 + variantIdx * 4, seed + 29, 2, 2, 0.16, 0.65, 0.006, 0.017);

  // Asymmetrical physical rim chips & dents broken directly into the knob casting
  const chips = [];
  for (let i = 0; i < 6 + (variantIdx % 3); i++) {
    const a = rng() * Math.PI * 2;
    const rad = lerp(0.56, 0.78, rng());
    chips.push({
      x: Math.cos(a) * rad,
      y: Math.sin(a) * rad,
      r: lerp(0.06, 0.13, rng()),
      depth: lerp(0.08, 0.22, rng()),
    });
  }

  const height = new Float32Array(S * S);
  const mask = new Float32Array(S * S);
  const baseR = new Float32Array(S * S);
  const baseG = new Float32Array(S * S);
  const baseB = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  const metal = new Float32Array(S * S);
  const aoMap = new Float32Array(S * S);

  const R_CROWN = 0.64;
  const R_WELL = 0.49;

  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const idx = y * S + x;
      const r = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);

      // Mixing-desk scalloped perimeter silhouette (deep rounded finger cutouts)
      const scallopWave = Math.cos((ang + rotOff) * scallops);
      const notch = Math.pow(clamp((scallopWave + 1) * 0.5), 1.65);
      const edgeNoise = (fbm(Math.cos(ang) * 7 + 4, Math.sin(ang) * 7 + 4, 3, seed + 11) - 0.5) * 0.025;
      const outerR = 0.855 - notch * 0.092 + edgeNoise;

      // Also break outer perimeter slightly at chip locations
      let chipIndent = 0;
      let chipExpose = 0;
      for (let i = 0; i < chips.length; i++) {
        const ch = chips[i];
        const d = Math.hypot(nx - ch.x, ny - ch.y);
        if (d < ch.r) {
          const k = Math.pow(1 - d / ch.r, 1.3);
          chipIndent = Math.max(chipIndent, k * ch.depth);
          chipExpose = Math.max(chipExpose, smoothstep(ch.r, ch.r * 0.45, d));
        }
      }

      const bodyMask = smoothstep(outerR + 0.012, outerR - 0.009, r + chipIndent * 0.14);
      mask[idx] = bodyMask;
      if (bodyMask <= 0) continue;

      const micro = fbm(nx * 14 + 12, ny * 14 + 12, 4, seed + 3);
      const pitNoise = fbm(nx * 32 + 7, ny * 32 + 7, 4, seed + 47);
      const flakeNoise = fbm(nx * 7 + 20, ny * 7 + 20, 4, seed + 83);
      const rustNoise = fbm(nx * 6 + 3, ny * 6 + 3, 4, seed + 131);

      let h = 0;
      let ao = 1;
      // Matte dull battered cast-bakelite / oxidized blackened steel palette (high roughness!)
      let cr = 0.068;
      let cg = 0.062;
      let cb = 0.056;
      let ro = 0.72 + micro * 0.14; // genuinely matte, weathered, dull!
      let mt = 0.34;

      if (r > R_CROWN) {
        // Scalloped fluted mixing-desk grip skirt
        const t = clamp((outerR - r) / Math.max(0.01, outerR - R_CROWN));
        h = 0.16 + smoothstep(0, 0.72, t) * 0.68;
        // Soot & oil grime trapped inside the deep scallops
        ao = lerp(0.32, 0.92, t) * lerp(1.0, 0.48, notch * (1 - t * 0.65));
        const lobeWear = (1 - notch) * smoothstep(0.45, 0.85, t) * smoothstep(0.4, 0.78, flakeNoise);
        cr = lerp(0.048, 0.23, lobeWear);
        cg = lerp(0.044, 0.215, lobeWear);
        cb = lerp(0.040, 0.20, lobeWear);
        ro = lerp(0.78, 0.56, lobeWear);
        mt = lerp(0.28, 0.80, lobeWear);
      } else if (r > R_WELL) {
        // Thick weathered crown collar with heavy flaking paint and broken notches
        const t = (r - R_WELL) / (R_CROWN - R_WELL);
        const arch = Math.sin(t * Math.PI);
        h = 0.84 + arch * 0.11 + (micro - 0.5) * 0.028;
        ao = 0.88 + arch * 0.12;
        const rimWear = smoothstep(0.34, 0.76, flakeNoise + arch * 0.22);
        cr = lerp(0.062, 0.26, rimWear);
        cg = lerp(0.057, 0.242, rimWear);
        cb = lerp(0.052, 0.224, rimWear);
        ro = lerp(0.74, 0.52, rimWear);
        mt = lerp(0.35, 0.86, rimWear);
      } else {
        // Deep rounded concave finger-well ("creux arrondi") scooped into top face!
        const u = r / R_WELL;
        const bowl = Math.sqrt(Math.max(0, 1 - Math.pow(clamp(1 - u), 2))); // smooth lip down into bowl
        const scoop = Math.pow(1 - u * u, 1.35) * 0.44;
        const innerRing = Math.exp(-Math.pow((u - 0.94) / 0.05, 2)) * 0.03;
        h = 0.84 - scoop + innerRing + (micro - 0.5) * 0.034 - (pitNoise > 0.62 ? (pitNoise - 0.62) * 0.16 : 0) + bowl * 0.0;
        // Authentic dark bowl occlusion shifted opposite studio key light
        const bowlShadow = clamp(0.56 + 0.44 * u + (nx * -0.18 + ny * -0.22) * (1 - u));
        ao = bowlShadow;
        // Aged scuffed dull face with worn thumb-rubbed center
        const thumbScuff = Math.exp(-(u * u) / 0.42) * smoothstep(0.35, 0.8, micro);
        cr = lerp(0.058, 0.145, thumbScuff);
        cg = lerp(0.053, 0.132, thumbScuff);
        cb = lerp(0.048, 0.118, thumbScuff);
        ro = lerp(0.78, 0.60, thumbScuff);
        mt = lerp(0.30, 0.62, thumbScuff);
      }

      // Apply asymmetrical broken chips & dents straight into geometry + expose dull bare metal
      if (chipIndent > 0.002) {
        h -= chipIndent * 0.85;
        ao *= 1 - chipIndent * 1.4;
        cr = lerp(cr, 0.30, chipExpose * 0.85);
        cg = lerp(cg, 0.28, chipExpose * 0.85);
        cb = lerp(cb, 0.26, chipExpose * 0.85);
        ro = lerp(ro, 0.52, chipExpose * 0.8);
        mt = lerp(mt, 0.88, chipExpose * 0.8);
      }

      // Heavy iron-oxide rust dust & burnt scale patina
      const rust = smoothstep(0.50, 0.82, rustNoise) * 0.52 * rustAmount;
      cr = lerp(cr, 0.22, clamp(rust));
      cg = lerp(cg, 0.082, clamp(rust));
      cb = lerp(cb, 0.024, clamp(rust));
      ro = lerp(ro, 0.88, clamp(rust));
      mt = lerp(mt, 0.12, clamp(rust));

      // Deep brutal gouges & random scratches across face & crown
      const px = nx + 1;
      const py = ny + 1;
      for (let i = 0; i < scratches.length; i++) {
        const sc = scratches[i];
        const d = segDist(px, py, sc.x0, sc.y0, sc.x1, sc.y1);
        if (d < sc.w * 2.0) {
          if (d < sc.w) {
            const s = (1 - d / sc.w) * sc.depth;
            h -= s * 0.045;
            cr = lerp(cr, 0.32, s * 0.72);
            cg = lerp(cg, 0.295, s * 0.72);
            cb = lerp(cb, 0.268, s * 0.72);
            ro = lerp(ro, 0.46, s * 0.7);
            mt = lerp(mt, 0.85, s * 0.7);
            ao = lerp(ao, 0.48, s * 0.55);
          } else {
            const burr = (1 - (d - sc.w) / sc.w) * sc.depth;
            h += burr * 0.015;
          }
        }
      }

      // Heavy corrosion pitting
      const pit = smoothstep(0.60, 0.82, pitNoise);
      h -= pit * 0.028;
      ao *= 1 - pit * 0.30;

      height[idx] = h;
      aoMap[idx] = clamp(ao, 0.16, 1.0);
      baseR[idx] = cr;
      baseG[idx] = cg;
      baseB[idx] = cb;
      rough[idx] = clamp(ro, 0.44, 0.94); // STRICTLY dull matte vintage hardware
      metal[idx] = clamp(mt, 0.05, 0.92);
    }
  }

  const floatBuf = new Float32Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const idx = y * S + x;
      const m = mask[idx];
      const o = idx * 4;
      if (m > 0.001) {
        const dx = (height[y * S + Math.min(S - 1, x + 1)] - height[y * S + Math.max(0, x - 1)]) * 17.5;
        const dy = (height[Math.min(S - 1, y + 1) * S + x] - height[Math.max(0, y - 1) * S + x]) * 17.5;
        const [sr, sg, sb] = shadeMetal(-dx, -dy, 1.0, baseR[idx], baseG[idx], baseB[idx], metal[idx], rough[idx], aoMap[idx], 1.15);
        floatBuf[o] = sr;
        floatBuf[o + 1] = sg;
        floatBuf[o + 2] = sb;
        floatBuf[o + 3] = m;
      } else {
        const sd = Math.hypot(nx - 0.035, ny - 0.055);
        floatBuf[o] = 0;
        floatBuf[o + 1] = 0;
        floatBuf[o + 2] = 0;
        floatBuf[o + 3] = (1 - smoothstep(0.74, 0.98, sd)) * 0.68;
      }
    }
  }

  const ds = downsample2x(S, S, floatBuf);
  const bytes = writePng(path.join(OUT_DIR, `knob-${variantIdx + 1}.png`), ds.width, ds.height, ds.data);
  return { name: `knob-${variantIdx + 1}.png`, w: ds.width, h: ds.height, bytes };
}

// ---------------------------------------------------------------------------
// 2. Heavy Forged Industrial Latching Switch 9-Slice Sprites (idle, hover, pressed)
// ---------------------------------------------------------------------------
function generateFactorySwitch(state) {
  const S_W = 512; // 2x SSAA -> 256x84 (9-slice safe: 24px corners/borders!)
  const S_H = 168;
  const seed = 1607;
  const isHover = state === 'hover';
  const isPressed = state === 'pressed';
  const scratches = generateScratches(34, seed + 13, 2, 2, 0.14, 0.65, 0.004, 0.011, 0.55);

  const height = new Float32Array(S_W * S_H);
  const mask = new Float32Array(S_W * S_H);
  const baseR = new Float32Array(S_W * S_H);
  const baseG = new Float32Array(S_W * S_H);
  const baseB = new Float32Array(S_W * S_H);
  const rough = new Float32Array(S_W * S_H);
  const metal = new Float32Array(S_W * S_H);
  const aoMap = new Float32Array(S_W * S_H);
  const emitR = new Float32Array(S_W * S_H);
  const emitG = new Float32Array(S_W * S_H);
  const emitB = new Float32Array(S_W * S_H);

  for (let y = 0; y < S_H; y++) {
    const ny = (y / (S_H - 1)) * 2 - 1;
    const ay = ny * (S_H / S_W); // aspect-corrected coords
    for (let x = 0; x < S_W; x++) {
      const nx = (x / (S_W - 1)) * 2 - 1;
      const idx = y * S_W + x;

      const hxOuter = 0.985;
      const hyOuter = 0.955 * (S_H / S_W);
      const outerSdf = roundedRectSdf(nx, ay, hxOuter, hyOuter, 0.032);
      const m = smoothstep(0.01, -0.008, outerSdf);
      mask[idx] = m;
      if (m <= 0) continue;

      // Recessed outer iron collar, deep ember gap slit, inner forged stamped switch plate
      const gapSdf = roundedRectSdf(nx, ay, 0.915, 0.78 * (S_H / S_W), 0.020);
      const capSdf = roundedRectSdf(nx, ay + (isPressed ? 0.014 : 0), 0.892, 0.72 * (S_H / S_W), 0.018);

      const grit = fbm(nx * 18 + 6, ny * 6 + 6, 4, seed);
      const brush = fbm(nx * 3 + 2, ny * 26 + 2, 3, seed + 41);
      const wearNoise = fbm(nx * 9 + 14, ny * 4 + 14, 4, seed + 89);
      const rustNoise = fbm(nx * 7 + 1, ny * 3 + 1, 3, seed + 149);

      let h = 0.25;
      let ao = 0.9;
      let cr = 0.075;
      let cg = 0.070;
      let cb = 0.065;
      let ro = 0.64;
      let mt = 0.58;

      if (gapSdf > 0) {
        // Heavy recessed forged iron mounting bezel/collar
        const bezelT = smoothstep(0, 0.055, -outerSdf);
        h = 0.20 + bezelT * 0.26 - (grit - 0.5) * 0.03;
        ao = lerp(0.45, 0.82, bezelT);
        cr = lerp(0.048, 0.115, grit);
        cg = lerp(0.045, 0.106, grit);
        cb = lerp(0.042, 0.098, grit);
        ro = 0.68 + grit * 0.16;
        mt = 0.62;
        const rust = smoothstep(0.60, 0.88, rustNoise) * 0.35;
        cr = lerp(cr, 0.21, rust);
        cg = lerp(cg, 0.078, rust);
        cb = lerp(cb, 0.024, rust);
      } else if (capSdf > 0) {
        // Dark seam gap between collar and mechanical push cap (molten glow when hover/pressed!)
        h = 0.04;
        ao = 0.22;
        cr = 0.02;
        cg = 0.018;
        cb = 0.016;
        if (isPressed) {
          emitR[idx] = 1.0;
          emitG[idx] = 0.44;
          emitB[idx] = 0.04;
        } else if (isHover) {
          emitR[idx] = 0.86;
          emitG[idx] = 0.28;
          emitB[idx] = 0.02;
        }
      } else {
        // Thick stamped forged blackened-steel switch cap
        const capBevel = smoothstep(0, 0.048, -capSdf);
        const capBaseH = isPressed ? 0.34 : 0.72;
        h = 0.14 + capBaseH * lerp(0.32, 1.0, capBevel) + (brush - 0.5) * 0.024 - (grit - 0.5) * 0.022;
        ao = isPressed ? lerp(0.44, 0.86, smoothstep(-1, 0.4, ny)) : lerp(0.68, 1.0, capBevel);

        cr = lerp(0.068, 0.128, brush) * (isPressed ? 0.82 : 1.0);
        cg = lerp(0.063, 0.118, brush) * (isPressed ? 0.78 : 1.0);
        cb = lerp(0.058, 0.108, brush) * (isPressed ? 0.72 : 1.0);
        ro = 0.58 + grit * 0.18;
        mt = 0.68;

        // Heavy worn bare-metal chipped chamfer along edges of the forged cap
        const edgeWear = (1 - capBevel) * smoothstep(0.28, 0.72, wearNoise + 0.2);
        cr = lerp(cr, 0.34, edgeWear * 0.9);
        cg = lerp(cg, 0.315, edgeWear * 0.9);
        cb = lerp(cb, 0.285, edgeWear * 0.9);
        ro = lerp(ro, 0.38, edgeWear * 0.8);
        mt = lerp(mt, 0.92, edgeWear * 0.8);

        // Burnt heat-oxide staining
        const rust = smoothstep(0.56, 0.88, rustNoise) * 0.32;
        cr = lerp(cr, 0.22, rust);
        cg = lerp(cg, 0.082, rust);
        cb = lerp(cb, 0.026, rust);
        ro = lerp(ro, 0.82, rust);

        // Scratches across the battered steel face
        for (let i = 0; i < scratches.length; i++) {
          const sc = scratches[i];
          const d = segDist(nx + 1, ny + 1, sc.x0, sc.y0, sc.x1, sc.y1);
          if (d < sc.w) {
            const s = (1 - d / sc.w) * sc.depth;
            h -= s * 0.032;
            cr = lerp(cr, 0.32, s * 0.7);
            cg = lerp(cg, 0.295, s * 0.7);
            cb = lerp(cb, 0.27, s * 0.7);
            ro = lerp(ro, 0.36, s * 0.6);
          }
        }

        // Subtle molten spill creeping up from the seam when hovered/pressed
        const seamGlow = Math.exp(-Math.pow(-capSdf / 0.042, 1.5));
        if (isPressed) {
          emitR[idx] = seamGlow * 0.78 + 0.16 * smoothstep(0.1, 1.0, ny);
          emitG[idx] = seamGlow * 0.28 + 0.05 * smoothstep(0.1, 1.0, ny);
          emitB[idx] = seamGlow * 0.03;
        } else if (isHover) {
          emitR[idx] = seamGlow * 0.48;
          emitG[idx] = seamGlow * 0.16;
          emitB[idx] = seamGlow * 0.015;
        }
      }

      height[idx] = h;
      aoMap[idx] = clamp(ao, 0.16, 1.0);
      baseR[idx] = cr;
      baseG[idx] = cg;
      baseB[idx] = cb;
      rough[idx] = clamp(ro, 0.32, 0.92);
      metal[idx] = clamp(mt, 0.1, 0.95);
    }
  }

  const floatBuf = new Float32Array(S_W * S_H * 4);
  for (let y = 0; y < S_H; y++) {
    for (let x = 0; x < S_W; x++) {
      const idx = y * S_W + x;
      const o = idx * 4;
      const m = mask[idx];
      if (m > 0.001) {
        const dx = (height[y * S_W + Math.min(S_W - 1, x + 1)] - height[y * S_W + Math.max(0, x - 1)]) * 13.5;
        const dy = (height[Math.min(S_H - 1, y + 1) * S_W + x] - height[Math.max(0, y - 1) * S_W + x]) * 13.5;
        const [sr, sg, sb] = shadeMetal(-dx, -dy, 1.0, baseR[idx], baseG[idx], baseB[idx], metal[idx], rough[idx], aoMap[idx], isPressed ? 2.1 : isHover ? 1.55 : 0.9);
        floatBuf[o] = clamp(sr + emitR[idx] * 0.92);
        floatBuf[o + 1] = clamp(sg + emitG[idx] * 0.85);
        floatBuf[o + 2] = clamp(sb + emitB[idx] * 0.78);
        floatBuf[o + 3] = m;
      } else {
        floatBuf[o] = 0;
        floatBuf[o + 1] = 0;
        floatBuf[o + 2] = 0;
        floatBuf[o + 3] = 0;
      }
    }
  }

  const ds = downsample2x(S_W, S_H, floatBuf);
  const name = `switch-${state}.png`;
  const bytes = writePng(path.join(OUT_DIR, name), ds.width, ds.height, ds.data);
  return { name, w: ds.width, h: ds.height, bytes };
}

// ---------------------------------------------------------------------------
// 3. Sculpted 3D Concave Metal Fader Caps (slightly duller/more battered)
// ---------------------------------------------------------------------------
function generateFaderCap(orientation, hot) {
  const isVert = orientation === 'v';
  const S_W = isVert ? 256 : 192;
  const S_H = isVert ? 160 : 152;
  const seed = isVert ? 1201 : 1409;
  const scratches = generateScratches(20, seed + 7, 2, 2, 0.16, 0.60, 0.006, 0.014, isVert ? 0.65 : 0.0);

  const height = new Float32Array(S_W * S_H);
  const mask = new Float32Array(S_W * S_H);
  const baseR = new Float32Array(S_W * S_H);
  const baseG = new Float32Array(S_W * S_H);
  const baseB = new Float32Array(S_W * S_H);
  const rough = new Float32Array(S_W * S_H);
  const metal = new Float32Array(S_W * S_H);
  const aoMap = new Float32Array(S_W * S_H);
  const emitR = new Float32Array(S_W * S_H);
  const emitG = new Float32Array(S_W * S_H);
  const emitB = new Float32Array(S_W * S_H);

  const hx = 0.88;
  const hy = 0.81;
  const crnr = 0.08;

  for (let y = 0; y < S_H; y++) {
    const ny = (y / (S_H - 1)) * 2 - 1;
    for (let x = 0; x < S_W; x++) {
      const nx = (x / (S_W - 1)) * 2 - 1;
      const idx = y * S_W + x;
      const sdf = roundedRectSdf(nx, ny, hx, hy, crnr);
      const m = smoothstep(0.018, -0.016, sdf);
      mask[idx] = m;
      if (m <= 0) continue;

      const u = isVert ? ny / hy : nx / hx;
      const v = isVert ? nx / hx : ny / hy;
      const grit = fbm(nx * 24 + 10, ny * 24 + 10, 4, seed);
      const brush = fbm((isVert ? nx * 42 : nx * 6) + 2, (isVert ? ny * 6 : ny * 42) + 2, 3, seed + 41);
      const chipNoise = fbm(nx * 9 + 14, ny * 9 + 14, 3, seed + 83);
      const edgeBevel = smoothstep(0.0, 0.14, -sdf);
      const au = Math.abs(u);
      const av = Math.abs(v);
      const scoopDepth = Math.pow(clamp(1 - au / 0.86), 1.4) * 0.52;
      const lipHeight = smoothstep(0.66, 0.90, au) * (1 - smoothstep(0.92, 1.0, au)) * 0.28;
      const serration = au > 0.66 && au < 0.91 && av < 0.88 ? Math.sin(au * 90) * 0.03 : 0;

      let h = (0.68 - scoopDepth + lipHeight + serration) * lerp(0.32, 1.0, edgeBevel) + (brush - 0.5) * 0.018 - grit * 0.015;
      let ao = lerp(0.48, 1.0, edgeBevel) * lerp(1.0, 0.54, Math.pow(clamp(1 - au), 1.8) * 0.82);

      let r0 = lerp(0.048, 0.105, brush);
      let g0 = lerp(0.045, 0.098, brush);
      let b0 = lerp(0.042, 0.091, brush);
      let ro = 0.56 + grit * 0.18;
      let mt = 0.72;

      const edgeWear = (Math.exp(-Math.pow((au - 0.81) / 0.09, 2)) + (1 - edgeBevel) * 0.92) * smoothstep(0.28, 0.72, chipNoise);
      r0 = lerp(r0, 0.42, clamp(edgeWear * 0.9));
      g0 = lerp(g0, 0.39, clamp(edgeWear * 0.9));
      b0 = lerp(b0, 0.36, clamp(edgeWear * 0.9));
      ro = lerp(ro, 0.38, clamp(edgeWear * 0.8));
      mt = lerp(mt, 0.92, clamp(edgeWear * 0.8));

      const burn = smoothstep(0.54, 0.88, fbm(nx * 6 + 3, ny * 6 + 3, 3, seed + 157)) * 0.42;
      r0 = lerp(r0, 0.24, burn);
      g0 = lerp(g0, 0.088, burn);
      b0 = lerp(b0, 0.025, burn);
      ro = lerp(ro, 0.82, burn);

      for (let i = 0; i < scratches.length; i++) {
        const sc = scratches[i];
        const d = segDist(nx + 1, ny + 1, sc.x0, sc.y0, sc.x1, sc.y1);
        if (d < sc.w) {
          const s = (1 - d / sc.w) * sc.depth;
          h -= s * 0.026;
          r0 = lerp(r0, 0.36, s * 0.75);
          g0 = lerp(g0, 0.335, s * 0.75);
          b0 = lerp(b0, 0.305, s * 0.75);
          ro = lerp(ro, 0.36, s * 0.7);
        }
      }

      const grooveHalf = isVert ? 0.068 : 0.075;
      if (au < grooveHalf && av < 0.88) {
        const gt = 1 - au / grooveHalf;
        h -= gt * 0.09;
        if (hot) {
          emitR[idx] = 1.0;
          emitG[idx] = lerp(0.42, 0.94, gt * gt);
          emitB[idx] = lerp(0.02, 0.78, Math.pow(gt, 3));
        } else {
          const paint = smoothstep(0.28, 0.75, gt);
          r0 = lerp(0.04, 0.56, paint);
          g0 = lerp(0.036, 0.50, paint);
          b0 = lerp(0.032, 0.41, paint);
          ro = lerp(0.75, 0.65, paint);
          mt = lerp(0.2, 0.04, paint);
        }
      }

      if (hot) {
        const spill = Math.exp(-Math.pow(au / 0.44, 2)) * (0.48 + 0.52 * (1 - av * 0.4));
        emitR[idx] = Math.max(emitR[idx], spill * 0.98);
        emitG[idx] = Math.max(emitG[idx], spill * 0.34);
        emitB[idx] = Math.max(emitB[idx], spill * 0.03);
      }

      height[idx] = h;
      aoMap[idx] = clamp(ao, 0.18, 1);
      baseR[idx] = r0;
      baseG[idx] = g0;
      baseB[idx] = b0;
      rough[idx] = clamp(ro, 0.34, 0.92);
      metal[idx] = clamp(mt, 0.08, 0.95);
    }
  }

  const floatBuf = new Float32Array(S_W * S_H * 4);
  for (let y = 0; y < S_H; y++) {
    const ny = (y / (S_H - 1)) * 2 - 1;
    for (let x = 0; x < S_W; x++) {
      const nx = (x / (S_W - 1)) * 2 - 1;
      const idx = y * S_W + x;
      const o = idx * 4;
      const m = mask[idx];
      if (m > 0.001) {
        const dx = (height[y * S_W + Math.min(S_W - 1, x + 1)] - height[y * S_W + Math.max(0, x - 1)]) * 14.0;
        const dy = (height[Math.min(S_H - 1, y + 1) * S_W + x] - height[Math.max(0, y - 1) * S_W + x]) * 14.0;
        const [sr, sg, sb] = shadeMetal(-dx, -dy, 1.0, baseR[idx], baseG[idx], baseB[idx], metal[idx], rough[idx], aoMap[idx], hot ? 2.4 : 0.95);
        floatBuf[o] = clamp(sr + emitR[idx] * 0.92);
        floatBuf[o + 1] = clamp(sg + emitG[idx] * 0.86);
        floatBuf[o + 2] = clamp(sb + emitB[idx] * 0.80);
        floatBuf[o + 3] = m;
      } else {
        const sd = roundedRectSdf(nx - 0.025, ny - 0.06, hx, hy, crnr);
        const shadowA = (1 - smoothstep(0.0, 0.16, sd)) * 0.68;
        if (hot) {
          const glowA = (1 - smoothstep(0.0, 0.19, roundedRectSdf(nx, ny, hx, hy, crnr))) * 0.54;
          floatBuf[o] = 1.0;
          floatBuf[o + 1] = 0.42;
          floatBuf[o + 2] = 0.03;
          floatBuf[o + 3] = Math.max(shadowA, glowA);
        } else {
          floatBuf[o] = 0;
          floatBuf[o + 1] = 0;
          floatBuf[o + 2] = 0;
          floatBuf[o + 3] = shadowA;
        }
      }
    }
  }

  const ds = downsample2x(S_W, S_H, floatBuf);
  const name = `fader-${orientation}-${hot ? 'hot' : 'idle'}.png`;
  const bytes = writePng(path.join(OUT_DIR, name), ds.width, ds.height, ds.data);
  return { name, w: ds.width, h: ds.height, bytes };
}

// ---------------------------------------------------------------------------
// 4. Chunky Heavy Industrial Fasteners (96x96 RGBA, 2x SSAA from 192x192)
// ---------------------------------------------------------------------------
function generateBoltHex() {
  const S = 192;
  const height = new Float32Array(S * S);
  const mask = new Float32Array(S * S);
  const aoMap = new Float32Array(S * S);
  const rustMap = new Float32Array(S * S);
  const wearMap = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const idx = y * S + x;
      const r = Math.hypot(nx, ny);
      const m = smoothstep(0.92, 0.86, r);
      mask[idx] = m;
      if (m <= 0) continue;

      const grit = fbm(nx * 14 + 6, ny * 14 + 6, 4, 2101);
      const a = 0.26;
      const rx = nx * Math.cos(a) - ny * Math.sin(a);
      const ry = nx * Math.sin(a) + ny * Math.cos(a);
      const outerHex = hexSdf(rx, ry, 0.68);
      const socketHex = hexSdf(rx, ry, 0.32);

      let h = 0.14;
      let ao = 0.56;
      let wear = 0;
      if (outerHex < 0.03) {
        const edge = smoothstep(0.03, -0.065, outerHex);
        h = 0.28 + edge * 0.72 - (grit - 0.5) * 0.028;
        ao = lerp(0.45, 1.0, edge);
        wear = Math.exp(-Math.pow((outerHex + 0.03) / 0.065, 2)) * 1.0;
        if (socketHex < 0.02) {
          const inner = smoothstep(0.02, -0.028, socketHex);
          h = lerp(h, 0.08, inner);
          ao = lerp(ao, 0.08, inner);
          wear *= 1 - inner;
        }
      } else {
        h = 0.16 + smoothstep(0.90, 0.72, r) * 0.11 - (grit - 0.5) * 0.02;
        ao = lerp(0.44, 0.78, smoothstep(0.90, 0.66, r));
      }

      height[idx] = h;
      aoMap[idx] = clamp(ao, 0.08, 1);
      rustMap[idx] = smoothstep(0.56, 0.86, grit) * 0.38;
      wearMap[idx] = wear;
    }
  }

  const floatBuf = new Float32Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const idx = y * S + x;
      const o = idx * 4;
      if (mask[idx] > 0.001) {
        const dx = (height[y * S + Math.min(S - 1, x + 1)] - height[y * S + Math.max(0, x - 1)]) * 13;
        const dy = (height[Math.min(S - 1, y + 1) * S + x] - height[Math.max(0, y - 1) * S + x]) * 13;
        const w = wearMap[idx];
        const ru = rustMap[idx];
        const cr = lerp(lerp(0.16, 0.44, w), 0.24, ru);
        const cg = lerp(lerp(0.15, 0.415, w), 0.095, ru);
        const cb = lerp(lerp(0.14, 0.385, w), 0.032, ru);
        const [sr, sg, sb] = shadeMetal(-dx, -dy, 1, cr, cg, cb, lerp(0.84, 0.22, ru), lerp(0.50, 0.34, w), aoMap[idx], 0.95);
        floatBuf[o] = sr;
        floatBuf[o + 1] = sg;
        floatBuf[o + 2] = sb;
        floatBuf[o + 3] = mask[idx];
      } else {
        const sd = Math.hypot(nx - 0.055, ny - 0.085);
        floatBuf[o] = 0;
        floatBuf[o + 1] = 0;
        floatBuf[o + 2] = 0;
        floatBuf[o + 3] = (1 - smoothstep(0.76, 0.99, sd)) * 0.72;
      }
    }
  }
  const ds = downsample2x(S, S, floatBuf);
  const bytes = writePng(path.join(OUT_DIR, 'bolt-hex.png'), ds.width, ds.height, ds.data);
  return { name: 'bolt-hex.png', w: ds.width, h: ds.height, bytes };
}

function generateScrewSlotted() {
  const S = 192;
  const height = new Float32Array(S * S);
  const mask = new Float32Array(S * S);
  const aoMap = new Float32Array(S * S);
  const rustMap = new Float32Array(S * S);
  const wearMap = new Float32Array(S * S);
  const ca = Math.cos((37 * Math.PI) / 180);
  const sa = Math.sin((37 * Math.PI) / 180);

  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const idx = y * S + x;
      const r = Math.hypot(nx, ny);
      const m = smoothstep(0.88, 0.82, r);
      mask[idx] = m;
      if (m <= 0) continue;

      const grit = fbm(nx * 16 + 3, ny * 16 + 3, 4, 2407);
      const dome = Math.sqrt(Math.max(0, 1 - Math.pow(r / 0.88, 2))) * 0.85;
      const sx = nx * ca + ny * sa;
      const sy = -nx * sa + ny * ca;
      const inSlot = smoothstep(0.16, 0.095, Math.abs(sy)) * smoothstep(0.84, 0.74, Math.abs(sx));
      const slotRim = Math.exp(-Math.pow((Math.abs(sy) - 0.16) / 0.036, 2)) * (1 - inSlot);

      height[idx] = lerp(dome, 0.10, inSlot) - (grit - 0.5) * 0.024;
      aoMap[idx] = clamp(lerp(lerp(0.56, 1.0, smoothstep(0.88, 0.52, r)), 0.12, inSlot), 0.12, 1);
      rustMap[idx] = smoothstep(0.58, 0.86, grit) * 0.34;
      wearMap[idx] = clamp(slotRim * 0.95 + (grit > 0.68 ? 0.25 : 0), 0, 1);
    }
  }

  const floatBuf = new Float32Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ny = (y / (S - 1)) * 2 - 1;
    for (let x = 0; x < S; x++) {
      const nx = (x / (S - 1)) * 2 - 1;
      const idx = y * S + x;
      const o = idx * 4;
      if (mask[idx] > 0.001) {
        const dx = (height[y * S + Math.min(S - 1, x + 1)] - height[y * S + Math.max(0, x - 1)]) * 11.5;
        const dy = (height[Math.min(S - 1, y + 1) * S + x] - height[Math.max(0, y - 1) * S + x]) * 11.5;
        const w = wearMap[idx];
        const ru = rustMap[idx];
        const cr = lerp(lerp(0.17, 0.45, w), 0.23, ru);
        const cg = lerp(lerp(0.16, 0.42, w), 0.09, ru);
        const cb = lerp(lerp(0.15, 0.385, w), 0.03, ru);
        const [sr, sg, sb] = shadeMetal(-dx, -dy, 1, cr, cg, cb, lerp(0.86, 0.24, ru), lerp(0.48, 0.30, w), aoMap[idx], 0.95);
        floatBuf[o] = sr;
        floatBuf[o + 1] = sg;
        floatBuf[o + 2] = sb;
        floatBuf[o + 3] = mask[idx];
      } else {
        const sd = Math.hypot(nx - 0.055, ny - 0.075);
        floatBuf[o] = 0;
        floatBuf[o + 1] = 0;
        floatBuf[o + 2] = 0;
        floatBuf[o + 3] = (1 - smoothstep(0.72, 0.98, sd)) * 0.72;
      }
    }
  }
  const ds = downsample2x(S, S, floatBuf);
  const bytes = writePng(path.join(OUT_DIR, 'screw-slotted.png'), ds.width, ds.height, ds.data);
  return { name: 'screw-slotted.png', w: ds.width, h: ds.height, bytes };
}

// ---------------------------------------------------------------------------
// 5. Large Non-Repetitive Heavy Rolled Metal Plates (768x768) & Wear Overlay (640x640 RGBA)
// ---------------------------------------------------------------------------
function addTileScratch(height, wear, W, H, x0, y0, angle, len, width, depth) {
  const steps = Math.max(8, Math.ceil(len * W));
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const rad = Math.max(1, Math.ceil(width * W * 2));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 * W + ca * t * len * W;
    const cy = y0 * H + sa * t * len * W;
    const fade = Math.sin(t * Math.PI);
    for (let dy = -rad; dy <= rad; dy++) {
      const py = ((Math.round(cy + dy) % H) + H) % H;
      for (let dx = -rad; dx <= rad; dx++) {
        const px = ((Math.round(cx + dx) % W) + W) % W;
        const d = Math.hypot(dx, dy) / (width * W);
        const i = py * W + px;
        if (d < 1.0) {
          const k = (1 - d) * fade * depth;
          height[i] -= k * 0.055;
          wear[i] = Math.max(wear[i], k * 0.95);
        } else if (d < 1.8) {
          height[i] += (1 - (d - 1.0) / 0.8) * fade * depth * 0.018;
        }
      }
    }
  }
}

function generatePlateCastIron() {
  const W = 768;
  const H = 768;
  const height = new Float32Array(W * H);
  const wear = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const idx = y * W + x;
      const macro = fbm(u * 6, v * 6, 4, 3001, 6, 6);
      const mid = fbm(u * 20, v * 20, 4, 3109, 20, 20);
      const fine = fbm(u * 64, v * 64, 3, 3217, 64, 64);
      const pits = Math.pow(smoothstep(0.60, 0.88, fine), 1.6) * 0.14;
      height[idx] = macro * 0.16 + mid * 0.13 - pits;
      wear[idx] = smoothstep(0.58, 0.90, mid) * 0.14;
    }
  }
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const ym = (y - 1 + H) % H;
    const yp = (y + 1) % H;
    for (let x = 0; x < W; x++) {
      const xm = (x - 1 + W) % W;
      const xp = (x + 1) % W;
      const idx = y * W + x;
      const dx = (height[y * W + xp] - height[y * W + xm]) * 4.4;
      const dy = (height[yp * W + x] - height[ym * W + x]) * 4.4;
      const w = wear[idx];
      // Brighter raw gunmetal midtone so panels unmistakably read as heavy rolled metal (not flat black!)
      const cr = lerp(0.068, 0.18, w);
      const cg = lerp(0.066, 0.174, w);
      const cb = lerp(0.064, 0.168, w);
      const [sr, sg, sb] = shadeMetal(-dx, -dy, 1, cr, cg, cb, 0.72, 0.64, 0.94, 0.25);
      const o = idx * 4;
      rgba[o] = Math.round(clamp(sr) * 255);
      rgba[o + 1] = Math.round(clamp(sg) * 255);
      rgba[o + 2] = Math.round(clamp(sb) * 255);
      rgba[o + 3] = 255;
    }
  }
  const bytes = writePng(path.join(OUT_DIR, 'plate-cast-iron.png'), W, H, rgba);
  return { name: 'plate-cast-iron.png', w: W, h: H, bytes };
}

function generatePlateBrushedSteel() {
  const W = 768;
  const H = 768;
  const height = new Float32Array(W * H);
  const wear = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const idx = y * W + x;
      const streak1 = fbm(u * 2, v * 288, 2, 4001, 2, 288);
      const fineLine = valueNoise(u * 2, v * 512, 4177, 2, 512);
      const broad = fbm(u * 5, v * 5, 4, 4219, 5, 5);
      height[idx] = streak1 * 0.06 + fineLine * 0.04 + broad * 0.09;
      wear[idx] = smoothstep(0.55, 0.90, streak1) * 0.22 + smoothstep(0.70, 0.95, fineLine) * 0.14;
    }
  }
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const ym = (y - 1 + H) % H;
    const yp = (y + 1) % H;
    for (let x = 0; x < W; x++) {
      const xm = (x - 1 + W) % W;
      const xp = (x + 1) % W;
      const idx = y * W + x;
      const dx = (height[y * W + xp] - height[y * W + xm]) * 3.8;
      const dy = (height[yp * W + x] - height[ym * W + x]) * 3.8;
      const w = wear[idx];
      const cr = lerp(0.088, 0.24, w);
      const cg = lerp(0.086, 0.236, w);
      const cb = lerp(0.085, 0.232, w);
      const [sr, sg, sb] = shadeMetal(-dx, -dy, 1, cr, cg, cb, 0.84, 0.52, 0.96, 0.22);
      const o = idx * 4;
      rgba[o] = Math.round(clamp(sr) * 255);
      rgba[o + 1] = Math.round(clamp(sg) * 255);
      rgba[o + 2] = Math.round(clamp(sb) * 255);
      rgba[o + 3] = 255;
    }
  }
  const bytes = writePng(path.join(OUT_DIR, 'plate-brushed-steel.png'), W, H, rgba);
  return { name: 'plate-brushed-steel.png', w: W, h: H, bytes };
}

// Separate wear overlay tiled at a mutually prime size (479px vs 643px/593px) so repetition vanishes!
function generatePlateWearOverlay() {
  const W = 640;
  const H = 640;
  const height = new Float32Array(W * H);
  const wear = new Float32Array(W * H);
  const rng = makeRng(7717);
  for (let i = 0; i < 92; i++) {
    addTileScratch(height, wear, W, H, rng(), rng(), rng() * Math.PI * 2, lerp(0.06, 0.34, rng()), lerp(0.0008, 0.0022, rng()), lerp(0.35, 0.95, rng()));
  }
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const idx = y * W + x;
      const soot = smoothstep(0.56, 0.88, fbm(u * 4, v * 4, 4, 7823, 4, 4)) * 0.24;
      const rust = smoothstep(0.68, 0.94, fbm(u * 5 + 2.3, v * 5 + 1.1, 4, 7919, 5, 5)) * 0.22;
      const sc = wear[idx];
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      if (sc > 0.05) {
        r = 212;
        g = 200;
        b = 182;
        a = Math.max(a, sc * 0.26);
      } else if (rust > 0.01) {
        r = 128;
        g = 52;
        b = 18;
        a = Math.max(a, rust);
      } else if (soot > 0.01) {
        r = 8;
        g = 7;
        b = 6;
        a = Math.max(a, soot);
      }
      const o = idx * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = Math.round(clamp(a) * 255);
    }
  }
  const bytes = writePng(path.join(OUT_DIR, 'plate-wear-overlay.png'), W, H, rgba);
  return { name: 'plate-wear-overlay.png', w: W, h: H, bytes };
}

function generatePlexiglass() {
  const W = 512;
  const H = 512;
  const scBuf = new Float32Array(W * H);
  const wDummy = new Float32Array(W * H);
  const rng = makeRng(5107);
  for (let i = 0; i < 48; i++) {
    addTileScratch(wDummy, scBuf, W, H, rng(), rng(), rng() * Math.PI * 2, lerp(0.06, 0.36, rng()), lerp(0.0009, 0.0022, rng()), lerp(0.30, 0.90, rng()));
  }
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const idx = y * W + x;
      const haze = fbm(u * 6, v * 6, 3, 5209, 6, 6);
      const glare = Math.pow(smoothstep(0.65, 0.0, Math.abs(fract(u * 0.7 + v * 0.55) - 0.25) * 2.2), 2.0) * 0.05;
      const a = clamp(0.015 + haze * 0.036 + glare + scBuf[idx] * 0.16, 0, 0.26);
      const o = idx * 4;
      rgba[o] = 224;
      rgba[o + 1] = 212;
      rgba[o + 2] = 194;
      rgba[o + 3] = Math.round(a * 255);
    }
  }
  const bytes = writePng(path.join(OUT_DIR, 'plexiglass-scratched.png'), W, H, rgba);
  return { name: 'plexiglass-scratched.png', w: W, h: H, bytes };
}

function generateFurnaceEmbers() {
  const W = 512;
  const H = 192;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    const rise = Math.pow(v, 1.5);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const n1 = fbm(u * 8, v * 3.5, 4, 6007, 8, 0);
      const n2 = fbm(u * 18, v * 8, 4, 6113, 18, 0);
      const vein = Math.pow(1 - Math.abs(n2 * 2 - 1), 3.4);
      const coal = smoothstep(0.25, 0.78, n1) * 0.65;
      const heat = clamp(rise * (0.48 + vein * 1.15 + coal * 0.55) * (0.72 + 0.28 * Math.sin(u * Math.PI * 2 + n1 * 4)), 0, 1.25);
      const alpha = clamp(rise * (0.35 + heat * 0.72), 0, 0.96);
      let r = 0;
      let g = 0;
      let b = 0;
      if (heat < 0.3) {
        const t = heat / 0.3;
        r = lerp(0.18, 0.455, t);
        g = lerp(0.03, 0.2, t);
        b = lerp(0.01, 0.075, t);
      } else if (heat < 0.65) {
        const t = (heat - 0.3) / 0.35;
        r = lerp(0.455, 1.0, t);
        g = lerp(0.2, 0.4, t);
        b = lerp(0.075, 0.0, t);
      } else if (heat < 0.95) {
        const t = (heat - 0.65) / 0.3;
        r = 1.0;
        g = lerp(0.4, 0.75, t);
        b = lerp(0.0, 0.47, t);
      } else {
        const t = clamp((heat - 0.95) / 0.3);
        r = 1.0;
        g = lerp(0.75, 0.945, t);
        b = lerp(0.47, 0.815, t);
      }
      const o = (y * W + x) * 4;
      rgba[o] = Math.round(clamp(r) * 255);
      rgba[o + 1] = Math.round(clamp(g) * 255);
      rgba[o + 2] = Math.round(clamp(b) * 255);
      rgba[o + 3] = Math.round(alpha * 255);
    }
  }
  const bytes = writePng(path.join(OUT_DIR, 'furnace-embers.png'), W, H, rgba);
  return { name: 'furnace-embers.png', w: W, h: H, bytes };
}

// ---------------------------------------------------------------------------
// Generate all 17 assets
// ---------------------------------------------------------------------------
const t0 = Date.now();
const results = [
  generateKnob(0),
  generateKnob(1),
  generateKnob(2),
  generateKnob(3),
  generateFactorySwitch('idle'),
  generateFactorySwitch('hover'),
  generateFactorySwitch('pressed'),
  generateFaderCap('v', false),
  generateFaderCap('v', true),
  generateFaderCap('h', false),
  generateFaderCap('h', true),
  generateBoltHex(),
  generateScrewSlotted(),
  generatePlateCastIron(),
  generatePlateBrushedSteel(),
  generatePlateWearOverlay(),
  generatePlexiglass(),
  generateFurnaceEmbers(),
];

let total = 0;
for (const r of results) {
  total += r.bytes;
  console.log(`${r.name.padEnd(28)} ${String(r.w).padStart(3)}x${String(r.h).padEnd(3)}  ${(r.bytes / 1024).toFixed(1).padStart(6)} KB`);
}
console.log(`Total: ${results.length} PNG assets, ${(total / 1024).toFixed(1)} KB, generated in ${Date.now() - t0} ms`);
